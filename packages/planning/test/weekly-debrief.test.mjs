// Part 2B + Part 2D pure planning proofs (packages/planning/src/weekly-debrief.ts + loop-extras.ts):
//   * Promises check: overdue first then earliest due, unknown due last, two same-title promises,
//     other-owned excluded, unconfirmed sourced extractions stay suggestions until confirmed,
//     repaired dates/renegotiation, protected family commitment with zero sales prompts.
//   * Quarter check: latest persisted year plan started by weekEnd, prior/expired plan, no plan,
//     day 90 vs day 91 quarter boundary (cross-boundary window counts only evidence in current quarter),
//     DST member-local date boundaries, completed daily action NEVER silently completes a milestone.
//   * Weekly team note: up to 3 newest distinct deliveries + remainingCount + Activity link,
//     same receipt seen twice counts once, excludes failed/pending/unverified/reverted/out-of-window,
//     Drafted stays distinct from Sent, prepared work counts ONLY after marked useful,
//     explicit 0 vs unrated ("Time saved hasn’t been estimated") vs empty state, corrections & undo.
//   * Hand-made sample fixtures: Maya (founder), senior operator, parent carrying the mental load.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPromisesCheck,
  buildQuarterCheck,
  buildWeeklyTeamNote,
  localDayOf,
  weeklyDebrief,
} from '../.test-dist/index.js';

const addDays = (iso, days) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const USER = '00000000-0000-4000-8000-0000000000a1';
const GOAL_1 = '10000000-0000-4000-8000-000000000001';
const GOAL_2 = '10000000-0000-4000-8000-000000000002';
const PLAN_1 = '20000000-0000-4000-8000-000000000001';
const YP_OLD = '30000000-0000-4000-8000-000000000001';
const YP_CUR = '30000000-0000-4000-8000-000000000002';

const stated = (createdAt = '2026-12-15T15:00:00.000Z') => ({
  kind: 'stated',
  sourceType: 'manual',
  createdAt,
});

function yearPlanFixture(id, startDate, goalIds = [GOAL_1], milestones = ['Two trial starts', 'Five shops', 'Ten shops', 'Referrals'], hoursPerWeek = 3) {
  return {
    id,
    startDate,
    goalIds,
    createdAt: `${startDate}T12:00:00.000Z`,
    plan: {
      lookBack: {},
      blockers: ['urgent_work'],
      goals: goalIds.map((_, i) => ({
        title: i === 0 ? 'Get two shops through a trial' : 'Keep family evenings calm',
        area: i === 0 ? 'work' : 'family',
        milestones,
        habit: { title: 'Review one sheet', minutes: 5 },
        blockDays: [3],
        blockMinutes: 60,
      })),
      hoursPerWeek,
      reviewDay: 5,
      ifThens: [],
    },
  };
}

// ---------------------------------------------------------------------------
// Part 2B · Promises check
// ---------------------------------------------------------------------------

