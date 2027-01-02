// Calendars refresh on a schedule and never go silently stale; a second account can be added;
// no screen promises mail reading or email actions while they are off.
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { realChain, U } from './helpers/real-chain.mjs';

const bundle = await build({
  stdin: {
    contents: "export * from './src/connectors/calendar'; export { executeSuiteCalendarMove } from './src/suiteCalendar'; export { buildOAuthAuthorizationUrl } from './src/connectors/oauth'; export { encryptConnectorCredential } from './src/crypto'; export { activeCalendar } from './src/suiteCalendar';",
    resolveDir: fileURLToPath(new URL('../', import.meta.url)),
  },
  bundle: true, write: false, format: 'esm', platform: 'neutral', define: { __APM_BUILD_SHA__: "'test'", __APM_RUNTIME_ENVIRONMENT__: "'production'" },
});
const mod = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

const outDir = await mkdtemp(join(tmpdir(), 'apm-calendar-refresh-'));
await build({ entryPoints: { index: fileURLToPath(new URL('../src/index.ts', import.meta.url)), entry: fileURLToPath(new URL('../src/entry.ts', import.meta.url)) }, bundle: true, format: 'esm', platform: 'neutral', outdir: outDir, logLevel: 'silent', define: { __APM_BUILD_SHA__: "'test'", __APM_RUNTIME_ENVIRONMENT__: "'production'" } });
const app = (await import(pathToFileURL(join(outDir, 'index.js')).href)).default;
test.after(() => rm(outDir, { recursive: true, force: true }));

const env = {
  SUPABASE_URL: 'https://cal.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'test-public', SUPABASE_SECRET_KEY: 'test-service',
  CONNECTOR_CREDENTIAL_KEY: Buffer.alloc(32, 7).toString('base64'), APP_PUBLIC_URL: 'https://app.aplayermode.com',
  GOOGLE_OAUTH_CLIENT_ID: 'g', GOOGLE_OAUTH_CLIENT_SECRET: 's', GOOGLE_OAUTH_REDIRECT_URI: 'https://api.aplayermode.com/v1/oauth/google/callback',
  MICROSOFT_OAUTH_CLIENT_ID: 'm', MICROSOFT_OAUTH_CLIENT_SECRET: 's', MICROSOFT_OAUTH_REDIRECT_URI: 'https://api.aplayermode.com/v1/oauth/microsoft/callback',
};
const A = U(11); const B = U(12);
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
// The morning clocks go forward in the US.
const NOW = new Date('2026-03-08T08:00:00.000Z');

async function connection(id, user, provider, extra = {}) {
  const sealed = await mod.encryptConnectorCredential(env, { accessToken: `access-${id.slice(-2)}`, refreshToken: `refresh-${id.slice(-2)}`, expiresAt: Date.now() + 3_600_000, ...extra });
  return { id, user_id: user, provider, kind: 'calendar', status: 'connected', paused_at: null, scopes: [], encrypted_credentials: sealed.ciphertext ?? sealed.encrypted_credentials, credential_iv: sealed.iv ?? sealed.credential_iv };
}

/** Supabase REST + both providers. Records every provider token and every write. */
function backend(t, rows, { provider = () => json({ items: [], value: [] }), token = () => json({ error: 'invalid_grant' }, 400), claim = true, keep = true, stopped = [], stopDown = false } = {}) {
  const seen = { lists: [], patches: [], rpcs: [], providerCalls: [] };
  t.mock.method(console, 'warn', () => {});
  t.mock.method(globalThis, 'fetch', async (raw, request = {}) => {
    const url = new URL(String(raw));
    const method = request.method ?? 'GET';
    const auth = new Headers(request.headers).get('authorization');
    if (url.origin === env.SUPABASE_URL) {
      const body = request.body ? JSON.parse(request.body) : undefined;
      // The under-18 stop read: a row only for a stopped member.
      if (url.pathname.endsWith('/rpc/apm_service_account_stop')) {
        if (stopDown) return json({ message: 'down' }, 503);
        return json(stopped.includes(body.p_user_id) ? [{ parent_off: false, apple_stopped: true, google_stopped: false, chat_said_minor: false }] : []);
      }
      if (url.pathname.startsWith('/rest/v1/rpc/')) { seen.rpcs.push({ fn: url.pathname.split('/').pop(), ...body }); return json(0); }
      const id = url.searchParams.get('id')?.slice(3);
      if (method === 'PATCH') {
        seen.patches.push({ url: url.search, body });
        if (body.refresh_attempted_at) return json(claim ? [{ id }] : []);
        return json(keep && url.searchParams.get('select') ? [{ id }] : []);
      }
      if (!id) { seen.lists.push(url.search); return json(rows.map(({ id: rowId, user_id, provider: from }) => ({ id: rowId, user_id, provider: from }))); }
      return json(rows.filter((row) => row.id === id && `eq.${row.user_id}` === url.searchParams.get('user_id')));
    }
    if (url.pathname.endsWith('/token')) return token();
    seen.providerCalls.push({ host: url.host, auth });
    return provider(url);
  });
  return seen;
}

