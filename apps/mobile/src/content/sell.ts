// The selling copy: the welcome page and the plan choice (paywall), in ONE typed module
// (no copy scattered through JSX). Adapted from the aplayermode.com pitch for an APP: APM
// runs the system for you; nothing is pasted into another AI, and nothing is bought here
// outside the stores. Prices come from @apm/policy (ADR-0004/0005), Track names from the one
// display-name map, so this copy can never drift from what is sold.
// Pure TS (no React Native imports) so apps/mobile/test can pin it in Node.
import { TRACK_DISPLAY_NAMES, type ActiveTrackKey } from '@apm/domain';
import { CHIEF_OF_STAFF_INTRO_OFFERS, COACH_AI_DISCLOSURE_LINE, COACH_BUNDLE_PRICE, VIRTUAL_COACH_ADDON_PRICE, type CoachPlanPrice, COACH_MEDIA_LIMITS, DAILY_AI_LIMIT_LINE, PLAN_PRICES, formatUsdCents, type PaidPlan } from '@apm/policy';
import { GAMES, questionPath, setupMinutes } from '@apm/planning';
import { packageIdFor, type Prices } from '../billing/catalog';
import type { Distribution } from '../billing/distribution';

/**
 * The real length of the quick setup, from the question bank (the longest single-game quick
 * path at the same per-question time the setup's own "min left" line uses), never a typed number.
 */
export const QUICK_SETUP_MINUTES = setupMinutes(Math.max(...GAMES.map(([game]) => questionPath({ _health: 'yes', games: [game] }, 'quick').length)));

export const CTA_LABEL = 'Start: reduce my load';
export const HAVE_ACCOUNT_LABEL = 'I already have an account';
export const PRIVACY_LINE = 'Your data is yours. Text AI runs only on zero-retention, no-training routes. Live coach calls use ElevenLabs (voice) and Tavus (video), named in Privacy.';
export const PRIVACY_LINK_LABEL = 'How APM protects your data';
export const WELCOME_PLATE = 'Your brain stops holding every project, role, rule and restart alone.';
/** The last line of the welcome page (spry brain: no income or results promised; not advice). */
export const WELCOME_LEGAL = 'Examples, not guarantees. A planning and coaching tool made with AI; not medical, financial or mental-health advice.';

export interface Card { title: string; body: string }

export const HERO = {
  eyebrow: 'A Player Mode',
  headline: 'Reduce your cognitive load.',
  sub: 'Whatever game you\'re in, get into A Player Mode. Your five-role AI executive team plans your day, picks your one priority and catches you after bad days, so your brain stops holding every project, role, rule and restart alone.',
  emptyLine: `Running on empty? Tap Start. About ${QUICK_SETUP_MINUTES} minutes of taps to a plan you can start today.`,
  definitionTitle: 'What A-player mode means',
  definition: [
    'Clearer priorities.',
    'Cleaner execution.',
    'Faster recovery after imperfect days.',
    'Less renegotiating with yourself.',
  ],
  notThis: 'It is not perfection. It is not hustle cosplay. It is not waking up at 4 a.m. pretending you are a machine. It is a system that keeps you moving when motivation, mood and pressure change.',
} as const;

/** Section 2: how it works, in three steps (docs/34 §3.3). Nothing to design: APM builds it. */
export const HOW_IT_WORKS = {
  title: 'How it works',
  steps: [
    `Tap through easy questions: about ${QUICK_SETUP_MINUTES} minutes to a working plan. Stop any time; nothing is lost. No essays.`,
    'APM builds your system: your one priority, your minimum day, your rules and your first 7 days. You approve it with one tap.',
    'Every morning your plan arrives on its own: one priority, a short start, then the day. Bad days shrink automatically. No catch-up, no guilt.',
  ],
} as const;