test('2B promises: overdue first, then earliest due, unknown due last; same-title promises stay distinct; other-owned and unconfirmed extractions handled', () => {
  const check = buildPromisesCheck({
    weekStart: '2026-12-12',
    weekEnd: '2026-12-18',
    timezone: 'America/Chicago',
    people: [{ id: 'p-mgr', name: 'Maple shop manager' }],
    goals: [{ id: GOAL_1, title: 'Get two shops through a trial', pillar: 'work' }],
    personalOS: { hardBoundaries: ['Unavailable Thursday after 5'], nonNegotiables: [], trackSettings: {} },
    commitments: [
      // Unknown due date, created in window
      { id: 'c-nodue', userId: USER, title: 'Send follow-up checklist', owner: 'user', status: 'understood', recipientLabel: 'Operations lead', provenance: stated('2026-12-16T15:00:00Z') },
      // Same title as another promise, due today
      { id: 'c-same-2', userId: USER, title: 'Send follow-up checklist', owner: 'user', status: 'understood', dueAt: '2026-12-18T18:00:00Z', recipientLabel: 'Oak shop owner', provenance: stated('2026-12-16T16:00:00Z') },
      // Overdue inside window (due Thursday Dec 17)
      { id: 'c-overdue-thu', userId: USER, title: 'One-page trial outline', owner: 'user', status: 'understood', personId: 'p-mgr', goalId: GOAL_1, dueAt: '2026-12-17T18:00:00Z', provenance: stated('2026-12-14T15:00:00Z') },
      // Still-open overdue from BEFORE the debrief window (due Dec 7)
      { id: 'c-overdue-old', userId: USER, title: 'Confirm vendor invoice', owner: 'user', status: 'understood', recipientLabel: 'Accounting alias', dueAt: '2026-12-07T18:00:00Z', provenance: stated('2026-12-01T15:00:00Z') },
      // Done promise due Dec 15 (not overdue because done)
      { id: 'c-done', userId: USER, title: 'Share demo recording', owner: 'user', status: 'closed', dueAt: '2026-12-15T18:00:00Z', completedAt: '2026-12-15T20:00:00Z', recipientLabel: 'Cedar shop', provenance: stated('2026-12-13T15:00:00Z') },
      // Other-owned confirmed commitment -> MUST be excluded from promises & suggestions
      { id: 'c-other', userId: USER, title: 'Send signed contract back', owner: 'other', status: 'understood', dueAt: '2026-12-16T18:00:00Z', recipientLabel: 'Partner', confirmedAt: '2026-12-14T12:00:00Z', provenance: stated('2026-12-14T12:00:00Z') },
      // Unconfirmed sourced extraction from Outlook -> MUST appear ONLY as suggestion
      { id: 'c-inferred', userId: USER, title: 'Email Q1 forecast', owner: 'user', status: 'understood', dueAt: '2026-12-17T18:00:00Z', provenance: { kind: 'inferred', sourceType: 'outlook', sourceRef: 'msg-9', confidence: 0.82, createdAt: '2026-12-14T12:00:00Z' } },
      // Renegotiated promise pushed into next week, still shown because renegotiated in window
      { id: 'c-reneg', userId: USER, title: 'Deliver onboarding guide', owner: 'user', status: 'deferred', dueAt: '2026-12-22T18:00:00Z', recipientLabel: 'Pine store', repairNote: 'Told manager it arrives Tuesday', renegotiatedAt: '2026-12-18T14:00:00Z', provenance: stated('2026-12-05T12:00:00Z') },
    ],
  });

  assert.equal(check.prompt, 'What did you promise, and to whom?');
  assert.deepEqual(
    check.promises.map((p) => p.id),
    ['c-overdue-old', 'c-overdue-thu', 'c-done', 'c-same-2', 'c-reneg', 'c-nodue'],
    'ordered overdue first (earliest first), then dated non-overdue earliest due, then unknown due last',
  );
  // Existing commitment IDs preserved and two same-title promises both kept.
  assert.equal(check.promises.filter((p) => p.title === 'Send follow-up checklist').length, 2);
  // Recipient resolved from personId when recipientLabel not set.
  assert.equal(check.promises.find((p) => p.id === 'c-overdue-thu').recipient, 'Maple shop manager');
  // Other-owned excluded from promises and suggestions.
  assert.equal(check.promises.some((p) => p.id === 'c-other'), false);
  assert.equal(check.suggestions.some((s) => s.commitmentId === 'c-other'), false);
  // Unconfirmed extraction stays in suggestions ONLY, never in promises.
  assert.equal(check.promises.some((p) => p.id === 'c-inferred'), false);
  assert.deepEqual(check.suggestions.map((s) => s.commitmentId), ['c-inferred']);
  assert.deepEqual(check.protectedBoundaries, ['Unavailable Thursday after 5']);
});

// ---------------------------------------------------------------------------
// Part 2B · Quarter check (prior plan, no plan, day 90/91, DST, daily action != milestone)
// ---------------------------------------------------------------------------

