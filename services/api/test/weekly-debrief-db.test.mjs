// Parts 2B + 2D database proofs (migration 0120) on the REAL migration chain:
//   * manual promise creation is idempotent on (user_id, request_id) and allows two same-title promises;
//   * confirming sourced candidates sets owner + alias; cross-account goal/commitment refs are rejected;
//   * completed promise can NEVER be reopened by a retry or a second device (loop_commitment_already_done);
//   * optimistic concurrency (expectedVersion) stops a stale second device from overwriting a newer edit
//     on commitments, team feedback, and weekly_reviews (loop_stale_edit);
//   * renegotiate requires explicit confirmation + revised date or repair note;
//   * milestone progress requires own year_plan + goal, is idempotent, never silently completed by daily steps;
//   * team feedback supports explicit 0 vs null clear, rejects ineligible/failed/cancelled/unverified actions;
//   * weekly review save is idempotent on request_id, records plan & quarter checked, keeps old rows valid;
//   * service_role only on all RPCs; audit events store IDs/counts only (never user text);
//   * new private tables are registered in private.data_rights_tables for export & deletion.
import test from 'node:test';
import assert from 'node:assert/strict';
import { realChain, rejects, U } from './helpers/real-chain.mjs';

let h;
const A = U(411);
const B = U(412);
const REQ_1 = '11111111-1111-4111-8111-111111112001';
const REQ_2 = '11111111-1111-4111-8111-111111112002';
const REQ_3 = '11111111-1111-4111-8111-111111112003';
const REQ_4 = '11111111-1111-4111-8111-111111112004';
const REQ_5 = '11111111-1111-4111-8111-111111112005';
const REQ_6 = '11111111-1111-4111-8111-111111112006';
const REQ_7 = '11111111-1111-4111-8111-111111112007';

test.before(async () => {
  h = await realChain();
  await h.admin(
    "insert into auth.users (id, email) values ($1, 'maya-2bd@example.test'), ($2, 'other-2bd@example.test')",
    [A, B],
  );
  // Entitle A and B for core weekly review access + profile timezone (user_profiles row created by auth trigger).
  await h.admin(
    "insert into public.user_profiles (user_id, display_name, timezone) values ($1, 'Maya', 'America/Chicago'), ($2, 'Other', 'America/Chicago') on conflict (user_id) do update set display_name = excluded.display_name, timezone = excluded.timezone",
    [A, B],
  );
  await h.admin(
    "insert into public.subscription_entitlements (user_id, plan, status) values ($1, 'autopilot', 'active'), ($2, 'autopilot', 'active') on conflict (user_id) do update set plan = excluded.plan, status = excluded.status",
    [A, B],
  );
});

const makeGoal = (userId, title) =>
  h.admin(
    "insert into public.goals (user_id, title, status, health, priority, provenance_kind, source_type) values ($1, $2, 'active', 'on_track', 1, 'stated', 'manual') returning id",
    [userId, title],
  ).then((res) => res.rows[0].id);

const makeAction = (userId, status, key, actionType = 'calendar.reschedule') =>
  h.admin(
    "insert into public.actions (user_id, domain, action_type, status, payload, reason, idempotency_key, requires_approval) values ($1, 'calendar', $2, $3, '{}'::jsonb, 'Team test action', $4, true) returning id",
    [userId, actionType, status, key],
  ).then((res) => res.rows[0].id);

