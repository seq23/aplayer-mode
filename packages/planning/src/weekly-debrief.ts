/**
 * Weekly debrief Part 2B (promises check + year-plan quarter check) and Part 2D (weekly team note).
 *
 * Pure, deterministic, zero model calls, zero outbound messages, zero media sessions.
 * All date comparisons use the member's local calendar date (DST-safe via Intl.DateTimeFormat).
 */
import type {
  ActionRecord,
  AutopilotExecution,
  Commitment,
  Evidence,
  Goal,
  MessageSignal,
  Milestone,
  Person,
  PersonalOS,
  PlanActionCompletion,
  StoredGoalPlan,
} from '@apm/domain';
import { quarterOf, type YearPlanInput } from './year-plan.js';

const BARE_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Converts an ISO timestamp or YYYY-MM-DD date string to a member-local YYYY-MM-DD calendar day. */
export function localDayOf(value: string | Date | undefined | null, timezone?: string): string | undefined {
  if (!value) return undefined;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    if (BARE_DATE_RE.test(trimmed)) return trimmed;
  }
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return undefined;
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone || 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const read = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
    const y = read('year');
    const m = read('month');
    const d = read('day');
    return y && m && d ? `${y}-${m}-${d}` : date.toISOString().slice(0, 10);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

// ---------------------------------------------------------------------------
// Part 2B — Promises check ("What did you promise, and to whom?")
// ---------------------------------------------------------------------------

export type PromiseOutcomeState = 'done' | 'still_open' | 'renegotiated';

export interface DebriefPromiseItem {
  id: string;
  title: string;
  recipient?: string;
  dueAt?: string;
  dueLocalDay?: string;
  overdue: boolean;
  state: PromiseOutcomeState;
  status: Commitment['status'];
  goalId?: string;
  goalTitle?: string;
  repairNote?: string;
  renegotiatedAt?: string;
  completedAt?: string;
  protectedBoundary: boolean;
  sourceType: Commitment['provenance']['sourceType'];
  version: number;
  createdAt: string;
}

export interface DebriefPromiseSuggestion {
  commitmentId: string;
  title: string;
  suggestedOwner: 'user' | 'other';
  suggestedRecipient?: string;
  dueAt?: string;
  dueLocalDay?: string;
  sourceType: Commitment['provenance']['sourceType'];
  sourceRef?: string;
  confidence?: number;
  version: number;
  createdAt: string;
}

export interface DebriefPromisesCheck {
  prompt: 'What did you promise, and to whom?';
  promises: DebriefPromiseItem[];
  suggestions: DebriefPromiseSuggestion[];
  protectedBoundaries: string[];
  counts: {
    total: number;
    overdue: number;
    done: number;
    stillOpen: number;
    renegotiated: number;
    suggestions: number;
  };
}

const DONE_COMMITMENT_STATUSES = new Set<Commitment['status']>(['closed', 'verified', 'executed']);

function isCommitmentDone(status: Commitment['status']): boolean {
  return DONE_COMMITMENT_STATUSES.has(status);
}

function isCommitmentConfirmed(c: Commitment): boolean {
  return c.provenance.kind === 'stated'
    || c.provenance.sourceType === 'manual'
    || Boolean(c.confirmedAt || c.provenance.lastConfirmedAt || c.provenance.userCorrectedAt);
}

