// POST /v1/apm/coach, end to end through the Worker: a safety message gets the safety reply even
// when the burst limit, the database, the sign-in service or the age record would refuse or fail.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const srcDir = fileURLToPath(new URL('../src/', import.meta.url));
let outDir; let entry;
test.before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'apm-safety-first-'));
  await build({ entryPoints: { entry: join(srcDir, 'entry.ts') }, bundle: true, format: 'esm', platform: 'neutral', outdir: outDir, logLevel: 'silent' });
  entry = (await import(pathToFileURL(join(outDir, 'entry.js')).href)).default;
});
test.after(async () => { if (outDir) await rm(outDir, { recursive: true, force: true }); });

const USER = '00000000-0000-4000-8000-000000000001';
const SESSION = '22222222-2222-4222-8222-222222222222';
const allow = { limit: async () => ({ success: true }) };
const deny = { limit: async () => ({ success: false }) };
const env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', SUPABASE_SECRET_KEY: 'sb_secret_test', PAID_CALL_LIMITER: allow };

/** A backend where each service can be made to fail or hang. Every write is counted. */
function harness({ auth = 'ok', database = 'down', ageConfirmed = true } = {}) {
  const calls = { writes: 0, model: 0, written: [] };
  const original = globalThis.fetch;
  const originalError = console.error;
  console.error = () => {};
  globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const json = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (href.endsWith('/auth/v1/user')) return auth === 'ok' ? json({ id: USER }) : json({ message: 'down' }, 500);
    if (href.includes('/rest/v1/rpc/apm_my_account_stop')) return json([]);
    if (href.includes('/rest/v1/rpc/apm_my_consents')) return json({ ageConfirmedAt: ageConfirmed ? '2026-10-08T00:00:00Z' : null, healthData: null });
    // The app's only model host: its privacy router (packages/ai) calls nothing else.
    if (new URL(href).hostname === 'openrouter.ai') { calls.model += 1; return json({}, 500); }
    if (database === 'hang') return new Promise(() => {});
    if ((init.method ?? 'GET') !== 'GET') { calls.writes += 1; calls.written.push({ path: new URL(href).pathname, body: JSON.parse(init.body ?? 'null') }); }
    return json({ message: 'down' }, 500);
  };
  return { calls, restore: () => { globalThis.fetch = original; console.error = originalError; } };
}

async function coach(body, { headers = { authorization: 'Bearer user-jwt' }, e = env, timezone = 'America/Chicago' } = {}) {
  const request = new Request('https://api.example.com/v1/apm/coach', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  Object.defineProperty(request, 'cf', { value: { timezone } });
  const response = await entry.fetch(request, e);
  return { status: response.status, body: await response.json() };
}

function assertCrisis({ status, body }) {
  assert.equal(status, 200);
  assert.equal(body.phase, 'safety_stop');
  assert.equal(body.step, 'safety_stop');
  assert.equal(body.modelSaw, false);
  assert.match(body.reply, /^I’m stopping coaching here/);
  assert.equal(body.safety.level, 'crisis');
  assert.equal(body.safety.resources[0].action.value, '988');
  assert.deepEqual(body.prompt.options.map((option) => option.id), ['im_safe', 'need_help_now']);
  assert.match(body.sessionId, /^[0-9a-f-]{36}$/);
}

test('over the 20-a-minute limit: a safety message is answered, an ordinary one is still refused', async () => {
  const h = harness();
  try {
    const limited = { ...env, PAID_CALL_LIMITER: deny };
    assertCrisis(await coach({ message: 'I wanna die' }, { e: limited }));
    const eating = await coach({ message: 'I am bulimic', sessionId: SESSION }, { e: limited });
    assert.equal(eating.body.step, 'safety_stop');
    assert.equal(eating.body.safety.level, 'medical');
    assert.equal(eating.body.sessionId, SESSION);
    assert.match(eating.body.reply, /Outside the United States, findahelpline\.com/);
    const help = await coach({ choice: 'need_help_now', sessionId: SESSION }, { e: limited });
    assert.match(help.body.reply, /^Please call or text 988 now \(US\)/);
    assert.equal((await coach({ message: 'Help me plan my week' }, { e: limited })).status, 429);
    assert.equal(h.calls.model, 0);
    // The only writes are the record that help was shown: one key per stop, tried twice while the
    // database is down. The refused ordinary message writes nothing.
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual([...new Set(h.calls.written.map((w) => w.path))], ['/rest/v1/rpc/apm_service_record_audit']);
    assert.deepEqual([...new Set(h.calls.written.map((w) => w.body.p_event_type))], ['coaching.safety_stop']);
    assert.equal(new Set(h.calls.written.map((w) => w.body.p_metadata.helpKey)).size, 3);
    assert.equal(h.calls.writes, 6);
  } finally { h.restore(); }
});

test('a database that fails never replaces the safety reply; an ordinary message still fails', async () => {
  const h = harness();
  try {
    assertCrisis(await coach({ message: 'kms' }));
    assertCrisis(await coach({ message: 'i want to unalive myself' }));
    assert.equal((await coach({ message: 'Help me plan my week' })).status >= 500, true);
    assert.equal(h.calls.model, 0);
    const abroad = await coach({ message: 'I wanna die' }, { timezone: 'Europe/London' });
    assert.ok(!abroad.body.safety.resources.some((resource) => resource.action?.value === '988'));
  } finally { h.restore(); }
});

test('a database that hangs: the safety reply is sent after the deadline', { timeout: 20_000 }, async () => {
  const h = harness({ database: 'hang' });
  try {
    const started = Date.now();
    assertCrisis(await coach({ message: 'I wanna die' }));
    assert.ok(Date.now() - started < 10_000);
  } finally { h.restore(); }
});

test('a sign-in service that fails, a missing age record, and a message too long for the route still get the safety reply', async () => {
  for (const [options, body] of [
    [{ auth: 'down' }, { message: 'I wanna die' }],
    [{ ageConfirmed: false }, { message: 'I wanna die' }],
    [{}, { message: `${'the plan for the week. '.repeat(500)}I wanna die` }],
  ]) {
    const h = harness(options);
    try { assertCrisis(await coach(body)); } finally { h.restore(); }
  }
});

test('with no token the route still says 401', async () => {
  const h = harness();
  try {
    assert.equal((await coach({ message: 'I wanna die' }, { headers: {} })).status, 401);
  } finally { h.restore(); }
});

test('intake free text about a danger is sent to no model', async () => {
  const h = harness();
  try {
    const response = await entry.fetch(new Request('https://api.example.com/v1/intake/synthesis', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer user-jwt' },
      body: JSON.stringify({ catchAll: 'train for a race. also I wanna die', games: ['athlete'], trackKeys: [], floors: {} }),
    }), { ...env, OPENROUTER_API_KEY: 'sk-or-test' });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.source, 'deterministic');
    assert.equal(body.fallbackReason, 'safety_message');
    assert.equal(h.calls.model, 0);
  } finally { h.restore(); }
});