const two = async () => [await connection(U(1), A, 'google'), await connection(U(2), B, 'microsoft')];

test('each calendar is read with its own member’s token and written only to its own connection; 20 a run, half an hour apart, across a clock change', async (t) => {
  const seen = backend(t, await two());
  const line = await mod.runCalendarRefresh(env, NOW);
  assert.equal(line, 'OUTPUT 2 calendars_refreshed, 0 failed, 2 due');
  assert.match(seen.lists[0], /limit=20(&|$)/);
  // Every write names the member as well as the connection.
  assert.deepEqual(seen.patches.map((patch) => new URLSearchParams(patch.url).get('user_id')), [`eq.${A}`, `eq.${B}`]);
  assert.match(seen.lists[0], /paused_at=is\.null/);
  assert.match(decodeURIComponent(seen.lists[0]), /refresh_attempted_at\.lt\.2026-03-08T07:35:00\.000Z/);
  assert.deepEqual(seen.providerCalls.map((call) => [call.host, call.auth]), [['www.googleapis.com', 'Bearer access-01'], ['graph.microsoft.com', 'Bearer access-02']]);
  assert.deepEqual(seen.rpcs.map((call) => [call.p_user_id, call.p_connection_id]), [[A, U(1)], [B, U(2)]]);
});

test('a calendar another tick already claimed is not read again', async (t) => {
  const seen = backend(t, await two(), { claim: false });
  assert.equal(await mod.runCalendarRefresh(env, NOW), 'OUTPUT 0 calendars_refreshed, 0 failed, 2 due');
  assert.equal(seen.providerCalls.length, 0);
});

test('a stopped account’s calendar is not read; the next member’s still is', async (t) => {
  const seen = backend(t, await two(), { stopped: [A] });
  assert.equal(await mod.runCalendarRefresh(env, NOW), 'OUTPUT 1 calendars_refreshed, 0 failed, 2 due');
  assert.deepEqual(seen.providerCalls.map((call) => call.auth), ['Bearer access-02']);
  assert.deepEqual(seen.rpcs.map((call) => call.p_user_id), [B]);
});

test('when the stop cannot be read, no calendar is read', async (t) => {
  const seen = backend(t, await two(), { stopDown: true });
  assert.equal(await mod.runCalendarRefresh(env, NOW), 'OUTPUT 0 calendars_refreshed, 2 failed, 2 due NAMED STOP [CALENDAR_REFRESH_FAILED]');
  assert.equal(seen.providerCalls.length, 0);
  assert.equal(seen.rpcs.length, 0);
});

for (const [name, options, status, code] of [
  ['a provider outage', { provider: () => json({}, 503) }, 'error', 'PROVIDER_UNAVAILABLE:503'],
  ['a rate limit', { provider: () => json({}, 429) }, undefined, 'CALENDAR_REFRESH_FAILED'],
  ['an expired sign-in', { provider: () => json({}, 401) }, 'needs_reauth', 'CONNECTOR_REFRESH_REVOKED'],
]) {
  test(`${name} is reported, marked on the account, writes no events, and the next account still runs`, async (t) => {
    const seen = backend(t, await two(), options);
    assert.equal(await mod.runCalendarRefresh(env, NOW), 'OUTPUT 0 calendars_refreshed, 2 failed, 2 due NAMED STOP [CALENDAR_REFRESH_FAILED]');
    assert.equal(seen.rpcs.length, 0);
    const marks = seen.patches.filter((patch) => patch.body.last_error_code === code);
    assert.equal(marks.length, 2);
    assert.equal(marks[0].body.status, status);
    assert.match(marks[0].url, new RegExp(`user_id=eq\\.${A}`));
    assert.match(marks[1].url, new RegExp(`user_id=eq\\.${B}`));
  });
}

