import type {
  ActionRecord,
  AutopilotExecution,
  Commitment,
  DayRecord,
  DiaryEntry,
  Evidence,
  Goal,
  Milestone,
  Person,
  PersonalOS,
  PlanActionCompletion,
  StoredGoalPlan,
  WeeklyReview,
} from '@apm/domain';
import { agendaItemProblem, agendaItems, type AgendaItem, type DailyAgenda, type PlanEntry } from './daily-loop.js';
import { planDayIndex } from './goal-plan.js';
import { addDays, daysBetween } from './goal-templates.js';
import { stabilizationDay } from './methodology.js';
import type { TrackFlag } from './track-rules.js';
import {
  buildPromisesCheck,
  buildQuarterCheck,
  buildWeeklyTeamNote,
  type DebriefMilestoneProgressRecord,
  type DebriefPromisesCheck,
  type DebriefQuarterCheck,
  type DebriefTeamNote,
  type DebriefYearPlanInput,
  type TeamDeliveryFeedbackRecord,
} from './weekly-debrief.js';

// ---------------------------------------------------------------------------
// REPRINT (BHPC Part VI §4, Invalid Agenda clause)
// ---------------------------------------------------------------------------

export interface ReprintResult {
  agenda: DailyAgenda;
  replaced: Array<{ from: string; to?: string }>;
  stillInvalid: string[];
}

/**
 * Reprints an invalid or user-flagged agenda WITHOUT changing its scope: each bad plan item
 * is swapped for the MVD of the same action, then for another action of the same gate whose
 * title is executable; a generic non-plan item is dropped. A reprint is not a renegotiation:
 *  - the foreground keeps its action (No Mid-Day Negotiation): it may only be rescoped to
 *    its own MVD, never swapped for another action;
 *  - a protected floor (plan or Track floor) is never dropped: it may only become its own MVD.
 * The database enforces both again (apm_service_day_reprint, 0046).
 */
export function reprintAgenda(agenda: DailyAgenda, plans: PlanEntry[], flaggedIds: string[] = []): ReprintResult {
  const flagged = new Set(flaggedIds);
  const replaced: ReprintResult['replaced'] = [];
  const used = new Set(agendaItems(agenda).map((item) => item.actionKey).filter(Boolean));
  const ownMvd = (item: AgendaItem): AgendaItem | undefined => {
    const entry = plans.find((candidate) => candidate.record.id === item.planId);
    const action = entry && item.actionKey ? entry.plan.actions[item.actionKey] : undefined;
    if (!action || item.scope === 'mvd') return undefined;
    const mvd = { ...item, title: action.mvd.title, output: action.mvd.output, durationMinutes: action.mvd.durationMinutes, scope: 'mvd' as const };
    return agendaItemProblem(mvd) ? undefined : mvd;
  };
  const repair = (item: AgendaItem, protectedItem: boolean): AgendaItem | undefined => {
    if (!flagged.has(item.id) && !agendaItemProblem(item)) return item;
    if (protectedItem) {
      // Foreground or floor: its own MVD, or unchanged. Never dropped, never swapped.
      const mvd = ownMvd(item);
      if (mvd) { replaced.push({ from: item.title, to: mvd.title }); return mvd; }
      replaced.push({ from: item.title });
      return item;
    }
    const entry = plans.find((candidate) => candidate.record.id === item.planId);
    if (!flagged.has(item.id)) {
      const mvd = ownMvd(item);
      if (mvd) { replaced.push({ from: item.title, to: mvd.title }); return mvd; }
    }
    if (entry && item.kind === 'plan_action') {
      const gate = entry.plan.gates.find((candidate) => {
        const day = planDayIndex(entry.plan, agenda.date);
        return day >= candidate.startDay && day <= candidate.endDay;
      }) ?? entry.plan.gates[0];
      for (const slot of gate.weeklyCadence) {
        const alternative = entry.plan.actions[slot.actionKey];
        if (!alternative || used.has(alternative.key) || alternative.key === item.actionKey) continue;
        const source = item.scope === 'mvd' ? alternative.mvd : alternative;
        const next: AgendaItem = { ...item, id: `plan:${entry.record.id}:${alternative.key}`, actionKey: alternative.key, title: source.title, output: source.output, durationMinutes: source.durationMinutes, pillar: alternative.pillar, reasonCodes: [...item.reasonCodes, 'reprinted'] };
        if (!agendaItemProblem(next)) { used.add(alternative.key); replaced.push({ from: item.title, to: next.title }); return next; }
      }
    }
    replaced.push({ from: item.title });
    return item.kind === 'plan_action' ? item : undefined;
  };
  const priority = agenda.firstHour.priority ? repair(agenda.firstHour.priority, true) : undefined;
  const dailyStack = agenda.dailyStack.map((item) => repair(item, item.kind === 'plan_floor' || item.kind === 'track_floor')).filter((item): item is AgendaItem => Boolean(item));
  const next: DailyAgenda = { ...agenda, firstHour: { ...agenda.firstHour, ...(priority ? { priority } : {}) }, dailyStack, reasons: [...new Set([...agenda.reasons, 'reprinted'])] };
  const stillInvalid = agendaItems(next).map(agendaItemProblem).filter((problem): problem is string => Boolean(problem));
  next.problems = stillInvalid;
  return { agenda: next, replaced, stillInvalid };
}

