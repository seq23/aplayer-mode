/**
 * Plan your year: an executive-coach session any member can start any time (her ask 11 Dec 2026:
 * "its more about plan your year. from an exec coach"; "any time a client wants").
 *
 * Evergreen on purpose: it looks back over "the last 12 months" and forward over "the next 12
 * months" from the day it is run, never a calendar year, so it reads right in any month.
 *
 * BHPC (docs/reference/BHPC-v2.1 Part VII §4) refuses fragile 1-year plans, so the year here is a
 * DIRECTION: at most 3 goals, one milestone a quarter, a weekly rhythm and a tiny daily habit.
 * Only quarter 1 is executed in detail, by each goal's existing 30/60/90 plan (goal-plan.ts);
 * quarters 2 to 4 are one line each, revisited at the day-90 Promote / Maintain / Park call.
 *
 * Deterministic: no model reads or scores the member's words. The 5 likeliest obstacles come from
 * what the member TAPPED, never from keywords in what they typed.
 */
import type { AreaKey } from '@apm/domain';
import { addDays } from './goal-templates.js';
import { isExecutableActionTitle } from './methodology.js';
import type { PracticeFloorInput, Weekday } from './goal-plan-types.js';

export const YEAR_PLAN_MAX_GOALS = 3;
export const YEAR_HABIT_MAX_MINUTES = 10;
export const YEAR_PLAN_IF_THEN_COUNT = 5;
export const YEAR_PLAN_DAYS = 365;
/** The practice key a goal's tiny daily habit is stored under in its plan (kept across rebuilds). */
export const YEAR_HABIT_ACTION_KEY = 'practice:year_habit';

export type LookBackKey = 'proud' | 'missed' | 'drain' | 'future';

/** The honest look back, asked one question at a time. */
export const LOOK_BACK_QUESTIONS: ReadonlyArray<{ key: LookBackKey; text: string; placeholder: string }> = [
  { key: 'proud', text: 'Looking at the last 12 months, what are you proudest of?', placeholder: 'One or two lines is enough' },
  { key: 'missed', text: 'What did you tell yourself you would do in the last 12 months that did not happen?', placeholder: 'Be honest; nobody grades this' },
  { key: 'drain', text: 'What took the most time or energy for the least return?', placeholder: 'A client, a habit, a meeting, a project' },
  { key: 'future', text: 'Twelve months from today, what do you want to be true?', placeholder: 'Say it as if it already happened' },
];

export const BLOCKERS_QUESTION = 'What got in the way most often in the last 12 months? Tap all that fit.';

export type ObstacleKey =
  | 'missed_days' | 'urgent_work' | 'low_energy' | 'overcommitted' | 'lost_motivation'
  | 'unclear_next_step' | 'distraction' | 'perfectionism' | 'travel' | 'family_needs';

export interface Obstacle { key: ObstacleKey; label: string; when: string; then: string }

/** The obstacle library, in the default order used to fill the five when the member taps fewer. */
export const OBSTACLES: ReadonlyArray<Obstacle> = [
  { key: 'missed_days', label: 'One missed day turned into many', when: 'I miss a day', then: 'I never miss twice: the next day I do at least the tiny habit' },
  { key: 'urgent_work', label: 'Urgent work crowded out the important work', when: 'something urgent lands during a goal block', then: 'I move the block to the next open slot that week instead of deleting it' },
  { key: 'low_energy', label: 'Low energy or poor sleep', when: 'I wake up drained', then: 'I do the tiny habit only and protect tonight\'s bedtime' },
  { key: 'overcommitted', label: 'I said yes to too much', when: 'a new request would take time from a goal block', then: 'I say "let me check my plan" and answer the next day' },
  { key: 'lost_motivation', label: 'Motivation faded after a strong start', when: 'I do not feel like starting', then: 'I start a 2-minute version and decide after that' },
  { key: 'unclear_next_step', label: 'Not knowing the next step', when: 'I do not know what to do next', then: 'I write the next physical action in one line before I stop for the day' },
  { key: 'distraction', label: 'Phone and distractions', when: 'I reach for my phone in a goal block', then: 'the phone goes in another room until the block ends' },
  { key: 'perfectionism', label: 'Waiting until it was perfect', when: 'I catch myself polishing instead of finishing', then: 'I send the rough version to one person that day' },
  { key: 'travel', label: 'Travel or schedule changes', when: 'travel breaks my routine', then: 'I do the tiny habit wherever I am and pick the blocks back up the day I am home' },
  { key: 'family_needs', label: 'Family or caregiving needs', when: 'family needs me during a goal block', then: 'family comes first, and the tiny habit still counts as a win that day' },
];