export function buildPromisesCheck(input: {
  weekStart: string;
  weekEnd: string;
  timezone?: string;
  commitments?: ReadonlyArray<Commitment>;
  people?: ReadonlyArray<Pick<Person, 'id' | 'name'>>;
  goals?: ReadonlyArray<Pick<Goal, 'id' | 'title' | 'pillar'>>;
  personalOS?: Pick<PersonalOS, 'hardBoundaries' | 'nonNegotiables' | 'trackSettings'>;
}): DebriefPromisesCheck {
  const peopleById = new Map((input.people ?? []).map((p) => [p.id, p]));
  const goalsById = new Map((input.goals ?? []).map((g) => [g.id, g]));

  const promises: DebriefPromiseItem[] = [];
  const suggestions: DebriefPromiseSuggestion[] = [];

  for (const c of input.commitments ?? []) {
    if (c.status === 'dismissed') continue;
    const done = isCommitmentDone(c.status);
    const open = !done;
    const confirmed = isCommitmentConfirmed(c);
    const dueLocalDay = localDayOf(c.dueAt, input.timezone);
    const createdLocalDay = localDayOf(c.provenance.createdAt, input.timezone);
    const renegotiatedLocalDay = localDayOf(c.renegotiatedAt, input.timezone);
    const inWindow =
      (dueLocalDay !== undefined && dueLocalDay >= input.weekStart && dueLocalDay <= input.weekEnd)
      || (createdLocalDay !== undefined && createdLocalDay >= input.weekStart && createdLocalDay <= input.weekEnd)
      || (renegotiatedLocalDay !== undefined && renegotiatedLocalDay >= input.weekStart && renegotiatedLocalDay <= input.weekEnd);
    const overdue = open && dueLocalDay !== undefined && dueLocalDay < input.weekEnd;
    const overduePrior = open && dueLocalDay !== undefined && dueLocalDay < input.weekStart;
    const recipient = c.recipientLabel?.trim() || (c.personId ? peopleById.get(c.personId)?.name?.trim() : undefined) || undefined;

    if (!confirmed) {
      // Sourced candidates stay suggestions until the member explicitly confirms owner and recipient.
      if (open && (inWindow || overduePrior)) {
        suggestions.push({
          commitmentId: c.id,
          title: c.title,
          suggestedOwner: c.owner,
          ...(recipient ? { suggestedRecipient: recipient } : {}),
          ...(c.dueAt ? { dueAt: c.dueAt } : {}),
          ...(dueLocalDay ? { dueLocalDay } : {}),
          sourceType: c.provenance.sourceType,
          ...(c.provenance.sourceRef ? { sourceRef: c.provenance.sourceRef } : {}),
          ...(c.provenance.confidence !== undefined ? { confidence: c.provenance.confidence } : {}),
          version: c.version ?? 1,
          createdAt: c.provenance.createdAt,
        });
      }
      continue;
    }

    // Confirmed commitments owned by someone else never enter the member's promises check.
    if (c.owner !== 'user') continue;
    if (!inWindow && !overduePrior) continue;

    const goal = c.goalId ? goalsById.get(c.goalId) : undefined;
    const state: PromiseOutcomeState = done
      ? 'done'
      : c.status === 'deferred' || Boolean(c.renegotiatedAt)
        ? 'renegotiated'
        : 'still_open';

    promises.push({
      id: c.id,
      title: c.title,
      ...(recipient ? { recipient } : {}),
      ...(c.dueAt ? { dueAt: c.dueAt } : {}),
      ...(dueLocalDay ? { dueLocalDay } : {}),
      overdue,
      state,
      status: c.status,
      ...(c.goalId ? { goalId: c.goalId } : {}),
      ...(goal ? { goalTitle: goal.title } : {}),
      ...(c.repairNote ? { repairNote: c.repairNote } : {}),
      ...(c.renegotiatedAt ? { renegotiatedAt: c.renegotiatedAt } : {}),
      ...(c.completedAt ? { completedAt: c.completedAt } : {}),
      protectedBoundary: Boolean(c.protectedBoundary) || goal?.pillar === 'family',
      sourceType: c.provenance.sourceType,
      version: c.version ?? 1,
      createdAt: c.provenance.createdAt,
    });
  }

  // Ordered overdue first, then earliest due, then unknown due dates last (stable by createdAt, id).
  promises.sort((a, b) => {
    const bucketA = a.overdue ? 0 : a.dueLocalDay ? 1 : 2;
    const bucketB = b.overdue ? 0 : b.dueLocalDay ? 1 : 2;
    if (bucketA !== bucketB) return bucketA - bucketB;
    if (a.dueLocalDay && b.dueLocalDay && a.dueLocalDay !== b.dueLocalDay) {
      return a.dueLocalDay.localeCompare(b.dueLocalDay);
    }
    if (a.createdAt !== b.createdAt) return a.createdAt.localeCompare(b.createdAt);
    return a.id.localeCompare(b.id);
  });

  suggestions.sort((a, b) => {
    if (a.dueLocalDay && b.dueLocalDay && a.dueLocalDay !== b.dueLocalDay) return a.dueLocalDay.localeCompare(b.dueLocalDay);
    if (a.dueLocalDay && !b.dueLocalDay) return -1;
    if (!a.dueLocalDay && b.dueLocalDay) return 1;
    return a.commitmentId.localeCompare(b.commitmentId);
  });

  const boundaries: string[] = [];
  const seen = new Set<string>();
  const addBoundary = (line?: string) => {
    const trimmed = line?.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    boundaries.push(trimmed);
  };
  for (const b of input.personalOS?.hardBoundaries ?? []) addBoundary(b);
  for (const b of input.personalOS?.nonNegotiables ?? []) addBoundary(b);
  if (input.personalOS?.trackSettings?.hardStop) {
    addBoundary(`Workday hard stop at ${input.personalOS.trackSettings.hardStop}`);
  }

  return {
    prompt: 'What did you promise, and to whom?',
    promises,
    suggestions,
    protectedBoundaries: boundaries,
    counts: {
      total: promises.length,
      overdue: promises.filter((p) => p.overdue).length,
      done: promises.filter((p) => p.state === 'done').length,
      stillOpen: promises.filter((p) => p.state === 'still_open').length,
      renegotiated: promises.filter((p) => p.state === 'renegotiated').length,
      suggestions: suggestions.length,
    },
  };
}