test('a disconnect that lands while the token is refreshing stays a disconnect: nothing is read', async (t) => {
  const rows = [await connection(U(1), A, 'google', { expiresAt: Date.now() - 1 })];
  const seen = backend(t, rows, { keep: false, token: () => json({ access_token: 'new', expires_in: 3600 }) });
  await mod.runCalendarRefresh(env, NOW);
  const write = seen.patches.find((patch) => patch.body.encrypted_credentials);
  assert.match(write.url, /status=neq\.disconnected/);
  assert.match(write.url, new RegExp(`user_id=eq\\.${A}`));
  assert.equal(seen.providerCalls.length, 0);
  assert.equal(seen.rpcs.length, 0);
});

test('the cron tick runs the calendar refresh', async (t) => {
  const worker = (await import(pathToFileURL(join(outDir, 'entry.js')).href)).default;
  const lines = [];
  t.mock.method(console, 'log', (line) => lines.push(String(line)));
  t.mock.method(console, 'error', (line) => lines.push(String(line)));
  t.mock.method(globalThis, 'fetch', async () => json([]));
  const waits = [];
  await worker.scheduled({ scheduledTime: NOW.getTime(), cron: '*/15 * * * *' }, env, { waitUntil: (p) => waits.push(p) });
  await Promise.allSettled(waits);
  assert.ok(lines.some((line) => line.includes('calendars_refreshed')), lines.join('\n'));
});

test('a second account can be chosen: both providers are asked to show the account picker', () => {
  for (const [provider, prompt] of [['microsoft', 'select_account'], ['google', 'consent select_account']]) {
    const url = new URL(mod.buildOAuthAuthorizationUrl({ env, provider, kind: 'calendar', codeChallenge: 'c', state: 's' }));
    assert.equal(url.searchParams.get('prompt'), prompt, provider);
  }
});

test('a calendar that stopped refreshing still counts for Autopilot, so it is read live and never booked over', () => {
  const of = (status, extra = {}) => ({ kind: 'calendar', provider: 'microsoft', status, ...extra });
  assert.equal(mod.activeCalendar(of('error')), true);
  assert.equal(mod.activeCalendar(of('needs_reauth')), true);
  assert.equal(mod.activeCalendar(of('disconnected')), false);
  assert.equal(mod.activeCalendar(of('connected', { pausedAt: NOW.toISOString() })), false);
});

test('the database replaces a window only for that member’s live connection, and a good read clears the error', async () => {
  const h = await realChain();
  await h.admin(`insert into auth.users (id, email) values ($1, 'a@example.test'), ($2, 'b@example.test')`, [A, B]);
  await h.admin(`insert into public.integration_connections (id, user_id, provider, kind, external_account_id, status, last_error_code) values ($1, $2, 'microsoft', 'calendar', 'a@work.test', 'error', 'PROVIDER_UNAVAILABLE:503'), ($3, $2, 'google', 'calendar', 'a@home.test', 'disconnected', null)`, [U(1), A, U(2)]);
  await h.admin(`insert into public.integration_connections (id, user_id, provider, kind, external_account_id, status) values ($1, $2, 'microsoft', 'calendar', 'b@work.test', 'needs_reauth')`, [U(3), B]);
  const events = (provider) => JSON.stringify([{ provider, external_event_id: 'e1', title: 'Standup', starts_at: '2026-03-09T13:00:00Z', ends_at: '2026-03-09T13:30:00Z', all_day: false, availability: 'busy', recurrence: {}, organizer: {}, attendees: [], deleted: false }]);
  const replace = async (user, id, provider = 'microsoft') => Number((await h.service(`select public.apm_service_replace_calendar_window($1, $2, $3, $4, $5, $6) as n`, [user, id, provider, '2026-03-01T00:00:00Z', '2026-06-01T00:00:00Z', events(provider)])).rows[0].n);
  assert.equal(await replace(B, U(1)), -1, 'another member');
  assert.equal(await replace(A, U(2), 'google'), -1, 'disconnected');
  assert.equal(await replace(B, U(3)), -1, 'waiting to be reconnected: a late read does not mark it connected');
  assert.equal((await h.admin('select count(*)::int as n from public.calendar_events')).rows[0].n, 0);
  assert.equal(await replace(A, U(1)), 1);
  const row = (await h.admin('select status, last_error_code, last_sync_at from public.integration_connections where id = $1', [U(1)])).rows[0];
  assert.equal(row.status, 'connected');
  assert.equal(row.last_error_code, null);
  assert.ok(row.last_sync_at);
  await assert.rejects(h.as(B, `select public.apm_service_replace_calendar_window($1, $2, 'microsoft', now(), now() + interval '1 day', '[]')`, [A, U(1)]), /permission denied/);
});

