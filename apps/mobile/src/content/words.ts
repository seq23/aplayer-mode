import { neverHadPlan, type AutopilotDoneItem, type AutopilotRule, type AutonomyLevel, type CommitmentStatus, type LifeAdminItem, type LifeAdminKind, type LifeAdminStatus, type ProvenanceKind, type SourceType } from '@apm/domain';
import { setupMinutes } from '@apm/planning';

// Plain words for the daily screens (docs/36): every engine key a person could see on Today,
// Goals, Radar, the coach or the Diary is turned into words here, in ONE place, so no screen
// shows "plan_action", "at_risk", "slipping · high" or "Priority execution". Pure TS (no React
// Native) so apps/mobile/test can bundle it and pin it.

/** Today's copy. A burnt-out parent reads it at 6 a.m.: short, concrete, no system names. */
export const TODAY_COPY = {
  subtitle: 'Your plan for today is ready. Start with the first thing; APM keeps track of the rest.',
  subtitleRecovery: 'Today is a light day. One small thing counts. Nothing is owed from yesterday.',
  subtitleNoOs: 'Answer a few quick questions and APM writes your plan for today.',
  // No plan on: one warm line and nothing promised. The plan card below does the inviting.
  subtitleNoPlan: 'It is good to have you here.',
  subtitlePlanOff: 'Welcome back.',
  checkInLabel: 'Before you start',
  checkInLabelHard: 'Before you start',
  checkInQuestion: 'How is your energy right now, 1 to 10?',
  checkInBody: 'Tap a number. APM sizes today to fit it. At 2 or lower, today becomes a light day automatically.',
  checkInBodyHard: 'Tap a number. Your plan for today appears right after. At 2 or lower, today becomes a light day automatically.',
  checkInButton: 'Show my plan for today',
  checkInBusy: 'Setting up your day…',
  checkInReason: 'Tap a number above first.',
  // Without the health-data consent the energy score is never asked (server 0094).
  checkInQuestionNoScore: 'Ready to start your day?',
  checkInBodyNoScore: 'Your plan for today appears next. APM asks how your energy is only if you allow health data in Settings → Privacy → Consumer health data.',
  priorityLabel: 'Do this first',
  afterPlan: 'Pick a plan to unlock. Tap the plan button above.',
  afterPayment: 'Fix the payment to unlock. Tap the plan button above.',
  planBeingBuilt: 'Your plan is being built. Your first step toward this goal shows here as soon as it is ready.',
  noGoal: 'No step toward a goal today. Add a goal in Goals and APM plans it.',
  drift: "Welcome back. Want APM to set up today's plan and restart the day?",
  noOsTitle: 'Answer a few quick questions so APM can plan around your real life.',
  noOsButton: 'Set up my plan',
  runOfShowEmpty: 'Connect your calendar and APM fits today around what is already booked.',
  runOfShowEmptyAction: 'Connect my calendar',
  approvalBody: 'APM got this ready but has not sent or changed anything. It only happens if you tap below.',
  approvalButton: 'Yes, do it',
  approvalBusy: 'Doing it…',
} as const;

/**
 * The line under Today's greeting. It says only what this account has today: until the account has
 * been read it is the date alone (a failed read is not "no plan"), and only a plan that is on gets
 * "your plan for today is ready".
 */
export function todaySubtitle(date: string, today: { read: boolean; planOpen: boolean; hasGoal: boolean; recovery: boolean; entitlement: Parameters<typeof neverHadPlan>[0] }): string {
  if (!today.read) return date;
  const line = !today.planOpen
    ? neverHadPlan(today.entitlement) ? TODAY_COPY.subtitleNoPlan : TODAY_COPY.subtitlePlanOff
    : !today.hasGoal ? TODAY_COPY.subtitleNoOs
    : today.recovery ? TODAY_COPY.subtitleRecovery : TODAY_COPY.subtitle;
  return `${date} · ${line}`;
}

/**
 * What a locked row on Today points at. The energy question exists only with the health-data
 * consent; without it the one thing on the screen is the button, so name the button.
 */
export function lockedLines(askScore: boolean): { item: string; rest: string } {
  const step = askScore ? 'answer the energy question' : `tap “${TODAY_COPY.checkInButton}”`;
  return { item: `Unlocks after you ${step} above.`, rest: `The rest of today appears after you ${step}.` };
}