// ---------------------------------------------------------------------------
// Part 2B — Quarter check (persisted year plan + quarterOf(startDate, weekEnd))
// ---------------------------------------------------------------------------

export interface DebriefYearPlanInput {
  id: string;
  startDate: string;
  plan: YearPlanInput;
  goalIds: string[];
  createdAt: string;
}

export interface DebriefMilestoneProgressRecord {
  id: string;
  yearPlanId: string;
  quarterIndex: 1 | 2 | 3 | 4;
  goalId: string;
  localDay: string;
  summary: string;
  sourceLabel: string;
  milestoneCompleted: boolean;
  createdAt: string;
}

export interface QuarterMilestoneEvidence {
  id: string;
  summary: string;
  sourceLabel: string;
  sourceKind: 'member_confirmed' | 'verified_evidence';
  localDay: string;
}

export interface QuarterGoalCheck {
  goalId: string;
  goalTitle: string;
  area: Goal['pillar'];
  milestone: string;
  hasProgressInWindow: boolean;
  milestoneCompleted: boolean;
  progressInWindow: QuarterMilestoneEvidence[];
  /** Daily agenda steps logged for this goal in the quarter window; shown for context only, never auto-completes a milestone. */
  dailyStepsInWindow: number;
}

export interface DebriefQuarterCheck {
  status: 'active' | 'no_plan' | 'plan_ended';
  yearPlanId?: string;
  yearPlanStartDate?: string;
  quarterIndex?: 1 | 2 | 3 | 4;
  quarterLabel?: string;
  quarterStartDate?: string;
  quarterEndDate?: string;
  evidenceWindowStart?: string;
  evidenceWindowEnd?: string;
  crossesQuarterBoundary: boolean;
  hoursPerWeek?: number;
  planYearRoute: '/plan-year';
  goals: QuarterGoalCheck[];
  message?: string;
}