// What the screens are told, and what the server refuses, follow the real switches.
const mailRoute = { route_id: 'private-mail', model_id: 'm', provider_id: 'p', status: 'approved', cost_class: 'standard', capabilities: ['extraction', 'structured_output'], data_classes_allowed: ['private_life'], training_allowed: false, retention: 'zero', approved_for_highly_sensitive: false, quality_score: 90, reliability_score: 90, latency_score: 90, last_policy_reviewed_at: new Date().toISOString(), last_eval_run_at: new Date().toISOString(), reasoning_disabled: false };

function signedIn(t, tables) {
  t.mock.method(console, 'warn', () => {});
  t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', async (raw) => {
    const url = new URL(String(raw));
    if (url.pathname === '/auth/v1/user') return json({ id: A, email: 'a@example.test' });
    const table = url.pathname.split('/').pop();
    if (table === 'model_routes' && tables.model_routes === 'down') return json({}, 500);
    // Every account route is behind the 18+ gate; this member has confirmed.
    if (table === 'apm_my_account_stop') return json([]);
    if (table === 'apm_my_consents') return json({ ageConfirmedAt: '2026-01-01T00:00:00Z' });
    return json(tables[table] ?? []);
  });
}
const call = (path, extraEnv, init = {}) => app.request(path, { ...init, headers: { authorization: 'Bearer jwt-a', 'content-type': 'application/json' } }, { ...env, ...extraEnv });
const mailOn = { OPENROUTER_API_KEY: 'k' };
const actionsOn = { GLOBAL_ACTION_EXECUTION: 'true', ACTION_EMAIL_EXECUTION: 'true' };

for (const [name, tables, extra, features] of [
  ['both off', {}, {}, { mailRead: false, emailActions: false }],
  ['an approved mail route and key', { model_routes: [mailRoute] }, mailOn, { mailRead: true, emailActions: false }],
  ['a route but no key', { model_routes: [mailRoute] }, {}, { mailRead: false, emailActions: false }],
  ['routes unreadable', { model_routes: 'down' }, mailOn, { mailRead: false, emailActions: false }],
  ['email actions on', {}, actionsOn, { mailRead: false, emailActions: true }],
]) {
  test(`plan features, ${name}: the app is told exactly what runs`, async (t) => {
    signedIn(t, tables);
    const response = await call('/v1/product/plan', extra);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual(body.features, features);
    const highlights = body.plans.find((plan) => plan.plan === 'chief_of_staff').highlights;
    assert.equal(highlights.includes('Calendar/email awareness'), features.mailRead);
  });
}

test('connecting a new inbox is refused on a plan that gets nothing from it, and allowed once mail is read', async (t) => {
  const start = (extra) => call('/v1/connections/oauth/start', extra, { method: 'POST', body: JSON.stringify({ provider: 'microsoft', kind: 'email', access: 'read', client: 'web' }) });
  signedIn(t, { model_routes: [mailRoute] });
  const refused = await start({});
  assert.equal(refused.status, 403);
  assert.deepEqual(await refused.json(), { error: 'mail_needs_executive_suite' });
  const allowed = await start(mailOn);
  assert.notEqual(allowed.status, 403);
});

test('Autopilot lists email actions only while they are switched on', async (t) => {
  signedIn(t, {});
  const connectors = async (extra) => {
    const response = await call('/v1/autopilot', extra);
    assert.equal(response.status, 200);
    return new Set((await response.json()).supported.map((policy) => policy.actionClass.split('.')[0]));
  };
  const off = await connectors({});
  assert.ok(off.has('calendar') && !off.has('email') && !off.has('appointment'), [...off].join());
  const on = await connectors(actionsOn);
  assert.ok(on.has('email') && on.has('appointment'), [...on].join());
});