// ---------------------------------------------------------------------------
// Drift Check / Return-Reset
// ---------------------------------------------------------------------------

export const WELCOME_BACK = "Welcome back. Want me to print today's agenda and restart the day?";

/**
 * Two or more days with no check-in, close or completion since the plan started = drift.
 * The app does not analyse the absence; it only offers the restart.
 */
export function detectDrift(input: {
  date: string;
  dayRecords: Pick<DayRecord, 'day' | 'checkedInAt' | 'closedAt' | 'returnedAt'>[];
  completions: Pick<PlanActionCompletion, 'day'>[];
  firstActiveDay?: string;
}): { drifting: boolean; daysAway: number; acknowledged: boolean; message?: string } {
  const today = input.dayRecords.find((record) => record.day === input.date);
  const acknowledged = Boolean(today?.returnedAt || today?.checkedInAt);
  if (!input.firstActiveDay) return { drifting: false, daysAway: 0, acknowledged };
  const activity = [
    ...input.dayRecords.filter((record) => record.day < input.date && (record.checkedInAt || record.closedAt)).map((record) => record.day),
    ...input.completions.filter((completion) => completion.day < input.date).map((completion) => completion.day),
  ].sort();
  const last = activity.at(-1) ?? addDays(input.firstActiveDay, -1);
  const daysAway = Math.max(0, daysBetween(last, input.date) - 1);
  const drifting = daysAway >= 2;
  return { drifting, daysAway, acknowledged, ...(drifting && !acknowledged ? { message: WELCOME_BACK } : {}) };
}

// ---------------------------------------------------------------------------
// First 7 Days (BHPC Part XIII)
// ---------------------------------------------------------------------------

export const FIRST_SEVEN_DAYS = [
  { day: 1, objective: 'Installation Day', success: 'The OS exists', loop: 'Do only the first item on your agenda. Then stop. This is relief, not productivity.' },
  { day: 2, objective: 'First Full Day', success: 'You completed a day', loop: 'Run the whole agenda once and close the day.' },
  { day: 3, objective: 'Continuity Test', success: 'You showed up again', loop: 'Showing up is the only metric.' },
  { day: 4, objective: 'Failure Practice', success: 'You trust the system does not punish you', loop: 'If today goes badly, close it honestly. Tomorrow is a Recovery Day, not a punishment.' },
  { day: 5, objective: 'Stability Day', success: 'Lower mental load', loop: 'Let the agenda decide. Notice how little you had to think.' },
  { day: 6, objective: 'Light Reflection', success: 'Awareness without intervention', loop: 'Notice what worked. Change nothing yet.' },
  { day: 7, objective: 'First Review', success: 'You feel safer inside the structure', loop: 'Run your first weekly debrief.' },
] as const;

export const WEEK_ONE_RULES = [
  'Let the plan settle for a week before you fine-tune it.',
  'One main goal at a time. New projects wait for your first review.',
];

export function firstWeekProgramme(installedOn: string | undefined, today: string) {
  if (!installedOn) return undefined;
  const elapsed = daysBetween(installedOn.slice(0, 10), today);
  if (elapsed < 0 || elapsed > 6) return undefined;
  const day = stabilizationDay(installedOn, new Date(`${today}T12:00:00.000Z`));
  const step = FIRST_SEVEN_DAYS[day - 1]!;
  return { ...step, rules: WEEK_ONE_RULES, locked: true };
}

