// Live voice call transport (docs/39 §4): two-way audio with the ElevenLabs coach agent over
// WebRTC. The server's start route returns a one-call conversation token (never the API key)
// and the session variables (goal and focus only); this file opens the call with them.
// Echo: the browser's WebRTC stack and the phone's voice-processing audio session (set up by
// ./callRuntime on native) cancel the speaker in the mic, so the coach never hears itself.
import './callRuntime';
import { Conversation } from '@elevenlabs/client';

export interface LiveVoiceConnection {
  setMuted: (muted: boolean) => void;
  /** Ends the vendor session. Safe to call more than once. */
  close: () => Promise<void>;
}

export interface LiveVoiceHandlers {
  onOpen?: () => void;
  onCoachTranscript?: (text: string) => void;
  onUserTranscript?: (text: string) => void;
  /** The coach started (true) or stopped (false) talking: drives the speaking ring on the call screen. */
  onCoachSpeaking?: (speaking: boolean) => void;
  onError?: () => void;
  onClose?: () => void;
}

export interface VoiceJoin {
  conversationToken: string;
  dynamicVariables: Record<string, string>;
}

/** The narrow slice of the ElevenLabs SDK this app uses (injected in tests). */
export interface VoiceSdkSession {
  setMicMuted: (muted: boolean) => void;
  endSession: () => Promise<void>;
}
export type StartVoiceSession = (options: Record<string, unknown>) => Promise<VoiceSdkSession>;

const defaultStart: StartVoiceSession = (options) =>
  Conversation.startSession(options as unknown as Parameters<typeof Conversation.startSession>[0]) as unknown as Promise<VoiceSdkSession>;

/**
 * The session options sent to ElevenLabs: the token and the session variables, nothing else.
 * No prompt, first-message or voice override (the coach agents refuse overrides).
 */
export function liveVoiceSessionOptions(join: VoiceJoin) {
  return {
    conversationToken: join.conversationToken,
    connectionType: 'webrtc' as const,
    dynamicVariables: { ...join.dynamicVariables },
  };
}

/**
 * Opens the call. Resolves once the vendor session exists; rejects when the mic is refused or
 * the network fails (the caller then hangs up on the server so the minutes come back).
 * `isCancelled` is read when the SDK finally connects: if the person hung up while it was still
 * connecting, the session is ended at once, so no vendor call runs on with nobody on it.
 */
export async function connectLiveVoice(
  join: VoiceJoin,
  handlers: LiveVoiceHandlers,
  deps: { start?: StartVoiceSession; isCancelled?: () => boolean } = {},
): Promise<LiveVoiceConnection> {
  if (!join.conversationToken) throw new Error('missing_conversation_token');
  const start = deps.start ?? defaultStart;
  let closed = false;
  const session = await start({
    ...liveVoiceSessionOptions(join),
    onConnect: () => {
      if (!closed) handlers.onOpen?.();
    },
    onMessage: (msg: { source?: string; message?: string }) => {
      const text = typeof msg?.message === 'string' ? msg.message.trim() : '';
      if (!text || closed) return;
      if (msg.source === 'ai') handlers.onCoachTranscript?.(text);
      else if (msg.source === 'user') handlers.onUserTranscript?.(text);
    },
    onModeChange: (prop: { mode?: string }) => {
      if (!closed) handlers.onCoachSpeaking?.(prop?.mode === 'speaking');
    },
    onError: () => {
      if (!closed) handlers.onError?.();
    },
    onDisconnect: (details: { reason?: string }) => {
      if (closed) return;
      closed = true;
      if (details?.reason === 'error') handlers.onError?.();
      else handlers.onClose?.();
    },
  });

  // Always ends the SDK session, even after a vendor disconnect: a second end is harmless and
  // it stops the local mic and the native audio session.
  const close = async () => {
    closed = true;
    await session.endSession().catch(() => undefined);
  };

  if (deps.isCancelled?.()) {
    await close();
    throw new Error('call_cancelled');
  }

  return {
    setMuted: (muted) => {
      try {
        session.setMicMuted(muted);
      } catch {
        // The session is closing; nothing to mute.
      }
    },
    close,
  };
}

/** Formats remaining monthly live voice seconds for calm UI display. */
export function formatRemainingMinutes(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  if (mins === 0 && safe > 0) return 'Under 1 min left this month';
  return `${mins} min left this month`;
}

/** Formats an elapsed or remaining call timer as MM:SS. */
export function formatCallClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