test('an email rule she already wrote stays listed as unavailable while email actions are off, so she can revoke it', async (t) => {
  const rule = (status) => ({ id: U(5), user_id: A, action_class: 'email.send', status, constraints: {}, connection_id: null, version: 1, granted_at: '2026-01-01T00:00:00Z', expires_at: '2027-01-01T00:00:00Z' });
  const listed = async (rules) => {
    t.mock.restoreAll();
    signedIn(t, { subscription_entitlements: [{ user_id: A, plan: 'autopilot', status: 'active' }], autopilot_rules: rules });
    const response = await call('/v1/autopilot', {});
    assert.equal(response.status, 200);
    return (await response.json()).supported.filter((policy) => policy.connector === 'email');
  };
  const live = await listed([rule('active')]);
  assert.deepEqual(live.map((policy) => [policy.actionClass, policy.available]), [['email.send', false]]);
  assert.deepEqual(await listed([rule('revoked')]), []);
});

/** The real database behind the server's REST calls, and one Google calendar whose answer the test sets. */
// The database compares events with its own clock, so these dates stay ahead of it.
const FUTURE = new Date('2036-03-08T08:00:00.000Z');

async function liveCalendar(t) {
  const h = await realChain();
  await h.admin(`insert into auth.users (id, email) values ($1, 'a@example.test')`, [A]);
  await h.admin(`insert into public.integration_connections (id, user_id, provider, kind, external_account_id, status) values ($1, $2, 'google', 'calendar', 'a@work.test', 'connected')`, [U(1), A]);
  await h.admin(`insert into public.autopilot_flexible_events (user_id, provider, external_event_id) values ($1, 'google', 'm1')`, [A]);
  const event = (id, hour, etag = `"${id}-1"`) => ({
    id, etag, summary: `Errand ${id}`, start: { dateTime: `2036-03-09T${hour}:00:00.000Z` }, end: { dateTime: `2036-03-09T${hour}:30:00.000Z` },
    organizer: { self: true }, attendees: [],
  });
  const stored = await connection(U(1), A, 'google', {});
  const state = { answer: () => json({ items: [event('m1', 13), event('e2', 17)] }), moved: [] };
  t.mock.method(console, 'warn', () => {});
  t.mock.method(globalThis, 'fetch', async (raw, request = {}) => {
    const url = new URL(String(raw));
    const body = request.body ? JSON.parse(request.body) : undefined;
    if (url.origin === env.SUPABASE_URL) {
      if (url.pathname.endsWith('/apm_service_replace_calendar_window')) {
        const { p_user_id, p_connection_id, p_provider, p_from, p_to, p_events } = body;
        return json(Number((await h.service('select public.apm_service_replace_calendar_window($1, $2, $3, $4, $5, $6) as n', [p_user_id, p_connection_id, p_provider, p_from, p_to, JSON.stringify(p_events)])).rows[0].n));
      }
      if (url.pathname.endsWith('/apm_service_account_stop')) return json((await h.service('select * from public.apm_service_account_stop($1)', [body.p_user_id])).rows);
      if (url.pathname.endsWith('/apm_service_suite_flexible_events')) {
        return json((await h.service('select public.apm_service_suite_flexible_events($1, $2) as ids', [body.p_user_id, body.p_eligible_only])).rows[0].ids);
      }
      if (request.method === 'PATCH') return json([{ id: U(1) }]);
      return json([stored]);
    }
    if (request.method === 'PATCH') {
      state.moved.push({ url: url.pathname, signal: request.signal });
      return json({ id: 'm1', start: body.start, end: body.end });
    }
    return state.answer(url);
  });
  const rows = async () => (await h.admin('select * from public.calendar_events order by external_event_id')).rows;
  const ids = async () => Object.fromEntries((await rows()).map((row) => [row.external_event_id, row.id]));
  const graph = async () => ({
    identity: { timezone: 'UTC' }, lifeAdminItems: [],
    connections: [{ id: U(1), kind: 'calendar', provider: 'google', status: 'connected', scopes: ['https://www.googleapis.com/auth/calendar.events'] }],
    calendarEvents: (await rows()).map((row) => ({
      id: row.id, connectionId: row.connection_id, provider: row.provider, externalEventId: row.external_event_id, title: row.title,
      startsAt: new Date(row.starts_at).toISOString(), endsAt: new Date(row.ends_at).toISOString(), allDay: row.all_day,
      availability: row.availability, organizer: row.organizer, attendees: row.attendees, recurrence: row.recurrence,
      sourceVersion: row.source_version, deleted: row.deleted,
    })),
  });
  let tick = 0;
  const refresh = () => mod.runCalendarRefresh(env, new Date(FUTURE.getTime() + 30 * 60_000 * tick++));
  return { h, state, event, rows, ids, graph, refresh };
}