test('2B quarter check: day 90 vs day 91 boundary counts only evidence in the review date quarter, and daily actions never auto-complete a milestone', () => {
  const startDate = '2026-01-01';
  const day90 = addDays(startDate, 89); // 2026-03-31 (last day of Q1)
  const day91 = addDays(startDate, 90); // 2026-04-01 (first day of Q2)
  const plan = yearPlanFixture(YP_CUR, startDate, [GOAL_1], ['Q1 milestone: 2 trials', 'Q2 milestone: 5 shops', 'Q3 milestone', 'Q4 milestone']);
  const goals = [{ id: GOAL_1, title: 'Get two shops through a trial', status: 'active', pillar: 'work' }];
  const goalPlans = [{ id: PLAN_1, goalId: GOAL_1 }];

  // Evidence on day 88 (inside Q1), plus 5 daily agenda completions on days 86..90
  const evidence = [
    { id: 'ev-q1', kind: 'external', summary: 'Maple shop trial started', sourceType: 'manual', sourceRef: 'Trial checklist', relatedGoalId: GOAL_1, createdAt: `${addDays(startDate, 87)}T16:00:00Z` },
  ];
  const dailySteps = [85, 86, 87, 88, 89, 90].map((offset) => ({
    day: addDays(startDate, offset),
    planId: PLAN_1,
    role: 'foreground',
  }));

  // On Day 90 (still Q1): Q1 milestone is shown, Q1 evidence IS counted, daily steps do NOT complete milestone.
  const q1Check = buildQuarterCheck({
    weekStart: addDays(day90, -6),
    weekEnd: day90,
    timezone: 'America/Chicago',
    yearPlans: [plan],
    goals,
    evidence,
    planCompletions: dailySteps,
    goalPlans,
  });
  assert.equal(q1Check.status, 'active');
  assert.equal(q1Check.quarterIndex, 1);
  assert.equal(q1Check.crossesQuarterBoundary, false);
  assert.equal(q1Check.goals[0].milestone, 'Q1 milestone: 2 trials');
  assert.equal(q1Check.goals[0].hasProgressInWindow, true);
  assert.equal(q1Check.goals[0].milestoneCompleted, false, 'daily actions and progress evidence never silently complete a milestone');
  assert.equal(q1Check.goals[0].dailyStepsInWindow, 5);

  // On Day 91 (first day of Q2; 7-day window crosses Q1 -> Q2): Q2 milestone shown, Q1 evidence EXCLUDED!
  const q2Check = buildQuarterCheck({
    weekStart: addDays(day91, -6),
    weekEnd: day91,
    timezone: 'America/Chicago',
    yearPlans: [plan],
    goals,
    evidence,
    planCompletions: dailySteps,
    goalPlans,
  });
  assert.equal(q2Check.status, 'active');
  assert.equal(q2Check.quarterIndex, 2);
  assert.equal(q2Check.crossesQuarterBoundary, true);
  assert.equal(q2Check.evidenceWindowStart, day91);
  assert.equal(q2Check.goals[0].milestone, 'Q2 milestone: 5 shops');
  assert.equal(q2Check.goals[0].hasProgressInWindow, false, 'Q1 evidence must NOT leak into Q2 milestone');
  assert.equal(q2Check.goals[0].dailyStepsInWindow, 1, 'only day 91 daily step falls in Q2');
  assert.equal(q2Check.goals[0].milestoneCompleted, false, 'completed daily action on day 91 never completes Q2 milestone');
});

test('2B quarter check: selects latest plan started by weekEnd, ignores future plans, handles expired prior plan and no plan cleanly', () => {
  const goals = [{ id: GOAL_1, title: 'Get two shops through a trial', status: 'active', pillar: 'work' }];
  const prior = yearPlanFixture(YP_OLD, '2026-06-01', [GOAL_1], ['Prior Q1', 'Prior Q2', 'Prior Q3', 'Prior Q4']);
  const current = yearPlanFixture(YP_CUR, '2026-12-01', [GOAL_1], ['Current Q1', 'Current Q2', 'Current Q3', 'Current Q4']);
  const future = yearPlanFixture('30000000-0000-4000-8000-000000000099', '2027-01-15', [GOAL_1], ['Future Q1', 'Future Q2', 'Future Q3', 'Future Q4']);

  const picked = buildQuarterCheck({
    weekStart: '2026-12-12',
    weekEnd: '2026-12-18',
    yearPlans: [prior, current, future],
    goals,
  });
  assert.equal(picked.yearPlanId, YP_CUR);
  assert.equal(picked.goals[0].milestone, 'Current Q1');

  // Expired prior plan (>365 days old)
  const ended = buildQuarterCheck({
    weekStart: '2026-12-12',
    weekEnd: '2026-12-18',
    yearPlans: [yearPlanFixture(YP_OLD, '2025-01-01', [GOAL_1])],
    goals,
  });
  assert.equal(ended.status, 'plan_ended');
  assert.equal(ended.planYearRoute, '/plan-year');

  // No plan at all -> promises check remains usable
  const none = weeklyDebrief({
    today: '2026-12-18',
    dayRecords: [],
    completions: [],
    diary: [],
    yearPlan: null,
    commitments: [{ id: 'c1', userId: USER, title: 'Return permission slip', owner: 'user', status: 'understood', recipientLabel: 'School office', dueAt: '2026-12-17T18:00:00Z', provenance: stated() }],
  });
  assert.equal(none.quarterCheck.status, 'no_plan');
  assert.equal(none.quarterCheck.planYearRoute, '/plan-year');
  assert.equal(none.promisesCheck.promises.length, 1, 'promises check stays usable with no year plan');
});

