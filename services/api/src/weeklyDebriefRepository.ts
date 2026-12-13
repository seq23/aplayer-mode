/**
 * Governed server-side reads and writes for Weekly Debrief Parts 2B + 2D (migration 0120).
 * Every write goes through a service-role SECURITY DEFINER RPC that enforces tenant ownership,
 * idempotency, optimistic version locking, and no-reopen protection on completed promises.
 */
import type {
  DebriefMilestoneProgressRecord,
  DebriefYearPlanInput,
  TeamDeliveryFeedbackRecord,
} from '@apm/planning';
import type { ApiEnv } from './env';
import { SERVICE_ROLE_TOKEN } from './db';
import { LoopError, loopRpc } from './dailyLoopRepository';

export interface WeeklyDebriefExtras {
  yearPlan: DebriefYearPlanInput | null;
  milestoneProgress: DebriefMilestoneProgressRecord[];
  teamFeedback: TeamDeliveryFeedbackRecord[];
  revertedActionIds: string[];
}

function serviceToken(env: ApiEnv): string {
  if (!env.SUPABASE_SECRET_KEY) throw new LoopError('loop_service_unavailable');
  return SERVICE_ROLE_TOKEN;
}

export async function readWeeklyDebriefExtras(
  env: ApiEnv,
  userId: string,
  asOfDate: string,
): Promise<WeeklyDebriefExtras> {
  if (!env.SUPABASE_SECRET_KEY) {
    return { yearPlan: null, milestoneProgress: [], teamFeedback: [], revertedActionIds: [] };
  }
  const raw = await loopRpc<Partial<WeeklyDebriefExtras> | null>(
    env,
    SERVICE_ROLE_TOKEN,
    'apm_service_debrief_read_extras',
    { p_user_id: userId, p_as_of: asOfDate },
  );
  return {
    yearPlan: raw?.yearPlan ?? null,
    milestoneProgress: Array.isArray(raw?.milestoneProgress) ? raw.milestoneProgress : [],
    teamFeedback: Array.isArray(raw?.teamFeedback) ? raw.teamFeedback : [],
    revertedActionIds: Array.isArray(raw?.revertedActionIds) ? raw.revertedActionIds : [],
  };
}

export function createDebriefPromise(
  env: ApiEnv,
  userId: string,
  input: {
    requestId: string;
    title: string;
    recipientLabel: string;
    dueAt?: string;
    goalId?: string;
    protectedBoundary?: boolean;
  },
) {
  return loopRpc<{ commitment: Record<string, unknown>; replayed: boolean }>(
    env,
    serviceToken(env),
    'apm_service_debrief_create_promise',
    {
      p_user_id: userId,
      p_request_id: input.requestId,
      p_title: input.title,
      p_recipient_label: input.recipientLabel,
      p_due_at: input.dueAt ?? null,
      p_goal_id: input.goalId ?? null,
      p_protected_boundary: Boolean(input.protectedBoundary),
    },
  );
}

export function confirmDebriefPromise(
  env: ApiEnv,
  userId: string,
  input: {
    commitmentId: string;
    expectedVersion?: number;
    owner: 'user' | 'other';
    recipientLabel?: string;
    goalId?: string;
    protectedBoundary?: boolean;
  },
) {
  return loopRpc<{ commitment: Record<string, unknown> }>(
    env,
    serviceToken(env),
    'apm_service_debrief_confirm_promise',
    {
      p_user_id: userId,
      p_commitment_id: input.commitmentId,
      p_expected_version: input.expectedVersion ?? null,
      p_owner: input.owner,
      p_recipient_label: input.recipientLabel ?? null,
      p_goal_id: input.goalId ?? null,
      p_protected_boundary: input.protectedBoundary ?? null,
    },
  );
}

export function updateDebriefPromise(
  env: ApiEnv,
  userId: string,
  input: {
    commitmentId: string;
    expectedVersion?: number;
    outcome: 'done' | 'still_open' | 'renegotiate';
    revisedDueAt?: string;
    repairNote?: string;
    confirmedRepair?: boolean;
    goalId?: string;
    recipientLabel?: string;
  },
) {
  return loopRpc<{ commitment: Record<string, unknown>; replayed: boolean }>(
    env,
    serviceToken(env),
    'apm_service_debrief_update_promise',
    {
      p_user_id: userId,
      p_commitment_id: input.commitmentId,
      p_expected_version: input.expectedVersion ?? null,
      p_outcome: input.outcome,
      p_revised_due_at: input.revisedDueAt ?? null,
      p_repair_note: input.repairNote ?? null,
      p_confirmed_repair: Boolean(input.confirmedRepair),
      p_goal_id: input.goalId ?? null,
      p_recipient_label: input.recipientLabel ?? null,
    },
  );
}

export function confirmDebriefMilestoneProgress(
  env: ApiEnv,
  userId: string,
  input: {
    requestId: string;
    yearPlanId: string;
    quarterIndex: 1 | 2 | 3 | 4;
    goalId: string;
    localDay: string;
    summary: string;
    sourceLabel: string;
    milestoneCompleted?: boolean;
  },
) {
  return loopRpc<{ progress: DebriefMilestoneProgressRecord; replayed: boolean }>(
    env,
    serviceToken(env),
    'apm_service_debrief_confirm_milestone_progress',
    {
      p_user_id: userId,
      p_request_id: input.requestId,
      p_year_plan_id: input.yearPlanId,
      p_quarter_index: input.quarterIndex,
      p_goal_id: input.goalId,
      p_local_day: input.localDay,
      p_summary: input.summary,
      p_source_label: input.sourceLabel,
      p_milestone_completed: Boolean(input.milestoneCompleted),
    },
  );
}

export function setDebriefTeamFeedback(
  env: ApiEnv,
  userId: string,
  input: {
    actionId: string;
    expectedVersion?: number;
    markedUseful?: boolean;
    setMinutes: boolean;
    estimatedMinutesSaved?: number | null;
  },
) {
  return loopRpc<TeamDeliveryFeedbackRecord & { id: string; updatedAt: string }>(
    env,
    serviceToken(env),
    'apm_service_debrief_set_team_feedback',
    {
      p_user_id: userId,
      p_action_id: input.actionId,
      p_expected_version: input.expectedVersion ?? null,
      p_marked_useful: input.markedUseful ?? null,
      p_set_minutes: input.setMinutes,
      p_estimated_minutes_saved: input.setMinutes ? (input.estimatedMinutesSaved ?? null) : null,
    },
  );
}

export function saveDebriefReview(
  env: ApiEnv,
  userId: string,
  input: {
    weekStart: string;
    summary: Record<string, unknown>;
    adjustment?: string;
    requestId?: string;
    expectedVersion?: number;
  },
) {
  return loopRpc<{ review: Record<string, unknown>; replayed: boolean }>(
    env,
    serviceToken(env),
    'apm_service_debrief_save_review',
    {
      p_user_id: userId,
      p_week_start: input.weekStart,
      p_summary: input.summary,
      p_adjustment: input.adjustment ?? null,
      p_request_id: input.requestId ?? null,
      p_expected_version: input.expectedVersion ?? null,
    },
  );
}
