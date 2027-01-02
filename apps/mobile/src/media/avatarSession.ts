// The app side of the live-call seam (server side: services/api/src/coach/avatarProvider.ts).
// One controller runs a call from tap to settle, whatever vendor carries it:
//   permissions -> server start (403 live_notice_required -> the one-tap notice) -> join ->
//   live -> hang-up (button, time limit, app sent to the background, screen closed) -> settle.
// The server creates the vendor session only on start, reads the call length from the vendor
// and ends the session itself; the app sends no seconds and stores no notice answer of its own.
import * as Crypto from 'expo-crypto';
import { COACH_LIVE_NOTICE_VERSION, type CoachPersonaId, type LiveCallPurpose } from '@apm/policy';
import {
  acceptLiveNotice,
  endLiveCall,
  startLiveCall,
  type LiveCallEndResponse,
  type LiveCallStartResponse,
} from '../api/apmApi';
import { ApiError, plainError } from '../api/errors';
import { requestCallPermissions, type CallPermission } from './callRuntime';
import { connectLiveVoice, type LiveVoiceConnection, type LiveVoiceHandlers, type VoiceJoin } from './liveVoiceClient';
import { PREVIEW, PREVIEW_CALL_TOKEN } from '../preview/flag';
import { connectSampleCall } from '../preview/sampleCall';

/** For tests only. */
export const __test = { ApiError, COACH_LIVE_NOTICE_VERSION };

export type CoachCallMode = 'voice' | 'video';

/**
 * Starts a call. One request id per tap: a network retry re-sends the SAME id, so the server
 * returns the first call instead of creating (and billing) a second vendor session.
 */
export async function startCoachCall(
  input: { mode: CoachCallMode; personaId?: CoachPersonaId; purpose?: LiveCallPurpose },
  accessToken: string,
  deps: { start?: typeof startLiveCall; newId?: () => string } = {},
): Promise<LiveCallStartResponse> {
  const start = deps.start ?? startLiveCall;
  const clientRequestId = (deps.newId ?? Crypto.randomUUID)();
  try {
    return await start({ ...input, clientRequestId }, accessToken);
  } catch (cause) {
    // Only a lost response is retried (no HTTP status); a refusal is shown as it is.
    if (cause instanceof ApiError) throw cause;
    return start({ ...input, clientRequestId }, accessToken);
  }
}

export type CallPhase =
  | 'idle'
  | 'checking'
  | 'notice'
  | 'saving_notice'
  | 'permission_denied'
  | 'connecting'
  | 'live'
  | 'ended'
  | 'safety_stop';

export interface CallView {
  phase: CallPhase;
  mode: CoachCallMode;
  callId?: string;
  maxSeconds: number;
  /** Video only: the Daily room the call screen opens (Tavus). */
  videoUrl?: string;
  disclosure?: string;
  muted: boolean;
  /** Voice: the coach is talking right now (the ring on the call screen). */
  coachSpeaking: boolean;
  /** When the call went live (ms since epoch), for the on-screen clock. */
  liveSince?: number;
  /** How the last call ended (shown on the card after the call screen closes). */
  endedBy?: HangUpReason;
  error?: string;
}

/** What a start ended in, for the card: a refused video the server says voice can replace. */
export interface StartOutcome {
  fallback?: 'voice';
  code?: string;
}

/** The plain line shown when a video tap became a voice call. Never an error: the call is on. */
export function videoFallbackLine(code: string | undefined, coachName: string): string {
  const why = code === 'live_video_capacity' ? 'Video calls are full right now' : 'Video is not available right now';
  return `${why}, so ${coachName} is on a voice call with you instead. No minutes were used on video.`;
}

/**
 * The "Video call" tap: video first; when the server refuses video and offers voice (Tavus out of
 * its plan minutes, its one stream taken by another member, or Tavus down), the voice call starts
 * at once with a plain line. Any other refusal (notice, permissions, the member's own minutes) is
 * left on the video card as it is.
 */
export async function startVideoOrVoice(
  video: Pick<CoachCallController, 'start'>,
  voice: Pick<CoachCallController, 'start'>,
  onFallback: (code: string | undefined) => void,
): Promise<'video' | 'voice'> {
  const out = await video.start();
  if (out.fallback !== 'voice') return 'video';
  onFallback(out.code);
  await voice.start();
  return 'voice';
}

export type HangUpReason = 'button' | 'limit' | 'background' | 'closed' | 'vendor_closed' | 'vendor_error' | 'safety';

export interface CoachCallDeps {
  start: (input: { mode: CoachCallMode; personaId?: CoachPersonaId; purpose?: LiveCallPurpose; noticeVersion?: string }, accessToken: string) => Promise<LiveCallStartResponse>;
  end: (callId: string, input: { safetyTriggered?: boolean }, accessToken: string) => Promise<LiveCallEndResponse>;
  acceptNotice: (noticeVersion: string, accessToken: string) => Promise<unknown>;
  connectVoice: (join: VoiceJoin, handlers: LiveVoiceHandlers, opts: { isCancelled: () => boolean }) => Promise<LiveVoiceConnection>;
  requestPermissions: (needs: ReadonlyArray<CallPermission>) => Promise<boolean>;
}