/** Selects the latest persisted year plan whose startDate <= weekEnd. */
export function selectYearPlanForDebrief(
  plans: ReadonlyArray<DebriefYearPlanInput>,
  weekEnd: string,
): DebriefYearPlanInput | null {
  const eligible = plans.filter((p) => p.startDate <= weekEnd);
  if (!eligible.length) return null;
  eligible.sort((a, b) => {
    if (a.startDate !== b.startDate) return b.startDate.localeCompare(a.startDate);
    if (a.createdAt !== b.createdAt) return b.createdAt.localeCompare(a.createdAt);
    return b.id.localeCompare(a.id);
  });
  return eligible[0]!;
}

export function buildQuarterCheck(input: {
  weekStart: string;
  weekEnd: string;
  timezone?: string;
  yearPlans?: ReadonlyArray<DebriefYearPlanInput>;
  yearPlan?: DebriefYearPlanInput | null;
  goals?: ReadonlyArray<Pick<Goal, 'id' | 'title' | 'status' | 'pillar'>>;
  milestones?: ReadonlyArray<Pick<Milestone, 'id' | 'goalId' | 'title' | 'status'>>;
  evidence?: ReadonlyArray<Pick<Evidence, 'id' | 'kind' | 'summary' | 'sourceType' | 'sourceRef' | 'relatedGoalId' | 'relatedActionId' | 'createdAt'>>;
  planCompletions?: ReadonlyArray<Pick<PlanActionCompletion, 'day' | 'planId' | 'role'>>;
  goalPlans?: ReadonlyArray<Pick<StoredGoalPlan, 'id' | 'goalId'>>;
  confirmedProgress?: ReadonlyArray<DebriefMilestoneProgressRecord>;
}): DebriefQuarterCheck {
  const candidates = input.yearPlans ?? (input.yearPlan ? [input.yearPlan] : []);
  const selected = selectYearPlanForDebrief(candidates, input.weekEnd);
  if (!selected) {
    return {
      status: 'no_plan',
      crossesQuarterBoundary: false,
      planYearRoute: '/plan-year',
      goals: [],
      message: 'No current year plan yet. Your promises check still works — start Plan your year whenever you want quarter milestones here.',
    };
  }

  const quarter = quarterOf(selected.startDate, input.weekEnd);
  if (!quarter) {
    return {
      status: 'plan_ended',
      yearPlanId: selected.id,
      yearPlanStartDate: selected.startDate,
      crossesQuarterBoundary: false,
      planYearRoute: '/plan-year',
      goals: [],
      message: 'Your previous 12-month plan has ended. Your promises check still works — start a new year plan to track quarter milestones.',
    };
  }

  // When the 7-day window crosses a quarter boundary, count only evidence inside the review date's quarter.
  const evidenceWindowStart = input.weekStart > quarter.startDate ? input.weekStart : quarter.startDate;
  const evidenceWindowEnd = input.weekEnd < quarter.endDate ? input.weekEnd : quarter.endDate;
  const crossesQuarterBoundary = input.weekStart < quarter.startDate;

  const goalsById = new Map((input.goals ?? []).map((g) => [g.id, g]));
  const planToGoalId = new Map((input.goalPlans ?? []).map((gp) => [gp.id, gp.goalId]));
  const goalsChecked: QuarterGoalCheck[] = [];

  selected.plan.goals.forEach((planGoal, index) => {
    const goalId = selected.goalIds[index];
    if (!goalId) return;
    const savedGoal = goalsById.get(goalId);
    if (!savedGoal || savedGoal.status !== 'active') return;

    const milestoneText = planGoal.milestones[quarter.index - 1]?.trim() ?? '';
    const progressInWindow: QuarterMilestoneEvidence[] = [];

    // 1. Explicit member-confirmed milestone progress in [evidenceWindowStart, evidenceWindowEnd].
    const memberRecords = (input.confirmedProgress ?? []).filter(
      (rec) => rec.yearPlanId === selected.id && rec.quarterIndex === quarter.index && rec.goalId === goalId,
    );
    for (const rec of memberRecords) {
      const day = localDayOf(rec.localDay, input.timezone);
      if (day && day >= evidenceWindowStart && day <= evidenceWindowEnd) {
        progressInWindow.push({
          id: rec.id,
          summary: rec.summary,
          sourceLabel: rec.sourceLabel,
          sourceKind: 'member_confirmed',
          localDay: day,
        });
      }
    }

    // 2. Verified goal-linked evidence (non-system) in [evidenceWindowStart, evidenceWindowEnd].
    // Note: this shows progress with its source, but NEVER silently marks the milestone complete.
    for (const ev of input.evidence ?? []) {
      if (ev.relatedGoalId !== goalId) continue;
      if (ev.kind === 'system') continue;
      const day = localDayOf(ev.createdAt, input.timezone);
      if (!day || day < evidenceWindowStart || day > evidenceWindowEnd) continue;
      const sourceLabel = ev.sourceRef?.trim()
        || (ev.kind === 'external' ? `Verified ${ev.sourceType} record` : 'Completed goal action');
      progressInWindow.push({
        id: ev.id,
        summary: ev.summary,
        sourceLabel,
        sourceKind: 'verified_evidence',
        localDay: day,
      });
    }

    progressInWindow.sort((a, b) => b.localDay.localeCompare(a.localDay) || a.id.localeCompare(b.id));

    // Daily agenda completions are counted separately for context only; they NEVER complete a milestone.
    const dailyStepsInWindow = (input.planCompletions ?? []).filter((c) => {
      const linkedGoalId = planToGoalId.get(c.planId);
      return linkedGoalId === goalId && c.day >= evidenceWindowStart && c.day <= evidenceWindowEnd;
    }).length;

    // Milestone completion requires explicit member confirmation OR an explicit completed Milestone record.
    const explicitMemberComplete = memberRecords.some((rec) => {
      const day = localDayOf(rec.localDay, input.timezone);
      return rec.milestoneCompleted && day !== undefined && day >= quarter.startDate && day <= evidenceWindowEnd;
    });
    const explicitRecordComplete = (input.milestones ?? []).some(
      (m) => m.goalId === goalId && m.status === 'complete' && m.title.trim().toLowerCase() === milestoneText.toLowerCase(),
    );

    goalsChecked.push({
      goalId,
      goalTitle: savedGoal.title,
      area: savedGoal.pillar ?? planGoal.area,
      milestone: milestoneText,
      hasProgressInWindow: progressInWindow.length > 0,
      milestoneCompleted: explicitMemberComplete || explicitRecordComplete,
      progressInWindow,
      dailyStepsInWindow,
    });
  });

  return {
    status: 'active',
    yearPlanId: selected.id,
    yearPlanStartDate: selected.startDate,
    quarterIndex: quarter.index,
    quarterLabel: quarter.label,
    quarterStartDate: quarter.startDate,
    quarterEndDate: quarter.endDate,
    evidenceWindowStart,
    evidenceWindowEnd,
    crossesQuarterBoundary,
    hoursPerWeek: selected.plan.hoursPerWeek,
    planYearRoute: '/plan-year',
    goals: goalsChecked,
  };
}