export const CONTINUITY = {
  title: 'You don\'t have a knowledge problem. You have a continuity problem.',
  body: 'You can plan. You can think clearly. You can design the perfect system. And life still runs in the same loop:',
  loop: ['Clarity', 'Motivation', 'Strong Start', 'Missed Day', 'Avoidance', 'Reset', 'New Plan', 'Repeat'],
  close: 'You are not lazy. You are overloaded.',
  detail: 'Too many projects, roles, decisions and restarts, and nothing holding the plan between days. APM is that layer: when yesterday breaks, today is already waiting.',
} as const;

export const FIVE_ROLES = {
  title: 'Your five-role executive team. One app.',
  lead: 'Five jobs most people do alone, played by AI and run for you every day.',
  framing: 'You stay in charge: every decision is yours.',
  roles: [
    { title: 'Executive Coach', body: 'Calm, clear direction when you feel pressure, one question at a time.' },
    { title: 'Executive Assistant', body: 'Puts the day in order and shows you where to start.' },
    { title: 'Chief of Staff', body: 'Keeps projects, priorities and long-term goals lined up, so you are not holding the whole map.' },
    { title: 'Accountability Partner', body: 'Holds your plan between days: after a miss, the next day shrinks instead of starting over.' },
    { title: 'Cognitive Mindset Coach', body: 'After a miss, points you back to one small action. Not therapy.' },
  ] as readonly Card[],
} as const;

export const PERSONAS = {
  title: 'For anyone who wants to be an A player in whatever game they\'re playing',
  personas: [
    { title: 'Wealth building', thought: '"Am I doing the right thing with my money?"', plate: 'Saving runs by default, one debt at a time, a buffer before any bets, and subscriptions flagged.' },
    { title: 'Weight loss', thought: '"What do I eat and when do I work out today?"', plate: 'The day\'s workout and food steps, at a safe pace; a 10-minute walk counts on hard days.' },
    { title: 'Founder / Entrepreneur', thought: '"What actually moves the business today, and who am I forgetting to follow up?"', plate: 'One priority that moves the business, dropped follow-ups caught, decisions run through ownership and leverage filters.' },
    { title: 'Operator', thought: '"Am I doing the work that gets me promoted?"', plate: 'Real work in front of fake work, visible results on the calendar, no quiet renegotiation.' },
    { title: 'Parent+', thought: '"Did I forget a pickup, form, birthday or appointment?"', plate: 'Family time is booked first and defended like a board meeting; work fits around it.' },
  ],
  alsoFor: ['Creatives and makers', 'Students and researchers', 'Athletes and competitors', 'Career-switchers', 'Executives in a new seat', 'Anyone at 2 a.m. trying to get their life together'],
} as const;

export const INSIDE = {
  title: 'Inside the system',
  lead: 'Six engines run in the background so you never have to think about them.',
  parts: [
    { title: 'Daily agenda engine', body: 'Turns the day into one clear stack: your priority first, then the rest, sized to the time you really have.' },
    { title: 'Morning trigger', body: 'Your agenda arrives on its own at the time you chose. You never have to remember to open the app.' },
    { title: 'Never Miss Twice', body: 'One miss is data. The next day shrinks to one small thing so a miss never becomes a lost week.' },
    { title: 'Minimum Viable Day', body: 'On a 2-out-of-10 day: one small thing, close the day, it counts. Zeros are allowed; quitting is not.' },
    { title: 'Arbitration engine', body: 'When everything feels urgent, it picks the one priority that matters most by payoff, real deadlines, your energy, how it compounds and what could go wrong.' },
    { title: 'End-of-day check-in', body: 'Closes the loop with evidence: what got done, Hit / Partial / Miss, one insight. No catch-up debt.' },
  ] as readonly Card[],
} as const;

