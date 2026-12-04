// The app side of the live-call seam (server side: services/api/src/coach/avatarProvider.ts).
// Start, join, hang up and minutes left go through here, whatever vendor runs the call.
// The server creates the vendor session only on this start (the person's tap), decides the call
// length from the vendor, and ends the session itself; the app sends no seconds.
import * as Crypto from 'expo-crypto';
import { endLiveCall, startLiveCall, type LiveCallEndResponse, type LiveCallJoin, type LiveCallStartResponse } from '../api/apmApi';
import { ApiError } from '../api/errors';
import type { CoachPersonaId } from '@apm/policy';
import { connectLiveVoiceSocket, type LiveVoiceHandlers } from './liveVoiceClient';

export { liveVoiceInitiationFrame } from './liveVoiceClient';
/** For tests only. */
export const __test = { ApiError };

export type CoachCallMode = 'voice' | 'video';

/** A joined call: audio in (and video out for an avatar) flow over the vendor's transport. */
export interface AvatarSessionConnection {
  setMuted: (muted: boolean) => void;
  close: () => void;
}

export type JoinResult =
  | { ok: true; connection: AvatarSessionConnection }
  /** This build cannot render the join kind (e.g. video before the video view ships): fall back to voice. */
  | { ok: false; reason: 'unsupported_transport' };

/**
 * Starts a call. One request id per tap: a network retry re-sends the SAME id, so the server
 * returns the first call instead of creating (and billing) a second vendor session.
 */
export async function startCoachCall(
  input: { mode: CoachCallMode; personaId?: CoachPersonaId },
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

/** Joins the vendor transport named by the server. */
export function joinCoachCall(join: LiveCallJoin, handlers: LiveVoiceHandlers): JoinResult {
  if (join.kind === 'elevenlabs_ws') {
    const socket = connectLiveVoiceSocket(join.signedUrl, join.dynamicVariables, handlers);
    return socket ? { ok: true, connection: { setMuted: socket.setMuted, close: socket.close } } : { ok: false, reason: 'unsupported_transport' };
  }
  // daily_room (Tavus video) needs the in-app video view, not in this build.
  return { ok: false, reason: 'unsupported_transport' };
}

export async function hangUpCoachCall(callId: string, accessToken: string, safetyTriggered = false): Promise<LiveCallEndResponse> {
  return endLiveCall(callId, safetyTriggered ? { safetyTriggered: true } : {}, accessToken);
}