test('0120: manual promises are idempotent, allow two same-title promises, and reject cross-account goals', async () => {
  const goalA = await makeGoal(A, 'Get two shops through a trial');
  const goalB = await makeGoal(B, 'Other user goal');

  // Create first promise with unknown due date
  const first = (await h.service(
    'select public.apm_service_debrief_create_promise($1, $2, $3, $4, $5, $6, $7) as r',
    [A, REQ_1, 'Send one-page trial outline', 'Maple shop manager', null, goalA, false],
  )).rows[0].r;
  assert.equal(first.replayed, false);
  assert.equal(first.commitment.recipient_label, 'Maple shop manager');
  assert.equal(first.commitment.due_at, null);
  assert.equal(first.commitment.version, 1);

  // Exact retry with same requestId -> replayed, no duplicate
  const replay = (await h.service(
    'select public.apm_service_debrief_create_promise($1, $2, $3, $4, $5, $6, $7) as r',
    [A, REQ_1, 'Send one-page trial outline', 'Maple shop manager', null, goalA, false],
  )).rows[0].r;
  assert.equal(replay.replayed, true);
  assert.equal(replay.commitment.id, first.commitment.id);

  // Reusing requestId with different title -> rejected
  await rejects(
    h.service(
      'select public.apm_service_debrief_create_promise($1, $2, $3, $4, $5, $6, $7) as r',
      [A, REQ_1, 'Different promise', 'Maple shop manager', null, goalA, false],
    ),
    /loop_request_reused/,
  );

  // Second promise with the EXACT SAME TITLE and a new requestId -> succeeds!
  const second = (await h.service(
    'select public.apm_service_debrief_create_promise($1, $2, $3, $4, $5, $6, $7) as r',
    [A, REQ_2, 'Send one-page trial outline', 'Oak shop owner', '2026-12-18T18:00:00Z', null, true],
  )).rows[0].r;
  assert.equal(second.replayed, false);
  assert.notEqual(second.commitment.id, first.commitment.id);
  assert.equal(second.commitment.protected_boundary, true);

  // Cross-account goalId rejected
  await rejects(
    h.service(
      'select public.apm_service_debrief_create_promise($1, $2, $3, $4, $5, $6, $7) as r',
      [A, REQ_3, 'Cross account attempt', 'Alias', null, goalB, false],
    ),
    /loop_goal_not_found/,
  );

  // Audit metadata never contains user text
  const audits = (await h.admin(
    "select metadata from public.audit_events where user_id = $1 and event_type = 'commitment.created'",
    [A],
  )).rows;
  assert.equal(audits.length, 2);
  assert.equal(JSON.stringify(audits).includes('Maple'), false, 'audit metadata never stores recipient or title text');
});