export const MODES = {
  title: 'Coaching modes, one tap away',
  lead: 'You pick the mode that fits your game, and change it when your day changes.',
  modes: [
    { key: 'high_pressure', title: 'High-Pressure Coaching', body: 'When you are stuck or avoiding: cuts through the noise and ends with one stabilizing directive.' },
    { key: 'executive_review', title: 'Executive Review', body: 'When your head is full: no new ideas, no re-diagnosis. Organizes the 3 to 7 things you already know.' },
    { key: 'recovery', title: 'Recovery', body: 'After a bad day or in a low season: a minimum day, no catch-up, no guilt.' },
    { key: 'sprint', title: 'Sprint', body: 'When a deadline is close: a short, declared push on one thing only.' },
    { key: 'deep_work', title: 'Deep Work', body: 'Protects one uninterrupted focus block for one hard task.' },
    { key: 'standard', title: 'Standard', body: 'Normal execution under your operating system.' },
  ] as ReadonlyArray<{ key: string; title: string; body: string }>,
} as const;

const TRACK_PURPOSES: Readonly<Record<ActiveTrackKey, string>> = {
  billionaire_mindset: 'Ownership, leverage, compounding and downside containment for business and venture decisions.',
  operator_discipline: 'The morning plan is executed as written; changes are declared, never drifted into.',
  strategic_patience: 'No premature pivots before the evidence and the 30/60/90 gates justify a change.',
  resilience: 'Protects recovery capacity so a volatile season never breaks continuity.',
  body_foundation: 'Small, tracked body behaviors at a safe pace. Never diet or medical advice.',
  wealth_foundation: 'Save by default, one debt at a time, buffer before bets. Never product advice.',
  home_front: 'Family time is scheduled and defended like the most important meeting of the week.',
};

export const TRACKS = {
  title: 'Tracks: filters that run in the background',
  body: 'Tracks quietly shape what APM puts in front of you, with no extra tasks. APM suggests the ones that fit your game; you approve them.',
  tracks: (Object.keys(TRACK_DISPLAY_NAMES) as ActiveTrackKey[]).map((key) => ({ key, title: TRACK_DISPLAY_NAMES[key], body: TRACK_PURPOSES[key] })),
  spotlight: {
    key: 'billionaire_mindset' as ActiveTrackKey,
    label: 'Spotlight',
    title: TRACK_DISPLAY_NAMES.billionaire_mindset,
    body: 'For founders, owners and anyone holding equity. Every opportunity and priority is run through four filters: still right in 10 years? Upside versus downside? Is the worst case survivable? Does it scale without you? It prefers ownership to income and leverage to activity, and it runs with High-Pressure Coaching, pre-selected for you when the Track fits your game.',
  },
} as const;

export const SITUATIONS = {
  title: 'Situations it handles automatically',
  rows: [
    ['You wake up with resistance', 'Morning Start Sequence'],
    ['You missed yesterday', 'Recovery Day'],
    ['You missed a day and feel shame', 'No-Catch-Up reset'],
    ['You are overwhelmed', 'Stabilization'],
    ['Too many priorities', 'Arbitration'],
    ['You are burned out', 'Minimum Viable Day'],
    ['You lost momentum', 'Re-entry'],
    ['You want to rebuild your whole system', 'No-Redesign stabilization'],
  ] as ReadonlyArray<readonly [string, string]>,
  close: 'No guessing. No negotiating with yourself. No rebuilding systems.',
} as const;

export const WITHOUT_WITH = {
  title: 'Advice versus a system',
  without: {
    label: 'Asking an AI for advice',
    lines: [
      'You: "I have six things to do and I keep not starting."',
      'AI: "Try breaking tasks into smaller steps and time-blocking."',
      'You: "I know. I\'m still not doing it."',
    ],
    result: 'Helpful. Clear. Nothing changed. Tomorrow you have the same conversation.',
  },
  with: {
    label: 'A Player Mode',
    lines: [
      'You: "I\'m avoiding everything and want to reorganize my whole system."',
      'APM: "Don\'t reorganize. Today is a stabilization day: one 20-minute action on one project. Name the step."',
      'You: "The investor follow-ups I\'ve been avoiding."',
      'APM: "Send 2, not all of them. Then tell me done."',
    ],
    result: 'It did not give advice. It shrank the day to one step, and tomorrow picks up from there.',
  },
} as const;

