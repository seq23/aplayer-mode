// Layer 2 on-device Voice-In speech recognition helper (docs/39 §4).
// Uses browser Web Speech API on web and an optional native expo-speech-recognition
// adapter when installed in a native store build. Degrades cleanly to typing everywhere.
import { Platform } from 'react-native';

export interface SpeechCallbacks {
  onTranscript: (text: string, isFinal: boolean) => void;
  onEnd?: () => void;
  onError?: () => void;
}

export interface SpeechSessionHandle {
  stop: () => void;
}

export interface NativeSpeechAdapter {
  isSupported: () => boolean;
  start: (callbacks: SpeechCallbacks) => Promise<SpeechSessionHandle>;
}

let nativeSpeechAdapter: NativeSpeechAdapter | null = null;

/** Allows native builds with expo-speech-recognition installed to register on-device STT. */
export function registerNativeSpeechAdapter(adapter: NativeSpeechAdapter | null): void {
  nativeSpeechAdapter = adapter;
}

interface WebSpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { results: ArrayLike<{ isFinal?: boolean; 0?: { transcript?: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function webSpeechConstructor(): (new () => WebSpeechRecognitionLike) | undefined {
  if (Platform.OS !== 'web') return undefined;
  const g = globalThis as unknown as {
    SpeechRecognition?: new () => WebSpeechRecognitionLike;
    webkitSpeechRecognition?: new () => WebSpeechRecognitionLike;
  };
  return g.SpeechRecognition ?? g.webkitSpeechRecognition;
}

/** True when on-device speech dictation is available in this runtime. */
export function isSpeechInputSupported(): boolean {
  if (Platform.OS === 'web') return Boolean(webSpeechConstructor());
  return Boolean(nativeSpeechAdapter?.isSupported());
}

/** Starts on-device speech recognition and streams partial/final transcripts into the composer. */
export async function startSpeechInput(callbacks: SpeechCallbacks): Promise<SpeechSessionHandle | null> {
  if (Platform.OS === 'web') {
    const Ctor = webSpeechConstructor();
    if (!Ctor) return null;
    const recognition = new Ctor();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = 'en-US';
    recognition.onresult = (event) => {
      let text = '';
      let isFinal = false;
      for (let i = 0; i < event.results.length; i += 1) {
        const result = event.results[i];
        const part = result?.[0]?.transcript ?? '';
        if (part) text += `${text ? ' ' : ''}${part.trim()}`;
        if (result?.isFinal) isFinal = true;
      }
      if (text) callbacks.onTranscript(text, isFinal);
    };
    recognition.onend = () => callbacks.onEnd?.();
    recognition.onerror = () => callbacks.onError?.();
    recognition.start();
    return {
      stop: () => {
        try { recognition.stop(); } catch { /* already stopped */ }
      },
    };
  }

  if (nativeSpeechAdapter?.isSupported()) {
    return nativeSpeechAdapter.start(callbacks);
  }
  return null;
}