// ---------------------------------------------------------------------------
// Coaching safety check-in (Prompt #1A: 7 days without coaching → gentle reminder)
// ---------------------------------------------------------------------------

export function coachingCheckIn(input: { lastCoachingAt?: string; installedAt?: string; today: string; afterDays?: number }) {
  const afterDays = input.afterDays ?? 7;
  const since = (input.lastCoachingAt ?? input.installedAt)?.slice(0, 10);
  if (!since) return { due: false, afterDays, daysSince: 0 };
  const daysSince = daysBetween(since, input.today);
  return {
    due: daysSince >= afterDays,
    afterDays,
    daysSince,
    // Never blocks execution.
    ...(daysSince >= afterDays ? { message: `It has been ${daysSince} days since your last coaching session. A short check-in is here whenever you want it — it never blocks your day.` } : {}),
  };
}

// ---------------------------------------------------------------------------
// Weekly debrief / Executive Review (Prompt #7)
// ---------------------------------------------------------------------------

const WEEKDAY: Record<string, number> = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };
const WEEKDAY_NAME = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function weekStartFor(today: string): string {
  // The debrief covers the seven days ending today.
  return addDays(today, -6);
}

export function weeklyReviewDue(input: { today: string; reviewDay?: string; reviews: Pick<WeeklyReview, 'weekStart'>[] }) {
  const reviewDay = WEEKDAY[(input.reviewDay ?? 'Sunday').toLowerCase()] ?? 0;
  const weekday = new Date(`${input.today}T00:00:00.000Z`).getUTCDay();
  const weekStart = weekStartFor(input.today);
  const done = input.reviews.some((review) => review.weekStart >= weekStart);
  return { due: weekday === reviewDay && !done, weekStart, reviewDay: WEEKDAY_NAME[reviewDay]! };
}

export interface WeeklyDebrief {
  weekStart: string;
  weekEnd: string;
  executionScore: { counted: number; fullDays: number; mvdDays: number; misses: number; unclosed: number; of: number; percent: number };
  foregroundFocus: { label?: string; daysWithForegroundDone: number; of: number };
  friction: string[];
  trackSignals: Array<Pick<TrackFlag, 'code' | 'message'>>;
  diary: Array<Pick<DiaryEntry, 'kind' | 'body' | 'localDay'>>;
  diaryQuestion: string;
  executiveReview: { open: string; close: string };
  adjustmentPrompt: string;
  /** The one adjustment APM proposes from this week's misses; the user accepts or edits it, never designs it. */
  suggestedAdjustment: { text: string; reason: string };
  /** Part 2B: promises check ("What did you promise, and to whom?"). */
  promisesCheck: DebriefPromisesCheck;
  /** Part 2B: quarter check against the latest persisted year plan started by weekEnd. */
  quarterCheck: DebriefQuarterCheck;
  /** Part 2D: weekly team note ("What your team did for you") with private member estimates. */
  teamNote: DebriefTeamNote;
  /** Existing saved review version for this weekStart (0 if not yet saved), used to stop stale overwrites. */
  reviewVersion: number;
  /** Existing saved adjustment for this weekStart, if any. */
  savedAdjustment?: string;
}

/**
 * One adjustment for next week, chosen from the week's misses in a fixed order: days left
 * unclosed, then days that did not count, then a main goal that barely moved, then replans.
 * Only the seven days of this debrief are read.
 */