// ---------------------------------------------------------------------------
// Prices, offers and the tier grids (the grids live on the plan choice screen)
// ---------------------------------------------------------------------------

const PAID: readonly PaidPlan[] = ['chief_of_staff', 'life_os', 'autopilot'];
// The welcome page's pre-setup terms, before any store is asked. A card build (web, sideload)
// charges these USD figures, so it states them; a store build (App Store, Google Play) states no
// fixed figure: its price is the store's own, in the buyer's currency, on the plans screen.
const introCents = CHIEF_OF_STAFF_INTRO_OFFERS.introductory.monthlyUsdCents;
const listCents = PLAN_PRICES.chief_of_staff.monthlyUsdCents;
const INTRO_PRICE = formatUsdCents(introCents);
const LIST_PRICE = formatUsdCents(listCents);
const MONTHS = CHIEF_OF_STAFF_INTRO_OFFERS.introductory.months;
const MEMBERS = CHIEF_OF_STAFF_INTRO_OFFERS.founding100.subscribers;

export interface WelcomePrice {
  /** Under the sticky Start button. */
  short: string;
  /** The full terms beside the last Start (owner review 14 Nov 2026; Apple 3.1.2). */
  line: string;
  /** The pill under the three levels. */
  offer: string;
}

/** The welcome page's price lines for this build. */
export function welcomePrice(distribution: Distribution): WelcomePrice {
  if (distribution === 'store') {
    return {
      short: `Build your plan before you pay. ${MONTHS}-month intro offer; your price shows on the plans screen. Cancel any time. A subscription, no free trial.`,
      line: `New members start on a ${MONTHS}-month introductory offer, and the first ${MEMBERS} members keep their founding price while they stay subscribed. Your exact price, in your currency, shows on the plans screen before you confirm. You pick a plan after setup. Cancel any time. A subscription, no free trial.`,
      offer: `${MONTHS}-month intro offer · see plans`,
    };
  }
  return {
    short: `Build your plan before you pay. ${INTRO_PRICE}/month to start, then ${LIST_PRICE}/month after ${MONTHS} months (first ${MEMBERS} members keep ${INTRO_PRICE}). Cancel any time. A subscription, no free trial.`,
    line: `${INTRO_PRICE}/month to start. The first ${MEMBERS} members keep ${INTRO_PRICE}/month while they stay subscribed; everyone else pays ${INTRO_PRICE}/month for ${MONTHS} months, then ${LIST_PRICE}/month. You pick a plan after setup. Cancel any time. A subscription, no free trial.`,
    offer: `Introductory offer: start at ${INTRO_PRICE}/month`,
  };
}

/** Section 10 of the welcome page: a one-line teaser; the grids and prices are on the plan screen. */
export const WELCOME_TIERS_TEASER = {
  title: 'Three levels of help',
  line: PAID.map((plan) => `${PLAN_PRICES[plan].displayName} ${PLAN_PRICES[plan].tagline}`).join(' · '),
  /** The same line as three rows (no prices: those are on the plan screen). */
  rows: PAID.map((plan) => ({ title: PLAN_PRICES[plan].displayName, body: PLAN_PRICES[plan].tagline })) as readonly Card[],
} as const;

export interface OfferBanner {
  kind: 'founding' | 'introductory';
  ribbon: string;
  headline: string;
  now: string;
  /**
   * The standard price, stated as the FUTURE price it is ("Regular price after the first 100
   * members: $24.99/month"), never struck through and never a "Save N%": $24.99 has not yet been
   * the price anyone paid, so a struck "former" price would break 16 CFR 233.1 (13 Nov 2026).
   */
  regular: string;
  explain: string;
  /** Only the server's number, e.g. "37 of 100 spots left"; absent when unknown. */
  scarcity?: string;
}