test('a card waiting to move a meeting still works after a refresh, and is refused once the meeting itself moved or vanished', async (t) => {
  const cal = await liveCalendar(t);
  assert.match(await cal.refresh(), /^OUTPUT 1 calendars_refreshed, 0 failed/);
  const first = await cal.ids();
  const waiting = {
    connectionId: U(1), eventId: first.m1, externalEventId: 'm1', title: 'Errand m1', sourceVersion: '"m1-1"', timezone: 'UTC',
    originalStartsAt: '2036-03-09T13:00:00.000Z', originalEndsAt: '2036-03-09T13:30:00.000Z',
    startsAt: '2036-03-09T15:00:00.000Z', endsAt: '2036-03-09T15:30:00.000Z',
  };
  const approve = async () => mod.executeSuiteCalendarMove(waiting, await cal.graph(), { env, accessToken: 'jwt-a', userId: A }, FUTURE);

  await cal.refresh();
  assert.deepEqual(await cal.ids(), first, 'nothing changed: every event keeps its id');
  assert.equal(await approve(), 'm1');
  assert.ok(cal.state.moved[0].signal, 'the write to the provider has a time limit');

  cal.state.answer = () => json({ items: [cal.event('m1', 13), cal.event('e3', 19)] });
  await cal.refresh();
  const after = await cal.ids();
  assert.equal(after.m1, first.m1);
  assert.deepEqual(Object.keys(after), ['e3', 'm1'], 'the event the provider dropped is removed, the new one added');
  assert.equal(await approve(), 'm1');

  cal.state.answer = () => json({ items: [cal.event('m1', 14, '"m1-2"')] });
  await cal.refresh();
  assert.equal((await cal.ids()).m1, first.m1);
  await assert.rejects(approve(), /action_proposal_stale/, 'the meeting itself moved');

  cal.state.answer = () => json({ items: [] });
  await cal.refresh();
  assert.deepEqual(await cal.rows(), [], 'a complete read with no events empties the window');
  await assert.rejects(approve(), /action_proposal_stale/, 'the meeting is gone');
  assert.equal(cal.state.moved.length, 2);
});

test('the member’s own Sync keeps the ids too', async (t) => {
  const cal = await liveCalendar(t);
  await cal.refresh();
  const first = await cal.ids();
  const kept = (await cal.rows()).filter((row) => row.external_event_id === 'm1').map((row) => ({
    provider: 'google', external_event_id: row.external_event_id, title: row.title, starts_at: row.starts_at, ends_at: row.ends_at,
    all_day: false, availability: 'busy', source_version: row.source_version,
  }));
  await cal.h.as(A, `select public.apm_replace_calendar_window('google', $1, '2036-03-01T00:00:00Z', '2036-06-01T00:00:00Z', $2)`, [U(1), JSON.stringify(kept)]);
  assert.deepEqual(await cal.ids(), { m1: first.m1 });
});

for (const [name, answer] of [
  ['the provider fails', () => json({}, 500)],
  ['the answer has no list', () => json({})],
  ['the second page fails', (url) => url.searchParams.has('pageToken') ? json({}, 500) : json({ items: [], nextPageToken: 'p2' })],
]) {
  test(`${name}: no stored event is removed`, async (t) => {
    const cal = await liveCalendar(t);
    await cal.refresh();
    const first = await cal.ids();
    cal.state.answer = answer;
    assert.match(await cal.refresh(), /^OUTPUT 0 calendars_refreshed, 1 failed/);
    assert.deepEqual(await cal.ids(), first);
  });
}

