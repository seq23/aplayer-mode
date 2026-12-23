// Worker-side contract for Autopilot standing rules (migration 0018): every
// Autopilot write goes through a governed RPC, standing execution fails closed
// before the claim when any kill switch / entitlement / permission / activation
// is missing, only a successful claim reaches the provider, results and undo
// are recorded through RPCs, replays never re-execute, and the per-action
// approval route can no longer escalate to level 5.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const srcDir = fileURLToPath(new URL('../src/', import.meta.url));
let outDir;
let repo;
let cryptoMod;
let engine;

test.before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'apm-autopilot-test-'));
  await build({
    entryPoints: { autopilot: join(srcDir, 'autopilotRepository.ts'), crypto: join(srcDir, 'crypto.ts'), engine: join(srcDir, 'actionEngine.ts'), domain: fileURLToPath(new URL('../../../packages/domain/src/autopilotFailure.ts', import.meta.url)) },
    bundle: true, format: 'esm', platform: 'neutral', outdir: outDir, logLevel: 'silent',
  });
  repo = await import(pathToFileURL(join(outDir, 'autopilot.js')).href);
  cryptoMod = await import(pathToFileURL(join(outDir, 'crypto.js')).href);
  engine = await import(pathToFileURL(join(outDir, 'engine.js')).href);
});

test.after(async () => { if (outDir) await rm(outDir, { recursive: true, force: true }); });

const USER = '00000000-0000-4000-8000-00000000000a';
const CONN = '11111111-1111-4111-8111-111111111111';
const baseEnv = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test' };
const ALL_CLASSES = 'calendar.create,email.draft,email.send,calendar.reschedule,calendar.decline,appointment.book,subscription.cancel';
const liveEnv = {
  ...baseEnv, GLOBAL_ACTION_EXECUTION: 'true', ACTION_CALENDAR_EXECUTION: 'true', ACTION_EMAIL_EXECUTION: 'true', AUTOPILOT_EXECUTION: 'true',
  AUTOPILOT_ENABLED_CLASSES: ALL_CLASSES, SUPABASE_SECRET_KEY: 'sb_secret_server_only',
  CONNECTOR_CREDENTIAL_KEY: Buffer.alloc(32, 7).toString('base64'),
};

function mockFetch(handler) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const headers = new Headers(init.headers);
    const call = { url: String(url).replace(baseEnv.SUPABASE_URL, ''), method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : undefined, apikey: headers.get('apikey'), authorization: headers.get('authorization'), ifMatch: headers.get('if-match') };
    calls.push(call);
    const { status = 200, json } = handler(call);
    return new Response(status === 204 ? null : JSON.stringify(json), { status, headers: { 'content-type': 'application/json' } });
  };
  return { calls, restore: () => { globalThis.fetch = original; } };
}

function assertNoDirectAutopilotWrites(calls) {
  for (const call of calls) {
    if (/^\/rest\/v1\/(autopilot_|actions|action_attempts|audit_events)/.test(call.url)) {
      assert.equal(call.method, 'GET', `direct ${call.method} to ${call.url}`);
    }
  }
}

const rule = {
  id: 'rule-1', userId: USER, actionClass: 'calendar.create', status: 'active', version: 1,
  constraints: { timezone: 'UTC', weekdays: [1, 2, 3, 4, 5], windowStart: '06:00', windowEnd: '09:00', maxDurationMinutes: 60, maxPerDay: 1, horizonDays: 14, collision: 'never_overlap_busy' },
  grantedAt: '2026-10-01T00:00:00Z', expiresAt: '2099-01-01T00:00:00Z', createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z',
};
const activeState = { entitled: true, masterPaused: false, rules: [rule], executions: [], classes: [{ actionClass: 'calendar.create', domain: 'calendar', actionType: 'calendar.create', reversible: true, undoMethod: 'delete_event', activationStatus: 'active' }] };
const permission = { id: 'perm-1', userId: USER, domain: 'calendar', actionType: 'calendar.create', autonomyLevel: 5, constraints: {}, enabled: true, updatedAt: '2026-10-01T00:00:00Z' };
const entitlement = { userId: USER, plan: 'autopilot', status: 'active' };
const payload = { connectionId: CONN, title: 'Strength', startsAt: '2099-01-05T06:00:00Z', endsAt: '2099-01-05T07:00:00Z' };
const executionRow = (overrides = {}) => ({
  id: 'exec-1', user_id: USER, rule_id: 'rule-1', rule_version: 1, action_class: 'calendar.create', action_id: 'act-1', status: 'claimed',
  idempotency_key: 'idem-0001', proposed_starts_at: payload.startsAt, proposed_ends_at: payload.endsAt, local_day: '2099-01-05',
  external_ref: null, failure_code: null, claimed_at: '2026-10-06T00:00:00Z', completed_at: null, reverted_at: null, ...overrides,
});
const composedCreate = { title: 'Strength', startsAt: payload.startsAt, endsAt: payload.endsAt, location: null, connectionId: CONN };
const actionRow = { id: 'act-1', user_id: USER, domain: 'calendar', action_type: 'calendar.create', status: 'executing', payload: { ...payload, composed: composedCreate }, reason: 'Routine', permission_id: 'perm-1', idempotency_key: 'autopilot:idem-0001', requires_approval: false, approved_at: '2026-10-06T00:00:00Z', executed_at: null, verified_at: null, failure_code: null, created_at: '2026-10-06T00:00:00Z', updated_at: '2026-10-06T00:00:00Z' };

// Her graph as the route reads it: one connected Google calendar, nothing protected.
const graph = { identity: { userId: USER, timezone: 'UTC' }, calendarEvents: [], lifeAdminItems: [],
  connections: [{ id: CONN, userId: USER, provider: 'google', kind: 'calendar', status: 'connected', scopes: ['https://www.googleapis.com/auth/calendar.events'], isPrimary: true }] };
