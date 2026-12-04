// The preview's silent sample call (EXPO_PUBLIC_APM_PREVIEW=1 only): it stands in for the
// ElevenLabs session so the notice, the call screen and the hang-up can be walked in a browser.
// No network, no microphone, no audio: it opens, the coach "speaks" in turns, and it closes.
import type { LiveVoiceConnection, LiveVoiceHandlers, VoiceJoin } from '../media/liveVoiceClient';

export async function connectSampleCall(_join: VoiceJoin, handlers: LiveVoiceHandlers, opts: { isCancelled: () => boolean }): Promise<LiveVoiceConnection> {
  let closed = false;
  const timers: Array<ReturnType<typeof setTimeout>> = [];
  const later = (ms: number, fn: () => void) => timers.push(setTimeout(() => { if (!closed) fn(); }, ms));
  if (opts.isCancelled()) throw new Error('call_cancelled');
  later(600, () => handlers.onOpen?.());
  later(900, () => handlers.onCoachSpeaking?.(true));
  later(3900, () => handlers.onCoachSpeaking?.(false));
  return {
    setMuted: () => undefined,
    close: async () => {
      closed = true;
      timers.forEach(clearTimeout);
    },
  };
}
