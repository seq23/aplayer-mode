// Native 1-tap store rating prompt (expo-store-review: SKStoreReviewController on iOS,
// Play In-App Review on Android). The platform decides whether to show and caps how often
// (Apple: 3 times in 365 days). On top of that:
// - follows a real "Aha!" win only: finishing a live voice/video call with Cindy Mercer,
//   or completing a morning briefing on Today;
// - never on first app open (waits FIRST_DAY_MS from first open), and never on web;
// - at most once per 90 days across all triggers;
// - fails silently if the sheet is unavailable or throws;
// - no satisfaction question before the sheet (review gating is banned by Google policy and the FTC).
import { CINDY_PERSONA_ID } from '@apm/policy';

export const FIRST_DAY_MS = 86_400_000;
export const REVIEW_COOLDOWN_MS = 90 * 86_400_000;

export const FIRST_OPENED_KEY = 'apm:rating:first_opened_at';
export const LAST_ASKED_KEY = 'apm:rating:last_asked_at';

export interface ReviewSheet {
  isAvailableAsync(): Promise<boolean>;
  requestReview(): Promise<void>;
}

export interface KeyValueStore {
  get(key: string): string | null | Promise<string | null>;
  set(key: string, value: string): void | Promise<void>;
}

export interface RatingState {
  firstOpenedAt(now: Date): Promise<Date>;
  lastAskedAt(): Promise<Date | null>;
  markAsked(now: Date): Promise<void>;
}

export type RatingTrigger = 'cindy_call' | 'morning_briefing';
export type RatingResult = 'asked' | 'cooldown' | 'first-day' | 'unavailable' | 'failed';

/** The ask state lives on this device only. */
export function ratingState(store: KeyValueStore): RatingState {
  return {
    async firstOpenedAt(now) {
      const saved = await store.get(FIRST_OPENED_KEY);
      if (saved && Number.isFinite(Date.parse(saved))) return new Date(saved);
      const iso = now.toISOString();
      await store.set(FIRST_OPENED_KEY, iso);
      const stored = await store.get(FIRST_OPENED_KEY);
      return new Date(stored && Number.isFinite(Date.parse(stored)) ? stored : iso);
    },
    async lastAskedAt() {
      const saved = await store.get(LAST_ASKED_KEY);
      return saved && Number.isFinite(Date.parse(saved)) ? new Date(saved) : null;
    },
    async markAsked(now) {
      await store.set(LAST_ASKED_KEY, now.toISOString());
    },
  };
}

const CLEAN_CALL_ENDINGS = new Set(['button', 'limit', 'vendor_closed']);

/** True only when a live voice or video call with Cindy Mercer connected and ended cleanly. */
export function isCompletedCindyCall(input: {
  personaId?: string;
  wasLive: boolean;
  phase: string;
  endedBy?: string;
}): boolean {
  return (
    input.personaId === CINDY_PERSONA_ID &&
    input.wasLive &&
    input.phase === 'ended' &&
    typeof input.endedBy === 'string' &&
    CLEAN_CALL_ENDINGS.has(input.endedBy)
  );
}

/** Call only after a real win succeeds. Never throws: a rating ask must not spoil the moment. */
export async function askForRating(
  deps: { state: RatingState; sheet: ReviewSheet },
  now = new Date(),
): Promise<RatingResult> {
  try {
    const lastAsked = await deps.state.lastAskedAt();
    if (lastAsked && now.getTime() - lastAsked.getTime() < REVIEW_COOLDOWN_MS) return 'cooldown';
    const first = await deps.state.firstOpenedAt(now);
    if (now.getTime() - first.getTime() < FIRST_DAY_MS) return 'first-day';
    if (!(await deps.sheet.isAvailableAsync())) return 'unavailable';
    // Marked before the sheet opens, so a crash mid-sheet can never lead to a second ask.
    await deps.state.markAsked(now);
    await deps.sheet.requestReview();
    return 'asked';
  } catch {
    return 'failed';
  }
}