/**
 * The introductory-offer banner. `founding` and `spotsLeft` come only from the server
 * (GET /v1/billing/offering); a missing count hides the scarcity line, never invents one. Every
 * figure comes from `prices` (catalog.ts): on a store build the store's own strings. A figure the
 * store has not given means no banner at all, never a stand-in price.
 */
export function offerBanner(input: { founding: boolean; spotsLeft?: number | null; prices: Prices }): OfferBanner | undefined {
  const spots = typeof input.spotsLeft === 'number' && Number.isInteger(input.spotsLeft) && input.spotsLeft >= 0 ? input.spotsLeft : undefined;
  const foundingOpen = input.founding && spots !== 0;
  const cos = packageIdFor('chief_of_staff', 'monthly');
  const list = input.prices.standard[cos]?.priceString;
  const members = CHIEF_OF_STAFF_INTRO_OFFERS.founding100.subscribers;
  const months = CHIEF_OF_STAFF_INTRO_OFFERS.introductory.months;
  if (foundingOpen) {
    const founding = input.prices.shown[cos]?.priceString;
    if (!founding || !list) return undefined;
    return {
      kind: 'founding',
      ribbon: 'Introductory offer',
      headline: 'Founding Member price',
      now: `${founding}/month`,
      regular: `Regular price after the first ${members} members: ${list}/month`,
      explain: `For our first ${members} members only. ${founding}/month, locked while you stay subscribed.`,
      ...(spots !== undefined ? { scarcity: `${spots} of ${members} spots left` } : {}),
    };
  }
  // The intro only when the store offers it to THIS buyer (an ineligible buyer is never promised it).
  const intro = input.prices.standard[cos]?.introPriceString;
  if (!intro || !list) return undefined;
  return {
    kind: 'introductory',
    ribbon: 'Introductory offer',
    headline: `${intro}/month for your first ${months} months, then ${list}`,
    now: `${intro}/month`,
    regular: `Regular price from month ${months + 1}: ${list}/month`,
    explain: `New members pay ${intro}/month for the first ${months} months, then ${list}/month. Cancel any time in Settings → Plan.`,
  };
}

/** The "Who carries it" grid. Its price rows show only when every plan's price is known. */
export function tierGridWho(prices: Prices) {
  const row = (label: string, period: 'monthly' | 'annual') => {
    const cells = PAID.map((plan) => prices.standard[packageIdFor(plan, period)]?.priceString);
    return cells.every((cell): cell is string => Boolean(cell)) ? [{ label, cells }] : [];
  };
  return {
    title: 'Who carries it',
    note: 'Every level lifts load. Each one includes the one below.',
    columns: PAID.map((plan) => PLAN_PRICES[plan].displayName),
    rows: [
      { label: 'You stop having to…', cells: ['decide', 'remember and prepare', 'do the routine work'] },
      { label: 'It carries', cells: ['What to do, when, and what matters most', 'Everything else in your life, ready to approve', 'Calendar work done inside your rules'] },
      { label: 'Left on you', cells: ['Doing the plan', 'Tapping Approve', 'Reading the done-list'] },
      ...row('Monthly', 'monthly'),
      ...row('Yearly (2 months free)', 'annual'),
    ],
  };
}

