// Part 2A database proofs (migration 0119) on the REAL migration chain:
//   * apm_service_save_next_action creates an OPEN next action with optional goal/project link;
//   * double tap / retry with the same (user_id, request_id) produces at most ONE row (replayed: true);
//   * cross-account goal_id and project_id references are rejected at the DB boundary;
//   * project/goal mismatch is rejected; project without explicit goal inherits its goal_id;
//   * authenticated/anon cannot call the service RPC or write public.next_actions directly;
//   * audit_events records next_action.created with IDs only (never user text);
//   * public.next_actions remains registered for export and erasure.
import test from 'node:test';
import assert from 'node:assert/strict';
import { realChain, rejects, U } from './helpers/real-chain.mjs';

let h;
const A = U(311);
const B = U(312);
const REQ_1 = '11111111-1111-4111-8111-111111111201';
const REQ_2 = '11111111-1111-4111-8111-111111111202';
const REQ_3 = '11111111-1111-4111-8111-111111111203';
const REQ_4 = '11111111-1111-4111-8111-111111111204';

test.before(async () => {
  h = await realChain();
  await h.admin(
    "insert into auth.users (id, email) values ($1, 'maya@example.test'), ($2, 'other@example.test')",
    [A, B],
  );
});

const svcSave = (userId, reqId, title, goalId = null, projectId = null, minutes = 25) =>
  h.service(
    'select public.apm_service_save_next_action($1, $2, $3, $4, $5, $6) as r',
    [userId, reqId, title, goalId, projectId, minutes],
  ).then((res) => res.rows[0].r);

const makeGoal = (userId, title) =>
  h.admin(
    "insert into public.goals (user_id, title, status, health, priority, provenance_kind, source_type) values ($1, $2, 'active', 'on_track', 1, 'stated', 'manual') returning id",
    [userId, title],
  ).then((res) => res.rows[0].id);

const makeProject = (userId, goalId, title) =>
  h.admin(
    "insert into public.projects (user_id, goal_id, title, objective, status, foreground) values ($1, $2, $3, $3, 'active', true) returning id",
    [userId, goalId, title],
  ).then((res) => res.rows[0].id);

test('0119: idempotent save produces at most one open next action under double tap and retry', async () => {
  const goalA = await makeGoal(A, 'Get two shops through a trial');
  const first = await svcSave(A, REQ_1, 'Annotate a one-page reconciliation sample (Wednesday 10:30)', goalA, null, 25);
  assert.equal(first.replayed, false);
  assert.equal(first.action.status, 'open');
  assert.equal(first.action.goal_id, goalA);
  assert.equal(first.action.estimated_minutes, 25);

  const replay = await svcSave(A, REQ_1, 'Annotate a one-page reconciliation sample (Wednesday 10:30)', goalA, null, 25);
  assert.equal(replay.replayed, true);
  assert.equal(replay.action.id, first.action.id);

  const count = (await h.admin('select count(*)::int as n from public.next_actions where user_id = $1 and request_id = $2', [A, REQ_1])).rows[0].n;
  assert.equal(count, 1, 'double tap / retry creates at most one row');

  // Audit event stores IDs only — never the member's action title.
  const audits = (await h.admin(
    "select event_type, object_type, object_id, metadata from public.audit_events where user_id = $1 and event_type = 'next_action.created'",
    [A],
  )).rows;
  assert.equal(audits.length, 1, 'replay does not duplicate the audit row');
  assert.equal(audits[0].object_id, first.action.id);
  assert.equal(JSON.stringify(audits[0].metadata).includes('reconciliation'), false, 'audit metadata never stores user text');
});

test('0119: rejects cross-account goal/project references and mismatched goal+project links', async () => {
  const goalA1 = await makeGoal(A, 'Run first shift handoff');
  const goalA2 = await makeGoal(A, 'Protect bedtime after 7');
  const projA1 = await makeProject(A, goalA1, 'Shift handoff checklist');
  const goalB = await makeGoal(B, 'Other account goal');
  const projB = await makeProject(B, goalB, 'Other account project');

  await rejects(svcSave(A, REQ_2, 'Send checklist to shift lead', goalB, null, 20), /loop_goal_not_found/);
  await rejects(svcSave(A, REQ_2, 'Send checklist to shift lead', null, projB, 20), /loop_project_not_found/);
  await rejects(svcSave(A, REQ_2, 'Send checklist to shift lead', goalA2, projA1, 20), /loop_invalid_request/);

  // Valid project without explicit goal inherits the project's own goal_id.
  const saved = await svcSave(A, REQ_2, 'Verify the handoff checklist with the shift lead Friday', null, projA1, 20);
  assert.equal(saved.replayed, false);
  assert.equal(saved.action.project_id, projA1);
  assert.equal(saved.action.goal_id, goalA1);

  // Standalone decision (no goal or project) also works cleanly.
  const standalone = await svcSave(A, REQ_3, 'Sign and pack the school permission slip at lunch', null, null, 10);
  assert.equal(standalone.replayed, false);
  assert.equal(standalone.action.goal_id, null);
  assert.equal(standalone.action.status, 'open');

  // Invalid minutes or blank title rejected.
  await rejects(svcSave(A, REQ_4, '   ', null, null, 15), /loop_invalid_request/);
  await rejects(svcSave(A, REQ_4, 'Send the slip', null, null, 999), /loop_invalid_request/);
});

test('0119: only service_role may call the save RPC; next_actions stays non-writable by clients and stays in data_rights', async () => {
  await rejects(
    h.as(A, "select public.apm_service_save_next_action($1, $2, 'Send email', null, null, 15)", [A, REQ_4]),
    /permission denied/,
  );
  await rejects(
    h.asRole('anon', null, "select public.apm_service_save_next_action($1, $2, 'Send email', null, null, 15)", [A, REQ_4]),
    /permission denied/,
  );
  await rejects(
    h.as(A, "insert into public.next_actions (user_id, title, status) values ($1, 'Forged done', 'done')", [A]),
    /permission denied/,
  );
  const reg = (await h.admin(
    "select 1 from private.data_rights_tables where table_schema = 'public' and table_name = 'next_actions' and user_column = 'user_id'",
  )).rows;
  assert.equal(reg.length, 1);
});