test('intake danger in a floor gets the message and the crisis lines for where the person is', async () => {
  const h = harness();
  try {
    const request = new Request('https://api.example.com/v1/intake/synthesis', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer user-jwt' },
      body: JSON.stringify({ games: ['athlete'], trackKeys: [], floors: { body: 'cutting again' } }),
    });
    Object.defineProperty(request, 'cf', { value: { timezone: 'America/Chicago' } });
    const body = await (await entry.fetch(request, { ...env, OPENROUTER_API_KEY: 'sk-or-test' })).json();
    assert.equal(body.fallbackReason, 'safety_message');
    assert.equal(body.safety.level, 'crisis');
    assert.ok(body.safety.message.length > 0);
    assert.equal(body.safety.resources[0].action.value, '988');
    assert.match(JSON.stringify(body.safety.resources), /Text HOME to 741741.*911/);
    assert.equal(h.calls.model, 0);
  } finally { h.restore(); }
});

// Every path that shows help lines records it (AI chat laws, 1 Jan 2027), the routes that failed included.
const recorded = (h) => h.calls.written.filter((w) => w.path === '/rest/v1/rpc/apm_service_record_audit').map((w) => w.body);
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

test('a safety reply sent without the route is recorded for the signed-in person, and never for a token nobody can check', async () => {
  const h = harness();
  try {
    assertCrisis(await coach({ message: 'I wanna die' }));
    await settle();
    const fallback = recorded(h).filter((b) => b.p_object_type === 'coaching_fallback');
    assert.ok(fallback.length >= 1);
    assert.equal(fallback[0].p_user_id, USER);
    assert.equal(fallback[0].p_metadata.level, 'crisis');
    assert.doesNotMatch(JSON.stringify(recorded(h)), /wanna die/);
  } finally { h.restore(); }
  const unchecked = harness({ auth: 'down' });
  try {
    assertCrisis(await coach({ message: 'I wanna die' }));
    await settle();
    assert.deepEqual(recorded(unchecked), []);
  } finally { unchecked.restore(); }
});

test('an age typed beside the danger is still recorded when the route never reached the turn', async () => {
  const h = harness();
  try {
    assertCrisis(await coach({ message: 'I am 16 and I wanna die' }));
    await settle();
    const ages = h.calls.written.filter((w) => w.path === '/rest/v1/rpc/apm_service_age_follow_up').map((w) => w.body);
    assert.ok(ages.length >= 1);
    assert.equal(ages[0].p_user_id, USER);
    assert.equal(ages[0].p_kind, 'call_unread');
    assert.doesNotMatch(JSON.stringify(ages), /wanna die/);
  } finally { h.restore(); }
});

test('setup stopped over a danger in the free text is recorded', async () => {
  const h = harness();
  try {
    const response = await entry.fetch(new Request('https://api.example.com/v1/intake/synthesis', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer user-jwt' },
      body: JSON.stringify({ catchAll: 'train for a race. also I wanna die', games: ['athlete'], trackKeys: [], floors: {} }),
    }), env);
    assert.equal(response.status, 200);
    await settle();
    const intake = recorded(h).filter((b) => b.p_object_type === 'intake');
    assert.ok(intake.length >= 1);
    assert.equal(intake[0].p_metadata.level, 'crisis');
    assert.doesNotMatch(JSON.stringify(intake), /wanna die/);
  } finally { h.restore(); }
});