const OBSTACLE_KEYS = new Set<string>(OBSTACLES.map((o) => o.key));
export function isObstacleKey(value: unknown): value is ObstacleKey {
  return typeof value === 'string' && OBSTACLE_KEYS.has(value);
}
export function obstacleByKey(key: ObstacleKey): Obstacle {
  return OBSTACLES.find((o) => o.key === key)!;
}

/**
 * The 5 likeliest obstacles: what the member tapped first (most recent history is the best
 * predictor), then the library's default order. Always exactly five, never a duplicate.
 */
export function likeliestObstacles(tapped: ReadonlyArray<string>): ObstacleKey[] {
  const picked = OBSTACLES.filter((o) => tapped.includes(o.key)).map((o) => o.key);
  const rest = OBSTACLES.map((o) => o.key).filter((key) => !picked.includes(key));
  return [...picked, ...rest].slice(0, YEAR_PLAN_IF_THEN_COUNT);
}

export interface YearHabitInput { title: string; minutes: number }
export interface YearGoalInput {
  title: string;
  area: AreaKey;
  why?: string;
  /** One line per quarter: what is true by the end of quarters 1, 2, 3 and 4. */
  milestones: [string, string, string, string];
  habit: YearHabitInput;
  /** Weekly focus blocks for this goal: which days, and how long each block is. */
  blockDays: Weekday[];
  blockMinutes: number;
}
export interface IfThenInput { obstacle: ObstacleKey; then: string }
export interface YearPlanInput {
  lookBack: Partial<Record<LookBackKey, string>>;
  blockers: ObstacleKey[];
  goals: YearGoalInput[];
  /** Hours a week the member really has for these goals (habits included). */
  hoursPerWeek: number;
  /** The weekly debrief day. */
  reviewDay: Weekday;
  ifThens: IfThenInput[];
}

export interface QuarterWindow { index: 1 | 2 | 3 | 4; label: string; startDate: string; endDate: string }

/** Four ~91-day quarters from the day the plan starts (not calendar quarters: evergreen). */
export function quarterWindows(startDate: string): QuarterWindow[] {
  const bounds = [[1, 90], [91, 180], [181, 270], [271, YEAR_PLAN_DAYS]] as const;
  return bounds.map(([from, to], i) => ({
    index: (i + 1) as 1 | 2 | 3 | 4,
    label: `Quarter ${i + 1}`,
    startDate: addDays(startDate, from - 1),
    endDate: addDays(startDate, to - 1),
  }));
}

/** Which quarter a date falls in (null before the start or after the plan's last day). */
export function quarterOf(startDate: string, date: string): QuarterWindow | null {
  return quarterWindows(startDate).find((q) => date >= q.startDate && date <= q.endDate) ?? null;
}

/** Weekly minutes the plan asks for: every focus block plus every daily habit, 7 days a week. */
export function weeklyMinutesNeeded(goals: ReadonlyArray<Pick<YearGoalInput, 'habit' | 'blockDays' | 'blockMinutes'>>): number {
  return goals.reduce((sum, g) => sum + g.blockDays.length * g.blockMinutes + g.habit.minutes * 7, 0);
}

