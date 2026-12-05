// Native (iOS/Android) call runtime. Importing @elevenlabs/react-native first registers the
// WebRTC globals and its audio-session setup: on each call it switches the iOS session to
// play-and-record with voice processing (the phone's own echo cancelling) and Android to
// communication audio, and it puts both back when the call ends. Without this import the mic
// would stay dead under a playback-only session.
import '@elevenlabs/react-native';
import { permissions } from '@livekit/react-native-webrtc';
import { Linking } from 'react-native';

export type CallPermission = 'microphone' | 'camera';

/** Asks the phone for each permission the call needs. Anything but a clear yes is a no. */
export async function requestCallPermissions(needs: ReadonlyArray<CallPermission>): Promise<boolean> {
  for (const name of needs) {
    try {
      const answer: unknown = await permissions.request({ name });
      if (!(answer === true || answer === 'granted')) return false;
    } catch {
      return false;
    }
  }
  return true;
}

export function openAppSettings(): void {
  void Linking.openSettings().catch(() => undefined);
}

export const callRuntimePlatform: 'web' | 'native' = 'native';