const run = (env, overrides = {}) => repo.runStandingRule({
  env, accessToken: 'jwt', userId: USER, rule, state: activeState, permission, entitlement,
  idempotencyKey: 'idem-0001', reason: 'Routine', payload, graph, ...overrides,
});

test('standing execution fails closed before any claim when a switch, entitlement, permission, activation or rule is missing', async () => {
  const cases = [
    [baseEnv, {}, 'autopilot_execution_disabled'],
    [{ ...liveEnv, GLOBAL_ACTION_EXECUTION: 'false' }, {}, 'global_execution_disabled'],
    [{ ...liveEnv, ACTION_CALENDAR_EXECUTION: 'false' }, {}, 'domain_execution_disabled'],
    [liveEnv, { entitlement: { ...entitlement, plan: 'life_os' } }, 'capability_not_entitled'],
    [liveEnv, { entitlement: { ...entitlement, status: 'past_due' } }, 'capability_not_entitled'],
    [liveEnv, { permission: undefined }, 'permission_missing_or_disabled'],
    [liveEnv, { permission: { ...permission, autonomyLevel: 4 } }, 'permission_too_low'],
    [liveEnv, { rule: { ...rule, status: 'paused' } }, 'rule_inactive'],
    [liveEnv, { rule: { ...rule, expiresAt: '2020-01-01T00:00:00Z' } }, 'rule_expired'],
    [liveEnv, { state: { ...activeState, masterPaused: true } }, 'autopilot_paused'],
    [liveEnv, { state: { ...activeState, classes: [{ ...activeState.classes[0], activationStatus: 'inactive' }] } }, 'class_not_activated'],
    // Per-class Worker switch: a class not listed never runs, whatever the DB says.
    [{ ...liveEnv, AUTOPILOT_ENABLED_CLASSES: 'email.draft' }, {}, 'class_switch_off'],
    [{ ...liveEnv, AUTOPILOT_ENABLED_CLASSES: undefined }, {}, 'class_switch_off'],
    // Without the server-only key nothing could record the outcome, so nothing runs.
    [{ ...liveEnv, SUPABASE_SECRET_KEY: undefined }, {}, 'service_credential_missing'],
  ];
  for (const [env, overrides, reason] of cases) {
    const mock = mockFetch(() => ({ json: {} }));
    try {
      await assert.rejects(run(env, overrides), new RegExp(`autopilot_not_authorized:${reason}$`));
    } finally { mock.restore(); }
    assert.deepEqual(mock.calls, [], `${reason}: no claim and no provider call`);
  }
  assert.deepEqual(repo.autopilotErrorResponse(new Error('autopilot_not_authorized:class_not_activated')), { error: 'autopilot_not_authorized', status: 403, reason: 'class_not_activated' });
});

const isLiveRead = (call) => call.method === 'GET' && call.url.startsWith('https://www.googleapis.com/calendar/v3/calendars/primary/events?');
const liveItem = (startsAt, endsAt, id = 'someone-else') => ({ id, status: 'confirmed', summary: 'Dentist', etag: '"x"', start: { dateTime: startsAt }, end: { dateTime: endsAt }, organizer: { self: true } });

async function providerMock(providerStatus, { live = () => ({ json: { items: [] } }) } = {}) {
  const sealed = await cryptoMod.encryptConnectorCredential(liveEnv, { accessToken: 'provider-token', refreshToken: 'r', expiresAt: Date.now() + 3_600_000 });
  return mockFetch((call) => {
    if (call.url === '/rest/v1/rpc/apm_autopilot_claim') return { json: { replayed: false, execution: executionRow(), action: actionRow } };
    if (call.url === '/rest/v1/rpc/apm_service_autopilot_record_result') {
      return { json: executionRow(call.body.p_outcome === 'verified' ? { status: 'verified', external_ref: call.body.p_external_ref } : { status: 'failed', failure_code: call.body.p_failure_code }) };
    }
    if (call.url.startsWith('/rest/v1/integration_connections')) return { json: [{ id: CONN, provider: 'google', kind: 'calendar', encrypted_credentials: sealed.ciphertext, credential_iv: sealed.iv }] };
    if (isLiveRead(call)) return live(call);
    if (call.url.startsWith('https://www.googleapis.com/calendar/v3/calendars/primary/events')) return { status: providerStatus, json: providerStatus === 200 ? { id: 'gcal-1' } : { error: 'x' } };
    return { status: 500, json: { message: `unexpected ${call.url}` } };
  });
}

test('a granted claim executes once at the provider and records the verified result through the RPC', async () => {
  const mock = await providerMock(200);
  let result;
  try { result = await run(liveEnv); } finally { mock.restore(); }
  assertNoDirectAutopilotWrites(mock.calls);
  assert.deepEqual(mock.calls.map((c) => `${c.method} ${c.url.split('?')[0]}`), [
    'POST /rest/v1/rpc/apm_autopilot_claim',
    // The live free/busy read of the target slot comes first (review fail 1).
    'GET /rest/v1/integration_connections',
    'GET https://www.googleapis.com/calendar/v3/calendars/primary/events',
    'GET /rest/v1/integration_connections',
    'POST https://www.googleapis.com/calendar/v3/calendars/primary/events',
    'POST /rest/v1/rpc/apm_service_autopilot_record_result',
  ]);
  assert.deepEqual(mock.calls[0].body, { p_rule_id: 'rule-1', p_idempotency_key: 'idem-0001', p_payload: payload, p_reason: 'Routine' });
  assert.equal(mock.calls[0].authorization, 'Bearer jwt', 'the claim runs as the user');
  const live = new URL(mock.calls[2].url);
  assert.deepEqual([live.searchParams.get('timeMin'), live.searchParams.get('timeMax')], [payload.startsAt, payload.endsAt], 'the live read covers exactly the target slot');
  assert.deepEqual(mock.calls[5].body, { p_user_id: USER, p_execution_id: 'exec-1', p_outcome: 'verified', p_external_ref: 'gcal-1', p_failure_code: null });
  assert.equal(mock.calls[5].apikey, liveEnv.SUPABASE_SECRET_KEY, 'only the server key records the outcome');
  assert.notEqual(mock.calls[5].authorization, 'Bearer jwt');
  assert.equal(result.replayed, false);
  assert.equal(result.execution.status, 'verified');
  assert.equal(result.action.status, 'verified');
});