// ---------------------------------------------------------------------------
// Part 2D — Weekly team note ("What your team did for you")
// ---------------------------------------------------------------------------

export type TeamRoleName = 'Executive Assistant' | 'Chief of Staff';
export type TeamDeliveryOutcome =
  | 'drafted'
  | 'sent'
  | 'brief_used'
  | 'calendar_updated'
  | 'plan_updated'
  | 'verified_action'
  | 'prepared';

export interface TeamDeliveryFeedbackRecord {
  actionId: string;
  markedUseful: boolean;
  markedUsefulAt?: string;
  estimatedMinutesSaved?: number | null;
  version?: number;
}

export interface TeamDeliveryItem {
  id: string;
  receiptKey: string;
  role: TeamRoleName;
  deliveryKind: 'verified_action' | 'preparation';
  outcome: TeamDeliveryOutcome;
  outcomeLabel: string;
  summary: string;
  localDay: string;
  occurredAt: string;
  estimatedMinutesSaved: number | null;
  markedUseful: boolean;
  version: number;
}

export interface TeamPreparedCandidate {
  id: string;
  receiptKey: string;
  role: TeamRoleName;
  outcome: TeamDeliveryOutcome;
  outcomeLabel: string;
  summary: string;
  localDay: string;
  occurredAt: string;
  version: number;
}