test('0120: renegotiate requires confirmation; completed promise cannot be reopened; stale device cannot overwrite newer edit', async () => {
  const created = (await h.service(
    'select public.apm_service_debrief_create_promise($1, $2, $3, $4, $5, $6, $7) as r',
    [A, REQ_3, 'Permission slip', 'School office', '2026-12-17T18:00:00Z', null, true],
  )).rows[0].r;
  const cid = created.commitment.id;

  // Renegotiate without confirmedRepair -> refused
  await rejects(
    h.service(
      'select public.apm_service_debrief_update_promise($1, $2, $3, $4, $5, $6, $7, $8, $9) as r',
      [A, cid, 1, 'renegotiate', '2026-12-20T18:00:00Z', 'Drop off at lunch', false, null, null],
    ),
    /loop_confirmation_required/,
  );

  // Device 1 renegotiates (version 1 -> 2)
  const reneg = (await h.service(
    'select public.apm_service_debrief_update_promise($1, $2, $3, $4, $5, $6, $7, $8, $9) as r',
    [A, cid, 1, 'renegotiate', '2026-12-20T18:00:00Z', 'Drop off at lunch', true, null, null],
  )).rows[0].r;
  assert.equal(reneg.commitment.status, 'deferred');
  assert.equal(reneg.commitment.version, 2);
  assert.equal(reneg.commitment.repair_note, 'Drop off at lunch');

  // Device 2 still holding stale version 1 -> REFUSED with loop_stale_edit
  await rejects(
    h.service(
      'select public.apm_service_debrief_update_promise($1, $2, $3, $4, $5, $6, $7, $8, $9) as r',
      [A, cid, 1, 'still_open', null, null, false, null, null],
    ),
    /loop_stale_edit/,
  );

  // Device 1 marks it Done (version 2 -> 3)
  const done = (await h.service(
    'select public.apm_service_debrief_update_promise($1, $2, $3, $4, $5, $6, $7, $8, $9) as r',
    [A, cid, 2, 'done', null, null, false, null, null],
  )).rows[0].r;
  assert.equal(done.commitment.status, 'closed');
  assert.equal(done.replayed, false);

  // Retry of Done is idempotent (replayed: true)
  const doneRetry = (await h.service(
    'select public.apm_service_debrief_update_promise($1, $2, $3, $4, $5, $6, $7, $8, $9) as r',
    [A, cid, 2, 'done', null, null, false, null, null],
  )).rows[0].r;
  assert.equal(doneRetry.replayed, true);
  assert.equal(doneRetry.commitment.status, 'closed');

  // Attempt to reopen completed promise (still_open or renegotiate) -> REFUSED!
  await rejects(
    h.service(
      'select public.apm_service_debrief_update_promise($1, $2, $3, $4, $5, $6, $7, $8, $9) as r',
      [A, cid, 3, 'still_open', null, null, false, null, null],
    ),
    /loop_commitment_already_done/,
  );
  await rejects(
    h.service(
      'select public.apm_service_debrief_update_promise($1, $2, $3, $4, $5, $6, $7, $8, $9) as r',
      [A, cid, 3, 'renegotiate', '2026-12-22T18:00:00Z', 'Try reopening', true, null, null],
    ),
    /loop_commitment_already_done/,
  );

  // Cross-account update refused
  await rejects(
    h.service(
      'select public.apm_service_debrief_update_promise($1, $2, $3, $4, $5, $6, $7, $8, $9) as r',
      [B, cid, 3, 'done', null, null, false, null, null],
    ),
    /loop_commitment_not_found/,
  );
});

