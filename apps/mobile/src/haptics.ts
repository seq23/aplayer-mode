import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

// The phone's answer to a finger: a tap on a main button, then whether the work was saved. Only those
// three; never on scroll, on a timer or in a loop. The website stays still, and a phone with no motor
// (or haptics turned off) must never turn a saved answer into an error.
function feel(ios: () => Promise<void>, android: Haptics.AndroidHaptics): void {
  if (Platform.OS === 'web') return;
  try {
    void (Platform.OS === 'android' ? Haptics.performAndroidHapticsAsync(android) : ios()).catch(() => undefined);
  } catch {
    // no motor to answer with
  }
}

export const tap = (): void => feel(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light), Haptics.AndroidHaptics.Context_Click);
export const success = (): void => feel(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success), Haptics.AndroidHaptics.Confirm);
export const error = (): void => feel(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error), Haptics.AndroidHaptics.Reject);
