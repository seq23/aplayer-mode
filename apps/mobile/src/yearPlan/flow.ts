// Plan your year (her ask 11 Dec 2026): the session's steps, one question per screen, and the
// save. Pure logic so it is tested without a phone (test/plan-year.test.mjs); the screen
// (app/plan-year.tsx) only renders what this module decides. The server re-checks every rule
// (services/api POST /v1/year-plan); nothing here is trusted by it.
import type { AreaKey } from '@apm/domain';
import {
  classifySuggestedArea,
  isExecutableActionTitle,
  likeliestObstacles,
  LOOK_BACK_QUESTIONS,
  obstacleByKey,
  validateYearPlan,
  weeklyMinutesNeeded,
  formatHours,
  YEAR_HABIT_MAX_MINUTES,
  YEAR_PLAN_MAX_GOALS,
  type LookBackKey,
  type ObstacleKey,
  type YearPlanInput,
} from '@apm/planning';
import type { Weekday } from '@apm/planning';
import { ApiError } from '../api/errors';
import type { YearPlanRequestBody, YearPlanResponse } from '../api/apmApi';

export interface GoalDraft {
  title: string;
  /** Set only when the member changed the area; otherwise APM files it from the words. */
  area?: AreaKey;
  why: string;
  milestones: [string, string, string, string];
  habitTitle: string;
  habitMinutes: number;
  blockDays: Weekday[];
  blockMinutes: number;
}

export interface YearPlanDraft {
  lookBack: Record<LookBackKey, string>;
  blockers: ObstacleKey[];
  goals: GoalDraft[];
  hoursPerWeek: number;
  reviewDay: Weekday;
  /** The five "then" lines, keyed by obstacle; filled from the library the first time the step opens. */
  ifThens: Partial<Record<ObstacleKey, string>>;
}

export type Step =
  | { kind: 'intro' }
  | { kind: 'lookBack'; key: LookBackKey }
  | { kind: 'blockers' }
  | { kind: 'goalTitle'; goal: number }
  | { kind: 'goalMilestones'; goal: number }
  | { kind: 'goalHabit'; goal: number }
  | { kind: 'goalBlocks'; goal: number }
  | { kind: 'moreGoals' }
  | { kind: 'rhythm' }
  | { kind: 'ifThens' }
  | { kind: 'review' };

export const emptyGoal = (): GoalDraft => ({
  title: '', why: '', milestones: ['', '', '', ''], habitTitle: '', habitMinutes: 5, blockDays: [], blockMinutes: 45,
});

export function emptyDraft(): YearPlanDraft {
  return {
    lookBack: { proud: '', missed: '', drain: '', future: '' },
    blockers: [],
    goals: [emptyGoal()],
    hoursPerWeek: 5,
    reviewDay: 0,
    ifThens: {},
  };
}

/** Every step for this draft, in order. Goal steps repeat per goal; "add another goal?" shows until there are 3. */
export function stepsFor(draft: YearPlanDraft): Step[] {
  const steps: Step[] = [{ kind: 'intro' }];
  for (const q of LOOK_BACK_QUESTIONS) steps.push({ kind: 'lookBack', key: q.key });
  steps.push({ kind: 'blockers' });
  draft.goals.forEach((_, goal) => {
    steps.push({ kind: 'goalTitle', goal }, { kind: 'goalMilestones', goal }, { kind: 'goalHabit', goal }, { kind: 'goalBlocks', goal });
  });
  if (draft.goals.length < YEAR_PLAN_MAX_GOALS) steps.push({ kind: 'moreGoals' });
  steps.push({ kind: 'rhythm' }, { kind: 'ifThens' }, { kind: 'review' });
  return steps;
}

export function goalArea(goal: GoalDraft): AreaKey {
  return goal.area ?? classifySuggestedArea(goal.title.trim() || 'goal').area;
}

const filled = (value: string, min = 1) => value.trim().length >= min;

/** The five obstacles this member's if-thens cover: what they tapped first, then the library order. */
export function ifThenObstacles(draft: YearPlanDraft): ObstacleKey[] {
  return likeliestObstacles(draft.blockers);
}

/** The draft with every if-then line filled: the member's edit, else the library's line. */
export function withIfThens(draft: YearPlanDraft): YearPlanDraft {
  const ifThens: Partial<Record<ObstacleKey, string>> = {};
  for (const key of ifThenObstacles(draft)) ifThens[key] = draft.ifThens[key] ?? obstacleByKey(key).then;
  return { ...draft, ifThens };
}