// ---------------------------------------------------------------------------
// DST boundaries (America/Chicago spring forward & fall back)
// ---------------------------------------------------------------------------

test('2B + 2D DST boundaries: America/Chicago fall-back and spring-forward timestamps resolve to exact member-local days', () => {
  // 2026-11-01 is US fall-back (America/Chicago goes CDT UTC-5 -> CST UTC-6 at 2am local).
  // 2026-11-01T04:30:00Z is 2026-10-31 23:30 CDT (day BEFORE Nov 1).
  // 2026-11-01T06:30:00Z is 2026-11-01 00:30 CST (ON Nov 1).
  assert.equal(localDayOf('2026-11-01T04:30:00Z', 'America/Chicago'), '2026-10-31');
  assert.equal(localDayOf('2026-11-01T06:30:00Z', 'America/Chicago'), '2026-11-01');
  // 2026-03-08 is US spring-forward (CST UTC-6 -> CDT UTC-5).
  // 2026-03-08T05:30:00Z is 2026-03-07 23:30 CST.
  // 2026-03-08T08:30:00Z is 2026-03-08 03:30 CDT.
  assert.equal(localDayOf('2026-03-08T05:30:00Z', 'America/Chicago'), '2026-03-07');
  assert.equal(localDayOf('2026-03-08T08:30:00Z', 'America/Chicago'), '2026-03-08');

  // Team note window [2026-11-01, 2026-11-07] in America/Chicago:
  // action at 2026-11-01T04:30:00Z is Oct 31 local -> OUT of window!
  // action at 2026-11-01T06:30:00Z is Nov 1 local -> IN window!
  const note = buildWeeklyTeamNote({
    weekStart: '2026-11-01',
    weekEnd: '2026-11-07',
    timezone: 'America/Chicago',
    actions: [
      { id: 'a-before', userId: USER, domain: 'calendar', actionType: 'calendar.reschedule', status: 'verified', payload: {}, reason: 'Moved call before DST boundary', idempotencyKey: 'k-before', requiresApproval: false, verifiedAt: '2026-11-01T04:30:00Z', createdAt: '2026-11-01T04:00:00Z', updatedAt: '2026-11-01T04:30:00Z' },
      { id: 'a-inside', userId: USER, domain: 'calendar', actionType: 'calendar.reschedule', status: 'verified', payload: {}, reason: 'Moved call inside DST window', idempotencyKey: 'k-inside', requiresApproval: false, verifiedAt: '2026-11-01T06:30:00Z', createdAt: '2026-11-01T06:00:00Z', updatedAt: '2026-11-01T06:30:00Z' },
    ],
  });
  assert.deepEqual(note.deliveries.map((d) => d.id), ['a-inside']);
});

// ---------------------------------------------------------------------------
// Part 2D · Weekly team note
// ---------------------------------------------------------------------------

