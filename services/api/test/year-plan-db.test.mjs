// Plan your year (0118) on the REAL migration chain: one row per (member, request) so a retried
// save replays instead of doubling; goals are recorded in order, only the member's own goal, at
// most three; the latest plan reads back; only the service role reaches any of it; export and
// erase reach the table.
import test from 'node:test';
import assert from 'node:assert/strict';
import { realChain, rejects, U } from './helpers/real-chain.mjs';

let h;
const A = U(301); const B = U(302);
const REQ = '11111111-1111-4111-8111-111111111111';
test.before(async () => {
  h = await realChain();
  await h.admin(`insert into auth.users (id, email) values ($1, 'a@example.test'), ($2, 'b@example.test')`, [A, B]);
});
const svc = async (sql, args) => (await h.service(sql, args)).rows[0].r;
const goal = async (user, title) => (await h.admin(`insert into public.goals (user_id, title, status, health, priority, provenance_kind, source_type) values ($1, $2, 'active', 'unknown', 3, 'stated', 'manual') returning id`, [user, title])).rows[0].id;
const begin = (user, req, plan = { goals: [{ title: 'Grow the agency' }] }) => svc('select public.apm_service_year_plan_begin($1, $2, $3, $4) as r', [user, req, '2027-03-01', plan]);
const setGoal = (user, planId, index, goalId) => svc('select public.apm_service_year_plan_set_goal($1, $2, $3, $4) as r', [user, planId, index, goalId]);

test('0118: a retried save replays the same row; goals are recorded in order, own goals only, at most three', async () => {
  const first = await begin(A, REQ);
  assert.deepEqual(first.goalIds, []);
  const g1 = await goal(A, 'Grow the agency');
  await setGoal(A, first.id, 0, g1);
  const replay = await begin(A, REQ, { goals: [{ title: 'something else' }] });
  assert.equal(replay.id, first.id, 'same request, same row');
  assert.deepEqual(replay.goalIds, [g1], 'the replay knows which goals already exist');
  assert.equal(replay.plan.goals[0].title, 'Grow the agency', 'a replay never overwrites the stored plan');
  await rejects(setGoal(A, first.id, 0, g1), /out_of_order/);
  await rejects(setGoal(A, first.id, 2, await goal(A, 'Skip ahead')), /out_of_order/);
  await rejects(setGoal(A, first.id, 1, await goal(B, 'Not mine')), /goal_not_found/);
  await rejects(setGoal(B, first.id, 1, await goal(B, 'Other member')), /year_plan_not_found/);
  await setGoal(A, first.id, 1, await goal(A, 'Two'));
  await setGoal(A, first.id, 2, await goal(A, 'Three'));
  await rejects(setGoal(A, first.id, 3, await goal(A, 'Four')), /invalid_request/);
});

test('0118: the latest plan reads back per member; none is null', async () => {
  assert.equal(await svc('select public.apm_service_year_plan_latest($1) as r', [B]), null);
  const latest = await svc('select public.apm_service_year_plan_latest($1) as r', [A]);
  assert.equal(latest.startDate, '2027-03-01');
  assert.equal(latest.goalIds.length, 3);
  await rejects(begin(A, '22222222-2222-4222-8222-222222222222', 'not an object'), /check constraint|violates|invalid/);
});

test('0118: only the service role reaches the table and functions; export and erase reach it', async () => {
  await rejects(h.as(A, 'select * from private.year_plans'), /permission denied/);
  await rejects(h.as(A, 'select public.apm_service_year_plan_latest($1)', [A]), /permission denied/);
  await rejects(h.as(A, 'select public.apm_service_year_plan_begin($1, $2, $3, $4)', [A, REQ, '2027-03-01', {}]), /permission denied/);
  await rejects(h.asRole('anon', null, 'select public.apm_service_year_plan_latest($1)', [A]), /permission denied/);
  const reg = (await h.admin("select 1 from private.data_rights_tables where table_schema = 'private' and table_name = 'year_plans' and user_column = 'user_id'")).rows;
  assert.equal(reg.length, 1);
});