const text = (value: unknown, max: number) => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max;

/** Every rule the plan must meet. Empty = valid. The server runs this on every save. */
export function validateYearPlan(input: YearPlanInput): string[] {
  const problems: string[] = [];
  if (!input.goals.length) problems.push('Pick at least one goal.');
  if (input.goals.length > YEAR_PLAN_MAX_GOALS) problems.push(`Three goals at most: pick the ${YEAR_PLAN_MAX_GOALS} that matter most.`);
  const titles = new Set<string>();
  input.goals.forEach((goal, i) => {
    const n = i + 1;
    if (!text(goal.title, 300) || goal.title.trim().length < 3) problems.push(`Goal ${n} needs a title.`);
    const key = goal.title.trim().toLowerCase();
    if (titles.has(key)) problems.push(`Goal ${n} repeats another goal.`);
    titles.add(key);
    goal.milestones.forEach((m, q) => { if (!text(m, 200)) problems.push(`Goal ${n} needs a quarter ${q + 1} milestone.`); });
    if (!text(goal.habit.title, 120) || !isExecutableActionTitle(goal.habit.title)) problems.push(`Goal ${n}'s daily habit needs to be one thing you physically do, like "Write 3 sentences".`);
    if (!Number.isInteger(goal.habit.minutes) || goal.habit.minutes < 1 || goal.habit.minutes > YEAR_HABIT_MAX_MINUTES) problems.push(`Goal ${n}'s daily habit must take 1 to ${YEAR_HABIT_MAX_MINUTES} minutes.`);
    if (new Set(goal.blockDays).size !== goal.blockDays.length || goal.blockDays.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) problems.push(`Goal ${n} has an invalid day.`);
    if (goal.blockDays.length && (!Number.isInteger(goal.blockMinutes) || goal.blockMinutes < 15 || goal.blockMinutes > 240)) problems.push(`Goal ${n}'s focus blocks must be 15 to 240 minutes.`);
  });
  if (!Number.isFinite(input.hoursPerWeek) || input.hoursPerWeek < 1 || input.hoursPerWeek > 80) problems.push('Hours a week must be between 1 and 80.');
  else {
    const needed = weeklyMinutesNeeded(input.goals);
    if (needed > input.hoursPerWeek * 60) {
      problems.push(`This rhythm needs ${formatHours(needed)} a week and you said you have ${input.hoursPerWeek} h. Drop a block or shorten one.`);
    }
  }
  if (input.ifThens.length !== YEAR_PLAN_IF_THEN_COUNT) problems.push(`Write ${YEAR_PLAN_IF_THEN_COUNT} if-then plans.`);
  const seen = new Set<string>();
  input.ifThens.forEach((it, i) => {
    if (!isObstacleKey(it.obstacle) || seen.has(it.obstacle)) problems.push(`If-then ${i + 1} needs a different obstacle.`);
    seen.add(it.obstacle);
    if (!text(it.then, 200)) problems.push(`If-then ${i + 1} needs a "then" line.`);
  });
  for (const [key, value] of Object.entries(input.lookBack)) if (value !== undefined && typeof value === 'string' && value.length > 1000) problems.push(`Your answer about "${key}" is too long.`);
  return problems;
}