const defaultDeps: CoachCallDeps = {
  start: (input, token) => startCoachCall(input, token),
  end: (callId, input, token) => endLiveCall(callId, input, token),
  acceptNotice: (version, token) => acceptLiveNotice(version, token),
  // Only the preview build, and only for its own sample token, runs the silent sample call.
  connectVoice: (join, handlers, opts) => PREVIEW && join.conversationToken === PREVIEW_CALL_TOKEN
    ? connectSampleCall(join, handlers, opts)
    : connectLiveVoice(join, handlers, { isCancelled: opts.isCancelled }),
  requestPermissions: requestCallPermissions,
};

/** Builds the Daily room URL the video view opens: the server's room plus its meeting token. */
export function videoRoomUrl(join: { url: string; token?: string }): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(join.url);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== 'https:' || !isTavusRoomHost(parsed.hostname)) return undefined;
  if (join.token) parsed.searchParams.set('t', join.token);
  return parsed.toString();
}

/** Tavus rooms live on tavus.daily.co. Nothing else may open in the call view or get the camera. */
export const TAVUS_ROOM_ORIGIN = 'https://tavus.daily.co';
export function isTavusRoomHost(hostname: string): boolean {
  return hostname === new URL(TAVUS_ROOM_ORIGIN).hostname;
}

/**
 * Runs one call for one screen. Not a React hook, so the gate, the hang-up and the settle are
 * tested directly (test/live-call-client.test.mjs); useCoachCall wires it to React and AppState.
 */
export class CoachCallController {
  private view: CallView;
  private readonly listeners = new Set<(view: CallView) => void>();
  private voice: LiveVoiceConnection | null = null;
  private settled = false;
  /** Set by any hang-up; a start or join still in flight reads it and ends what it opened. */
  private cancelled = false;
  private limitTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly deps: CoachCallDeps;

  constructor(
    private readonly input: { mode: CoachCallMode; personaId?: CoachPersonaId; purpose?: LiveCallPurpose; accessToken: string; onBalance?: (seconds: number) => void },
    deps: Partial<CoachCallDeps> = {},
  ) {
    this.deps = { ...defaultDeps, ...deps };
    this.view = { phase: 'idle', mode: input.mode, maxSeconds: 0, muted: false, coachSpeaking: false };
  }

  get current(): CallView {
    return this.view;
  }

  subscribe(listener: (view: CallView) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private set(patch: Partial<CallView>) {
    this.view = { ...this.view, ...patch };
    for (const l of this.listeners) l(this.view);
  }

  /**
   * The tap on "Start call". Resolves to `{ fallback: 'voice' }` when the server refused a VIDEO
   * start and said a voice call can replace it (no vendor session, no minutes used); the card
   * then starts voice with a plain line (startVideoOrVoice).
   */
  async start(): Promise<StartOutcome> {
    return (await this.run()) ?? {};
  }

  private async run(): Promise<StartOutcome | void> {
    if (!['idle', 'ended', 'permission_denied'].includes(this.view.phase)) return;
    this.settled = false;
    this.cancelled = false;
    this.voice = null;
    this.set({ phase: 'checking', error: undefined, callId: undefined, videoUrl: undefined, maxSeconds: 0, muted: false, coachSpeaking: false, liveSince: undefined, endedBy: undefined });

    // Permissions first: a refused mic or camera never creates (or bills) a vendor session.
    const needs: CallPermission[] = this.input.mode === 'video' ? ['microphone', 'camera'] : ['microphone'];
    const allowed = await this.deps.requestPermissions(needs).catch(() => false);
    if (this.cancelled) return this.set({ phase: 'idle' });
    if (!allowed) return this.set({ phase: 'permission_denied' });

    let started: LiveCallStartResponse;
    try {
      started = await this.deps.start({ mode: this.input.mode, personaId: this.input.personaId, ...(this.input.purpose ? { purpose: this.input.purpose } : {}), noticeVersion: COACH_LIVE_NOTICE_VERSION }, this.input.accessToken);
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'live_notice_required') return this.set({ phase: 'notice' });
      if (this.input.mode === 'video' && cause instanceof ApiError && cause.fallback === 'voice') {
        this.set({ phase: 'idle', error: undefined });
        return { fallback: 'voice', code: cause.code };
      }
      return this.set({ phase: 'idle', error: plainError(cause, 'Could not start the call right now. Text coaching still works.') });
    }
    this.set({ callId: started.callId, maxSeconds: started.maxDurationSeconds, disclosure: started.aiDisclosureLine });
    this.input.onBalance?.(started.balanceAfterReserveSeconds);
    // Hung up (or the app left the screen) while the server was opening the call: end it now.
    if (this.cancelled) return void (await this.settle(started.callId, false));

    if (started.join.kind === 'daily_room') {
      const url = videoRoomUrl(started.join);
      if (!url) return this.failJoin(started.callId, 'The video call could not open. No minutes were used.');
      this.set({ phase: 'live', videoUrl: url, liveSince: Date.now() });
      this.armLimit(started.maxDurationSeconds);
      return;
    }

    if (started.join.kind !== 'elevenlabs_webrtc') {
      return this.failJoin(started.callId, 'This version of the app cannot join that call. Update A Player Mode and try again.');
    }
    this.set({ phase: 'connecting' });
    try {
      this.voice = await this.deps.connectVoice(started.join, {
        onOpen: () => {
          if (this.settled) return;
          this.set({ phase: 'live', liveSince: Date.now() });
          this.armLimit(started.maxDurationSeconds);
        },
        onCoachSpeaking: (speaking) => {
          if (!this.settled && this.view.coachSpeaking !== speaking) this.set({ coachSpeaking: speaking });
        },
        onError: () => void this.hangUp('vendor_error'),
        onClose: () => void this.hangUp('vendor_closed'),
      }, { isCancelled: () => this.cancelled });
    } catch {
      if (this.cancelled || this.settled) return;
      return this.failJoin(started.callId, 'The call could not connect. Check your connection and try again; unused minutes come back.');
    }
    if (this.settled) await this.voice.close();
  }

