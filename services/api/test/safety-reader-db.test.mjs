// Migration 0134 in PGlite, on the real migration chain: the safety reader's spend cap. $10 a
// calendar month, 300 reads a day for one person; service role only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { PGlite } from '@electric-sql/pglite';

const migrationsDir = fileURLToPath(new URL('../migrations/', import.meta.url));
const migration = async (name) => (await readFile(`${migrationsDir}/${name}`, 'utf8')).replace('create extension if not exists pgcrypto;', '');
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const SUBSTRATE = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  create schema auth;
  grant usage on schema auth to anon, authenticated, service_role;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}'::jsonb);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  grant execute on function auth.uid() to anon, authenticated, service_role;
`;

let db;
async function admin(sql, params) { await db.exec('reset role'); return db.query(sql, params); }
async function asRole(role, sql, params = []) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${role};`);
    return tx.query(sql, params);
  });
}
const claim = async (user, reserve = 2000) => {
  const id = (await asRole('service_role', 'select public.apm_service_claim_safety_read($1::uuid, $2::int) as id', [user, reserve])).rows[0].id;
  return id === null ? null : Number(id);
};
const settle = (id, cost) => asRole('service_role', 'select public.apm_service_settle_safety_read($1::bigint, $2::int)', [id, cost]);
const spent = async () => Number((await admin('select coalesce(sum(cost_microusd), 0) as s from private.safety_reader_reads')).rows[0].s);
const clear = () => admin('delete from private.safety_reader_reads');
const seed = (user, count, cost, at = 'now()') => admin(`insert into private.safety_reader_reads (user_id, cost_microusd, created_at) select $1::uuid, $2::int, ${at} from generate_series(1, $3::int)`, [user, cost, count]);
const MONTH_START = "date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'";

test.before(async () => {
  db = new PGlite();
  await db.exec(SUBSTRATE);
  for (const name of (await readdir(migrationsDir)).filter((n) => n.endsWith('.sql')).sort()) await db.exec(await migration(name));
  for (let n = 1; n <= 9; n += 1) await admin('insert into auth.users (id) values ($1)', [U(n)]);
});
test.after(async () => { if (db) await db.close(); });

test('only the service role may claim or settle, and nobody else reads the table', async () => {
  await clear();
  for (const role of ['anon', 'authenticated']) {
    await assert.rejects(asRole(role, 'select public.apm_service_claim_safety_read($1::uuid, 2000)', [U(1)]), /permission denied/);
    await assert.rejects(asRole(role, 'select public.apm_service_settle_safety_read(1, 0)'), /permission denied/);
    await assert.rejects(asRole(role, 'select * from private.safety_reader_reads'), /permission denied/);
  }
  const id = await claim(U(1));
  assert.ok(id > 0);
  assert.equal(await spent(), 2000);
  await settle(id, 37);
  assert.equal(await spent(), 37, 'the real charge replaces the reservation');
});

test('a claim with a silly reservation or no person is refused', async () => {
  for (const [user, reserve] of [[null, 2000], [U(1), 0], [U(1), -5], [U(1), 100001]]) {
    await assert.rejects(claim(user, reserve), /safety_read_invalid/);
  }
});

test('$10 a calendar month: the last reservation that fits is held, the next is not; last month does not count', async () => {
  await clear();
  await seed(U(9), 1, 5_000_000, `${MONTH_START} - interval '1 second'`);
  await seed(U(9), 1, 9_998_000);
  assert.ok(await claim(U(1)), 'exactly $10 fits');
  assert.equal(await claim(U(2)), -2, 'one micro-dollar over does not');
  assert.equal(await claim(U(2), 1), -2);
  assert.equal(await spent(), 15_000_000, 'a refused claim holds nothing');
});

test('300 reads a day for one person, then only that person waits for tomorrow', async () => {
  await clear();
  await seed(U(1), 299, 1);
  await seed(U(1), 50, 1, "now() - interval '2 days'");
  assert.ok(await claim(U(1)));
  assert.equal(await claim(U(1)), -1);
  assert.ok((await claim(U(2))) > 0);
});

test('heavy accounts never turn the reader off for everyone else: no app-wide daily count', async () => {
  await clear();
  for (let n = 3; n <= 9; n += 1) await seed(U(n), 300, 1);
  assert.ok((await claim(U(1))) > 0, '2,100 reads today across the app, and a new person is still read');
});

test('deleting an account keeps the charge in the cap and forgets whose it was', async () => {
  await clear();
  await claim(U(8));
  await admin('delete from auth.users where id = $1', [U(8)]);
  assert.equal(await spent(), 2000);
  assert.equal((await admin('select count(*)::int as n from private.safety_reader_reads where user_id is not null')).rows[0].n, 0);
});

test('the two real route rows pass the reader: with the first down, the second is asked', async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'apm-reader-routes-'));
  const original = globalThis.fetch;
  const originalWarn = console.warn;
  try {
    await build({ entryPoints: { reader: fileURLToPath(new URL('../src/coach/safetyReader.ts', import.meta.url)) }, bundle: true, format: 'esm', platform: 'neutral', outdir: outDir, logLevel: 'silent' });
    const reader = await import(pathToFileURL(join(outDir, 'reader.js')).href);
    // Every column the Worker's loader asks for, off the migrated table.
    const rows = (await admin('select * from public.model_routes')).rows;
    const asked = [];
    console.warn = () => {};
    globalThis.fetch = async (url, init = {}) => {
      const href = String(url);
      if (href.startsWith('https://openrouter.ai/')) { asked.push(JSON.parse(init.body)); return new Response('{}', { status: 500 }); }
      if (href.includes('/rest/v1/model_routes')) return Response.json(rows);
      return Response.json(1);
    };
    const env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', SUPABASE_SECRET_KEY: 'sb_secret_test', OPENROUTER_API_KEY: 'sk-or-test', COACH_SAFETY_READER: 'true' };
    await reader.readSafety(env, { accessToken: 'jwt', userId: U(1), text: 'Quiero matarme' });
    assert.deepEqual(asked.map((body) => body.model), ['deepseek/deepseek-v4.1-flash', 'mistralai/mistral-small-3.2-24b-instruct']);
    for (const body of asked) {
      assert.equal(body.provider.data_collection, 'deny');
      assert.equal(body.provider.zdr, true);
    }
  } finally {
    globalThis.fetch = original;
    console.warn = originalWarn;
    await rm(outDir, { recursive: true, force: true });
  }
});
