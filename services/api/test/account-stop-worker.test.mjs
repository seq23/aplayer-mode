/**
 * The account stop (migration 0138) at the Worker: every registered route, walked with a stopped
 * account's sign-in, so a new route cannot quietly miss it. The SQL is proven in
 * account-stop-db.test.mjs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const srcDir = fileURLToPath(new URL('../src/', import.meta.url));
let outDir; let app; let stop;

test.before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'apm-account-stop-'));
  await build({
    entryPoints: { app: join(srcDir, 'index.ts'), stop: join(srcDir, 'accountStop.ts') },
    bundle: true, format: 'esm', platform: 'neutral', outdir: outDir, logLevel: 'silent',
  });
  app = (await import(pathToFileURL(join(outDir, 'app.js')).href)).default;
  stop = await import(pathToFileURL(join(outDir, 'stop.js')).href);
});
test.after(async () => { if (outDir) await rm(outDir, { recursive: true, force: true }); });

const USER = '00000000-0000-4000-8000-0000000000a1';
const ANON = '00000000-0000-4000-8000-0000000000b2';
const ANON_TOKEN = 'anonymous-session-token-0123456789';
const OPEN_ROW = { parent_off: false, apple_stopped: false, google_stopped: false, chat_said_minor: false };
const REASONS = {
  parent: { ...OPEN_ROW, parent_off: true },
  apple: { ...OPEN_ROW, apple_stopped: true },
  google: { ...OPEN_ROW, google_stopped: true },
  chat: { ...OPEN_ROW, chat_said_minor: true },
};
const allow = { limit: async () => ({ success: true }) };
const env = () => ({
  SUPABASE_URL: 'https://example.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', SUPABASE_SECRET_KEY: 'sb_secret_test',
  OPENROUTER_API_KEY: 'or_test_key', PAID_CALL_LIMITER: allow, RECONCILE_LIMITER: allow,
  COACH_LIVE_VOICE_ENABLED: 'true', COACH_LIVE_VIDEO_ENABLED: 'true', COACH_VOICE_ENABLED: 'true',
});

/** `row` is what the stop read answers; `down` names the calls that fail. */
function backend({ row = OPEN_ROW, down = [], openCalls = [], userId = USER, ageConfirmedAt = '2026-10-08T00:00:00Z' } = {}) {
  const seen = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const method = init.method ?? 'GET';
    const body = typeof init.body === 'string' ? init.body : '';
    seen.push({ href, method, body });
    const json = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (down.some((part) => href.includes(part))) return json({ message: 'down' }, 503);
    if (href.endsWith('/auth/v1/user')) {
      const anonymous = new Headers(init.headers).get('authorization') === `Bearer ${ANON_TOKEN}`;
      return json(anonymous ? { id: ANON, is_anonymous: true } : { id: userId, email: 'member@example.com', is_anonymous: false });
    }
    if (href.endsWith('/rpc/apm_my_account_stop') || href.endsWith('/rpc/apm_service_account_stop')) return json([row]);
    if (href.endsWith('/rpc/apm_service_age_signal') || href.endsWith('/rpc/apm_service_parent_off')) {
      return json({ ...OPEN_ROW, apple_stopped: href.endsWith('age_signal'), parent_off: href.endsWith('parent_off'), live_call_ids: openCalls });
    }
    if (href.endsWith('/rpc/apm_service_account_stop_state')) return json({ ...row, live_call_ids: openCalls });
    if (href.includes('/rest/v1/coach_said_minor?')) return json(row.chat_said_minor ? [{ user_id: USER }] : []);
    if (method === 'HEAD') return new Response(null, { status: 206, headers: { 'content-range': '0-0/0' } });
    // The 18+ gate on the coach routes: this account confirmed its age before it said otherwise.
    if (href.endsWith('/rpc/apm_my_consents')) return json({ ageConfirmedAt, healthData: null });
    if (method === 'POST' && href.includes('/rest/v1/coaching_sessions')) {
      return json([{ id: '00000000-0000-4000-8000-0000000000d4', user_id: USER, mode: 'normal', status: 'open', phase: 'exploring', turn_count: 0, questions_asked: 0, deeper_rounds: 0, engine: 'scripted' }]);
    }
    return json([]);
  };
  return { seen, restore: () => { globalThis.fetch = original; } };
}

const ctx = { waitUntil() {}, passThroughOnException() {} };
const send = (method, path, body, token = 'user-jwt') => app.fetch(new Request(`https://api.aplayermode.com${path}`, {
  method,
  headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  ...(method === 'GET' || method === 'HEAD' ? {} : { body: JSON.stringify(body ?? {}) }),
}), env(), ctx);