  /** The one tap on the notice. The server stores it; only then does the call start. */
  async acceptNotice(): Promise<void> {
    if (this.view.phase !== 'notice') return;
    this.set({ phase: 'saving_notice', error: undefined });
    try {
      await this.deps.acceptNotice(COACH_LIVE_NOTICE_VERSION, this.input.accessToken);
    } catch {
      // Always this sentence: whatever failed, the point is that nothing started.
      return this.set({ phase: 'notice', error: 'Your answer did not save, so no call started. Check your connection and try again.' });
    }
    this.set({ phase: 'idle' });
    await this.start();
  }

  declineNotice(): void {
    if (this.view.phase === 'notice' || this.view.phase === 'saving_notice') this.set({ phase: 'idle', error: undefined });
  }

  setMuted(muted: boolean): void {
    this.voice?.setMuted(muted);
    this.set({ muted });
  }

  /**
   * Any end of a call. Closes the vendor transport here and asks the server to end and settle
   * the vendor session, once. Leaving the app ends the call too: a call nobody is on is never
   * billed on (iOS gives a suspended app no time to say goodbye later).
   */
  async hangUp(reason: HangUpReason): Promise<void> {
    this.cancelled = true;
    const callId = this.view.callId;
    if (reason === 'safety') this.set({ phase: 'safety_stop' });
    else if (this.view.phase === 'live' || this.view.phase === 'connecting') {
      this.set({
        phase: 'ended',
        endedBy: reason,
        error: reason === 'vendor_error' ? 'The call dropped. You are charged only for the time you talked.' : this.view.error,
      });
    } else if (this.view.phase === 'checking') this.set({ phase: 'idle' });
    if (callId) await this.settle(callId, reason === 'safety');
  }

  /** AppState: 'background' ends the call. 'inactive' does not: iOS shows permission prompts and
   * Control Center as inactive, and ending a call there would drop it at the mic prompt. */
  onAppStateChange(state: string): void {
    if (state === 'background' && this.isOpen()) void this.hangUp('background');
  }

  isOpen(): boolean {
    return !this.settled && (['checking', 'connecting', 'live'].includes(this.view.phase) || Boolean(this.view.callId));
  }

  private armLimit(maxSeconds: number) {
    this.clearLimit();
    if (maxSeconds > 0) this.limitTimer = setTimeout(() => void this.hangUp('limit'), maxSeconds * 1000);
  }

  private clearLimit() {
    if (this.limitTimer) clearTimeout(this.limitTimer);
    this.limitTimer = null;
  }

  private async failJoin(callId: string, message: string) {
    this.set({ phase: 'idle', error: message });
    await this.settle(callId, false);
  }

  private async settle(callId: string, safetyTriggered: boolean) {
    this.clearLimit();
    const voice = this.voice;
    this.voice = null;
    await voice?.close().catch(() => undefined);
    if (this.settled) return;
    this.settled = true;
    this.set({ videoUrl: undefined, coachSpeaking: false });
    try {
      const out = await this.deps.end(callId, safetyTriggered ? { safetyTriggered: true } : {}, this.input.accessToken);
      if (out.settled && typeof out.remainingSeconds === 'number') this.input.onBalance?.(out.remainingSeconds);
    } catch {
      // The server's sweep ends and settles a call whose hang-up never arrived.
    }
  }
}