test('a provider failure is recorded as failed through the RPC and surfaces as execution_failed', async () => {
  const mock = await providerMock(503);
  try {
    await assert.rejects(run(liveEnv), /^Error: autopilot_execution_failed$/);
  } finally { mock.restore(); }
  assertNoDirectAutopilotWrites(mock.calls);
  const record = mock.calls.find((c) => c.url === '/rest/v1/rpc/apm_service_autopilot_record_result');
  assert.deepEqual(record.body, { p_user_id: USER, p_execution_id: 'exec-1', p_outcome: 'failed', p_external_ref: null, p_failure_code: 'provider_unavailable' });
  assert.equal(record.apikey, liveEnv.SUPABASE_SECRET_KEY, 'a failure is recorded by the Worker that saw it, never by the user');
  assert.deepEqual(repo.autopilotErrorResponse(new Error('autopilot_execution_failed')), { error: 'execution_failed', status: 502 });
});

test('Autopilot never double-books: a slot taken on the live calendar, or a calendar that cannot be read, means no write and a failed ("Not moved") row', async () => {
  for (const [name, live, code] of [
    ['taken since the last sync', () => ({ json: { items: [liveItem('2099-01-05T06:30:00Z', '2099-01-05T07:30:00Z')] } }), 'slot_taken'],
    ['provider down', () => ({ status: 503, json: { error: 'down' } }), 'provider_unavailable'],
  ]) {
    const mock = await providerMock(200, { live });
    try {
      await assert.rejects(run(liveEnv), /^Error: autopilot_execution_failed$/, name);
    } finally { mock.restore(); }
    assert.equal(mock.calls.filter((c) => c.url.startsWith('https://') && c.method !== 'GET').length, 0, `${name}: nothing written to the calendar`);
    const record = mock.calls.find((c) => c.url === '/rest/v1/rpc/apm_service_autopilot_record_result');
    assert.equal(record.body.p_outcome, 'failed', name);
    assert.equal(record.body.p_failure_code, code, name);
  }
  // Her own protected Life-areas time counts as busy too, and a free live slot still books.
  const blocked = await providerMock(200);
  try {
    await assert.rejects(run(liveEnv, { graph: { ...graph, lifeAdminItems: [{ id: 'l1', status: 'scheduled', startsAt: '2099-01-05T06:00:00Z', endsAt: '2099-01-05T06:30:00Z' }] } }), /autopilot_execution_failed/);
  } finally { blocked.restore(); }
  assert.equal(blocked.calls.filter((c) => c.method === 'POST' && c.url.startsWith('https://')).length, 0);
});

test('a replayed idempotency key never reaches the provider', async () => {
  const mock = mockFetch((call) => (call.url === '/rest/v1/rpc/apm_autopilot_claim'
    ? { json: { replayed: true, execution: executionRow({ status: 'verified', external_ref: 'gcal-1' }), action: { ...actionRow, status: 'verified' } } }
    : { status: 500, json: { message: 'must not be called' } }));
  let result;
  try { result = await run(liveEnv); } finally { mock.restore(); }
  assert.equal(result.replayed, true);
  assert.equal(result.execution.externalRef, 'gcal-1');
  assert.deepEqual(mock.calls.map((c) => c.url), ['/rest/v1/rpc/apm_autopilot_claim']);
});

test('database refusals surface as typed errors with documented HTTP mappings', async () => {
  const mock = mockFetch(() => ({ status: 403, json: { code: '42501', message: 'autopilot_outside_rule' } }));
  try {
    await assert.rejects(run(liveEnv), /^Error: autopilot_outside_rule$/);
  } finally { mock.restore(); }
  assert.deepEqual(repo.autopilotErrorResponse(new Error('autopilot_outside_rule')), { error: 'outside_rule', status: 403 });
  assert.deepEqual(repo.autopilotErrorResponse(new Error('autopilot_collision')), { error: 'collision', status: 409 });
  assert.deepEqual(repo.autopilotErrorResponse(new Error('autopilot_required')), { error: 'autopilot_required', status: 403 });
  assert.deepEqual(repo.autopilotErrorResponse(new Error('autopilot_class_not_activated')), { error: 'class_not_activated', status: 403 });
  assert.deepEqual(repo.autopilotErrorResponse(new Error('autopilot_unsupported_action_class')), { error: 'unsupported_action_class', status: 400 });
  assert.equal(repo.autopilotErrorResponse(new Error('something_else')), undefined);
  const opaque = mockFetch(() => ({ status: 500, json: { message: 'internal; DROP' } }));
  try {
    await assert.rejects(run(liveEnv), (error) => error.name === 'SupabaseRestError');
  } finally { opaque.restore(); }
});