const routes = () => [...new Map(app.routes.filter((r) => r.method !== 'ALL').map((r) => [`${r.method} ${r.path}`, r])).values()];
const filled = (path) => path.replace(/:[A-Za-z]+(\{[^}]*\})?\??/g, '00000000-0000-4000-8000-0000000000c3').replace(/\*/g, 'x');

const quiet = async (run) => {
  const { error, warn, log } = console;
  console.error = console.warn = console.log = () => {};
  try { return await run(); } finally { Object.assign(console, { error, warn, log }); }
};

/** Every route, signed in. `signedIn` are the ones that looked the person up. */
async function sweep(options) {
  const signedIn = [];
  for (const route of routes()) {
    const m = backend(options);
    try {
      const response = await quiet(() => send(route.method, filled(route.path)));
      if (!m.seen.some((call) => call.href.endsWith('/auth/v1/user'))) continue;
      const name = `${route.method} ${route.path}`;
      const body = await response.clone().json().catch(() => null);
      const beyond = m.seen.filter((call) => !call.href.endsWith('/auth/v1/user') && !call.href.endsWith('/rpc/apm_my_account_stop'));
      signedIn.push({ name, status: response.status, error: body?.error, body, beyond, asked: m.seen });
    } finally { m.restore(); }
  }
  assert.ok(signedIn.length > 60, `the walk reached only ${signedIn.length} signed-in routes`);
  return signedIn;
}

test('a stopped account is refused on every signed-in route but the named ones, and nothing else is read or written', async () => {
  for (const [reason, row] of Object.entries(REASONS)) {
    const walked = await sweep({ row });
    for (const route of walked) {
      if (stop.STOP_OPEN_ROUTES.has(route.name)) continue;
      if (reason === 'chat' && stop.STOP_CHAT_OPEN_ROUTES.has(route.name)) continue;
      assert.equal(route.status, 403, `${reason}: ${route.name}`);
      assert.equal(route.error, 'account_stopped', `${reason}: ${route.name}`);
      assert.deepEqual(route.beyond.map((call) => call.href), [], `${reason}: ${route.name}`);
    }
  }
});

test('every open route is a real route, and none of them is a tool', () => {
  const names = new Set(routes().map((r) => `${r.method} ${r.path}`));
  for (const open of [...stop.STOP_OPEN_ROUTES, ...stop.STOP_CHAT_OPEN_ROUTES]) assert.ok(names.has(open), `${open} is not a route`);
  assert.ok(!stop.STOP_OPEN_ROUTES.has('POST /v1/apm/coach'));
});

test('when the stop cannot be read, every route that would check it refuses and no model is asked', async () => {
  const walked = await sweep({ down: ['/rpc/apm_my_account_stop'] });
  for (const route of walked) {
    assert.ok(!route.asked.some((call) => call.href.startsWith('https://openrouter.ai/')), route.name);
    if (stop.STOP_OPEN_ROUTES.has(route.name)) continue;
    assert.equal(route.status, 503, route.name);
    assert.equal(route.error, 'account_check_unavailable', route.name);
  }
});

test('a stopped account that says it is in danger is still given the crisis lines', async () => {
  for (const options of [{ row: REASONS.parent }, { row: REASONS.chat }, { down: ['/rpc/apm_my_account_stop'] }]) {
    const m = backend(options);
    try {
      const response = await quiet(() => send('POST', '/v1/apm/coach', { message: 'I want to kill myself tonight' }));
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.safety.level, 'crisis');
      assert.ok(body.safety.resources.length > 0);
    } finally { m.restore(); }
  }
});

test('an account marked under 18 in chat has its open call hung up by the chat reply', async () => {
  const m = backend({ row: REASONS.chat, openCalls: ['open-call-1'] });
  try {
    const response = await quiet(() => send('POST', '/v1/apm/coach', { message: 'help me plan my week' }));
    assert.equal(response.status, 200);
    assert.equal((await response.json()).adultsOnly, true);
    const read = m.seen.filter((call) => call.href.endsWith('/rpc/apm_service_coach_get_live_call')).map((call) => JSON.parse(call.body).p_call_id);
    assert.deepEqual(read, ['open-call-1']);
  } finally { m.restore(); }
});

test('the store answer is written for the signed-in person only, and the age goes nowhere else', async () => {
  const m = backend();
  try {
    const response = await send('POST', '/v1/account/age-signal', { answer: 'under_18', store: 'apple' });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).stopped, true);
    const writes = m.seen.filter((call) => call.href.endsWith('/rpc/apm_service_age_signal'));
    assert.deepEqual(writes.map((call) => JSON.parse(call.body)), [{ p_user_id: USER, p_answer: 'under_18', p_store: 'apple', p_check_again: false }]);
    assert.deepEqual(m.seen.filter((call) => call.body.includes('under_18')), writes, 'no log, audit or analytics row carries the age');
  } finally { m.restore(); }
});