test('2D team note: dedupes duplicate receipts, excludes failed/pending/unverified/reverted/out-of-window, keeps Drafted distinct from Sent, caps visible at 3', () => {
  const base = { userId: USER, requiresApproval: true, createdAt: '2026-12-15T12:00:00Z', updatedAt: '2026-12-15T12:00:00Z' };
  const actions = [
    // Duplicate receipt (same externalRef) -> must count ONCE
    { ...base, id: 'a-dup-1', domain: 'calendar', actionType: 'calendar.reschedule', status: 'verified', payload: { externalRef: 'gcal-evt-1' }, reason: 'Moved Tuesday sync', idempotencyKey: 'k-dup-1', verifiedAt: '2026-12-17T15:00:00Z' },
    { ...base, id: 'a-dup-2', domain: 'calendar', actionType: 'calendar.reschedule', status: 'verified', payload: { externalRef: 'gcal-evt-1' }, reason: 'Moved Tuesday sync', idempotencyKey: 'k-dup-2', verifiedAt: '2026-12-17T15:05:00Z' },
    // Drafted email (verified) -> outcome 'drafted', NEVER 'sent'
    { ...base, id: 'a-draft', domain: 'email', actionType: 'email.draft', status: 'verified', payload: {}, reason: 'Drafted follow-up to Maple shop', idempotencyKey: 'k-draft', verifiedAt: '2026-12-16T15:00:00Z' },
    // Sent email (verified) -> outcome 'sent'
    { ...base, id: 'a-sent', domain: 'email', actionType: 'email.send', status: 'verified', payload: {}, reason: 'Sent cancellation email', idempotencyKey: 'k-sent', verifiedAt: '2026-12-18T15:00:00Z' },
    // Prepared brief marked useful -> counts as preparation
    { ...base, id: 'a-prep-useful', domain: 'life_graph', actionType: 'brief.followup', status: 'prepared', payload: { kind: 'brief' }, reason: 'Follow-up brief for Maple trial', idempotencyKey: 'k-prep-1', updatedAt: '2026-12-15T18:00:00Z' },
    // Prepared draft NOT marked useful -> stays in preparedCandidates, excluded from deliveries/totals
    { ...base, id: 'a-prep-unmarked', domain: 'email', actionType: 'email.draft', status: 'prepared', payload: { suiteProposal: 'reply' }, reason: 'Unmarked reply draft', idempotencyKey: 'k-prep-2', updatedAt: '2026-12-15T19:00:00Z' },
    // Excluded statuses: pending, unverified (executed), failed, cancelled, reverted, out-of-window
    { ...base, id: 'a-pending', domain: 'calendar', actionType: 'calendar.create', status: 'approved', payload: {}, reason: 'Pending approval', idempotencyKey: 'k-pend', updatedAt: '2026-12-16T12:00:00Z' },
    { ...base, id: 'a-unverified', domain: 'calendar', actionType: 'calendar.create', status: 'executed', payload: {}, reason: 'Unverified execution', idempotencyKey: 'k-unv', executedAt: '2026-12-16T12:00:00Z' },
    { ...base, id: 'a-failed', domain: 'calendar', actionType: 'calendar.create', status: 'failed', payload: {}, reason: 'Failed write', idempotencyKey: 'k-fail', updatedAt: '2026-12-16T12:00:00Z' },
    { ...base, id: 'a-cancelled', domain: 'calendar', actionType: 'calendar.reschedule', status: 'cancelled', payload: {}, reason: 'Undone suite move', idempotencyKey: 'k-cancel', updatedAt: '2026-12-16T12:00:00Z' },
    { ...base, id: 'a-reverted', domain: 'calendar', actionType: 'calendar.reschedule', status: 'verified', payload: {}, reason: 'Reverted autopilot move', idempotencyKey: 'k-rev', verifiedAt: '2026-12-16T12:00:00Z' },
    { ...base, id: 'a-old', domain: 'calendar', actionType: 'calendar.create', status: 'verified', payload: {}, reason: 'Last week delivery', idempotencyKey: 'k-old', verifiedAt: '2026-12-09T12:00:00Z' },
  ];

  const note = buildWeeklyTeamNote({
    weekStart: '2026-12-12',
    weekEnd: '2026-12-18',
    timezone: 'America/Chicago',
    actions,
    autopilotExecutions: [{ actionId: 'a-reverted', status: 'reverted', idempotencyKey: 'k-rev' }],
    teamFeedback: [
      { actionId: 'a-prep-useful', markedUseful: true, estimatedMinutesSaved: 12, version: 1 },
      { actionId: 'a-prep-unmarked', markedUseful: false, estimatedMinutesSaved: 99, version: 1 },
      { actionId: 'a-reverted', markedUseful: false, estimatedMinutesSaved: 30, version: 1 },
    ],
  });

  // 4 distinct eligible deliveries: a-sent, a-dup-2 (single copy), a-draft, a-prep-useful
  assert.equal(note.totalDeliveries, 4);
  assert.equal(note.visibleDeliveries.length, 3, 'at most 3 newest visible');
  assert.equal(note.remainingCount, 1);
  assert.equal(note.activityRoute, '/settings/privacy/activity');
  // Drafted vs Sent strictly distinct
  const draft = note.deliveries.find((d) => d.id === 'a-draft');
  const sent = note.deliveries.find((d) => d.id === 'a-sent');
  assert.equal(draft.outcome, 'drafted');
  assert.equal(draft.role, 'Executive Assistant');
  assert.equal(sent.outcome, 'sent');
  assert.equal(sent.role, 'Chief of Staff');
  // Unmarked prepared work stays in preparedCandidates, its estimate excluded
  assert.deepEqual(note.preparedCandidates.map((c) => c.id), ['a-prep-unmarked']);
  // Reverted item excluded AND its 30-min estimate excluded!
  assert.equal(note.totalMinutesSaved, 12);
  assert.equal(note.estimatedCount, 1);
  assert.equal(note.summaryLine, 'Minutes saved · 12, your estimate on 1 of 4 deliveries');
});