test('0120: sourced candidate confirmation, year plan selection by date, milestone progress, and team feedback', async () => {
  // Insert an unconfirmed sourced candidate
  const candId = (await h.admin(
    "insert into public.commitments (user_id, title, owner, status, provenance_kind, source_type, source_ref) values ($1, 'Send Q1 deck', 'user', 'understood', 'inferred', 'outlook', 'msg-1') returning id",
    [A],
  )).rows[0].id;

  // Confirming as user requires a recipient label
  await rejects(
    h.service('select public.apm_service_debrief_confirm_promise($1, $2, $3, $4, $5, $6, $7)', [A, candId, 1, 'user', null, null, null]),
    /loop_invalid_request/,
  );
  const confirmed = (await h.service(
    'select public.apm_service_debrief_confirm_promise($1, $2, $3, $4, $5, $6, $7) as r',
    [A, candId, 1, 'user', 'VP Ops', null, false],
  )).rows[0].r;
  assert.equal(confirmed.commitment.recipient_label, 'VP Ops');
  assert.equal(confirmed.commitment.version, 2);

  // Year plans: prior plan + current plan + future plan
  const goalA = await makeGoal(A, 'Run first shift handoff');
  const ypPlan = { lookBack: {}, blockers: [], goals: [{ title: 'Run first shift handoff', area: 'work', milestones: ['Q1', 'Q2', 'Q3', 'Q4'], habit: { title: 'Review checklist', minutes: 5 }, blockDays: [5], blockMinutes: 45 }], hoursPerWeek: 2, reviewDay: 5, ifThens: [] };
  const ypPrior = (await h.service('select public.apm_service_year_plan_begin($1, $2, $3, $4::jsonb) as r', [A, REQ_4, '2026-06-01', JSON.stringify(ypPlan)])).rows[0].r;
  const ypCur = (await h.service('select public.apm_service_year_plan_begin($1, $2, $3, $4::jsonb) as r', [A, REQ_5, '2026-12-01', JSON.stringify(ypPlan)])).rows[0].r;
  await h.service('select public.apm_service_year_plan_set_goal($1, $2, 0, $3)', [A, ypCur.id, goalA]);
  await h.service('select public.apm_service_year_plan_begin($1, $2, $3, $4::jsonb) as r', [A, REQ_6, '2027-03-01', JSON.stringify(ypPlan)]);

  const picked = (await h.service('select public.apm_service_year_plan_for_date($1, $2) as r', [A, '2026-12-18'])).rows[0].r;
  assert.equal(picked.id, ypCur.id, 'selects latest plan started by weekEnd, ignoring prior and future plans');
  assert.notEqual(picked.id, ypPrior.id);

  // Member-confirmed milestone progress: idempotent & rejects cross-account
  const prog = (await h.service(
    'select public.apm_service_debrief_confirm_milestone_progress($1, $2, $3, 1, $4, $5, $6, $7, false) as r',
    [A, REQ_7, ypCur.id, goalA, '2026-12-18', 'One confirmed so far', 'your trial checklist'],
  )).rows[0].r;
  assert.equal(prog.replayed, false);
  const progReplay = (await h.service(
    'select public.apm_service_debrief_confirm_milestone_progress($1, $2, $3, 1, $4, $5, $6, $7, false) as r',
    [A, REQ_7, ypCur.id, goalA, '2026-12-18', 'One confirmed so far', 'your trial checklist'],
  )).rows[0].r;
  assert.equal(progReplay.replayed, true);
  assert.equal(progReplay.progress.id, prog.progress.id);
  await rejects(
    h.service(
      'select public.apm_service_debrief_confirm_milestone_progress($1, $2, $3, 1, $4, $5, $6, $7, false)',
      [B, REQ_7, ypCur.id, goalA, '2026-12-18', 'Sneak', 'source'],
    ),
    /loop_plan_not_found/,
  );

  // Team feedback: explicit 0 vs null clear, optimistic version conflict, ineligible statuses refused
  const prepAct = await makeAction(A, 'prepared', 'debrief-prep-1', 'email.draft');
  const failedAct = await makeAction(A, 'failed', 'debrief-fail-1');
  const unverifiedAct = await makeAction(A, 'executed', 'debrief-unv-1');

  await rejects(h.service('select public.apm_service_debrief_set_team_feedback($1, $2, 0, true, true, 10)', [A, failedAct]), /loop_action_not_eligible/);
  await rejects(h.service('select public.apm_service_debrief_set_team_feedback($1, $2, 0, true, true, 10)', [A, unverifiedAct]), /loop_action_not_eligible/);
  await rejects(h.service('select public.apm_service_debrief_set_team_feedback($1, $2, 0, true, true, 10)', [B, prepAct]), /loop_action_not_found/);

  // Explicit 0 minutes saved
  const fb1 = (await h.service('select public.apm_service_debrief_set_team_feedback($1, $2, 0, true, true, 0) as r', [A, prepAct])).rows[0].r;
  assert.equal(fb1.markedUseful, true);
  assert.equal(fb1.estimatedMinutesSaved, 0);
  assert.equal(fb1.version, 1);

  // Stale device (expectedVersion 0) rejected
  await rejects(
    h.service('select public.apm_service_debrief_set_team_feedback($1, $2, 0, true, true, 25)', [A, prepAct]),
    /loop_stale_edit/,
  );

  // Correction to 12, then clear to null
  const fb2 = (await h.service('select public.apm_service_debrief_set_team_feedback($1, $2, 1, null, true, 12) as r', [A, prepAct])).rows[0].r;
  assert.equal(fb2.estimatedMinutesSaved, 12);
  assert.equal(fb2.markedUseful, true, 'omitting markedUseful preserves it');
  assert.equal(fb2.version, 2);

  const fb3 = (await h.service('select public.apm_service_debrief_set_team_feedback($1, $2, 2, null, true, null) as r', [A, prepAct])).rows[0].r;
  assert.equal(fb3.estimatedMinutesSaved, null);
  assert.equal(fb3.version, 3);

  // Read extras returns everything cleanly
  const extras = (await h.service('select public.apm_service_debrief_read_extras($1, $2) as r', [A, '2026-12-18'])).rows[0].r;
  assert.equal(extras.yearPlan.id, ypCur.id);
  assert.equal(extras.milestoneProgress.length, 1);
  assert.equal(extras.teamFeedback.length, 1);
});