export interface DebriefTeamNote {
  title: 'What your team did for you';
  state: 'empty' | 'unestimated' | 'estimated';
  headline: string;
  summaryLine?: string;
  totalMinutesSaved: number | null;
  estimatedCount: number;
  totalDeliveries: number;
  remainingCount: number;
  /** Up to 3 newest distinct eligible deliveries. */
  visibleDeliveries: TeamDeliveryItem[];
  /** Complete drill-down of eligible deliveries in the window. */
  deliveries: TeamDeliveryItem[];
  /** Prepared drafts/briefs not yet marked useful by the member (excluded from totals & denominator). */
  preparedCandidates: TeamPreparedCandidate[];
  activityRoute: '/settings/privacy/activity';
}

const EXCLUDED_ACTION_STATUSES = new Set<ActionRecord['status']>([
  'proposed',
  'approved',
  'executing',
  'executed',
  'failed',
  'cancelled',
]);

function classifyDelivery(action: ActionRecord, isPrepared: boolean): {
  role: TeamRoleName;
  outcome: TeamDeliveryOutcome;
  outcomeLabel: string;
} {
  const proposal = typeof action.payload?.suiteProposal === 'string' ? action.payload.suiteProposal : '';
  const payloadKind = typeof action.payload?.kind === 'string' ? action.payload.kind : '';

  // Keep Drafted strictly distinct from Sent!
  if (action.actionType === 'email.draft' || (proposal === 'reply' && action.actionType !== 'email.send')) {
    return {
      role: 'Executive Assistant',
      outcome: 'drafted',
      outcomeLabel: isPrepared ? 'Drafted · marked useful' : 'Drafted',
    };
  }
  if (action.actionType === 'email.send' || action.actionType === 'appointment.book' || action.actionType === 'subscription.cancel') {
    return {
      role: 'Chief of Staff',
      outcome: 'sent',
      outcomeLabel: action.actionType === 'subscription.cancel'
        ? 'Sent · cancellation email'
        : action.actionType === 'appointment.book'
          ? 'Sent · booking email'
          : 'Sent',
    };
  }
  if (action.actionType.startsWith('brief.') || payloadKind === 'brief' || proposal === 'goal_checklist') {
    return {
      role: 'Executive Assistant',
      outcome: 'brief_used',
      outcomeLabel: isPrepared ? 'Brief prepared · marked useful' : 'Brief delivered',
    };
  }
  if (action.domain === 'calendar' || action.actionType.startsWith('calendar.')) {
    const label = action.actionType === 'calendar.decline'
      ? 'Invitation declined'
      : action.actionType === 'calendar.reschedule'
        ? 'Calendar event moved'
        : 'Calendar updated';
    return {
      role: 'Chief of Staff',
      outcome: 'calendar_updated',
      outcomeLabel: isPrepared ? `${label} · prepared` : label,
    };
  }
  if (action.domain === 'life_graph' || proposal === 'missed_day' || proposal === 'hard_day') {
    return {
      role: 'Chief of Staff',
      outcome: 'plan_updated',
      outcomeLabel: isPrepared ? 'Plan prepared · marked useful' : 'Plan updated',
    };
  }
  return {
    role: isPrepared ? 'Executive Assistant' : 'Chief of Staff',
    outcome: isPrepared ? 'prepared' : 'verified_action',
    outcomeLabel: isPrepared ? 'Prepared · marked useful' : 'Verified action completed',
  };
}