export function suggestWeeklyAdjustment(input: {
  pastDays: string[];
  verdictOf: (day: string) => string | undefined;
  foregroundLabel?: string;
  foregroundDays: number;
  replans: number;
}): { text: string; reason: string } {
  const name = (day: string) => WEEKDAY_NAME[new Date(`${day}T00:00:00Z`).getUTCDay()]!;
  const list = (names: string[]) => names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  if (!input.pastDays.length) return { text: 'Do today’s first step. That is the whole job for now.', reason: 'Your first week is just starting.' };
  const unclosed = input.pastDays.filter((day) => !input.verdictOf(day));
  const missed = input.pastDays.filter((day) => input.verdictOf(day) === 'miss');
  if (unclosed.length >= 3) {
    return { text: 'Close every day before bed, even a light one: two minutes, one tap on Today.', reason: `${unclosed.length} days were never closed (${list(unclosed.map(name))}), so they could not count.` };
  }
  if (missed.length + unclosed.length >= 1) {
    const days = [...new Set([...missed, ...unclosed].sort().map(name))];
    return { text: `Plan ${list(days)} as a light day in advance: pick its one minimum step the night before.`, reason: `${list(days)} did not count this week. A light day still counts.` };
  }
  if (input.foregroundLabel && input.foregroundDays < Math.ceil((input.pastDays.length * 4) / 7)) {
    return { text: `Do the daily step for "${input.foregroundLabel}" first, before anything else on the agenda.`, reason: `Your main goal moved on ${input.foregroundDays} of ${input.pastDays.length} ${input.pastDays.length === 1 ? 'day' : 'days'}.` };
  }
  if (input.replans >= 2) {
    return { text: 'Leave a 30-minute open block every afternoon for what comes up.', reason: `You replanned mid-day ${input.replans} times.` };
  }
  return { text: 'Keep next week exactly as it is. Change nothing.', reason: 'Every day counted. The system is working; leave it alone.' };
}

