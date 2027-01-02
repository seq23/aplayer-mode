/**
 * Virtual AI Coach roster, access tiers, R-PRF-02 disclosure, and hard media caps
 * (docs/39-VIRTUAL-AI-COACH-PLAN.md).
 *
 * Every persona is an explicitly disclosed synthetic AI behavioral coaching persona
 * operating strictly inside the BHPC state machine, operating modes, Track filters,
 * and deterministic safety guardrails. Never therapy, diagnosis, medical, legal, or
 * financial advice.
 */

import { CRISIS_PAGE_LINE } from './crisis.js';

export const CINDY_PERSONA_ID = 'cindy_mercer' as const;

/**
 * Small print wherever Cindy's face or call appears, and in full under Settings → Legal and the
 * store descriptions (her order 4 Dec 2026). Generic on purpose: no show, network or company is
 * named anywhere in the app or the store text (a test refuses those names).
 */
export const CINDY_CHARACTER_NOTICE =
  'Cindy Mercer is a fictional, AI-generated character. Any resemblance to any real person, or to any character in film or television, is coincidental.';

export type CoachPersonaId =
  | 'cindy_mercer'
  | 'monique_grant'
  | 'darius_brooks'
  | 'grant_whitaker'
  | 'mei_ling_chen'
  | 'kenji_sato';

export type CoachPersonaAvailability = 'autopilot_cindy' | 'virtual_coach';

export type CoachAccessTier = 'none' | 'cindy_only' | 'full_coach';

/** Required R-PRF-02 disclosure shown on every persona card, clip, and live session. */
export const COACH_AI_DISCLOSURE_LINE =
  'AI coaching persona — not a human coach, therapist, or licensed advisor.';

/**
 * The one small line at the paywall and before a call (AI-label panel, 26 Dec 2026): it says AI, fictional
 * and not a therapist once, in small print. The long notices above stay for legal, settings and the store text.
 */
export const coachAiShortLine = (displayName: string): string =>
  `${displayName.split(' ')[0]} is a fictional AI coach, not a therapist or licensed advisor.`;

export const COACH_AI_SHORT_LINE = coachAiShortLine('Cindy');

/**
 * Her ruling 11 Dec 2026: "behavioral mindset coach stays and she needs to clearly state she isnt a
 * therapist but ppl want it". The Mindset Coach role is the coaching that resets you after an off
 * day: Recovery mode. Its line opens every new chat and every call in that mode. Every other chat
 * role opens on COACH_CHAT_DISCLOSURE (11 Dec disclosure audit: the roster line alone was weak):
 * AI, not a therapist or clinician, and 988. The app shows Call 988 and Text 988 beside the line in
 * EVERY role, on the first screen, before a word is sent. The clinical name for this style of
 * coaching never appears (apps/mobile/test/app-review.test.mjs).
 */
/** The US crisis line every chat-start line names; the app's Call and Text buttons dial it. */
export const CRISIS_LINE_NUMBER = '988';
export const MINDSET_COACH_MODES: ReadonlyArray<string> = ['recovery'];
export const MINDSET_COACH_DISCLOSURE =
  `I am your behavioral mindset coach, and I am an AI coach, not a therapist or clinician. This is not therapy: I do not diagnose or treat anything. If you are in crisis, call or text 988 (US). ${CRISIS_PAGE_LINE}`;
export const COACH_CHAT_DISCLOSURE =
  `I am your AI coach, not a therapist or clinician, and this is not therapy. If you are in crisis, call or text 988 (US). ${CRISIS_PAGE_LINE}`;

export interface CoachSessionDisclosure {
  text: string;
}

/** The line that opens a coaching chat in this mode (every mode names AI, not a therapist, and 988). */
export function coachSessionDisclosure(mode: string): CoachSessionDisclosure {
  return { text: MINDSET_COACH_MODES.includes(mode) ? MINDSET_COACH_DISCLOSURE : COACH_CHAT_DISCLOSURE };
}

export type LiveCallPurpose = 'coaching' | 'plan_year';