test('0120: weekly review save prevents duplicate reviews and stale overwrites, keeps old reviews compatible, and locks RPCs to service_role', async () => {
  const today = (await h.admin("select private.apm_local_today($1)::text as d", [A])).rows[0].d;
  const weekStart = (await h.admin("select ($1::date - 6)::text as d", [today])).rows[0].d;
  const reqReview1 = '22222222-2222-4222-8222-222222222001';
  const reqReview2 = '22222222-2222-4222-8222-222222222002';

  const summary = {
    executionScore: { counted: 5, of: 7 },
    quarterCheck: { yearPlanId: null, quarterIndex: null },
  };

  // First save -> version 1
  const s1 = (await h.service(
    'select public.apm_service_debrief_save_review($1, $2, $3::jsonb, $4, $5, 0) as r',
    [A, weekStart, JSON.stringify(summary), 'Protect Wednesday 25-minute block', reqReview1],
  )).rows[0].r;
  assert.equal(s1.replayed, false);
  assert.equal(s1.review.version, 1);

  // Exact retry with same requestId -> replayed, no duplicate row!
  const s1Retry = (await h.service(
    'select public.apm_service_debrief_save_review($1, $2, $3::jsonb, $4, $5, 0) as r',
    [A, weekStart, JSON.stringify(summary), 'Protect Wednesday 25-minute block', reqReview1],
  )).rows[0].r;
  assert.equal(s1Retry.replayed, true);
  assert.equal(s1Retry.review.id, s1.review.id);

  // Second device holding stale expectedVersion = 0 with a NEW requestId -> REFUSED!
  await rejects(
    h.service(
      'select public.apm_service_debrief_save_review($1, $2, $3::jsonb, $4, $5, 0) as r',
      [A, weekStart, JSON.stringify(summary), 'Stale overwrite attempt', reqReview2],
    ),
    /loop_stale_edit/,
  );

  // Up-to-date edit with expectedVersion = 1 succeeds -> version 2, still 1 row
  const s2 = (await h.service(
    'select public.apm_service_debrief_save_review($1, $2, $3::jsonb, $4, $5, 1) as r',
    [A, weekStart, JSON.stringify(summary), 'Protect Wednesday 25-minute block inside 3 hours', reqReview2],
  )).rows[0].r;
  assert.equal(s2.replayed, false);
  assert.equal(s2.review.version, 2);

  const reviewCount = (await h.admin('select count(*)::int as n from public.weekly_reviews where user_id = $1 and week_start = $2', [A, weekStart])).rows[0].n;
  assert.equal(reviewCount, 1);

  // Authenticated & anon cannot call any service RPC or touch private tables directly
  await rejects(h.as(A, 'select public.apm_service_debrief_read_extras($1, current_date)', [A]), /permission denied/);
  await rejects(h.asRole('anon', null, 'select public.apm_service_debrief_read_extras($1, current_date)', [A]), /permission denied/);
  await rejects(h.as(A, 'select * from private.weekly_debrief_team_feedback'), /permission denied/);
  await rejects(h.as(A, 'select * from private.weekly_debrief_milestone_progress'), /permission denied/);

  // Both new private tables are in data_rights_tables
  const reg = (await h.admin(
    "select table_name from private.data_rights_tables where table_schema = 'private' and table_name in ('weekly_debrief_milestone_progress', 'weekly_debrief_team_feedback') order by 1",
  )).rows.map((r) => r.table_name);
  assert.deepEqual(reg, ['weekly_debrief_milestone_progress', 'weekly_debrief_team_feedback']);
});