/** Execution Score, Foreground Focus review, Friction Analysis, Promises & Quarter check, One Adjustment, and Team Note. */
export function weeklyDebrief(input: {
  today: string;
  timezone?: string;
  dayRecords: Pick<DayRecord, 'day' | 'verdict' | 'replans' | 'agenda'>[];
  completions: Pick<PlanActionCompletion, 'day' | 'planId' | 'role'>[];
  foreground?: { planId: string; label: string };
  diary: Pick<DiaryEntry, 'kind' | 'body' | 'localDay'>[];
  trackFlags?: TrackFlag[];
  commitments?: ReadonlyArray<Commitment>;
  people?: ReadonlyArray<Pick<Person, 'id' | 'name'>>;
  goals?: ReadonlyArray<Pick<Goal, 'id' | 'title' | 'status' | 'pillar'>>;
  milestones?: ReadonlyArray<Pick<Milestone, 'id' | 'goalId' | 'title' | 'status'>>;
  evidence?: ReadonlyArray<Pick<Evidence, 'id' | 'kind' | 'summary' | 'sourceType' | 'sourceRef' | 'relatedGoalId' | 'relatedActionId' | 'createdAt'>>;
  goalPlans?: ReadonlyArray<Pick<StoredGoalPlan, 'id' | 'goalId'> & { startDate?: string }>;
  personalOS?: Pick<PersonalOS, 'hardBoundaries' | 'nonNegotiables' | 'trackSettings'>;
  yearPlan?: DebriefYearPlanInput | null;
  yearPlans?: ReadonlyArray<DebriefYearPlanInput>;
  confirmedMilestoneProgress?: ReadonlyArray<DebriefMilestoneProgressRecord>;
  actions?: ReadonlyArray<ActionRecord>;
  autopilotExecutions?: ReadonlyArray<Pick<AutopilotExecution, 'actionId' | 'status' | 'externalRef' | 'idempotencyKey'>>;
  teamFeedback?: ReadonlyArray<TeamDeliveryFeedbackRecord>;
  revertedActionIds?: ReadonlyArray<string>;
  existingReview?: Pick<WeeklyReview, 'weekStart' | 'adjustment' | 'version'>;
}): WeeklyDebrief {
  const weekStart = weekStartFor(input.today);
  const record = (day: string) => input.dayRecords.find((candidate) => candidate.day === day);
  // Days before her first plan or saved day are not hers to miss, and her first day is not
  // judged while it is still open. With neither on record, all seven days are read.
  const firstDay = [...(input.goalPlans ?? []).map((plan) => plan.startDate), ...input.dayRecords.map((entry) => entry.day)]
    .filter((day): day is string => Boolean(day)).sort()[0];
  const days = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index))
    .filter((day) => !firstDay || record(day)?.verdict || (day >= firstDay && !(day === firstDay && day === input.today)));
  const of = days.length;
  const fullDays = days.filter((day) => record(day)?.verdict === 'full_day').length;
  const mvdDays = days.filter((day) => record(day)?.verdict === 'mvd').length;
  const misses = days.filter((day) => record(day)?.verdict === 'miss').length;
  const unclosed = days.filter((day) => !record(day)?.verdict).length;
  const counted = fullDays + mvdDays;
  const foregroundDays = input.foreground
    ? new Set(input.completions.filter((completion) => completion.planId === input.foreground!.planId && completion.role === 'foreground' && days.includes(completion.day)).map((completion) => completion.day)).size
    : 0;

  const friction: string[] = [];
  const missedWeekdays = days.filter((day) => record(day)?.verdict === 'miss' || !record(day)?.verdict).map((day) => WEEKDAY_NAME[new Date(`${day}T00:00:00Z`).getUTCDay()]!);
  if (missedWeekdays.length) friction.push(`Days that did not count: ${[...new Set(missedWeekdays)].join(', ')}.`);
  const replans = days.reduce((sum, day) => sum + (record(day)?.replans?.length ?? 0), 0);
  if (replans) friction.push(`${replans} declared mid-day replan${replans === 1 ? '' : 's'}.`);
  if (input.foreground && foregroundDays < Math.ceil((of * 4) / 7)) friction.push(`The foreground moved on ${foregroundDays} of ${of} ${of === 1 ? 'day' : 'days'}.`);
  if (!friction.length) friction.push('No friction pattern this week. Keep it boring.');
  const suggestedAdjustment = suggestWeeklyAdjustment({
    pastDays: days,
    verdictOf: (day) => record(day)?.verdict ?? undefined,
    ...(input.foreground ? { foregroundLabel: input.foreground.label } : {}),
    foregroundDays,
    replans,
  });

  const promisesCheck = buildPromisesCheck({
    weekStart,
    weekEnd: input.today,
    ...(input.timezone ? { timezone: input.timezone } : {}),
    ...(input.commitments ? { commitments: input.commitments } : {}),
    ...(input.people ? { people: input.people } : {}),
    ...(input.goals ? { goals: input.goals } : {}),
    ...(input.personalOS ? { personalOS: input.personalOS } : {}),
  });

  const quarterCheck = buildQuarterCheck({
    weekStart,
    weekEnd: input.today,
    ...(input.timezone ? { timezone: input.timezone } : {}),
    ...(input.yearPlans ? { yearPlans: input.yearPlans } : { yearPlan: input.yearPlan ?? null }),
    ...(input.goals ? { goals: input.goals } : {}),
    ...(input.milestones ? { milestones: input.milestones } : {}),
    ...(input.evidence ? { evidence: input.evidence } : {}),
    planCompletions: input.completions,
    ...(input.goalPlans ? { goalPlans: input.goalPlans } : {}),
    ...(input.confirmedMilestoneProgress ? { confirmedProgress: input.confirmedMilestoneProgress } : {}),
  });

  const teamNote = buildWeeklyTeamNote({
    weekStart,
    weekEnd: input.today,
    ...(input.timezone ? { timezone: input.timezone } : {}),
    ...(input.actions ? { actions: input.actions } : {}),
    ...(input.autopilotExecutions ? { autopilotExecutions: input.autopilotExecutions } : {}),
    ...(input.teamFeedback ? { teamFeedback: input.teamFeedback } : {}),
    ...(input.revertedActionIds ? { revertedActionIds: input.revertedActionIds } : {}),
  });

  return {
    weekStart,
    weekEnd: input.today,
    executionScore: { counted, fullDays, mvdDays, misses, unclosed, of, percent: of ? Math.round((counted / of) * 100) : 0 },
    foregroundFocus: { ...(input.foreground ? { label: input.foreground.label } : {}), daysWithForegroundDone: foregroundDays, of },
    friction,
    trackSignals: (input.trackFlags ?? []).filter((flag) => flag.code !== 'operator.plan_stands').map(({ code, message }) => ({ code, message })),
    diary: input.diary.filter((entry) => entry.localDay >= weekStart && entry.localDay <= input.today),
    diaryQuestion: 'Did you log any major breakthroughs in your Diary to review now?',
    executiveReview: { open: "Here's what you already know that still makes you better:", close: 'None of this is new — you’re just being reminded.' },
    adjustmentPrompt: 'APM suggests one adjustment from this week. Keep it or edit it; it goes to the Drafting Room and nothing changes until you apply it.',
    suggestedAdjustment,
    promisesCheck,
    quarterCheck,
    teamNote,
    reviewVersion: input.existingReview && input.existingReview.weekStart === weekStart ? (input.existingReview.version ?? 1) : 0,
    ...(input.existingReview && input.existingReview.weekStart === weekStart && input.existingReview.adjustment
      ? { savedAdjustment: input.existingReview.adjustment }
      : {}),
  };
}
