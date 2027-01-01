// Migration 0135 on the real chain: the nameless yearly total of help lines shown, and the
// record that an account said it is under 18.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { migrationsDir, realChain, rejects, U } from './helpers/real-chain.mjs';

const PERSON = U(1);
const REVIEWER = U(2);
const FLAGGED = U(3);
const OTHER = U(4);
const YEAR = new Date().getUTCFullYear();

let db;
test.before(async () => {
  db = await realChain();
  // The one column 0135 reads that this substrate does not carry.
  await db.admin(`alter table auth.users add column raw_app_meta_data jsonb not null default '{}'::jsonb`);
  for (const [id, email, meta] of [
    [PERSON, 'person@example.com', {}], [REVIEWER, 'reviewer@example.com', {}],
    [FLAGGED, 'flagged@example.com', { test_account: true }], [OTHER, 'other@example.com', {}],
  ]) await db.admin('insert into auth.users (id, email, raw_app_meta_data) values ($1, $2, $3)', [id, email, JSON.stringify(meta)]);
  await db.admin(`insert into private.beta_allowlist (email, granted_until, review_plan) values ('reviewer@example.com', now() + interval '1 year', 'autopilot')`);
});

const record = (userId, metadata, type = 'coaching.safety_stop') =>
  db.service('select public.apm_service_record_audit($1, $2, $3, $4, $5, $6)', [userId, type, 'system', 'coaching_session', 's1', JSON.stringify(metadata)]);
const totals = async () => (await db.admin('select year, kind, is_test, total from private.help_line_totals order by kind, is_test')).rows
  .map((row) => ({ ...row, total: Number(row.total) }));
const total = async (kind, isTest = false) => (await totals()).find((row) => row.kind === kind && row.is_test === isTest && row.year === YEAR)?.total ?? 0;
const rowsFor = async (userId) => (await db.admin(`select metadata from public.audit_events where user_id = $1 and event_type = 'coaching.safety_stop'`, [userId])).rows;

test('each help record counts once by kind and year; a retry with the same helpKey is not counted twice', async () => {
  await record(PERSON, { level: 'crisis', signals: [], helpKey: 'k1' });
  await record(PERSON, { level: 'crisis', signals: [], helpKey: 'k1' });
  assert.equal(await total('crisis'), 1);
  assert.equal((await rowsFor(PERSON)).length, 1);
  await record(PERSON, { level: 'crisis', signals: [], helpKey: 'k2' });
  assert.equal(await total('crisis'), 2);
  // Two people may carry the same key: each is their own.
  await record(OTHER, { level: 'crisis', signals: [], helpKey: 'k1' });
  assert.equal(await total('crisis'), 3);
  // The paths that write no key still count, and an unknown level is counted, not lost.
  await record(PERSON, { level: 'medical', signals: [] });
  await record(PERSON, { level: 'something_new', signals: [] });
  assert.equal(await total('medical'), 1);
  assert.equal(await total('other'), 1);
});

test('another kind of audit event counts nothing', async () => {
  const before = await totals();
  await db.admin(`insert into public.audit_events (user_id, actor_type, event_type, metadata) values ($1, 'system', 'account.exported', '{}')`, [PERSON]);
  assert.deepEqual(await totals(), before);
});

test('review and test accounts are counted apart and never in the real total', async () => {
  const real = await total('crisis');
  await record(REVIEWER, { level: 'crisis', signals: [], helpKey: 'r1' });
  await record(FLAGGED, { level: 'crisis', signals: [], helpKey: 'f1' });
  assert.equal(await total('crisis'), real);
  assert.equal(await total('crisis', true), 2);
  assert.equal((await rowsFor(REVIEWER))[0].metadata.testAccount, true);
});

test('deleting the account removes the personal record and the under-18 flag, and keeps the total', async () => {
  await db.service('select public.apm_service_coach_record_said_minor($1)', [OTHER]);
  await db.service('select public.apm_service_coach_record_said_minor($1)', [OTHER]);
  assert.equal((await db.as(OTHER, 'select user_id from public.coach_said_minor')).rows.length, 1);
  const counted = await total('crisis');
  await record(OTHER, { level: 'crisis', signals: [], helpKey: 'before-deletion' });
  assert.equal(await total('crisis'), counted + 1);
  const before = await totals();
  await db.admin('delete from auth.users where id = $1', [OTHER]);
  assert.equal((await rowsFor(OTHER)).length, 0);
  assert.equal((await db.admin('select 1 from public.coach_said_minor where user_id = $1', [OTHER])).rows.length, 0);
  assert.deepEqual(await totals(), before);
});

test('the total holds no id of any kind, and no person can read or write it', async () => {
  const columns = (await db.admin(`select column_name from information_schema.columns where table_schema = 'private' and table_name = 'help_line_totals' order by 1`)).rows.map((row) => row.column_name);
  assert.deepEqual(columns, ['is_test', 'kind', 'total', 'year']);
  await rejects(db.as(PERSON, 'select * from private.help_line_totals'), /permission denied/);
});

test('a person reads only their own under-18 row and cannot set or clear one', async () => {
  await db.service('select public.apm_service_coach_record_said_minor($1)', [PERSON]);
  assert.equal((await db.as(PERSON, 'select user_id from public.coach_said_minor')).rows.length, 1);
  assert.equal((await db.as(REVIEWER, 'select user_id from public.coach_said_minor')).rows.length, 0);
  await rejects(db.as(PERSON, 'delete from public.coach_said_minor'), /permission denied/);
  await rejects(db.as(REVIEWER, 'insert into public.coach_said_minor (user_id) values ($1)', [REVIEWER]), /permission denied/);
  await rejects(db.as(REVIEWER, 'select public.apm_service_coach_record_said_minor($1)', [PERSON]), /permission denied/);
});

test('records already on file are counted when the migration runs', async () => {
  const sql = await readFile(`${migrationsDir}/0135_help_line_totals_and_said_minor.sql`, 'utf8');
  const backfill = sql.slice(sql.indexOf('insert into private.help_line_totals (year'), sql.indexOf('-- Under 18, said in chat'));
  await db.admin('delete from private.help_line_totals');
  await db.admin(backfill);
  const stored = (await db.admin(`select count(*)::int as n from public.audit_events where event_type = 'coaching.safety_stop'`)).rows[0].n;
  assert.ok(stored > 0);
  assert.equal((await totals()).reduce((sum, row) => sum + row.total, 0), stored);
  assert.equal(await total('crisis', true), 2);
});