/** What the coach says first on a live call: always that she is an AI coach and not a therapist. */
export function liveCallGreeting(displayName: string, input: { mode: string; purpose?: LiveCallPurpose }): string {
  if (input.purpose === 'plan_year') {
    return `Hi, it's ${displayName}, your AI coach. I'm not a therapist and I'm not a person. Let's plan your next 12 months: an honest look back first, then up to three goals. What are you proudest of from the last 12 months?`;
  }
  if (MINDSET_COACH_MODES.includes(input.mode)) {
    return `Hi, it's ${displayName}, your AI mindset coach. I'm not a therapist or clinician, and this isn't therapy. If you're ever in crisis, call or text 988. What happened, and what is one small step for today?`;
  }
  return `Hi, it's ${displayName}, your AI coach. I'm not a therapist and I'm not a person. What do you want to work on?`;
}

/**
 * The one-tap notice before a member's first live call (her ruling 4 Dec 2026: "yes with a one
 * tap notice"). The server refuses a live call until the member has accepted THIS version;
 * bumping the version asks everyone again. Keep every line true: the live-call context sends
 * only the fields named here (services/api/src/coach/liveCalls.ts buildLiveCallContext).
 */
export const COACH_LIVE_NOTICE_VERSION = '2027-01-02.1';
/** The notice installed store build 1.0.4 carries. It stays true while no model reads a call, so the server takes it until then. */
export const COACH_LIVE_NOTICE_OLD_VERSION = '2026-12-04.1';
export const COACH_LIVE_NOTICE = {
  title: 'Before your live call',
  lines: [
    'Live calls run on two outside services: ElevenLabs carries the voice and Tavus carries the video.',
    'So your coach knows you, they receive your north star goal and your current focus. Nothing else from your account is sent: no journal, notes, check-ins or calendar.',
    'They also receive what you say on the call, and on a video call your camera picture.',
    'After the call, an AI model reads the words you and your coach said to check one thing: whether you said you are under 18.',
    'Those services may keep call data, such as recordings and transcripts, under their own policies.',
  ],
  continueLabel: 'Continue to the call',
  backLabel: 'Go back',
} as const;

/** Said to an installed app that cannot show the notice a call now needs. The app prints it as sent. */
export const COACH_LIVE_UPDATE_MESSAGE = 'Please update A Player Mode to start a live call. There is a new notice to read first, and this version does not have it.';

/**
 * Seen once in the app before a model may read a typed coach message for age (privacy section 11:
 * notice first). The body is the approved privacy sentence, word for word. Bump to ask again.
 */
export const COACH_CHAT_AGE_NOTICE_VERSION = '2027-01-02.1';
export const COACH_CHAT_AGE_NOTICE = {
  title: 'About your coach chat',
  body: "We also use an AI model to check whether you have told your coach you are under 18: it may read a message you typed or, after a live call, the words you and your coach said, and sentences our software recognises as being about health, money, ID numbers or a child's care are left out before anything is sent.",
  acceptLabel: 'Got it',
} as const;

export interface CoachPersonaDefinition {
  id: CoachPersonaId;
  displayName: string;
  tagline: string;
  coachingEdge: string;
  tierAvailability: CoachPersonaAvailability;
  /** Relative R2 key prefix (never a hardcoded origin URL; Worker resolves playback URLs). */
  r2ClipPrefix: string;
  aiDisclosureLine: string;
}

export const COACH_PERSONAS: ReadonlyArray<CoachPersonaDefinition> = [
  {
    id: 'cindy_mercer',
    displayName: 'Cindy Mercer',
    tagline: 'Executive clarity & calm accountability',
    coachingEdge: 'Warm, incisive executive clarity and calm behavioral accountability.',
    tierAvailability: 'autopilot_cindy',
    r2ClipPrefix: 'roster/cindy_mercer',
    aiDisclosureLine: COACH_AI_DISCLOSURE_LINE,
  },
  {
    id: 'monique_grant',
    displayName: 'Monique Grant',
    tagline: 'Sustainable power & boundary enforcement',
    coachingEdge: 'Sustainable leadership, clear boundary enforcement, and anti-burnout pacing.',
    tierAvailability: 'virtual_coach',
    r2ClipPrefix: 'roster/monique_grant',
    aiDisclosureLine: COACH_AI_DISCLOSURE_LINE,
  },
  {
    id: 'darius_brooks',
    displayName: 'Darius Brooks',
    tagline: 'High-pressure execution & decisive closing',
    coachingEdge: 'High-pressure operator discipline, execution focus, and decisive closing.',
    tierAvailability: 'virtual_coach',
    r2ClipPrefix: 'roster/darius_brooks',
    aiDisclosureLine: COACH_AI_DISCLOSURE_LINE,
  },
  {
    id: 'grant_whitaker',
    displayName: 'Grant Whitaker',
    tagline: 'Boardroom strategy & leverage',
    coachingEdge: 'Boardroom strategy, high-leverage sequencing, and crisp trade-off framing.',
    tierAvailability: 'virtual_coach',
    r2ClipPrefix: 'roster/grant_whitaker',
    aiDisclosureLine: COACH_AI_DISCLOSURE_LINE,
  },
  {
    id: 'mei_ling_chen',
    displayName: 'Mei-Ling Chen',
    tagline: 'Precision strategy & crisp sequencing',
    coachingEdge: 'Precision strategic clarity, career advancement, and crisp priority sequencing.',
    tierAvailability: 'virtual_coach',
    r2ClipPrefix: 'roster/mei_ling_chen',
    aiDisclosureLine: COACH_AI_DISCLOSURE_LINE,
  },
  {
    id: 'kenji_sato',
    displayName: 'Kenji Sato',
    tagline: 'Deep-work craftsmanship & quiet discipline',
    coachingEdge: 'Deep-work craftsmanship, quiet daily discipline, and compounding systems.',
    tierAvailability: 'virtual_coach',
    r2ClipPrefix: 'roster/kenji_sato',
    aiDisclosureLine: COACH_AI_DISCLOSURE_LINE,
  },
] as const;