export function formatHours(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
export function weekdayName(day: Weekday): string { return WEEKDAY_NAMES[day]; }

/** The tiny daily habit as a plan practice: one plan action + one daily floor (reaches Today). */
export function yearHabitPractice(goal: Pick<YearGoalInput, 'habit' | 'area'>): PracticeFloorInput {
  const minutes = Math.max(1, Math.min(YEAR_HABIT_MAX_MINUTES, Math.round(goal.habit.minutes)));
  const title = goal.habit.title.trim();
  return {
    key: 'year_habit',
    area: goal.area,
    title,
    output: 'Daily habit done',
    minutes,
    floor: { title, output: 'Daily habit done', durationMinutes: minutes },
  };
}

export interface OnePagePlan {
  title: string;
  startDate: string;
  endDate: string;
  lookBack: Array<{ question: string; answer: string }>;
  goals: Array<{
    title: string;
    area: AreaKey;
    why?: string;
    habit: string;
    weekly: string;
    quarters: Array<QuarterWindow & { milestone: string }>;
  }>;
  rhythm: { hoursPerWeek: number; needed: string; reviewDay: string };
  ifThens: Array<{ when: string; then: string }>;
  closing: string;
}

/** The one-page plan the session ends on. Built only from the member's own answers. */
export function buildOnePagePlan(input: YearPlanInput, startDate: string): OnePagePlan {
  const quarters = quarterWindows(startDate);
  return {
    title: 'Your next 12 months',
    startDate,
    endDate: addDays(startDate, YEAR_PLAN_DAYS - 1),
    lookBack: LOOK_BACK_QUESTIONS.flatMap((q) => {
      const answer = input.lookBack[q.key]?.trim();
      return answer ? [{ question: q.text, answer }] : [];
    }),
    goals: input.goals.map((goal) => ({
      title: goal.title.trim(),
      area: goal.area,
      ...(goal.why?.trim() ? { why: goal.why.trim() } : {}),
      habit: `${goal.habit.title.trim()} (${goal.habit.minutes} min a day)`,
      weekly: goal.blockDays.length
        ? `${goal.blockMinutes} min focus blocks on ${[...goal.blockDays].sort().map((d) => weekdayName(d)).join(', ')}`
        : 'Daily habit only, no weekly blocks',
      quarters: quarters.map((q, i) => ({ ...q, milestone: goal.milestones[i]!.trim() })),
    })),
    rhythm: { hoursPerWeek: input.hoursPerWeek, needed: formatHours(weeklyMinutesNeeded(input.goals)), reviewDay: weekdayName(input.reviewDay) },
    ifThens: input.ifThens.map((it) => ({ when: obstacleByKey(it.obstacle).when, then: it.then.trim() })),
    closing: 'Quarter 1 runs day by day in Today. At day 90 you decide for each goal: promote, maintain or park, and set the next quarter.',
  };
}

/** Plain text of the one-page plan (share sheet, copy). */
export function onePagePlanText(plan: OnePagePlan): string {
  const lines = [plan.title, `${plan.startDate} to ${plan.endDate}`, ''];
  plan.goals.forEach((goal, i) => {
    lines.push(`Goal ${i + 1}: ${goal.title}`);
    if (goal.why) lines.push(`Why: ${goal.why}`);
    for (const q of goal.quarters) lines.push(`  ${q.label} (to ${q.endDate}): ${q.milestone}`);
    lines.push(`  Daily: ${goal.habit}`, `  Weekly: ${goal.weekly}`, '');
  });
  lines.push(`Weekly rhythm: ${plan.rhythm.needed} of the ${plan.rhythm.hoursPerWeek} h you have. Debrief every ${plan.rhythm.reviewDay}.`, '', 'If-then plans:');
  for (const it of plan.ifThens) lines.push(`  If ${it.when}, then ${it.then}.`);
  lines.push('', plan.closing);
  return lines.join('\n');
}

/** The year habit stored in a goal plan, as the practice that rebuilds it (undefined when none). */
export function carriedYearHabit(plan: { actions: Record<string, { title: string; output: string; durationMinutes: number; pillar: AreaKey; mvd: { title: string; output: string; durationMinutes: number } }> }): PracticeFloorInput | undefined {
  const action = plan.actions[YEAR_HABIT_ACTION_KEY];
  if (!action) return undefined;
  return {
    key: 'year_habit',
    area: action.pillar,
    title: action.title,
    output: action.output,
    minutes: action.durationMinutes,
    floor: { ...action.mvd },
  };
}
