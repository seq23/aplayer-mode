/**
 * The account stop (migration 0138) on the real migration chain: who may write it, what lifts it,
 * what a merge carries, and how support reopens an account stopped by mistake.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { realChain, rejects, U } from './helpers/real-chain.mjs';

const OPEN = { parent_off: false, apple_stopped: false, google_stopped: false, chat_said_minor: false };
let h; let n = 0;

test.before(async () => { h = await realChain(); });

async function person() {
  const id = U(++n);
  await h.admin('insert into auth.users (id, email) values ($1, $2)', [id, `member${n}@example.test`]);
  return { id, email: `member${n}@example.test` };
}
const one = async (sql, params) => (await h.service(sql, params)).rows[0];
const stopOf = (id) => one('select * from public.apm_service_account_stop($1)', [id]);
const signal = async (id, answer, store, again = false) => (await one('select public.apm_service_age_signal($1, $2, $3, $4) as r', [id, answer, store, again])).r;
const parentOff = (id) => one('select public.apm_service_parent_off($1) as r', [id]);
const saidMinor = (id) => h.service('select public.apm_service_coach_record_said_minor($1)', [id]);
const reopen = async (email, reason = 'Adult account holder confirmed by email') => (await h.admin('select public.apm_support_reopen_account($1, $2) as r', [email, reason])).rows[0].r;

test('only that store asking again lifts its stop; a plain adult answer or the other store never does', async () => {
  const { id } = await person();
  assert.deepEqual(await stopOf(id), OPEN);
  await signal(id, 'under_18', 'apple');
  await signal(id, 'adult', 'apple', false);
  assert.equal((await stopOf(id)).apple_stopped, true, 'an answer nobody asked for lifts nothing');
  await signal(id, 'adult', 'google', true);
  assert.equal((await stopOf(id)).apple_stopped, true, 'the other store lifts nothing');
  await signal(id, 'adult', 'apple', true);
  assert.deepEqual(await stopOf(id), OPEN);
});

test('a declined or made-up answer is refused and writes nothing', async () => {
  const { id } = await person();
  for (const [answer, store] of [['unknown', 'apple'], [null, 'apple'], ['under_18', 'amazon'], ['adult', null]]) {
    await rejects(signal(id, answer, store), /invalid_age_signal/);
  }
  assert.deepEqual(await stopOf(id), OPEN);
});

test('a parent stop and a chat statement are lifted by support alone, and a later answer stops again', async () => {
  const { id, email } = await person();
  await parentOff(id);
  await saidMinor(id);
  await signal(id, 'adult', 'apple', true);
  assert.deepEqual(await stopOf(id), { ...OPEN, parent_off: true, chat_said_minor: true });
  assert.equal(await reopen(email, '  '), 'reason_required');
  assert.equal(await reopen('nobody@example.test'), 'no_account');
  assert.equal(await reopen(` ${email.toUpperCase()} `), 'reopened');
  assert.deepEqual(await stopOf(id), OPEN);
  assert.equal(await reopen(email), 'not_stopped');
  await signal(id, 'under_18', 'google');
  assert.equal((await stopOf(id)).google_stopped, true);
});

test('the app reads only its own stop and can run none of the writes; no API role can reopen', async () => {
  const mine = await person();
  const other = await person();
  await parentOff(other.id);
  assert.deepEqual((await h.as(mine.id, 'select * from public.apm_my_account_stop()')).rows, [OPEN]);
  assert.deepEqual((await h.as(other.id, 'select * from public.apm_my_account_stop()')).rows, [{ ...OPEN, parent_off: true }]);
  for (const sql of [
    `select public.apm_service_account_stop('${other.id}')`,
    `select public.apm_service_account_stop_state('${other.id}')`,
    `select public.apm_service_age_signal('${other.id}', 'adult', 'apple', true)`,
    `select public.apm_service_parent_off('${mine.id}')`,
    `select public.apm_service_carry_account_stop('${other.id}', '${mine.id}')`,
    `select public.apm_support_reopen_account('${other.email}', 'me')`,
    'select * from private.account_age_stops',
  ]) {
    await rejects(h.as(mine.id, sql), /permission denied/);
    await rejects(h.asRole('anon', null, sql), /permission denied/);
  }
  await rejects(h.service(`select public.apm_support_reopen_account('${other.email}', 'me')`), /permission denied/);
});

test('signing in carries every stop to the account and never clears one the account has', async () => {
  const anonymous = await person();
  const account = await person();
  await signal(anonymous.id, 'under_18', 'apple');
  await saidMinor(anonymous.id);
  await parentOff(account.id);
  await h.service('select public.apm_service_carry_account_stop($1, $2)', [anonymous.id, account.id]);
  assert.deepEqual(await stopOf(account.id), { parent_off: true, apple_stopped: true, google_stopped: false, chat_said_minor: true });
  const clean = await person();
  await h.service('select public.apm_service_carry_account_stop($1, $2)', [clean.id, account.id]);
  assert.deepEqual(await stopOf(account.id), { parent_off: true, apple_stopped: true, google_stopped: false, chat_said_minor: true });
});

test('a write names the open call to end, and an account that is not stopped names none', async () => {
  const { id } = await person();
  await h.service(`select public.apm_service_coach_ensure_monthly_grant($1, to_char(now() at time zone 'UTC', 'YYYY-MM'), 3600)`, [id]);
  const callId = U(900);
  const opened = await one(`select public.apm_service_coach_open_live_call($1, $2, 'tavus', 'video', 'cindy_mercer', 'req-stop-0001', 60, 0, 0, 999999999, 31) as r`, [callId, id]);
  assert.equal(opened.r.opened, true);
  assert.deepEqual((await one('select public.apm_service_account_stop_state($1) as r', [id])).r.live_call_ids, []);
  assert.deepEqual((await signal(id, 'under_18', 'apple')).live_call_ids, [callId]);
});

test('the row is in the data export and goes when the account is deleted', async () => {
  const { id } = await person();
  await parentOff(id);
  const listed = await h.admin(`select 1 from private.data_rights_tables where table_schema = 'private' and table_name = 'account_age_stops'`);
  assert.equal(listed.rows.length, 1);
  await h.admin('delete from auth.users where id = $1', [id]);
  assert.equal((await h.admin('select 1 from private.account_age_stops where user_id = $1', [id])).rows.length, 0);
});

const followUp = (id, kind, call = '', done = false) => h.service('select public.apm_service_age_follow_up($1, $2, $3, $4)', [id, kind, call, done]);
const followUps = async (id) => (await h.admin('select kind, call_id from private.age_follow_ups where user_id = $1 order by kind, call_id', [id])).rows;

test('an unfinished age check is kept once, cleared when the call is read, and only the server may write it', async () => {
  const { id } = await person();
  await followUp(id, 'call_unread', 'call-a');
  await followUp(id, 'call_unread', 'call-a');
  await followUp(id, 'call_unread', 'call-b');
  await followUp(id, 'mark_unsaved');
  assert.equal((await followUps(id)).length, 3);
  await followUp(id, 'call_unread', 'call-a', true);
  assert.deepEqual(await followUps(id), [{ kind: 'call_unread', call_id: 'call-b' }, { kind: 'mark_unsaved', call_id: '' }]);
  await rejects(followUp(id, 'minor', 'call-c'), /check constraint/);
  for (const sql of [`select public.apm_service_age_follow_up('${id}', 'call_unread', '', true)`, 'select * from private.age_follow_ups']) {
    await rejects(h.as(id, sql), /permission denied/);
    await rejects(h.asRole('anon', null, sql), /permission denied/);
  }
  const listed = await h.admin(`select 1 from private.data_rights_tables where table_schema = 'private' and table_name = 'age_follow_ups'`);
  assert.equal(listed.rows.length, 1, 'it is in the data export');
  await h.admin('delete from auth.users where id = $1', [id]);
  assert.deepEqual(await followUps(id), [], 'and goes with the account');
});

test('reopening an account drops its unsaved mark, so re-marking from the rows cannot stop the adult again', async () => {
  const { id, email } = await person();
  const other = await person();
  await saidMinor(id);
  await followUp(id, 'mark_unsaved');
  await followUp(id, 'call_unread', 'call-a');
  await followUp(other.id, 'mark_unsaved');
  assert.equal(await reopen(email), 'reopened');
  assert.deepEqual(await followUps(id), [{ kind: 'call_unread', call_id: 'call-a' }]);
  assert.equal((await followUps(other.id)).length, 1);
  // The mark never saved at all: nothing is stopped, and the row still goes.
  assert.equal(await reopen(other.email), 'not_stopped');
  assert.deepEqual(await followUps(other.id), []);
});