export const COACH_PERSONA_IDS: ReadonlyArray<CoachPersonaId> = COACH_PERSONAS.map((persona) => persona.id);

export function isCoachPersonaId(value: unknown): value is CoachPersonaId {
  return typeof value === 'string' && COACH_PERSONA_IDS.includes(value as CoachPersonaId);
}

export function coachPersonaById(id: string): CoachPersonaDefinition | undefined {
  return COACH_PERSONAS.find((persona) => persona.id === id);
}

/**
 * THE switch for which coaches anyone can see or use. Her ruling, 4 Dec 2026: "if we can only afford
 * one 1 face then cindy is the only coach the others are parked/hidden until we can add more coaches -
 * users can only use cindy". The other five stay defined above (data, prompts, portraits kept) but are
 * parked: no screen, roster, preference, call, clip or voice note may serve them. Adding a coach back is
 * adding its id here.
 */
export const ACTIVE_COACH_IDS: readonly [CoachPersonaId, ...CoachPersonaId[]] = [CINDY_PERSONA_ID];

export function isActiveCoachId(value: unknown): value is CoachPersonaId {
  return typeof value === 'string' && (ACTIVE_COACH_IDS as readonly string[]).includes(value);
}

/** The active coaches in canonical order (COACH_PERSONAS order, filtered by ACTIVE_COACH_IDS). */
export const ACTIVE_COACH_PERSONAS: ReadonlyArray<CoachPersonaDefinition> = COACH_PERSONAS.filter((persona) => isActiveCoachId(persona.id));

/**
 * Personas a user may select and hear at the given server-computed access tier:
 *   - none       -> [] (default APM text coach only)
 *   - cindy_only -> [Cindy Mercer] (Tier 3 Autopilot)
 *   - full_coach -> every ACTIVE coach (today Cindy Mercer only; ACTIVE_COACH_IDS)
 */
export function allowedPersonasForAccess(tier: CoachAccessTier): ReadonlyArray<CoachPersonaDefinition> {
  if (tier === 'full_coach') return ACTIVE_COACH_PERSONAS;
  if (tier === 'cindy_only') return ACTIVE_COACH_PERSONAS.filter((persona) => persona.id === CINDY_PERSONA_ID);
  return [];
}

/**
 * Hard media limits & unit-economics guardrails (docs/39 §5.2).
 * Enforced fail-closed in Postgres and services/api/src/paidCalls.ts.
 */