export function toPlanInput(draft: YearPlanDraft): YearPlanInput {
  const lookBack: YearPlanInput['lookBack'] = {};
  for (const q of LOOK_BACK_QUESTIONS) { const answer = draft.lookBack[q.key].trim(); if (answer) lookBack[q.key] = answer; }
  return {
    lookBack,
    blockers: draft.blockers,
    goals: draft.goals.map((g) => ({
      title: g.title.trim(),
      area: goalArea(g),
      ...(g.why.trim() ? { why: g.why.trim() } : {}),
      milestones: g.milestones.map((m) => m.trim()) as [string, string, string, string],
      habit: { title: g.habitTitle.trim(), minutes: g.habitMinutes },
      blockDays: [...g.blockDays].sort(),
      blockMinutes: g.blockMinutes,
    })),
    hoursPerWeek: draft.hoursPerWeek,
    reviewDay: draft.reviewDay,
    ifThens: ifThenObstacles(draft).map((obstacle) => ({ obstacle, then: (draft.ifThens[obstacle] ?? obstacleByKey(obstacle).then).trim() })),
  };
}

/**
 * Why Next is not open on this step yet (undefined = it is). Same limits as the server's
 * validateYearPlan, asked where the member can fix them; the review step runs the full rule set.
 */
export function stepProblem(step: Step, draft: YearPlanDraft): string | undefined {
  switch (step.kind) {
    case 'intro':
    case 'blockers':
    case 'moreGoals':
      return undefined;
    case 'lookBack':
      // The look back can be skipped, except the last question: it is where the goals come from.
      return step.key === 'future' && !filled(draft.lookBack.future, 3) ? 'Write a line about what you want to be true.' : undefined;
    case 'goalTitle': {
      const goal = draft.goals[step.goal]!;
      if (!filled(goal.title, 3)) return 'Write the goal in a few words.';
      const repeat = draft.goals.findIndex((g, i) => i !== step.goal && g.title.trim().toLowerCase() === goal.title.trim().toLowerCase());
      return repeat >= 0 ? `This is the same as goal ${repeat + 1}.` : undefined;
    }
    case 'goalMilestones': {
      const missing = draft.goals[step.goal]!.milestones.findIndex((m) => !filled(m));
      return missing >= 0 ? `Write what is true by the end of quarter ${missing + 1}.` : undefined;
    }
    case 'goalHabit': {
      const goal = draft.goals[step.goal]!;
      if (!filled(goal.habitTitle)) return 'Write the small thing you do every day.';
      if (!isExecutableActionTitle(goal.habitTitle.trim())) return 'Start with a verb you can see yourself doing, like "Write 3 sentences".';
      return goal.habitMinutes >= 1 && goal.habitMinutes <= YEAR_HABIT_MAX_MINUTES ? undefined : `Keep it to ${YEAR_HABIT_MAX_MINUTES} minutes or less.`;
    }
    case 'goalBlocks':
      return undefined;
    case 'rhythm': {
      const needed = weeklyMinutesNeeded(toPlanInput(draft).goals);
      return needed > draft.hoursPerWeek * 60 ? `This plan needs ${formatHours(needed)} a week and you have ${draft.hoursPerWeek} h. Add hours or go back and shorten a block.` : undefined;
    }
    case 'ifThens':
      return ifThenObstacles(draft).some((key) => !filled(draft.ifThens[key] ?? obstacleByKey(key).then)) ? 'Every "then" needs a line.' : undefined;
    case 'review': {
      const problems = validateYearPlan(toPlanInput(draft));
      return problems[0];
    }
  }
}

/** Weekly hours this plan needs, for the rhythm step ("needs 3 h 15 min"). */
export function neededHours(draft: YearPlanDraft): string {
  return formatHours(weeklyMinutesNeeded(toPlanInput(draft).goals));
}

export function toRequest(draft: YearPlanDraft, requestId: string, confirmPivot = false): YearPlanRequestBody {
  return { requestId, ...toPlanInput(draft), ...(confirmPivot ? { confirmPivot: true } : {}) };
}

export type SaveOutcome =
  | { kind: 'saved'; response: YearPlanResponse }
  /** Strategic Patience refused it: the member may save it only as a declared choice. */
  | { kind: 'patience'; message: string }
  | { kind: 'refused'; problems: string[] };

/**
 * Saves the plan. A lost response (no HTTP status) is retried once with the SAME requestId, so
 * the server finishes the first save instead of creating the goals twice (0118). A refusal is
 * returned as it is; anything else (a second network loss, a 5xx) throws and nothing is shown
 * as saved.
 */
export async function saveYearPlanOnce(
  body: YearPlanRequestBody,
  save: (body: YearPlanRequestBody) => Promise<YearPlanResponse>,
): Promise<SaveOutcome> {
  const attempt = async (): Promise<SaveOutcome> => {
    try {
      const response = await save(body);
      if (!response?.yearPlan?.onePage) throw new ApiError(502, { error: 'service_unavailable' });
      return { kind: 'saved', response };
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409 && cause.code === 'patience_gate') return { kind: 'patience', message: cause.message };
      if (cause instanceof ApiError && cause.status === 400 && cause.problems?.length) return { kind: 'refused', problems: cause.problems };
      throw cause;
    }
  };
  try { return await attempt(); }
  catch (cause) {
    if (cause instanceof ApiError && cause.status === 0) return attempt();
    throw cause;
  }
}