test('rule lifecycle writes are RPC-only with exactly the documented arguments', async () => {
  const ruleRow = { id: 'rule-1', user_id: USER, action_class: 'calendar.create', status: 'active', constraints: rule.constraints, version: 2, granted_at: rule.grantedAt, expires_at: rule.expiresAt, paused_at: null, revoked_at: null, revoke_reason: null, last_executed_at: null, created_at: rule.createdAt, updated_at: rule.updatedAt };
  const mock = mockFetch((call) => ({ json: call.url.endsWith('set_master_pause') ? { user_id: USER, paused: true, paused_at: null } : ruleRow }));
  try {
    await repo.grantAutopilotRule(baseEnv, 'jwt', { actionClass: 'calendar.create', constraints: rule.constraints, expiresAt: rule.expiresAt });
    await repo.grantAutopilotRule(baseEnv, 'jwt', { actionClass: 'calendar.create', constraints: rule.constraints, expiresAt: rule.expiresAt, connectionId: '22222222-2222-4222-8222-222222222222' });
    await repo.updateAutopilotRule(baseEnv, 'jwt', 'rule-1', { expectedVersion: 1, expiresAt: rule.expiresAt });
    await repo.setAutopilotRuleStatus(baseEnv, 'jwt', 'rule-1', 'paused', 2);
    await repo.revokeAutopilotRule(baseEnv, 'jwt', 'rule-1');
    await repo.setAutopilotMasterPause(baseEnv, 'jwt', true);
  } finally { mock.restore(); }
  assertNoDirectAutopilotWrites(mock.calls);
  const body = (fn) => mock.calls.find((c) => c.url === `/rest/v1/rpc/${fn}`).body;
  // The rule names the account it acts on (0065): null = the primary of its kind.
  const grants = mock.calls.filter((c) => c.url === '/rest/v1/rpc/apm_autopilot_grant_rule').map((c) => c.body);
  assert.deepEqual(grants, [
    { p_action_class: 'calendar.create', p_constraints: rule.constraints, p_expires_at: rule.expiresAt, p_connection_id: null },
    { p_action_class: 'calendar.create', p_constraints: rule.constraints, p_expires_at: rule.expiresAt, p_connection_id: '22222222-2222-4222-8222-222222222222' },
  ]);
  assert.deepEqual(body('apm_autopilot_update_rule'), { p_id: 'rule-1', p_expected_version: 1, p_constraints: null, p_expires_at: rule.expiresAt });
  assert.deepEqual(body('apm_autopilot_set_rule_status'), { p_id: 'rule-1', p_status: 'paused', p_expected_version: 2 });
  assert.deepEqual(body('apm_autopilot_revoke_rule'), { p_id: 'rule-1', p_reason: null });
  assert.deepEqual(body('apm_autopilot_set_master_pause'), { p_paused: true });
});

test('ordinary reads are skipped without entitlement; data-rights export reads through the owner-only RPC', async () => {
  const mock = mockFetch(() => ({ json: [] }));
  try {
    const state = await repo.getAutopilotState(baseEnv, 'jwt', USER, false);
    assert.equal(state.entitled, false);
    assert.deepEqual(state.rules, []);
  } finally { mock.restore(); }
  assert.deepEqual(mock.calls.map((c) => c.url), ['/rest/v1/autopilot_action_classes?select=*&order=class_key.asc']);

  const exp = mockFetch(() => ({ json: { autopilot_rules: [], autopilot_executions: [executionRow({ status: 'reverted' })], autopilot_settings: { user_id: USER, paused: true } } }));
  let exported;
  try { exported = await repo.getAutopilotExportState(baseEnv, 'jwt'); } finally { exp.restore(); }
  assert.deepEqual(exp.calls.map((c) => [c.method, c.url]), [['POST', '/rest/v1/rpc/apm_autopilot_data_rights_export']]);
  assert.equal(exported.executions[0].status, 'reverted');
  assert.equal(exported.masterPaused, true);
});

test('undo reads the owner-only target, needs the provider switches, and records the reversal by RPC', async () => {
  const target = { executionId: 'exec-1', domain: 'calendar', connectorKind: 'calendar', undoMethod: 'delete_event', externalRef: 'gcal-1', connectionId: CONN };
  const off = mockFetch(() => ({ json: target }));
  try {
    await assert.rejects(repo.undoStandingExecution({ env: baseEnv, accessToken: 'jwt', userId: USER, executionId: 'exec-1' }), /autopilot_not_authorized/);
  } finally { off.restore(); }
  assert.deepEqual(off.calls.map((c) => c.url), ['/rest/v1/rpc/apm_autopilot_undo_target']);

  const sealed = await cryptoMod.encryptConnectorCredential(liveEnv, { accessToken: 'provider-token', expiresAt: Date.now() + 3_600_000 });
  const live = mockFetch((call) => {
    if (call.url === '/rest/v1/rpc/apm_autopilot_undo_target') return { json: target };
    if (call.url.startsWith('/rest/v1/integration_connections')) return { json: [{ id: CONN, provider: 'google', kind: 'calendar', encrypted_credentials: sealed.ciphertext, credential_iv: sealed.iv }] };
    if (call.url.startsWith('https://www.googleapis.com/')) return { status: 404, json: {} };
    if (call.url === '/rest/v1/rpc/apm_service_autopilot_record_undo') return { json: executionRow({ status: 'reverted', external_ref: 'gcal-1', reverted_at: '2026-10-06T01:00:00Z' }) };
    return { status: 500, json: {} };
  });
  let reverted;
  try { reverted = await repo.undoStandingExecution({ env: liveEnv, accessToken: 'jwt', userId: USER, executionId: 'exec-1', graph }); } finally { live.restore(); }
  assertNoDirectAutopilotWrites(live.calls);
  assert.deepEqual(live.calls.map((c) => `${c.method} ${c.url.split('?')[0]}`), [
    'POST /rest/v1/rpc/apm_autopilot_undo_target',
    'GET /rest/v1/integration_connections',
    'DELETE https://www.googleapis.com/calendar/v3/calendars/primary/events/gcal-1',
    'POST /rest/v1/rpc/apm_service_autopilot_record_undo',
  ]);
  assert.equal(live.calls.at(-1).apikey, liveEnv.SUPABASE_SECRET_KEY);
  assert.deepEqual(live.calls.at(-1).body, { p_user_id: USER, p_execution_id: 'exec-1' });
  assert.equal(reverted.status, 'reverted');
});