/** A saved date or timestamp as a person reads it, never the raw ISO string. */
export function dayWords(value: string | undefined | null, locale?: string): string {
  if (!value) return '';
  // A birthday can be a month and a day with no year: say it that way, never invent a year.
  const yearless = /^(?:--)?(\d{2}-\d{2})$/.exec(value)?.[1];
  // Anything else that Date would guess a year for is shown as written.
  if (!yearless && !/^\d{4}-\d{2}-\d{2}/.test(value)) return value;
  const dayOnly = Boolean(yearless) || /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = new Date(dayOnly ? `${yearless ? `2000-${yearless}` : value}T12:00:00Z` : value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(locale, { day: 'numeric', month: 'short', ...(yearless ? {} : { year: 'numeric' }), ...(dayOnly ? { timeZone: 'UTC' } : {}) });
}

/** Where a saved item came from, in words (never the engine's `manual` or `system`). */
export const SOURCE_WORDS: Readonly<Record<SourceType, string>> = {
  conversation: 'You told APM', gmail: 'Gmail', outlook: 'Outlook Mail', calendar: 'Your calendar', manual: 'You added it', system: 'APM',
};

/** How APM came to know something. The privacy screen shows it, so it is said, not dropped. */
export const KNOWN_WORDS: Readonly<Record<ProvenanceKind, string>> = {
  stated: 'You said it', observed: 'APM saw it', inferred: 'APM worked it out', imported: 'Brought in',
};

export const PROMISE_STATUS_WORDS: Readonly<Record<CommitmentStatus, string>> = {
  captured: 'Just added', understood: 'Noted', prioritized: 'In your priorities', scheduled: 'Scheduled',
  executed: 'Done, not yet checked', verified: 'Done and checked', closed: 'Done', dismissed: 'Dismissed',
  corrected: 'Corrected', deferred: 'Put off for later',
};

/**
 * The word for a value the server sent. The server can be newer than the installed app, so a
 * value this build does not know is written as its own words: never blank, never "undefined".
 */
export function wordFor<K extends string>(map: Readonly<Record<K, string>>, value: K): string {
  if (Object.prototype.hasOwnProperty.call(map, value)) return map[value];
  const words = String(value ?? '').replaceAll('_', ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Not known';
}

/** What one Autopilot run came to. `claimed` is a run APM has started and not finished. */
export const RUN_WORDS: Readonly<Record<AutopilotDoneItem['status'], string>> = {
  claimed: 'Started', verified: 'Done', failed: 'Did not work', reverted: 'Undone', needs_you: 'Needs you',
};

export const RULE_WORDS: Readonly<Record<AutopilotRule['status'] | 'expired', string>> = {
  active: 'On', paused: 'Paused', revoked: 'Removed', expired: 'Expired',
};

/** The things Life areas carries, by kind and by where each one stands. */
export const LIFE_KIND_WORDS: Readonly<Record<LifeAdminKind, string>> = {
  appointment: 'Appointment', trip: 'Travel', bill: 'Bill', subscription: 'Subscription', meal_plan: 'Meal plan', shopping: 'Shopping',
  health_routine: 'Health routine', recurring_obligation: 'Recurring obligation', family_obligation: 'Family obligation',
};

export const LIFE_STATUS_WORDS: Readonly<Record<LifeAdminStatus, string>> = {
  open: 'To do', planned: 'Planned', scheduled: 'Scheduled', completed: 'Done', paused: 'Paused', cancelled: 'Cancelled',
};

/** "Every year", "Every 2 weeks": never "Every 1 yearly". */
export function repeatWords({ frequency, interval = 1 }: LifeAdminItem['recurrence']): string {
  if (!frequency) return 'No';
  const units: Readonly<Record<string, string>> = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' };
  if (!Object.prototype.hasOwnProperty.call(units, frequency)) return wordFor(units, frequency);
  const unit = units[frequency];
  return interval === 1 ? `Every ${unit}` : `Every ${interval} ${unit}s`;
}

/** The permission she gave for one kind of action. 0 is none at all, never a number. */
export function permissionWords(level: AutonomyLevel, labels: Readonly<Record<AutonomyLevel, string>>): string {
  return level === 0 ? 'Not given' : labels[level] ?? 'Not known';
}

/** The plan line in Settings and the account menu while there is no plan answer: never a guess. */
export function planWaitingWords(unread: boolean): string {
  return unread ? 'Your plan could not be read' : 'Loading your plan…';
}

/** Engine ids (`live_voice_coaching`) as words. */
export function idWords(values: readonly string[] | undefined): string {
  return (values ?? []).map((value) => value.replaceAll('_', ' ')).join(', ');
}

/** Who a promise belongs to: the member is "You", never "user". */
export function ownerWords(owner: string): string {
  return owner === 'user' ? 'You' : owner;
}

/**
 * The line a plan card shows when nothing runs, in place of what the plan would do on its own.
 * Undefined while the plan runs; empty for a failed payment (the billing card already says it).
 */
export function idlePlanLine(entitlement: NonNullable<Parameters<typeof neverHadPlan>[0]> & { hasPlan?: boolean; capabilities: readonly string[] }): string | undefined {
  if (entitlement.capabilities.length) return undefined;
  // hasPlan is what the server says; the row's own shape covers a server that still says true.
  if (entitlement.hasPlan === false || neverHadPlan(entitlement)) return 'Choose a plan below to turn your daily plan on. Everything you set up is saved.';
  if (entitlement.status === 'past_due') return '';
  if (entitlement.status === 'active' || entitlement.status === 'trialing') return 'Choose a plan below to turn your daily plan on. Everything you set up is saved.';
  return 'Your plan has ended. Choose a plan below to turn your daily plan back on. Everything you set up is saved.';
}

/** The weekly review's two headline lines. A member's first week counts only the days she has had. */
export function debriefLines(score: { counted: number; of: number; percent: number }, daysWithForegroundDone: number): { title: string; foreground: string } {
  if (!score.of) return { title: 'Your first week is just starting', foreground: 'Its daily step shows here once you close a day.' };
  const days = score.of === 1 ? 'day' : 'days';
  return {
    title: `${score.counted} of ${score.of} ${days} counted (${score.percent}%)`,
    foreground: `You did its daily step on ${daysWithForegroundDone} of ${score.of} ${days}.`,
  };
}

/** The main goal's line in the video recap. A week with no judged day has nothing to count yet. */
export function recapGoalLine(label: string | undefined, score: { of: number }, daysWithForegroundDone: number): string | undefined {
  if (!label || !score.of) return undefined;
  return `Main goal: ${label}, completed on ${daysWithForegroundDone} of ${score.of} ${score.of === 1 ? 'day' : 'days'}.`;
}

/** What an agenda item is, in words (never the engine's `kind`). */
export const ITEM_KIND_WORDS: Readonly<Record<'plan_action' | 'plan_floor' | 'next_action' | 'track_floor' | 'carry_forward', string>> = {
  plan_action: 'Toward your goal',
  plan_floor: 'Daily minimum',
  next_action: 'Next step',
  track_floor: 'Daily minimum',
  carry_forward: 'From yesterday',
};

export const MODE_WORDS: Readonly<Record<string, string>> = {
  standard: 'Standard', high_pressure: 'High-Pressure', executive_review: 'Executive Review', sprint: 'Sprint', recovery: 'Recovery', deep_work: 'Deep Work',
};

export const VERDICT_WORDS: Readonly<Record<string, string>> = { full_day: 'Full day', mvd: 'Light day (it counts)', miss: 'Missed' };

/** Day-90 and gate recommendations: Promote / Maintain / Park, said as what happens. */
export const GATE_WORDS: Readonly<Record<string, string>> = {
  promote: 'make it your main goal',
  maintain: 'keep it going as it is',
  park: 'park it for now',
};

const RADAR_TYPE_WORDS: Readonly<Record<string, string>> = {
  urgent: 'Urgent', slipping: 'Slipping', waiting: 'Waiting on you', unanswered: 'Needs a reply', promised: 'You promised this',
  upcoming: 'Coming up', conflict: 'Clash', opportunity: 'Opportunity', recurring: 'Repeats',
};
const SEVERITY_WORDS: Readonly<Record<string, string>> = { low: '', medium: '', high: 'important', critical: 'very important' };

/** "Slipping · important", never "slipping · high". */
export function radarTag(type: string, severity: string): string {
  const what = RADAR_TYPE_WORDS[type] ?? 'Heads up';
  const how = wordFor(SEVERITY_WORDS, severity);
  return how ? `${what} · ${how}` : what;
}

export const GOAL_HEALTH_WORDS: Readonly<Record<string, string>> = { on_track: 'On track', at_risk: 'Needs attention', stalled: 'Stuck', unknown: 'Just started' };
export const GOAL_STATUS_WORDS: Readonly<Record<string, string>> = { active: 'Active', paused: 'Paused', completed: 'Done', abandoned: 'Stopped' };

const DOMAIN_WORDS: Readonly<Record<string, string>> = { calendar: 'Calendar', email: 'Email', appointment: 'Appointment', subscription: 'Subscription' };
/** "Email · send reply", never "email · send_reply". */
export function actionTag(domain: string, actionType: string): string {
  const what = DOMAIN_WORDS[domain] ?? (domain ? domain[0]!.toUpperCase() + domain.slice(1) : 'Action');
  const how = actionType.replace(/_/g, ' ');
  return how ? `${what} · ${how}` : what;
}

export const DIARY_KIND_WORDS: Readonly<Record<string, string>> = { diary: 'Note', breakthrough: 'Breakthrough', slip: 'Slip' };

/** "7 Oct" from "2026-10-07" in the phone's own style; the ISO string never reaches a person. */
export function shortDate(iso: string | undefined | null): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '';
  const date = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/** Goal target dates are picked, never typed (docs/36 G2): APM offers horizons, the date is computed. */
export const TARGET_HORIZONS: ReadonlyArray<{ id: 'none' | '30' | '90' | '180' | '365'; label: string; days?: number }> = [
  { id: 'none', label: 'No date' },
  { id: '30', label: 'In a month', days: 30 },
  { id: '90', label: 'In 3 months', days: 90 },
  { id: '180', label: 'In 6 months', days: 180 },
  { id: '365', label: 'In a year', days: 365 },
];
export function targetDateFor(horizon: string, from: Date = new Date()): string | undefined {
  const days = TARGET_HORIZONS.find((h) => h.id === horizon)?.days;
  if (!days) return undefined;
  const date = new Date(Date.UTC(from.getFullYear(), from.getMonth(), from.getDate() + days));
  return date.toISOString().slice(0, 10);
}

/** The intake's top line: how long is left, never "1 of 54" (docs/36 I1). The same per-question time as the welcome promise. */
export function minutesLeftLabel(unanswered: number): string {
  if (unanswered <= 0) return 'Almost done';
  return `About ${setupMinutes(unanswered)} min left`;
}

/** "Synced 2:49 PM" today, "Synced 12 Nov, 2:49 PM" before; never a raw timestamp. */
export function syncedWords(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return 'Not synced yet';
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return 'Not synced yet';
  const time = at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return at.toDateString() === now.toDateString() ? `Synced ${time}` : `Synced ${at.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${time}`;
}

/** "1 answer", "3 answers": never "1 answers". */
export const answersWord = (n: number): string => `${n} ${n === 1 ? 'answer' : 'answers'}`;

/**
 * The "Finish later" note, from the ONE setup count (setupCount.done): never "All 2 answers"
 * when one was given, and no "All" at all (it reads like a total she did not reach).
 */
export function savedAnswersLine(done: number, inAccount: boolean): string {
  const where = inAccount ? 'on this phone and in your account' : 'on this phone';
  const what = done === 0 ? 'Nothing is lost' : done === 1 ? 'Your 1 answer is saved' : `Your ${done} answers are saved`;
  return `${what} ${done === 0 ? '' : where}`.trim() + '. Open APM any time and you\'ll be right back on this question.';
}

/** The one line under the setup bar when her last answer added or removed questions (setupCount + BRANCH_QUESTIONS). */
export function countChangeLine(before: number, after: number, reason: string | undefined): string | undefined {
  if (after === before) return undefined;
  const n = Math.abs(after - before);
  const change = `${after > before ? 'added' : 'removed'} ${n} question${n === 1 ? '' : 's'}`;
  return `Your last answer ${change}${reason ? ` (${reason})` : ''}. Now ${after} in all.`;
}