export const TIER_GRID_WHAT = {
  title: 'What you no longer think about',
  columns: PAID.map((plan) => `${PLAN_PRICES[plan].displayName} (${plan === 'chief_of_staff' ? 'plans it' : plan === 'life_os' ? 'acts on your yes' : 'handles it'})`),
  rows: [
    { label: '"What should I do today?"', cells: ['Agenda arrives, already prioritized', '+ covers family, home, health, money', '+ books the time on your calendar'] },
    { label: '"Am I forgetting something?"', cells: ['Radar catches dropped promises and deadlines', '+ birthdays, bills, appointments, renewals', '+ the same Radar, across work and personal calendars'] },
    { label: '"How do I even start this goal?"', cells: ['Turns the goal into a plan and daily steps', '+ books the steps on your calendar when you tap yes', '+ books them on its own, inside your rules'] },
    { label: '"I missed yesterday, now I\'m behind"', cells: ['Minimum day, no catch-up, no guilt', '+ proposes moving flexible meetings; you tap yes', '+ reschedules flexible meetings on its own'] },
    { label: '"I\'m overwhelmed and stuck"', cells: ['Coaching, one question at a time', '+ offers to clear your calendar to your minimum day', '+ clears your calendar to your minimum day'] },
    { label: '"Is my calendar realistic?"', cells: ['Flags overload and clashes', 'Proposes the fix', 'Moves flexible items, protects focus time'] },
    { label: '"Am I wasting money on subscriptions?"', cells: ['—', 'Flags unused ones and price rises (Outlook Mail)', '+ the same flags; it never spends money'] },
  ],
} as const;

/** "3 months free" / "1 month free": the longer coach plan's free months. */
const freeMonths = (price: CoachPlanPrice) => {
  const free = price.long.months - price.long.paidMonths;
  return `${free} ${free === 1 ? 'month' : 'months'} free`;
};

export const PLAN_SCREEN = {
  title: 'How much should APM carry?',
  compareTitle: 'Compare the three plans',
  compareSummary: 'What each plan takes off your plate, side by side',
  plate: 'Every tier lifts load. Higher tiers lift more.',
  // Her ruling 5 Dec 2026: base plans yearly 2 months free; the coach alone yearly, the bundle every 6 months.
  annualLine: `Paying ahead: the three plans yearly, 2 months free; ${VIRTUAL_COACH_ADDON_PRICE.displayName} yearly, ${freeMonths(VIRTUAL_COACH_ADDON_PRICE)}; ${COACH_BUNDLE_PRICE.displayName} every 6 months, ${freeMonths(COACH_BUNDLE_PRICE)}.`,
  autonomyLine: 'You stay in control: buying a tier never grants autonomy. You switch on each permission yourself, and can turn it off any time.',
  betaLine: 'Closed beta: the prices are shown, nothing is charged.',
  limitLine: DAILY_AI_LIMIT_LINE,
} as const;

/** The server's production switches for the coach's paid extras (GET /v1/billing/offering `coachLive`, coachAccess). */
export interface CoachLiveSwitches {
  liveCalls: boolean;
  /** Live video with Cindy (Tavus). Missing (an older server) is off. On only while liveCalls is on. */
  liveVideo?: boolean;
  videoRecaps: boolean;
}
/** Unknown (not loaded, old server) is OFF: the paywall never sells what may not work. */
export const COACH_LIVE_OFF: CoachLiveSwitches = { liveCalls: false, videoRecaps: false };

/**
 * Video is shared account-wide and falls back to voice when full, so it is sold "when available".
 * Used only inside a live-calls line (the server sends liveVideo on only while live voice is on).
 */
function videoLine(sw: CoachLiveSwitches): string {
  return sw.liveVideo === true ? ', with video calls when available' : '';
}

function coachExtras(sw: CoachLiveSwitches, liveMinutes: number): string {
  const parts = ['text coaching', 'daily voice notes'];
  if (sw.videoRecaps) parts.push('weekly debrief video recaps');
  if (sw.liveCalls) parts.push(`${liveMinutes} live voice minutes a month${videoLine(sw)}`);
  return parts.length === 2 ? parts.join(' and ') : `${parts.slice(0, -1).join(', ')}, and ${parts.at(-1)}`;
}

/**
 * Virtual AI Coach paywall copy (docs/39 §2, §8). Zero vendor names, zero placeholders. Live
 * minutes and video recaps appear only while the server says they are switched on.
 */
