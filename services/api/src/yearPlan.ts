/**
 * Plan your year: request shape and storage (0118). The rules live in
 * packages/planning/src/year-plan.ts (validateYearPlan); the route in index.ts runs them on every
 * save, so nothing the app sends is trusted: goal count, habit minutes, hours and obstacles are
 * all re-checked here.
 */
import { z } from 'zod';
import { AREA_KEYS } from '@apm/domain';
import { OBSTACLES, YEAR_PLAN_MAX_GOALS, type YearPlanInput } from '@apm/planning';
import type { ApiEnv } from './env';
import { serviceRpc } from './db';

const weekday = z.number().int().min(0).max(6);
const obstacle = z.enum(OBSTACLES.map((o) => o.key) as [string, ...string[]]);
const line = (max: number) => z.string().trim().min(1).max(max);

export const yearPlanRequestSchema = z.object({
  /** The app's id for this save: a retry with the same id never creates a goal twice. */
  requestId: z.string().uuid(),
  lookBack: z.object({
    proud: z.string().trim().max(1000).optional(),
    missed: z.string().trim().max(1000).optional(),
    drain: z.string().trim().max(1000).optional(),
    future: z.string().trim().max(1000).optional(),
  }).strict(),
  blockers: z.array(obstacle).max(OBSTACLES.length),
  goals: z.array(z.object({
    title: z.string().trim().min(3).max(300),
    area: z.enum(AREA_KEYS),
    why: z.string().trim().max(300).optional(),
    milestones: z.tuple([line(200), line(200), line(200), line(200)]),
    habit: z.object({ title: line(120), minutes: z.number().int() }).strict(),
    blockDays: z.array(weekday).max(7),
    blockMinutes: z.number().int(),
  }).strict()).min(1).max(YEAR_PLAN_MAX_GOALS),
  hoursPerWeek: z.number().int(),
  reviewDay: weekday,
  ifThens: z.array(z.object({ obstacle, then: line(200) }).strict()),
  /** A Strategic Patience pivot, declared by the member (same rule as POST /v1/goals). */
  confirmPivot: z.boolean().optional(),
}).strict();

export type YearPlanRequest = z.infer<typeof yearPlanRequestSchema>;

export function toYearPlanInput(req: YearPlanRequest): YearPlanInput {
  return {
    lookBack: req.lookBack,
    blockers: req.blockers as YearPlanInput['blockers'],
    goals: req.goals.map((g) => ({ ...g, blockDays: g.blockDays as YearPlanInput['goals'][number]['blockDays'] })),
    hoursPerWeek: req.hoursPerWeek,
    reviewDay: req.reviewDay as YearPlanInput['reviewDay'],
    ifThens: req.ifThens as YearPlanInput['ifThens'],
  };
}

export interface StoredYearPlan {
  id: string;
  startDate: string;
  plan: YearPlanInput;
  goalIds: string[];
  createdAt: string;
}

export function beginYearPlan(env: ApiEnv, userId: string, requestId: string, startDate: string, plan: YearPlanInput) {
  return serviceRpc<StoredYearPlan>(env, 'apm_service_year_plan_begin', { p_user_id: userId, p_request_id: requestId, p_start_date: startDate, p_plan: plan });
}
export function recordYearPlanGoal(env: ApiEnv, userId: string, planId: string, index: number, goalId: string) {
  return serviceRpc<{ id: string; goalIds: string[] }>(env, 'apm_service_year_plan_set_goal', { p_user_id: userId, p_plan_id: planId, p_index: index, p_goal_id: goalId });
}
export function latestYearPlan(env: ApiEnv, userId: string) {
  return serviceRpc<StoredYearPlan | null>(env, 'apm_service_year_plan_latest', { p_user_id: userId });
}