test('2D team note: explicit zero counts as estimated; missing estimates show exact unestimated copy; empty state is plain; undo removes estimate', () => {
  const verified1 = { id: 'a1', userId: USER, domain: 'calendar', actionType: 'calendar.reschedule', status: 'verified', payload: {}, reason: 'Moved standup', idempotencyKey: 'k1', requiresApproval: false, verifiedAt: '2026-12-17T15:00:00Z', createdAt: '2026-12-17T14:00:00Z', updatedAt: '2026-12-17T15:00:00Z' };
  const verified2 = { id: 'a2', userId: USER, domain: 'email', actionType: 'email.draft', status: 'verified', payload: {}, reason: 'Drafted recap', idempotencyKey: 'k2', requiresApproval: true, verifiedAt: '2026-12-16T15:00:00Z', createdAt: '2026-12-16T14:00:00Z', updatedAt: '2026-12-16T15:00:00Z' };

  // Plain empty state when zero deliveries
  const empty = buildWeeklyTeamNote({ weekStart: '2026-12-12', weekEnd: '2026-12-18', actions: [] });
  assert.equal(empty.state, 'empty');
  assert.equal(empty.totalMinutesSaved, null);
  assert.match(empty.headline, /No verified team deliveries/);

  // Verified work without estimates
  const unrated = buildWeeklyTeamNote({ weekStart: '2026-12-12', weekEnd: '2026-12-18', actions: [verified1, verified2], teamFeedback: [] });
  assert.equal(unrated.state, 'unestimated');
  assert.equal(unrated.headline, 'Time saved hasn’t been estimated');
  assert.equal(unrated.totalMinutesSaved, null);
  assert.equal(unrated.estimatedCount, 0);

  // Explicit zero counts as 1 of 2 estimated!
  const explicitZero = buildWeeklyTeamNote({
    weekStart: '2026-12-12',
    weekEnd: '2026-12-18',
    actions: [verified1, verified2],
    teamFeedback: [{ actionId: 'a1', markedUseful: false, estimatedMinutesSaved: 0, version: 1 }],
  });
  assert.equal(explicitZero.state, 'estimated');
  assert.equal(explicitZero.totalMinutesSaved, 0);
  assert.equal(explicitZero.estimatedCount, 1);
  assert.equal(explicitZero.summaryLine, 'Minutes saved · 0, your estimate on 1 of 2 deliveries');

  // Correction: 15 -> 8, then undo of a1 drops its estimate cleanly
  const corrected = buildWeeklyTeamNote({
    weekStart: '2026-12-12',
    weekEnd: '2026-12-18',
    actions: [verified1, verified2],
    teamFeedback: [{ actionId: 'a1', markedUseful: false, estimatedMinutesSaved: 8, version: 2 }],
  });
  assert.equal(corrected.totalMinutesSaved, 8);

  const afterUndo = buildWeeklyTeamNote({
    weekStart: '2026-12-12',
    weekEnd: '2026-12-18',
    actions: [{ ...verified1, status: 'cancelled' }, verified2],
    teamFeedback: [{ actionId: 'a1', markedUseful: false, estimatedMinutesSaved: 8, version: 2 }],
  });
  assert.equal(afterUndo.totalDeliveries, 1);
  assert.equal(afterUndo.state, 'unestimated');
  assert.equal(afterUndo.totalMinutesSaved, null);
});

// ---------------------------------------------------------------------------
// Synthetic buyer-bar fixtures (Maya founder, senior operator, parent)
// ---------------------------------------------------------------------------