test('no Worker source writes Autopilot tables directly, re-audits governed transitions, or escalates approvals to level 5', async () => {
  const files = (await readdir(srcDir, { recursive: true })).filter((f) => f.endsWith('.ts'));
  assert.ok(files.length > 5);
  for (const file of files) {
    const text = await readFile(join(srcDir, file), 'utf8');
    for (const match of text.matchAll(/\/rest\/v1\/autopilot_[a-z_]+[^\n]*\n?[^\n]*\n?[^\n]*/g)) {
      assert.doesNotMatch(match[0], /method:\s*'(POST|PATCH|PUT|DELETE)'/, `${file}: direct Autopilot write`);
    }
    assert.doesNotMatch(text, /audit\([^)]*'autopilot\./, `${file}: Autopilot audit is written by the governed RPC`);
  }
  for (const file of files) {
    const text = await readFile(join(srcDir, file), 'utf8');
    // The self-service result/undo RPCs were dropped in 0033 (Phase C P2).
    assert.doesNotMatch(text, /'apm_autopilot_record_(result|undo)'/, `${file}: results are Worker-recorded only`);
  }
  const repoSource = await readFile(join(srcDir, 'autopilotRepository.ts'), 'utf8');
  assert.match(repoSource, /serviceRecord = <T>\(env: ApiEnv, fn: string, args: Record<string, unknown>\) => autopilotRpc<T>\(env, SERVICE_ROLE_TOKEN, fn, args\)/);
  const engine = await readFile(join(srcDir, 'actionEngine.ts'), 'utf8');
  assert.match(engine, /const requestedLevel: AutonomyLevel = 4;/);
  assert.doesNotMatch(engine, /requiresApproval \? 4 : 5/);
  // 0043: the Worker no longer writes the actions table; the service-role prepare
  // function always inserts requires_approval = true and never resets an existing row.
  assert.doesNotMatch(engine, /\/rest\/v1\/actions|\/rest\/v1\/action_attempts/, 'actions are written only through the 0043 service functions');
  const ledger = await readFile(fileURLToPath(new URL('../migrations/0043_governed_write_surface.sql', import.meta.url)), 'utf8');
  const prepare = ledger.slice(ledger.indexOf('function private.apm_service_action_prepare'), ledger.indexOf('function private.apm_service_action_claim'));
  assert.match(prepare, /values \(p_user_id, p_domain, p_action_type, 'prepared', p_payload, p_reason, p_permission_id, p_idempotency_key, true, now\(\)\)/);
  assert.match(prepare, /on conflict \(user_id, idempotency_key\) do nothing/);
  const index = await readFile(join(srcDir, 'index.ts'), 'utf8');
  const exportRoute = index.slice(index.indexOf("'/v1/privacy/export'"), index.indexOf("app.post('/v1/privacy/delete'"));
  assert.match(exportRoute, /getAutopilotExportState/);
  for (const route of ["'/v1/autopilot/rules'", "'/v1/autopilot/rules/:id/run'"]) {
    const body = index.slice(index.indexOf(route), index.indexOf('\n});', index.indexOf(route)));
    assert.match(body, /autopilot_required/, `${route} must check the entitlement before calling the database`);
  }
});

test('email actions with control characters in To/Subject are refused before any credential or provider call', async () => {
  const mock = mockFetch(() => ({ status: 500, json: {} }));
  try {
    for (const [to, subject] of [['teacher@school.example.org', 'Hi\r\nBcc: x@elsewhere.example.com'], ['a@b.org\r\nCc: c@d.org', 'Hi']]) {
      const action = { id: 'a', userId: USER, domain: 'email', actionType: 'email.draft', status: 'executing', payload: { connectionId: CONN, to, subject, body: 'x' }, reason: 'r', idempotencyKey: 'k', requiresApproval: false, createdAt: '', updatedAt: '' };
      await assert.rejects(engine.executeConnectorAction(action, { env: liveEnv, accessToken: 'jwt', userId: USER }), /email_action_invalid/);
    }
  } finally { mock.restore(); }
  assert.deepEqual(mock.calls, []);
});

// ---------------------------------------------------------------------------
// Action classes from the 6 Oct 2026 ruling (migration 0033)
// ---------------------------------------------------------------------------

async function sealedConnection(kind) {
  const sealed = await cryptoMod.encryptConnectorCredential(liveEnv, { accessToken: 'provider-token', refreshToken: 'r', expiresAt: Date.now() + 3_600_000 });
  // Mail is Outlook only; calendars stay Google here.
  return [{ id: CONN, provider: kind === 'email' ? 'microsoft' : 'google', kind, encrypted_credentials: sealed.ciphertext, credential_iv: sealed.iv }];
}

const classState = (actionClass, domain, connectorKind) => ({
  ...activeState,
  rules: [{ ...rule, actionClass }],
  classes: [{ actionClass, domain, connectorKind, actionType: actionClass, reversible: true, undoMethod: 'none', undoLabel: 'x', activationStatus: 'active' }],
});
const classPermission = (domain, actionType) => ({ ...permission, domain, actionType });
const standingAction = (actionClass, domain, proposal, composed) => ({
  ...actionRow, domain, action_type: actionClass, payload: { ...proposal, composed: { ...composed, connectionId: CONN } },
});

async function runClass({ actionClass, domain, connectorKind, proposal, composed, provider }) {
  const connection = await sealedConnection(connectorKind);
  const mock = mockFetch((call) => {
    if (call.url === '/rest/v1/rpc/apm_autopilot_claim') return { json: { replayed: false, execution: executionRow({ action_class: actionClass }), action: standingAction(actionClass, domain, proposal, composed) } };
    if (call.url === '/rest/v1/rpc/apm_service_autopilot_record_result') return { json: executionRow({ action_class: actionClass, status: call.body.p_outcome, external_ref: call.body.p_external_ref }) };
    if (call.url.startsWith('/rest/v1/integration_connections')) return { json: connection };
    if (call.url.startsWith('https://')) return provider(call);
    return { status: 500, json: { message: `unexpected ${call.url}` } };
  });
  let result;
  try {
    result = await repo.runStandingRule({
      env: liveEnv, accessToken: 'jwt', userId: USER, rule: { ...rule, actionClass }, state: classState(actionClass, domain, connectorKind),
      permission: classPermission(domain, actionClass), entitlement, idempotencyKey: 'idem-0001', reason: 'Standing run', payload: proposal, graph,
    });
  } finally { mock.restore(); }
  assertNoDirectAutopilotWrites(mock.calls);
  return { result, calls: mock.calls };
}

test('email.send sends exactly the database-composed message from Outlook, never the raw proposal', async () => {
  const proposal = { connectionId: CONN, kind: 'template', to: 'coach@club.example.com', templateId: 'birthday' };
  const composed = { to: 'coach@club.example.com', subject: 'Happy birthday!', body: 'Wishing you a wonderful year.', kind: 'template' };
  const { result, calls } = await runClass({
    actionClass: 'email.send', domain: 'email', connectorKind: 'email', proposal, composed,
    provider: () => ({ status: 202, json: {} }),
  });
  const send = calls.find((c) => c.url.startsWith('https://'));
  assert.equal(send.url, 'https://graph.microsoft.com/v1.0/me/sendMail');
  assert.deepEqual(send.body.message.toRecipients, [{ emailAddress: { address: 'coach@club.example.com' } }]);
  assert.equal(send.body.message.subject, 'Happy birthday!');
  assert.equal(send.body.message.body.content, 'Wishing you a wonderful year.');
  assert.equal(calls.some((c) => new URL(c.url, 'https://local.invalid').hostname === 'gmail.googleapis.com'), false);
  assert.equal(result.execution.status, 'verified');
});

test('appointment.book and subscription.cancel send fixed text from the user mailbox; a stop never reaches a provider', async () => {
  for (const [actionClass, domain] of [['appointment.book', 'appointment'], ['subscription.cancel', 'subscription']]) {
    const composed = { to: 'desk@clinic.example.com', subject: `Request: ${actionClass}`, body: 'Fixed text.' };
    const { calls } = await runClass({ actionClass, domain, connectorKind: 'email', proposal: { connectionId: CONN }, composed, provider: () => ({ status: 202, json: {} }) });
    const send = calls.find((c) => c.url.startsWith('https://'));
    assert.equal(send.url, 'https://graph.microsoft.com/v1.0/me/sendMail', actionClass);
    assert.deepEqual(send.body.message.toRecipients, [{ emailAddress: { address: 'desk@clinic.example.com' } }]);
  }

  const mock = mockFetch((call) => (call.url === '/rest/v1/rpc/apm_autopilot_claim'
    ? { json: { replayed: false, stopped: 'payment_required', action: { ...actionRow, domain: 'appointment', action_type: 'appointment.book', status: 'prepared', requires_approval: true, payload: { proposal: {}, stoppedReason: 'payment_required' } } } }
    : { status: 500, json: { message: 'must not be called' } }));
  let stopped;
  try {
    stopped = await repo.runStandingRule({
      env: liveEnv, accessToken: 'jwt', userId: USER, rule: { ...rule, actionClass: 'appointment.book' }, state: classState('appointment.book', 'appointment', 'email'),
      permission: classPermission('appointment', 'appointment.book'), entitlement, idempotencyKey: 'idem-0001', reason: 'Standing run',
      payload: { paymentRequired: true },
    });
  } finally { mock.restore(); }
  assert.equal(stopped.stopped, 'payment_required');
  assert.equal(stopped.action.status, 'prepared');
  assert.deepEqual(mock.calls.map((c) => c.url), ['/rest/v1/rpc/apm_autopilot_claim'], 'a stop never reaches a provider or records a result');
  // Approving a stop can never make APM pay, book or log in.
  await assert.rejects(engine.approveAndMaybeExecuteAction({ env: liveEnv, accessToken: 'jwt', userId: USER, action: { ...stopped.action, payload: { stoppedReason: 'payment_required' } }, permission: { ...permission, autonomyLevel: 4 }, entitlement }), /action_needs_user/);
});

test('calendar.reschedule moves only the database-resolved event, notifying attendees; undo moves it back', async () => {
  const proposal = { eventId: '22222222-2222-4222-8222-222222222222', startsAt: '2099-01-05T16:00:00Z', endsAt: '2099-01-05T17:00:00Z' };
  const composed = { externalEventId: 'ev-plain', title: 'Weekly sync', startsAt: proposal.startsAt, endsAt: proposal.endsAt, originalStartsAt: '2099-01-05T10:00:00Z', originalEndsAt: '2099-01-05T11:00:00Z' };
  const { calls } = await runClass({ actionClass: 'calendar.reschedule', domain: 'calendar', connectorKind: 'calendar', proposal, composed, provider: (call) => ({ json: isLiveRead(call) ? { items: [] } : { id: 'ev-plain' } }) });
  const patch = calls.find((c) => c.url.startsWith('https://') && c.method === 'PATCH');
  assert.equal(`${patch.method} ${patch.url}`, 'PATCH https://www.googleapis.com/calendar/v3/calendars/primary/events/ev-plain?sendUpdates=all');
  assert.deepEqual(patch.body, { start: { dateTime: proposal.startsAt }, end: { dateTime: proposal.endsAt } });

  const connection = await sealedConnection('calendar');
  const target = { executionId: 'exec-1', domain: 'calendar', connectorKind: 'calendar', undoMethod: 'restore_time', externalRef: 'ev-plain', connectionId: CONN,
    originalStartsAt: composed.originalStartsAt, originalEndsAt: composed.originalEndsAt, movedStartsAt: proposal.startsAt, movedEndsAt: proposal.endsAt };
  const undoWith = (live, busy = []) => mockFetch((call) => {
    if (call.url === '/rest/v1/rpc/apm_autopilot_undo_target') return { json: target };
    if (call.url.startsWith('/rest/v1/integration_connections')) return { json: connection };
    if (isLiveRead(call)) return { json: { items: busy } };
    if (call.url.startsWith('https://') && call.method === 'GET') return { json: live };
    if (call.url.startsWith('https://')) return { json: {} };
    if (call.url === '/rest/v1/rpc/apm_service_autopilot_record_undo') return { json: executionRow({ status: 'reverted' }) };
    return { status: 500, json: {} };
  });
  // She moved it herself since: Undo refuses and writes nothing.
  const changed = undoWith({ etag: '"e2"', start: { dateTime: '2099-01-06T09:00:00Z' }, end: { dateTime: '2099-01-06T10:00:00Z' } });
  try {
    await assert.rejects(repo.undoStandingExecution({ env: liveEnv, accessToken: 'jwt', userId: USER, executionId: 'exec-1', graph }), /autopilot_undo_event_changed/);
  } finally { changed.restore(); }
  assert.equal(changed.calls.filter((c) => c.url.startsWith('https://') && c.method !== 'GET').length, 0);
  assert.equal(changed.calls.some((c) => c.url.includes('record_undo')), false);
  // Undo never double-books (review fail 2): the old time was taken since, so the event stays where it is.
  const taken = undoWith({ etag: '"e1"', start: { dateTime: proposal.startsAt }, end: { dateTime: proposal.endsAt } }, [liveItem('2099-01-05T10:30:00Z', '2099-01-05T11:30:00Z')]);
  try {
    await assert.rejects(repo.undoStandingExecution({ env: liveEnv, accessToken: 'jwt', userId: USER, executionId: 'exec-1', graph }), /autopilot_undo_slot_taken/);
  } finally { taken.restore(); }
  assert.equal(taken.calls.filter((c) => c.url.startsWith('https://') && c.method !== 'GET').length, 0, 'nothing moved');
  assert.equal(taken.calls.some((c) => c.url.includes('record_undo')), false);
  const liveUndo = new URL(taken.calls.find(isLiveRead).url);
  assert.deepEqual([liveUndo.searchParams.get('timeMin'), liveUndo.searchParams.get('timeMax')], [composed.originalStartsAt, composed.originalEndsAt]);
  assert.deepEqual(repo.autopilotErrorResponse(new Error('autopilot_undo_slot_taken')), { error: 'undo_slot_taken', status: 409 });
  // Still where Autopilot put it: restored under that read's ETag.
  const undo = undoWith({ etag: '"e1"', start: { dateTime: proposal.startsAt }, end: { dateTime: proposal.endsAt } });
  try { await repo.undoStandingExecution({ env: liveEnv, accessToken: 'jwt', userId: USER, executionId: 'exec-1', graph }); } finally { undo.restore(); }
  const back = undo.calls.find((c) => c.url.startsWith('https://') && c.method === 'PATCH');
  assert.deepEqual(back.body, { start: { dateTime: composed.originalStartsAt }, end: { dateTime: composed.originalEndsAt } });
  assert.equal(back.ifMatch, '"e1"');
});

test('calendar.decline answers as the invited user with the rule note; undo re-accepts', async () => {
  const note = 'Thank you for the invitation. This time falls outside the hours I keep for meetings.';
  const { calls } = await runClass({
    actionClass: 'calendar.decline', domain: 'calendar', connectorKind: 'calendar',
    proposal: { eventId: '33333333-3333-4333-8333-333333333333' },
    composed: { externalEventId: 'ev-late', title: 'Team catch-up', note },
    provider: (call) => (call.method === 'GET'
      ? { json: { attendees: [{ email: 'org@x.org', responseStatus: 'accepted' }, { email: 'me@x.org', self: true, responseStatus: 'needsAction' }] } }
      : { json: { id: 'ev-late' } }),
  });
  const provider = calls.filter((c) => c.url.startsWith('https://')).map((c) => `${c.method} ${c.url}`);
  assert.deepEqual(provider, [
    'GET https://www.googleapis.com/calendar/v3/calendars/primary/events/ev-late',
    'PATCH https://www.googleapis.com/calendar/v3/calendars/primary/events/ev-late?sendUpdates=all',
  ]);
  const attendees = calls.find((c) => c.method === 'PATCH').body.attendees;
  assert.deepEqual(attendees.find((a) => a.self), { email: 'me@x.org', self: true, responseStatus: 'declined', comment: note });
  assert.deepEqual(attendees.find((a) => !a.self), { email: 'org@x.org', responseStatus: 'accepted' }, 'other attendees are untouched');
});

test('irreversible classes cannot be undone and say so; a standing write without composed content is refused', async () => {
  assert.deepEqual(repo.autopilotErrorResponse(new Error('autopilot_cannot_undo')), { error: 'cannot_undo', status: 409 });
  assert.deepEqual(repo.autopilotErrorResponse(new Error('autopilot_event_protected')), { error: 'event_protected', status: 403 });
  assert.deepEqual(repo.autopilotErrorResponse(new Error('autopilot_connector_scope_missing')), { error: 'connector_scope_missing', status: 403 });
  assert.deepEqual(repo.autopilotErrorResponse(new Error('autopilot_payment_data_refused')), { error: 'payment_data_refused', status: 403 });
  await assert.rejects(engine.revertStandingConnectorAction({ undoMethod: 'none', connectionId: CONN, externalRef: 'x' }, { env: liveEnv, accessToken: 'jwt', userId: USER }), /autopilot_cannot_undo/);
  const mock = mockFetch(() => ({ status: 500, json: {} }));
  try {
    const raw = { id: 'a', userId: USER, domain: 'email', actionType: 'email.send', status: 'executing', payload: { connectionId: CONN, to: 'x@evil.example', subject: 's', body: 'b' }, reason: 'r', idempotencyKey: 'k', requiresApproval: false, createdAt: '', updatedAt: '' };
    await assert.rejects(engine.executeStandingConnectorAction(raw, { env: liveEnv, accessToken: 'jwt', userId: USER }), /standing_action_not_composed/);
  } finally { mock.restore(); }
  assert.deepEqual(mock.calls, []);
});

test('write scopes are a separate consent: read is the default, act adds only the Autopilot write scopes', async () => {
  const outOauth = await mkdtemp(join(tmpdir(), 'apm-oauth-test-'));
  try {
    await build({ entryPoints: { oauth: join(srcDir, 'connectors/oauth.ts') }, bundle: true, format: 'esm', platform: 'neutral', outdir: outOauth, logLevel: 'silent' });
    const { oauthScopes } = await import(pathToFileURL(join(outOauth, 'oauth.js')).href);
    const writes = /calendar\.events(?!\.readonly)|gmail\.(send|compose)|ReadWrite|Mail\.Send/;
    // Google read consent is the narrowest calendar scope: events only, read-only (not calendar.readonly's settings and metadata).
    assert.deepEqual(oauthScopes('google', 'calendar').filter((scope) => { try { return new URL(scope).hostname === 'www.googleapis.com'; } catch { return false; } }), ['https://www.googleapis.com/auth/calendar.events.readonly']);
    for (const [provider, kind] of [['google', 'calendar'], ['microsoft', 'calendar'], ['microsoft', 'email']]) {
      assert.equal(oauthScopes(provider, kind).some((scope) => writes.test(scope)), false, `${provider}:${kind} read consent never carries a write scope`);
      assert.equal(oauthScopes(provider, kind, 'act').some((scope) => writes.test(scope)), true, `${provider}:${kind} act consent adds the write scope`);
    }
    assert.throws(() => oauthScopes('google', 'email'), /outlook_mail_required/);
    assert.throws(() => oauthScopes('google', 'email', 'act'), /outlook_mail_required/);
  } finally { await rm(outOauth, { recursive: true, force: true }); }
  const index = await readFile(join(srcDir, 'index.ts'), 'utf8');
  assert.match(index, /access: z\.enum\(\['read','act'\]\)\.default\('read'\)/);
});

test('every failure the standing path can throw is recorded as one closed code with a plain sentence; nothing raw reaches a screen', async () => {
  const domain = await import(pathToFileURL(join(outDir, 'domain.js')).href);
  const codes = Object.keys(domain.AUTOPILOT_FAILURE_SENTENCES);
  for (const [code, sentence] of Object.entries(domain.AUTOPILOT_FAILURE_SENTENCES)) {
    assert.match(sentence, /^[A-Z].*\.$/, code);
    assert.doesNotMatch(sentence, /\b[a-z]+_[a-z_]+\b|\d{3}/, `${code}: no code or status in the sentence`);
  }
  // Every literal error the standing path's files can throw, plus the provider shapes.
  const files = ['actionEngine.ts', 'autopilotRepository.ts', 'suiteCalendar.ts', 'connectors/oauth.ts', 'connectors/calendar.ts'];
  const thrown = new Set(['PROVIDER_UNAVAILABLE:503:google', 'CONNECTOR_NEEDS_REAUTH:microsoft', 'google_calendar_action_failed:503', 'microsoft_send_failed:400', 'autopilot_slot_taken_live']);
  for (const file of files) {
    for (const [, message] of (await readFile(join(srcDir, file), 'utf8')).matchAll(/throw new Error\(['`]([^'`$]+)/g)) thrown.add(message);
  }
  assert.ok(thrown.size >= 25, `found ${thrown.size} thrown messages`);
  for (const message of thrown) {
    const code = domain.classifyAutopilotFailure(new Error(message));
    assert.ok(codes.includes(code), `${message} → ${code}`);
    assert.equal(domain.autopilotFailureSentence(code), domain.AUTOPILOT_FAILURE_SENTENCES[code]);
  }
  assert.equal(domain.classifyAutopilotFailure(new TypeError('fetch failed')), 'provider_unavailable');
  assert.equal(domain.classifyAutopilotFailure(new Error('autopilot_slot_taken_live')), 'slot_taken');
  // Rows written before the codes were closed still read as a sentence.
  assert.equal(domain.autopilotFailureSentence('google_calendar_action_failed:503'), domain.AUTOPILOT_FAILURE_SENTENCES.provider_unavailable);
  // No screen prints a failure code itself.
  const appDir = fileURLToPath(new URL('../../../apps/mobile/', import.meta.url));
  const screens = [];
  for (const root of ['app', 'src']) {
    for (const entry of await readdir(join(appDir, root), { recursive: true })) if (/\.tsx$/.test(entry)) screens.push(join(appDir, root, entry));
  }
  assert.ok(screens.length > 20);
  for (const file of screens) {
    const source = await readFile(file, 'utf8');
    for (const [match] of source.matchAll(/\{[^{}]*\bfailureCode\b[^{}]*\}/g)) {
      if (/autopilotFailureSentence\(/.test(match) || /\?\s*</.test(match) || /\?\s*$/.test(match)) continue;
      assert.fail(`${file}: renders a raw failure code: ${match}`);
    }
  }
});