function receiptKeyFor(action: ActionRecord, executionExternalRef?: string): string {
  const payloadRef = typeof action.payload?.externalRef === 'string' && action.payload.externalRef.trim()
    ? action.payload.externalRef.trim()
    : typeof action.payload?.providerRef === 'string' && action.payload.providerRef.trim()
      ? action.payload.providerRef.trim()
      : undefined;
  const ref = executionExternalRef?.trim() || payloadRef;
  if (ref) return `ref:${action.domain}:${ref}`;
  if (action.idempotencyKey?.trim()) return `key:${action.idempotencyKey.trim()}`;
  return `id:${action.id}`;
}

export function buildWeeklyTeamNote(input: {
  weekStart: string;
  weekEnd: string;
  timezone?: string;
  actions?: ReadonlyArray<ActionRecord>;
  autopilotExecutions?: ReadonlyArray<Pick<AutopilotExecution, 'actionId' | 'status' | 'externalRef' | 'idempotencyKey'>>;
  teamFeedback?: ReadonlyArray<TeamDeliveryFeedbackRecord>;
  revertedActionIds?: ReadonlyArray<string>;
}): DebriefTeamNote {
  const feedbackByActionId = new Map((input.teamFeedback ?? []).map((f) => [f.actionId, f]));
  const execByActionId = new Map<string, Pick<AutopilotExecution, 'actionId' | 'status' | 'externalRef' | 'idempotencyKey'>>();
  const revertedKeys = new Set<string>();
  const revertedIds = new Set<string>(input.revertedActionIds ?? []);

  for (const ex of input.autopilotExecutions ?? []) {
    if (ex.actionId) execByActionId.set(ex.actionId, ex);
    if (ex.status === 'reverted' || ex.status === 'failed') {
      if (ex.actionId) revertedIds.add(ex.actionId);
      if (ex.idempotencyKey) revertedKeys.add(`key:${ex.idempotencyKey.trim()}`);
    }
  }

  // First pass: collect any cancelled/failed/reverted receipt keys so duplicates of undone work never leak in.
  for (const action of input.actions ?? []) {
    const exec = execByActionId.get(action.id);
    const key = receiptKeyFor(action, exec?.externalRef);
    if (action.status === 'cancelled' || action.status === 'failed' || revertedIds.has(action.id)) {
      revertedIds.add(action.id);
      revertedKeys.add(key);
      if (action.idempotencyKey?.trim()) revertedKeys.add(`key:${action.idempotencyKey.trim()}`);
    }
  }

  // Deduplicate eligible/prepared actions by canonical receiptKey.
  const deduped = new Map<string, { action: ActionRecord; occurredAt: string; localDay: string; receiptKey: string }>();

  for (const action of input.actions ?? []) {
    if (EXCLUDED_ACTION_STATUSES.has(action.status)) continue;
    if (revertedIds.has(action.id)) continue;
    const exec = execByActionId.get(action.id);
    if (exec && (exec.status === 'reverted' || exec.status === 'failed' || exec.status === 'claimed')) continue;

    const receiptKey = receiptKeyFor(action, exec?.externalRef);
    if (revertedKeys.has(receiptKey) || (action.idempotencyKey && revertedKeys.has(`key:${action.idempotencyKey.trim()}`))) {
      continue;
    }

    const isPrepared = action.status === 'prepared';
    const occurredAt = isPrepared
      ? (action.updatedAt || action.createdAt)
      : (action.verifiedAt || action.executedAt || action.updatedAt || action.createdAt);
    const localDay = localDayOf(occurredAt, input.timezone);
    if (!localDay || localDay < input.weekStart || localDay > input.weekEnd) continue;

    const existing = deduped.get(receiptKey);
    if (!existing) {
      deduped.set(receiptKey, { action, occurredAt, localDay, receiptKey });
      continue;
    }
    // Prefer verified/closed over prepared, or newest timestamp.
    const existingPrepared = existing.action.status === 'prepared';
    if ((existingPrepared && !isPrepared) || (existingPrepared === isPrepared && occurredAt > existing.occurredAt)) {
      deduped.set(receiptKey, { action, occurredAt, localDay, receiptKey });
    }
  }

  const deliveries: TeamDeliveryItem[] = [];
  const preparedCandidates: TeamPreparedCandidate[] = [];

  for (const entry of deduped.values()) {
    const { action, occurredAt, localDay, receiptKey } = entry;
    const isPrepared = action.status === 'prepared';
    const fb = feedbackByActionId.get(action.id);
    const { role, outcome, outcomeLabel } = classifyDelivery(action, isPrepared);
    const summary = action.reason?.trim() || (typeof action.payload?.title === 'string' && action.payload.title.trim()) || outcomeLabel;

    if (isPrepared) {
      if (fb?.markedUseful) {
        const minutes = typeof fb.estimatedMinutesSaved === 'number' && Number.isInteger(fb.estimatedMinutesSaved) && fb.estimatedMinutesSaved >= 0
          ? fb.estimatedMinutesSaved
          : null;
        deliveries.push({
          id: action.id,
          receiptKey,
          role,
          deliveryKind: 'preparation',
          outcome,
          outcomeLabel,
          summary,
          localDay,
          occurredAt,
          estimatedMinutesSaved: minutes,
          markedUseful: true,
          version: fb.version ?? 1,
        });
      } else {
        preparedCandidates.push({
          id: action.id,
          receiptKey,
          role,
          outcome,
          outcomeLabel: outcome === 'drafted' ? 'Draft prepared' : outcome === 'brief_used' ? 'Brief prepared' : 'Prepared',
          summary,
          localDay,
          occurredAt,
          version: fb?.version ?? 0,
        });
      }
      continue;
    }

    const minutes = typeof fb?.estimatedMinutesSaved === 'number' && Number.isInteger(fb.estimatedMinutesSaved) && fb.estimatedMinutesSaved >= 0
      ? fb.estimatedMinutesSaved
      : null;
    deliveries.push({
      id: action.id,
      receiptKey,
      role,
      deliveryKind: 'verified_action',
      outcome,
      outcomeLabel,
      summary,
      localDay,
      occurredAt,
      estimatedMinutesSaved: minutes,
      markedUseful: Boolean(fb?.markedUseful),
      version: fb?.version ?? 0,
    });
  }

  deliveries.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || a.id.localeCompare(b.id));
  preparedCandidates.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || a.id.localeCompare(b.id));

  const totalDeliveries = deliveries.length;
  const visibleDeliveries = deliveries.slice(0, 3);
  const remainingCount = Math.max(0, totalDeliveries - 3);
  const rated = deliveries.filter((d) => d.estimatedMinutesSaved !== null);
  const estimatedCount = rated.length;
  const totalMinutesSaved = estimatedCount > 0
    ? rated.reduce((sum, d) => sum + (d.estimatedMinutesSaved ?? 0), 0)
    : null;

  let state: DebriefTeamNote['state'];
  let headline: string;
  let summaryLine: string | undefined;

  if (totalDeliveries === 0) {
    state = 'empty';
    headline = 'No verified team deliveries this week.';
  } else if (estimatedCount === 0) {
    state = 'unestimated';
    headline = 'Time saved hasn’t been estimated';
  } else {
    state = 'estimated';
    headline = 'Minutes saved · your estimate';
    const noun = totalDeliveries === 1 ? 'delivery' : 'deliveries';
    summaryLine = `Minutes saved · ${totalMinutesSaved}, your estimate on ${estimatedCount} of ${totalDeliveries} ${noun}`;
  }

  return {
    title: 'What your team did for you',
    state,
    headline,
    ...(summaryLine ? { summaryLine } : {}),
    totalMinutesSaved,
    estimatedCount,
    totalDeliveries,
    remainingCount,
    visibleDeliveries,
    deliveries,
    preparedCandidates,
    activityRoute: '/settings/privacy/activity',
  };
}

export type _UnusedSignalCheck = MessageSignal;