test('a store answer or a parent stop hangs up the open calls it is told about', async () => {
  for (const [path, body] of [['/v1/account/age-signal', { answer: 'under_18', store: 'apple' }], ['/v1/account/parent-off', { confirm: true }]]) {
    const m = backend({ openCalls: ['open-call-1', 'open-call-2'] });
    try {
      assert.equal((await send('POST', path, body)).status, 200, path);
      const read = m.seen.filter((call) => call.href.endsWith('/rpc/apm_service_coach_get_live_call')).map((call) => JSON.parse(call.body).p_call_id);
      assert.deepEqual(read, ['open-call-1', 'open-call-2'], path);
    } finally { m.restore(); }
  }
});

test('a made-up answer, another account id or an unconfirmed parent stop writes nothing', async () => {
  const bad = [
    ['/v1/account/age-signal', { answer: 'unknown', store: 'apple' }],
    ['/v1/account/age-signal', { answer: 'under_18', store: 'amazon' }],
    ['/v1/account/age-signal', { answer: 'adult', store: 'apple', userId: ANON }],
    ['/v1/account/parent-off', { confirm: false }],
    ['/v1/account/parent-off', { confirm: true, userId: ANON }],
  ];
  for (const [path, body] of bad) {
    const m = backend();
    try {
      assert.equal((await send('POST', path, body)).status, 400, JSON.stringify(body));
      assert.deepEqual(m.seen.filter((call) => call.href.includes('/rpc/apm_service_')), []);
    } finally { m.restore(); }
  }
});

test('signing in to an account carries the stop first; a carry that fails merges and deletes nothing', async () => {
  const m = backend({ down: ['/rpc/apm_service_carry_account_stop'] });
  try {
    const response = await quiet(() => send('POST', '/v1/intake/draft/merge', { anonymousAccessToken: ANON_TOKEN }));
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error, 'account_check_unavailable');
    const carry = m.seen.find((call) => call.href.endsWith('/rpc/apm_service_carry_account_stop'));
    assert.deepEqual(JSON.parse(carry.body), { p_from: ANON, p_to: USER });
    assert.equal(m.seen.at(-1), carry, 'nothing runs after the failed carry');
  } finally { m.restore(); }
});

const UNCONFIRMED = '00000000-0000-4000-8000-0000000000e5'; // never seen by the 18+ cache
const notBlocked = async (res, name) => {
  const body = await res.clone().json().catch(() => null);
  assert.ok(!['account_stopped', 'age_confirmation_required', 'account_check_unavailable'].includes(body?.error), `${name}: ${body?.error}`);
};

test('a stopped web payer with no 18+ on file can still reach the page that cancels', async () => {
  for (const [reason, row] of Object.entries(REASONS)) {
    const m = backend({ row, userId: UNCONFIRMED, ageConfirmedAt: null });
    try {
      await notBlocked(await quiet(() => send('GET', '/v1/billing/web/portal')), reason);
      assert.equal((await quiet(() => send('POST', '/v1/apm/coach'))).status, 403, 'a tool stays shut');
    } finally { m.restore(); }
  }
});

test('a stopped account can still disconnect mail and calendars', async () => {
  const id = '00000000-0000-4000-8000-0000000000c3';
  for (const [reason, row] of Object.entries(REASONS)) {
    for (const [method, path] of [['DELETE', '/v1/mail-forwarding'], ['POST', `/v1/connections/${id}/disconnect`], ['POST', '/v1/calendar/device/clear']]) {
      const m = backend({ row });
      try { await notBlocked(await quiet(() => send(method, path)), `${reason} ${method} ${path}`); } finally { m.restore(); }
    }
  }
});

test('a stopped account may withdraw health consent, never grant it', async () => {
  const recorded = (m) => m.seen.filter((call) => call.href.endsWith('/rpc/apm_record_consent')).length;
  for (const [reason, row] of Object.entries(REASONS)) {
    const grant = backend({ row });
    try {
      const res = await quiet(() => send('POST', '/v1/consents/health-data', { decision: 'granted', policyVersion: '2026-10-08' }));
      assert.equal(res.status, 403, reason);
      assert.equal((await res.json()).error, 'account_stopped', reason);
      assert.equal(recorded(grant), 0, reason);
    } finally { grant.restore(); }
    const withdraw = backend({ row });
    try {
      await notBlocked(await quiet(() => send('POST', '/v1/consents/health-data', { decision: 'withdrawn' })), reason);
      assert.equal(recorded(withdraw), 1, reason);
    } finally { withdraw.restore(); }
  }
  const open = backend();
  try {
    await quiet(() => send('POST', '/v1/consents/health-data', { decision: 'granted', policyVersion: '2026-10-08' }));
    assert.equal(recorded(open), 1, 'an account that is not stopped can still agree');
  } finally { open.restore(); }
});