export const COACH_MEDIA_LIMITS = {
  /** Max voice-note turns synthesized per UTC day. */
  voiceNotesPerDay: {
    full_coach: 25,
    cindy_only: 10,
  },
  /** Max characters sent to ElevenLabs Flash v2.5 per voice-note turn. */
  voiceNoteMaxChars: 600,
  /** Max async dynamic talking-photo clips rendered per UTC month. */
  dynamicClipsPerMonth: {
    full_coach: 16,
    cindy_only: 4,
  },
  /** Max spoken script length for dynamic Weekly Debrief / milestone clips. */
  dynamicClipMaxScriptChars: 450,
  /** Monthly live real-time voice minutes included per tier. */
  liveVoiceMinutesPerMonth: {
    full_coach: 60,
    cindy_only: 15,
  },
  /** Monthly live real-time voice seconds included per tier. */
  liveVoiceSecondsPerMonth: {
    full_coach: 3600,
    cindy_only: 900,
  },
  /** Hard single-call timeout in seconds (prevents an abandoned call draining a month). */
  liveVoiceMaxCallSeconds: {
    full_coach: 900,
    cindy_only: 600,
  },
  /** Per-user burst rate limit for billed coach media endpoints (calls/min). */
  burstPerUserPerMinute: {
    full_coach: 10,
    cindy_only: 6,
  },
  /**
   * Hard monthly per-user media cost cap in micro-USD ($30.00 full_coach, $10.20 cindy_only).
   * Sized so every included minute fits even when all of them are video (Tavus at
   * LIVE_CALL_RATES.tavus) plus every voice note, so the cap never takes away minutes a plan
   * promises; a test pins that invariant.
   */
  perUserMonthlyMicroUsd: {
    full_coach: 30_000_000,
    cindy_only: 10_200_000,
  },
  /**
   * Account-wide spend cap per live-call vendor, in micro-USD. ElevenLabs counts the calendar month
   * (UTC), the same month members' minutes reset on (0128). Tavus counts a rolling
   * `liveCallCapWindowDays` window: it bills on its own date, so no month can reset it early.
   * Each default sits at or below the funded wallet: Tavus Starter
   * ($22/month, no overage; her yes 4 Dec 2026; her billing page meters 120 minutes) is booked at
   * $22 per 120 minutes, so $22.00 here stays the binding limit; the ElevenLabs pay-as-you-go
   * balance (23,736 credits on 4 Dec 2026), which video calls draw on too (Cindy's Tavus face
   * speaks with her ElevenLabs voice; 0115 holds it, leaving one voice call's worth for the
   * fallback). Override per deploy with COACH_PROVIDER_CAPS_MICROUSD (JSON) when a plan changes;
   * for ElevenLabs an override can only LOWER the limit (see liveVoiceBudget).
   */
  liveCallProviderCapMicroUsdDefault: {
    tavus: 22_000_000,
    elevenlabs: 4_000_000,
  },
  /**
   * The month's ElevenLabs limit grows with each paying member (her ruling 1 Jan 2027: "yes your rec
   * is fine here"): the $4 above, plus $7.20 per paying Virtual AI Coach member (their 60 minutes at
   * $0.12) and $1.80 per paying Autopilot member (their 15), never more than $100 a month for all
   * voice together. It replaces the flat $9 of 22 Dec 2026.
   */
  liveVoiceBudget: { perPayingCoachMicroUsd: 7_200_000, perPayingAutopilotMicroUsd: 1_800_000, ceilingMicroUsd: 100_000_000,
    /** The owner is warned here, before the ceiling stops covering every coach member's 60 minutes. */
    warnAtPayingCoachMembers: 12 },
  /**
   * Account-wide open live calls per vendor (0114, under the vendor lock). Tavus Starter runs ONE
   * conversation at a time; a second video start falls back to voice before any vendor call.
   * ElevenLabs has no limit of ours here (its own refusal maps to "full", text keeps working).
   */
  liveCallMaxOpen: {
    tavus: 1,
    elevenlabs: 50,
  },
  liveCallCapWindowDays: 31,
  /** Default global daily media circuit breaker in micro-USD ($250.00/UTC day). */
  globalDailyMicroUsdDefault: 250_000_000,
  /** User-scoped dynamic clips expire from R2 after 30 days. */
  dynamicClipRetentionDays: 30,
} as const;

/**
 * The approved 18+ words for a signed-in account (consent screen, and the coach when a person
 * says in chat that they are under 18; AI chat laws decision 3, 1 Jan 2027).
 */
export const COACH_ADULTS_ONLY_REPLY = 'Sorry, you need to be 18 or older to use A Player Mode. You can delete this account and everything in it now.';
/**
 * The way back for an adult marked by mistake (RUNBOOK.md clears it). Said by the server after the
 * age words in chat and on a refused live call. Not on the sign-up age screen: nothing is marked there.
 */
export const COACH_ADULTS_ONLY_MISTAKE_LINE = 'If you are 18 or older and this is a mistake, write to support@aplayermode.com.';
