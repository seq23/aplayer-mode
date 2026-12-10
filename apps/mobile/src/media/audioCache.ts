import { MEDIA_TIMEOUT_MS, NetworkTimeoutError, timedFetch } from '../net/timedFetch';
// Layer 2 voice-note cache & playback helper (docs/39 §4).
// Caches downloaded audio keyed by turnId + personaId so replaying a voice note costs $0:
//   - Native (iOS/Android): expo-file-system cache directory (File.downloadFileAsync)
//   - Web: bounded in-memory Blob object-URL cache
// Playback uses HTML5 Audio on web and an optional native audio adapter when registered.
import { Platform } from 'react-native';

export interface CachedAudioResult {
  uri: string;
  fromCache: boolean;
}

export interface AudioPlaybackHandle {
  stop: () => void;
  setMuted: (muted: boolean) => void;
}

export interface NativeAudioPlayerAdapter {
  play: (uri: string, opts: { muted?: boolean; onEnded?: () => void; onError?: () => void }) => Promise<AudioPlaybackHandle>;
}

let nativeAudioAdapter: NativeAudioPlayerAdapter | null = null;

/** Allows native builds with expo-audio installed to register a native playback engine. */
export function registerNativeAudioAdapter(adapter: NativeAudioPlayerAdapter | null): void {
  nativeAudioAdapter = adapter;
}

const MAX_WEB_CACHE_ENTRIES = 40;
const webBlobCache = new Map<string, string>();

/** Deterministic safe filename/cache key for a voice-note turn. */
export function voiceNoteCacheKey(turnId: string, personaId?: string): string {
  const safeTurn = turnId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safePersona = (personaId ?? 'default').replace(/[^a-zA-Z0-9_-]/g, '');
  return `apm-voice-${safePersona}-${safeTurn}.mp3`;
}

function rememberWebUri(key: string, uri: string): void {
  if (webBlobCache.size >= MAX_WEB_CACHE_ENTRIES) {
    const oldestKey = webBlobCache.keys().next().value;
    if (oldestKey) {
      const oldestUri = webBlobCache.get(oldestKey);
      if (oldestUri && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(oldestUri);
      }
      webBlobCache.delete(oldestKey);
    }
  }
  webBlobCache.set(key, uri);
}

/** Downloads an authenticated voice note once and reuses the cached local URI on replay ($0). */
export async function getOrFetchVoiceNote(input: {
  url: string;
  turnId: string;
  personaId?: string;
  accessToken: string;
}): Promise<CachedAudioResult> {
  const key = voiceNoteCacheKey(input.turnId, input.personaId);

  if (Platform.OS === 'web') {
    const hit = webBlobCache.get(key);
    if (hit) return { uri: hit, fromCache: true };
    const response = await timedFetch(input.url, {
      headers: {
        authorization: `Bearer ${input.accessToken}`,
        accept: 'audio/mpeg',
      },
    }, MEDIA_TIMEOUT_MS);
    if (!response.ok) throw new Error('voice_note_fetch_failed');
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    rememberWebUri(key, objectUrl);
    return { uri: objectUrl, fromCache: false };
  }

  // Native: expo-file-system cache directory.
  const fs = await import('expo-file-system');
  const target = new fs.File(fs.Paths.cache, key);
  if (target.exists) {
    return { uri: target.uri, fromCache: true };
  }
  // The native download has no abort; the race stops the screen waiting on it past the ceiling.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const downloaded = await Promise.race([
    fs.File.downloadFileAsync(input.url, target, {
      headers: {
        authorization: `Bearer ${input.accessToken}`,
        accept: 'audio/mpeg',
      },
      idempotent: true,
    }),
    new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new NetworkTimeoutError()), MEDIA_TIMEOUT_MS); }),
  ]).finally(() => clearTimeout(timer));
  return { uri: downloaded.uri, fromCache: false };
}

/** Plays a cached voice-note URI on web or through the registered native adapter. */
export async function playVoiceNoteUri(
  uri: string,
  opts: { muted?: boolean; onEnded?: () => void; onError?: () => void } = {},
): Promise<AudioPlaybackHandle | null> {
  if (Platform.OS === 'web') {
    const AudioCtor = (globalThis as unknown as { Audio?: new (src: string) => HTMLAudioElement }).Audio;
    if (!AudioCtor) return null;
    const audio = new AudioCtor(uri);
    audio.muted = Boolean(opts.muted);
    if (opts.onEnded) audio.addEventListener('ended', opts.onEnded, { once: true });
    if (opts.onError) audio.addEventListener('error', opts.onError, { once: true });
    await audio.play();
    return {
      stop: () => {
        audio.pause();
        audio.currentTime = 0;
      },
      setMuted: (muted: boolean) => {
        audio.muted = muted;
      },
    };
  }

  if (nativeAudioAdapter) {
    return nativeAudioAdapter.play(uri, opts);
  }
  return null;
}

/** Releases in-memory web object URLs (useful on sign-out or tests). */
export function clearWebVoiceNoteCache(): void {
  if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    for (const uri of webBlobCache.values()) URL.revokeObjectURL(uri);
  }
  webBlobCache.clear();
}
