// The one-tap live-call notice (0113) on the REAL migration chain: acceptance is stored per user
// and per notice version with its time, a new version is NOT accepted by an old acceptance, the
// first acceptance time is kept, and nobody but the service role can read or write it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { realChain, rejects, U } from './helpers/real-chain.mjs';

let h;
const A = U(201); const B = U(202);
test.before(async () => {
  h = await realChain();
  await h.admin(`insert into auth.users (id, email) values ($1, 'a@example.test'), ($2, 'b@example.test')`, [A, B]);
});
const accepted = async (user, v) => (await h.service('select public.apm_service_coach_live_notice_accepted($1, $2) as r', [user, v])).rows[0].r;
const accept = async (user, v) => (await h.service('select public.apm_service_coach_accept_live_notice($1, $2) as r', [user, v])).rows[0].r;

test('0113: acceptance is per user and per version, keeps the first time, and a bumped version asks again', async () => {
  assert.equal(await accepted(A, '2026-12-04.1'), false);
  const first = await accept(A, '2026-12-04.1');
  assert.equal(first.accepted, true);
  assert.ok(first.acceptedAt);
  assert.equal(await accepted(A, '2026-12-04.1'), true);
  assert.equal(await accepted(B, '2026-12-04.1'), false, 'one member accepting never covers another');
  assert.equal(await accepted(A, '2026-12-04.2'), false, 'a new notice version is asked again');
  const again = await accept(A, '2026-12-04.1');
  assert.equal(again.acceptedAt, first.acceptedAt, 'the first acceptance time is kept');
  await rejects(accept(A, 'any text'), /check constraint|violates/);
});

test('0113: only the service role reaches the notice table and functions', async () => {
  await rejects(h.as(A, 'select * from private.coach_live_notice_acceptances'), /permission denied/);
  await rejects(h.as(A, 'select public.apm_service_coach_accept_live_notice($1, $2)', [A, '2026-12-04.1']), /permission denied/);
  await rejects(h.as(A, 'select public.apm_service_coach_live_notice_accepted($1, $2)', [A, '2026-12-04.1']), /permission denied/);
  await rejects(h.asRole('anon', null, 'select public.apm_service_coach_accept_live_notice($1, $2)', [B, '2026-12-04.1']), /permission denied/);
  const reg = (await h.admin("select 1 from private.data_rights_tables where table_schema = 'private' and table_name = 'coach_live_notice_acceptances' and user_column = 'user_id'")).rows;
  assert.equal(reg.length, 1, 'export and erase reach the acceptances');
});