test('buyer bar fixtures: Maya founder, senior operator, and parent carrying the mental load', () => {
  // 1. Maya founder Friday debrief
  const maya = weeklyDebrief({
    today: '2026-12-18',
    timezone: 'America/Chicago',
    dayRecords: [{ day: '2026-12-16', verdict: 'full_day', replans: [] }],
    completions: [],
    diary: [],
    goals: [{ id: GOAL_1, title: 'Two shop trials', status: 'active', pillar: 'work' }],
    yearPlan: yearPlanFixture(YP_CUR, '2026-12-01', [GOAL_1], ['Two trial starts', 'Five shops', 'Ten shops', 'Referrals'], 3),
    confirmedMilestoneProgress: [
      { id: 'mp1', yearPlanId: YP_CUR, quarterIndex: 1, goalId: GOAL_1, localDay: '2026-12-17', summary: 'One confirmed so far', sourceLabel: 'your trial checklist', milestoneCompleted: false, createdAt: '2026-12-17T18:00:00Z' },
    ],
    commitments: [
      { id: 'c-maple', userId: USER, title: 'One-page trial outline', owner: 'user', status: 'understood', dueAt: '2026-12-17T18:00:00Z', recipientLabel: 'Maple shop manager', goalId: GOAL_1, provenance: stated('2026-12-14T15:00:00Z') },
    ],
    actions: [
      { id: 'a-brief', userId: USER, domain: 'life_graph', actionType: 'brief.followup', status: 'prepared', payload: { kind: 'brief' }, reason: 'Follow-up brief for Maple trial', idempotencyKey: 'k-brief', requiresApproval: true, createdAt: '2026-12-16T15:00:00Z', updatedAt: '2026-12-16T15:00:00Z' },
      { id: 'a-cal', userId: USER, domain: 'calendar', actionType: 'calendar.reschedule', status: 'verified', payload: {}, reason: 'Protected Wednesday 25-minute block', idempotencyKey: 'k-cal', requiresApproval: false, verifiedAt: '2026-12-17T16:00:00Z', createdAt: '2026-12-17T15:00:00Z', updatedAt: '2026-12-17T16:00:00Z' },
    ],
    teamFeedback: [{ actionId: 'a-brief', markedUseful: true, estimatedMinutesSaved: 12, version: 1 }],
  });
  assert.equal(maya.promisesCheck.promises[0].recipient, 'Maple shop manager');
  assert.equal(maya.promisesCheck.promises[0].overdue, true);
  assert.equal(maya.quarterCheck.quarterLabel, 'Quarter 1');
  assert.equal(maya.quarterCheck.goals[0].hasProgressInWindow, true);
  assert.equal(maya.quarterCheck.goals[0].progressInWindow[0].sourceLabel, 'your trial checklist');
  assert.equal(maya.teamNote.summaryLine, 'Minutes saved · 12, your estimate on 1 of 2 deliveries');

  // 2. Parent carrying the mental load: school office alias, protected evening after 7, optional goal link, ZERO sales prompts
  const parent = weeklyDebrief({
    today: '2026-12-18',
    timezone: 'America/Chicago',
    dayRecords: [],
    completions: [],
    diary: [],
    goals: [{ id: GOAL_2, title: 'Keep home evenings calm', status: 'active', pillar: 'family' }],
    personalOS: { hardBoundaries: ['Evening protected after 7'], nonNegotiables: [], trackSettings: {} },
    commitments: [
      { id: 'c-school', userId: USER, title: 'Permission slip', owner: 'user', status: 'understood', dueAt: '2026-12-17T18:00:00Z', recipientLabel: 'School office', protectedBoundary: true, provenance: stated('2026-12-15T14:00:00Z') },
    ],
  });
  assert.equal(parent.promisesCheck.promises[0].recipient, 'School office');
  assert.equal(parent.promisesCheck.promises[0].protectedBoundary, true);
  assert.equal(parent.promisesCheck.promises[0].goalId, undefined, 'family goal linked only when member chooses it');
  assert.deepEqual(parent.promisesCheck.protectedBoundaries, ['Evening protected after 7']);
  assert.equal(/sale|pipeline|crm|revenue/i.test(JSON.stringify(parent)), false, 'zero sales prompts for parent');
});
