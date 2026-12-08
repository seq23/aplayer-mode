import * as StoreReview from 'expo-store-review';
import { Platform } from 'react-native';
import { readSync, writeSync } from './intake/storage';
import { askForRating, ratingState, type KeyValueStore, type RatingResult, type RatingTrigger } from './ratingPrompt';

const deviceStore: KeyValueStore = {
  get: (key) => readSync(key),
  set: (key, value) => writeSync(key, value),
};

// Two wins close together share one ask, so the 90-day cooldown cannot race.
let inFlight: Promise<RatingResult> | undefined;

/** The one native rating ask after a real win (src/ratingPrompt.ts holds the rules). */
export function askForRatingAfterWin(_trigger: RatingTrigger): Promise<RatingResult> {
  if (Platform.OS === 'web') return Promise.resolve('unavailable');
  return (inFlight ??= (async () => {
    try {
      return await askForRating({ state: ratingState(deviceStore), sheet: StoreReview });
    } catch {
      return 'failed' as const;
    } finally {
      inFlight = undefined;
    }
  })());
}

/** Recorded on every app open, so "never on first open / first day" counts from the first open. */
export async function noteAppOpened(): Promise<void> {
  try {
    await ratingState(deviceStore).firstOpenedAt(new Date());
  } catch {
    // Silent: never block app open.
  }
}