export function virtualCoachCopy(sw: CoachLiveSwitches = COACH_LIVE_OFF) {
  const full = coachExtras(sw, 60);
  return {
    sectionTitle: 'Virtual AI Coach',
    sectionLead: `Your AI coach, Cindy Mercer, with ${full}. Bundled with Autopilot or on its own.`,
    disclosure: COACH_AI_DISCLOSURE_LINE,
    bundleSummary: `Everything in Autopilot plus your AI coach, Cindy Mercer, with ${full}.`,
    bundleUpgradeWarning: 'Already subscribed to Virtual AI Coach separately? After upgrading to this bundle, cancel the separate Virtual AI Coach add-on in your store subscription settings so you are not billed twice.',
    standaloneSummary: `Your AI coach, Cindy Mercer, with ${full}. Works on its own without an Executive OS plan, or stacked with Executive Roundtable or Executive Suite.`,
    cindyIncludedLine: sw.liveCalls
      ? `Autopilot includes Cindy Mercer (AI persona) with ${COACH_MEDIA_LIMITS.liveVoiceMinutesPerMonth.cindy_only} live voice minutes a month${videoLine(sw)}. Upgrade to the bundle for ${COACH_MEDIA_LIMITS.liveVoiceMinutesPerMonth.full_coach} minutes a month.`
      : `Autopilot includes Cindy Mercer (AI persona) for text coaching and ${COACH_MEDIA_LIMITS.voiceNotesPerDay.cindy_only} voice notes a day. Upgrade to the bundle for ${COACH_MEDIA_LIMITS.voiceNotesPerDay.full_coach} a day.`,
    bundleLink: sw.liveCalls
      ? `Want ${COACH_MEDIA_LIMITS.liveVoiceMinutesPerMonth.full_coach} live voice min/mo with Cindy? See the Autopilot + Virtual AI Coach bundle`
      : `Want ${COACH_MEDIA_LIMITS.voiceNotesPerDay.full_coach} voice notes a day with Cindy? See the Autopilot + Virtual AI Coach bundle`,
  } as const;
}

/** Recommended tier: most parents start with Executive Suite; everyone else with Executive Roundtable. */
export function recommendedTier(games: readonly string[]): PaidPlan {
  return games.includes('parent') ? 'life_os' : 'chief_of_staff';
}

export interface WelcomeSection { id: string; title: string }

/** The welcome page, in its scannable order (12 sections, CTA repeated at the end). */
export const WELCOME_SECTIONS: readonly WelcomeSection[] = [
  { id: 'hero', title: HERO.headline },
  { id: 'how', title: HOW_IT_WORKS.title },
  { id: 'continuity', title: CONTINUITY.title },
  { id: 'roles', title: FIVE_ROLES.title },
  { id: 'personas', title: PERSONAS.title },
  { id: 'inside', title: INSIDE.title },
  { id: 'modes', title: MODES.title },
  { id: 'tracks', title: TRACKS.title },
  { id: 'situations', title: SITUATIONS.title },
  { id: 'without_with', title: WITHOUT_WITH.title },
  { id: 'tiers', title: WELCOME_TIERS_TEASER.title },
  { id: 'privacy', title: 'Your data is yours' },
];

/** Every string the welcome page renders (the test pins content against it). */
export function welcomeText(distribution: Distribution): string {
  const price = welcomePrice(distribution);
  return JSON.stringify([price.short, price.line, price.offer, WELCOME_LEGAL, HERO, HOW_IT_WORKS, CONTINUITY, FIVE_ROLES, PERSONAS, INSIDE, MODES, TRACKS, SITUATIONS, WITHOUT_WITH, WELCOME_TIERS_TEASER, PRIVACY_LINE, CTA_LABEL, WELCOME_SECTIONS]);
}

/** Every string the plan screen renders above the purchase options, for these prices. */
export function planScreenText(prices: Prices, founding = false): string {
  return JSON.stringify([PLAN_SCREEN, tierGridWho(prices), TIER_GRID_WHAT, offerBanner({ founding, prices })]);
}
