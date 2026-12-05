// Web call runtime (the app at app.aplayermode.com). The browser asks for the microphone and
// camera itself when the call opens them, and its WebRTC stack cancels echo by default, so
// there is nothing to set up here. A refusal there ends the call like any other join failure.
export type CallPermission = 'microphone' | 'camera';

export async function requestCallPermissions(_needs: ReadonlyArray<CallPermission>): Promise<boolean> {
  return true;
}

export function openAppSettings(): void {
  // Browsers have no app settings page; the call screen's copy says where to allow the mic.
}

export const callRuntimePlatform: 'web' | 'native' = 'web';