test('a Microsoft answer with no list is a failed read, not an empty calendar', async (t) => {
  const seen = backend(t, [await connection(U(2), B, 'microsoft')], { provider: () => json({}) });
  assert.match(await mod.runCalendarRefresh(env, NOW), /^OUTPUT 0 calendars_refreshed, 1 failed/);
  assert.deepEqual(seen.rpcs, []);
});

test('a provider that never answers is given up on, for a calendar read and for a sign-in refresh', async (t) => {
  const asked = [];
  t.mock.method(AbortSignal, 'timeout', (ms) => {
    asked.push(ms);
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException('timed out', 'TimeoutError')), 10);
    return controller.signal;
  });
  const rows = [await connection(U(1), A, 'google'), await connection(U(2), B, 'microsoft', { expiresAt: Date.now() - 1000 })];
  const hang = (request) => new Promise((resolve, reject) => {
    // Unanswered for good unless the call carries a time limit.
    const forever = setTimeout(() => resolve(json({ items: [], value: [], access_token: 'late' })), 2000);
    request.signal?.addEventListener('abort', () => { clearTimeout(forever); reject(request.signal.reason); });
  });
  const seen = backend(t, rows, { provider: (url, request) => hang(request), token: (request) => hang(request) });
  assert.match(await mod.runCalendarRefresh(env, NOW), /^OUTPUT 0 calendars_refreshed, 2 failed/);
  assert.deepEqual(seen.rpcs, []);
  assert.ok(asked.includes(20_000));
});

for (const [name, response, wait] of [
  ['429 with Retry-After in seconds', () => new Response('{}', { status: 429, headers: { 'retry-after': '7200' } }), 7_200_000],
  ['429 with no Retry-After', () => json({}, 429), 3_600_000],
  ['429 asking for a month', () => new Response('{}', { status: 429, headers: { 'retry-after': '2592000' } }), 86_400_000],
  ['403 with Google’s rate reason', () => json({ error: { errors: [{ reason: 'userRateLimitExceeded' }] } }, 403), 3_600_000],
]) {
  test(`${name}: the calendar waits, and no other calendar of that provider is asked this tick`, async (t) => {
    const rows = [await connection(U(1), A, 'google'), await connection(U(2), B, 'google'), await connection(U(3), B, 'microsoft')];
    const seen = backend(t, rows, { provider: (url) => url.host === 'www.googleapis.com' ? response() : json({ value: [] }) });
    assert.match(await mod.runCalendarRefresh(env, NOW), /^OUTPUT 1 calendars_refreshed, 1 failed, 3 due/);
    assert.equal(seen.providerCalls.filter((call) => call.host === 'www.googleapis.com').length, 1);
    const stamps = seen.patches.filter((patch) => patch.url.includes(U(1)) && patch.body.refresh_attempted_at).map((patch) => Date.parse(patch.body.refresh_attempted_at));
    // Due again when the stamp is older than the normal gap: that is exactly the provider's wait.
    assert.equal(stamps.at(-1) + mod.CALENDAR_REFRESH_AFTER_MS, NOW.getTime() + wait);
    assert.ok(!seen.patches.some((patch) => patch.url.includes(U(2))), 'the second Google calendar is left for a later tick');
  });
}

test('a refusal that is not about the rate sets no wait', async (t) => {
  const seen = backend(t, [await connection(U(1), A, 'google')], { provider: () => json({ error: { errors: [{ reason: 'forbidden' }] } }, 403) });
  await mod.runCalendarRefresh(env, NOW);
  assert.equal(seen.patches.filter((patch) => patch.body.refresh_attempted_at).length, 1, 'only the claim');
});

test('a calendar is read again on the second fifteen-minute tick, not the third', async (t) => {
  const seen = backend(t, []);
  const due = async (minutes) => {
    await mod.runCalendarRefresh(env, new Date(NOW.getTime() + minutes * 60_000));
    const cutoff = Date.parse(decodeURIComponent(seen.lists.at(-1)).match(/refresh_attempted_at\.lt\.([^)&]+)/)[1]);
    return NOW.getTime() < cutoff; // Stamped at NOW: is it due at this tick?
  };
  assert.equal(await due(15), false);
  assert.equal(await due(30), true);
});
