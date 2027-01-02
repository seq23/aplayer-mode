// Worker-side contract for the BHPC daily loop (services/api/src/dailyLoop.ts + routes):
//   * Today never runs dry: an installed user's active goal without a plan gets one
//     (governed RPC, source `backfill`) and Today prints its foreground action;
//   * the intake and the Goals tab create plans through the governed RPCs;
//   * check-in runs the Mood Gate for the user's LOCAL day and locks the agenda;
//   * mid-day negotiation is refused before any write; RPC errors map to HTTP;
//   * the data-rights export carries plans, completions and day records.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const srcDir = fileURLToPath(new URL('../src/', import.meta.url));
let outDir; let app; let planning;

test.before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'apm-loop-worker-'));
  await build({
    entryPoints: { app: join(srcDir, 'index.ts'), planning: fileURLToPath(new URL('../../../packages/planning/src/index.ts', import.meta.url)) },
    bundle: true, format: 'esm', platform: 'neutral', outdir: outDir, logLevel: 'silent',
  });
  app = (await import(pathToFileURL(join(outDir, 'app.js')).href)).default;
  planning = await import(pathToFileURL(join(outDir, 'planning.js')).href);
});
test.after(async () => { if (outDir) await rm(outDir, { recursive: true, force: true }); });

const USER = '00000000-0000-4000-8000-00000000000a';
const GOAL = '00000000-0000-4000-8000-0000000000g1'.replace('g', 'a');
const PLAN_ID = '00000000-0000-4000-8000-0000000000p1'.replace('p', 'b');
const TZ = 'Pacific/Auckland';
const env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', SUPABASE_SECRET_KEY: 'sb_secret_test', AUTH_DEV_BYPASS_USER_ID: USER };
const localToday = () => planning.calendarDateInTimezone(new Date(), TZ);

function personalOsRow() {
  return {
    user_id: USER, north_star: null, core_values: [], non_negotiables: [], failure_patterns: [], body_context: null,
    work_money_context: null, mind_spirit_learning_context: null, weekly_cadence: { heavyDays: [], lightDays: [] },
    coaching_style: { firmness: 'direct' }, accountability: { dayStart: 'guided' }, active_mode: 'standard', foreground_goal_id: GOAL,
    morning_sequence: ['Drink water'], scheduling_preference: 'ordered_stack', hard_boundaries: [], scoring_config: { enabled: true, showSevenDaySnapshot: true },
    stabilization_started_at: '2026-09-01', installed_at: '2026-09-01T00:00:00Z', updated_at: '2026-09-01T00:00:00Z',
    mode_started_at: null, mode_ends_at: null, mode_focus: null, recovery_locked_until: null, mode_resume: null,
  };
}

function harness({ installed = true, rpcErrors = {}, tracks = [], os = {} } = {}) {
  const store = {
    user_profiles: [{ user_id: USER, display_name: 'Ana', timezone: TZ, current_season: null, becoming: null }],
    goals: [{ id: GOAL, title: 'lose 30 lbs', outcome: null, status: 'active', health: 'unknown', pillar: 'movement', target_date: null, priority: 1, provenance_kind: 'stated', source_type: 'manual', source_ref: null, confidence: 1, created_at: '2026-09-01T00:00:00Z' }],
    personal_os: installed ? [{ ...personalOsRow(), ...os }] : [],
    tracks: tracks.map((key) => ({ id: `t-${key}`, user_id: USER, key, name: key, active: true, foreground: false, provenance_kind: 'stated', source_type: 'manual', source_ref: null, confidence: 1, created_at: '2026-09-01T00:00:00Z' })),
    subscription_entitlements: [{ user_id: USER, plan: 'beta', status: 'active', provider: null, current_period_end: null }],
    goal_plans: [],
    plan_action_completions: [],
    day_records: [],
  };
  const calls = { rpc: [], audits: [], writes: [] };
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const path = String(url).replace(env.SUPABASE_URL, '');
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(init.body) : undefined;
    const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
    const rpc = path.match(/^\/rest\/v1\/rpc\/([a-z0-9_]+)/)?.[1];
    // 0093: 18+ confirmed; the health-data consent is granted unless a test withdraws it.
    if (rpc === 'apm_my_account_stop') return json([]);
    if (rpc === 'apm_my_consents') return json({ ageConfirmedAt: '2026-10-08T00:00:00Z', healthData: store.healthConsent === false ? { decision: 'withdrawn', recordedAt: '2026-10-08T00:00:00Z', policyVersion: '2026-10-08' } : { decision: 'granted', recordedAt: '2026-10-08T00:00:00Z', policyVersion: '2026-10-08' } });
    if (rpc === 'apm_service_record_audit') {
      // Audits go through the service-role allow-list, with the server-only key.
      assert.equal(new Headers(init.headers).get('apikey'), env.SUPABASE_SECRET_KEY);
      calls.audits.push({ user_id: body.p_user_id, event_type: body.p_event_type, actor_type: body.p_actor_type, object_type: body.p_object_type, object_id: body.p_object_id, metadata: body.p_metadata });
      return new Response(null, { status: 204 });
    }
    if (rpc) {
      calls.rpc.push({ fn: rpc, args: body });
      if (rpcErrors[rpc]) return json({ message: rpcErrors[rpc] }, 400);
      if (store.rpcErrorOnce?.[rpc]) { const message = store.rpcErrorOnce[rpc]; delete store.rpcErrorOnce[rpc]; return json({ message }, 400); }
      if (rpc === 'apm_service_save_goal_plan' || rpc === 'apm_service_create_goal') {
        const plan = body.p_plan;
        const goalId = rpc === 'apm_service_save_goal_plan' ? body.p_goal_id : `00000000-0000-4000-8000-0000000000a${store.goals.length + 1}`;
        if (rpc === 'apm_service_create_goal') store.goals.push({ ...store.goals[0], id: goalId, title: body.p_goal.title, priority: 2 });
        const row = { id: rpc === 'apm_service_save_goal_plan' ? PLAN_ID : '00000000-0000-4000-8000-0000000000b2', user_id: USER, goal_id: goalId, plan_key: plan.id, template_key: plan.provenance.templateKey, persona: plan.persona.key, foreground_pillar: plan.foreground.pillar, start_date: plan.startDate, end_date: plan.endDate, timezone: plan.timezone ?? null, plan, status: 'active', decision: null, decision_reason: null, decided_at: null, gate_reviews: {}, created_at: new Date().toISOString() };
        store.goal_plans = store.goal_plans.filter((existing) => existing.goal_id !== goalId).concat(row);
        return json(rpc === 'apm_service_create_goal' ? { goal: { id: goalId }, plan: row } : row);
      }
      if (rpc === 'apm_service_year_plan_begin') {
        const hit = (store.yearPlans ??= []).find((row) => row.requestId === body.p_request_id);
        if (hit) return json(hit);
        const row = { id: `yp${store.yearPlans.length + 1}`, requestId: body.p_request_id, startDate: body.p_start_date, plan: body.p_plan, goalIds: [], createdAt: new Date().toISOString() };
        store.yearPlans.push(row);
        return json(row);
      }
      if (rpc === 'apm_service_year_plan_set_goal') {
        const row = store.yearPlans.find((r) => r.id === body.p_plan_id);
        assert.equal(row.goalIds.length, body.p_index, 'goals are recorded in order');
        row.goalIds.push(body.p_goal_id);
        return json({ id: row.id, goalIds: row.goalIds });
      }
      if (rpc === 'apm_service_year_plan_latest') return json(store.yearPlans?.at(-1) ?? null);
      if (rpc === 'apm_service_day_check_in_v2') {
        calls.serviceAuth = new Headers(init.headers).get('apikey');
        const row = { id: 'd1', day: body.p_day, mode: 'standard', verdict: null, completed_action_ids: [], note: null, closed_at: null, mood: body.p_mood, day_state: body.p_state, agenda: body.p_agenda, agenda_status: 'locked', checked_in_at: new Date().toISOString(), replans: [] };
        store.day_records = [row];
        return json({ day: row, replayed: false });
      }
      if (rpc === 'apm_flag_body_referral') { store.personal_os[0].body_referral_at = new Date().toISOString(); store.personal_os[0].body_referral_source = body.p_source; return json({ bodyReferralAt: store.personal_os[0].body_referral_at }); }
      if (rpc === 'apm_record_clinician_clearance') { store.personal_os[0].body_referral_at = null; store.personal_os[0].clinician_cleared_at = new Date().toISOString(); return json({}); }
      if (rpc === 'apm_log_diary') return json({ entry: { id: 'e1' }, reply: 'Logged.' });
      if (rpc === 'apm_draft_os_change') return json({ id: 'chg1', field: body.p_field, status: 'draft' });
      if (rpc === 'apm_apply_os_change') return json(store.applyResult ?? { id: body.p_id, field: 'day_start', status: 'applied', effective_from: '2099-01-01' });
      if (rpc === 'apm_service_pending_pillar_rebuilds') {
        if (store.pendingFails > 0) { store.pendingFails -= 1; return json({ message: 'loop_service_unavailable' }, 503); }
        return json({ changes: store.pendingPillar ?? [], effective: store.effectivePillars ?? {} });
      }
      if (rpc === 'apm_service_day_body_replan') { store.day_records[0] = { ...store.day_records[0], agenda: body.p_agenda }; return json(store.day_records[0]); }
      if (rpc === 'apm_service_mark_pillar_rebuilt') { store.pendingPillar = (store.pendingPillar ?? []).filter((change) => change.id !== body.p_id); return json(true); }
      if (rpc === 'apm_service_day_replan') { store.day_records[0] = { ...store.day_records[0], agenda: body.p_agenda }; return json(store.day_records[0]); }
      if (rpc === 'apm_service_day_reprint') { store.day_records[0] = { ...store.day_records[0], agenda: body.p_agenda, reprint_count: 1 }; return json(store.day_records[0]); }
      if (rpc === 'apm_daily_loop_data_rights_export') return json({ goalPlans: store.goal_plans, planActionCompletions: [], dayRecords: store.day_records });
      if (rpc === 'apm_life_os_data_rights_export') return json({ lifeRelationships: [], lifeAdminItems: [] });
      if (rpc === 'apm_autopilot_data_rights_export') return json({ rules: [], executions: [], masterPaused: false });
      if (rpc === 'apm_request_data_rights') { calls.jobs = (calls.jobs ?? []).concat(body.p_job_type); return json({ id: 'job1', status: 'requested', job_type: body.p_job_type }); }
      if (rpc === 'apm_data_rights_export') return json({ coaching_turns: [{ id: 't1', role: 'user', content: 'my words' }], audit_events: [{ id: 'a1' }], day_records: store.day_records });
      if (rpc === 'apm_service_data_rights_complete_export') {
        assert.equal(new Headers(init.headers).get('apikey'), env.SUPABASE_SECRET_KEY, 'only the server completes a job');
        calls.completed = body; return json({ id: body.p_job_id, status: 'complete' });
      }
      return json(null);
    }
    if (path.startsWith('/rest/v1/audit_events') && method === 'POST') throw new Error('0043: the Worker never writes audit_events directly');
    if (method !== 'GET') calls.writes.push({ path, method, body });
    if (path.startsWith('/rest/v1/data_rights_jobs') && method !== 'GET') throw new Error('0043: data-rights jobs are never written directly');
    if (method !== 'GET') return new Response(null, { status: 204 });
    (calls.reads ??= []).push(path);
    const table = path.match(/^\/rest\/v1\/([a-z_]+)/)?.[1];
    return json(store[table] ?? []);
  };
  return { store, calls, restore: () => { globalThis.fetch = original; } };
}

const request = (path, init = {}) => app.fetch(new Request(`https://api.test${path}`, { ...init, headers: { 'content-type': 'application/json' } }), env);

test('the plan route says "No plan yet" for the row sign-up writes, and keeps the name of a plan that ended', async () => {
  const h = harness();
  try {
    // Migration 0044: every new member who is not allowlisted gets exactly this row.
    const signedUp = { user_id: USER, plan: 'beta', status: 'expired', provider: null, current_period_end: null };
    h.store.subscription_entitlements = [signedUp];
    const fresh = (await (await request('/v1/product/plan')).json()).entitlement;
    assert.equal(fresh.hasPlan, false);
    assert.equal(fresh.displayName, 'No plan yet');
    h.store.subscription_entitlements = [{ ...signedUp, current_period_end: '2026-09-01T00:00:00Z' }];
    const ended = (await (await request('/v1/product/plan')).json()).entitlement;
    assert.equal(ended.hasPlan, true);
    assert.notEqual(ended.displayName, 'No plan yet');
  } finally { h.restore(); }
});

test('the web preview answers the plan route in the same shape, so its pictures match the real screen', async () => {
  const { sampleServer } = await import('../../../apps/mobile/test/sample-server.mjs');
  const h = harness();
  try {
    for (const [status, issueAt] of [['active', null], ['past_due', '2026-12-20T00:00:00Z'], ['cancelled', null]]) {
      // The database never holds past_due without the billing-issue time (the billing SQL sets both).
      h.store.subscription_entitlements = [{ user_id: USER, plan: 'autopilot', status, provider: 'app_store', billing_period: 'monthly', offer: 'standard', current_period_end: null, billing_issue_at: issueAt }];
      const real = await (await request('/v1/product/plan')).json();
      const preview = await (await sampleServer({ graph: { entitlement: { userId: USER, plan: 'autopilot', status, provider: 'app_store', billingPeriod: 'monthly' } } })).previewRequest('/v1/product/plan');
      assert.deepEqual(Object.keys(preview.billing).sort(), Object.keys(real.billing).sort(), status);
      for (const key of ['store', 'period', 'renews', 'billingIssue', 'cancelAtPeriodEnd']) assert.equal(preview.billing[key], real.billing[key], `${status} billing.${key}`);
      assert.equal(real.billing.billingIssue, status === 'past_due', `${status} real route`);
      // What the plan screen reads from the entitlement: the real route sends it, so the sample does.
      for (const key of ['plan', 'status', 'hasPlan', 'displayName', 'capabilities']) assert.deepEqual(preview.entitlement[key], real.entitlement[key], `${status} entitlement.${key}`);
    }
  } finally { h.restore(); }
});

test('Today never runs dry: a planless active goal is planned once (backfill) and Today prints its foreground action', async () => {
  const h = harness();
  try {
    const response = await request('/v1/me/today');
    assert.equal(response.status, 200);
    const body = await response.json();
    const saves = h.calls.rpc.filter((c) => c.fn === 'apm_service_save_goal_plan');
    assert.equal(saves.length, 1);
    assert.equal(saves[0].args.p_source, 'backfill');
    assert.equal(saves[0].args.p_goal_id, GOAL);
    assert.deepEqual(planning.validatePlan(saves[0].args.p_plan), []);
    assert.equal(saves[0].args.p_plan.startDate, localToday(), 'the plan starts on the user’s LOCAL today');
    assert.equal(body.today.date, localToday());
    assert.equal(body.today.locked, false);
    assert.equal(body.today.agenda.foregroundPriority.goalId, GOAL);
    assert.ok(body.today.agenda.firstHour.priority.title);
    assert.deepEqual(body.today.agenda.firstHour.sequence, ['Drink water']);

    await request('/v1/me/today');
    assert.equal(h.calls.rpc.filter((c) => c.fn === 'apm_service_save_goal_plan').length, 1, 'planned once, not on every read');
  } finally { h.restore(); }
});

test('no Personal OS, no backfill: planning starts at the intake', async () => {
  const h = harness({ installed: false });
  try {
    await request('/v1/me/today');
    assert.equal(h.calls.rpc.filter((c) => c.fn === 'apm_service_save_goal_plan').length, 0);
  } finally { h.restore(); }
});

test('the intake creates the primary goal’s plan through the governed RPC', async () => {
  const h = harness();
  try {
    const response = await request('/v1/methodology/intake', { method: 'PUT', body: JSON.stringify({
      displayName: 'Ana', roles: ['Health / rebuilding'], primaryGoal: 'lose 30 lbs', values: [], nonNegotiables: [], failurePatterns: [],
      weeklyCadence: { heavyDays: [], lightDays: [] }, coachingStyle: { firmness: 'direct' }, accountability: { dayStart: 'hard' },
      criticalPillars: ['body'], minimumFloors: { body: 'Walk 10 minutes' }, trackKeys: ['body_foundation'],
    }) });
    assert.equal(response.status, 200);
    const intake = h.calls.rpc.filter((c) => c.fn === 'apm_service_save_goal_plan');
    assert.equal(intake[0].args.p_source, 'intake');
    assert.equal(intake[0].args.p_plan.persona.key, 'weight_loss');
    assert.equal(intake[0].args.p_plan.minimumFloors, undefined);
    assert.equal(intake[0].args.p_plan.actions.movement_floor.mvd.title, 'Walk 10 minutes', 'the user’s own body floor drives the MVD');
  } finally { h.restore(); }
});

test('check-in runs the Mood Gate for the local day: mood 2 locks a Minimum Viable Day agenda', async () => {
  const h = harness();
  try {
    await request('/v1/me/today');
    const response = await request('/v1/today/check-in', { method: 'POST', body: JSON.stringify({ mood: 2 }) });
    assert.equal(response.status, 200);
    const checkIn = h.calls.rpc.find((c) => c.fn === 'apm_service_day_check_in_v2');
    assert.equal(checkIn.args.p_user_id, USER);
    assert.equal(h.calls.serviceAuth, 'sb_secret_test', 'the agenda is written with the server-only key, not the user JWT');
    assert.equal(checkIn.args.p_day, localToday());
    assert.equal(checkIn.args.p_mood, 2);
    assert.equal(checkIn.args.p_agenda.mode, 'recovery');
    assert.ok(checkIn.args.p_agenda.reasons.includes('low_mood_mvd'));
    assert.equal(checkIn.args.p_agenda.firstHour.priority.scope, 'mvd');
    const body = await response.json();
    assert.equal(body.today.locked, true);
    assert.equal(body.today.checkedIn, true);

    const again = await request('/v1/today/check-in', { method: 'POST', body: JSON.stringify({ mood: 9 }) });
    assert.equal((await again.json()).replayed, true);
    assert.equal(h.calls.rpc.filter((c) => c.fn === 'apm_service_day_check_in_v2').length, 1, 'the mood is not renegotiated');
  } finally { h.restore(); }
});

test('No Mid-Day Negotiation: a mood replan is refused before any write and audited', async () => {
  const h = harness();
  try {
    const response = await request('/v1/today/replan', { method: 'POST', body: JSON.stringify({ reason: 'mood' }) });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error, 'no_midday_negotiation');
    assert.equal(h.calls.rpc.filter((c) => c.fn === 'apm_service_day_replan').length, 0);
    assert.equal(h.calls.audits.at(-1).event_type, 'day.replan_refused');
  } finally { h.restore(); }
});

test('the opening step and agenda membership come back as 409s from the database', async () => {
  for (const [code, error] of [['loop_opening_step_required', 'opening_step_required'], ['loop_not_on_agenda', 'not_on_agenda'], ['loop_day_closed', 'day_closed']]) {
    const h = harness({ rpcErrors: { apm_complete_plan_action: code } });
    try {
      const response = await request('/v1/today/actions/complete', { method: 'POST', body: JSON.stringify({ planId: PLAN_ID, actionKey: 'movement_floor' }) });
      assert.equal(response.status, 409);
      assert.equal((await response.json()).error, error);
    } finally { h.restore(); }
  }
});

test('three pillars, areas inside: an unknown area is refused at the API; family is a real Spirit area now', async () => {
  const h = harness();
  try {
    const goal = await request('/v1/goals', { method: 'POST', body: JSON.stringify({ title: 'Be home for dinner', pillar: 'career' }) });
    assert.equal(goal.status, 400);
    assert.equal(h.calls.rpc.filter((c) => c.fn === 'apm_service_create_goal').length, 0);
  } finally { h.restore(); }
});

test('the legacy next-action completion maps the opening step to a 409', async () => {
  const h = harness({ rpcErrors: { apm_complete_next_action: 'loop_opening_step_required' } });
  try {
    const response = await request('/v1/next-actions/00000000-0000-4000-8000-0000000000c1/complete', { method: 'POST' });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error, 'opening_step_required');
  } finally { h.restore(); }
});

test('Goals: a new goal is planned, created through the governed RPC and run through arbitration; Week 1 is a 409', async () => {
  const h = harness();
  try {
    await request('/v1/me/today');
    const response = await request('/v1/goals', { method: 'POST', body: JSON.stringify({ title: 'Build a 3-month emergency fund', pillar: 'wealth' }) });
    assert.equal(response.status, 201);
    const created = h.calls.rpc.find((c) => c.fn === 'apm_service_create_goal');
    assert.equal(created.args.p_plan.persona.key, 'wealth_building');
    const body = await response.json();
    assert.equal(body.arbitration.ranked.length, 2);
    assert.ok(body.recommendedForegroundGoalId);
    assert.equal(body.today.agenda.foregroundPriority.goalId, GOAL, 'the declared foreground keeps the day until the user moves it');
  } finally { h.restore(); }
  const locked = harness({ rpcErrors: { apm_service_create_goal: 'loop_week_one_lock' } });
  try {
    const response = await request('/v1/goals', { method: 'POST', body: JSON.stringify({ title: 'Run a 10k' }) });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error, 'week_one_lock');
  } finally { locked.restore(); }
});

test('the data-rights export includes plans, completions and day records', async () => {
  const h = harness();
  try {
    await request('/v1/me/today');
    const response = await request('/v1/privacy/export', { method: 'POST' });
    const body = await response.json();
    assert.equal(body.export.dailyLoop.goalPlans.length, 1);
    assert.ok(Array.isArray(body.export.dailyLoop.planActionCompletions));
    assert.ok(Array.isArray(body.export.dailyLoop.dayRecords));
    // 0043: the complete registry export, coaching transcripts included, completed by the server.
    assert.deepEqual(body.export.tables.coaching_turns.map((t) => t.content), ['my words']);
    assert.deepEqual(body.export.activity, [{ id: 'a1' }]);
    assert.deepEqual(h.calls.jobs, ['export']);
    assert.deepEqual(h.calls.completed, { p_user_id: USER, p_job_id: 'job1' });
    assert.equal(body.job.status, 'complete');
  } finally { h.restore(); }
});

test('without the server-only key the check-in is a named 503, never a silent success', async () => {
  const h = harness();
  try {
    const response = await app.fetch(new Request('https://api.test/v1/today/check-in', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mood: 6 }) }), { ...env, SUPABASE_SECRET_KEY: undefined });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error, 'service_unavailable');
    assert.equal(h.calls.rpc.filter((c) => c.fn.includes('check_in')).length, 0);
  } finally { h.restore(); }
});

test('end-of-day close: pillar review → computed verdict, user authority kept, one carry item, no catch-up', async () => {
  const h = harness();
  try {
    await request('/v1/me/today');
    const refused = await request('/v1/today/close', { method: 'POST', body: JSON.stringify({ pillarReview: [{ pillar: 'movement', score: 'miss' }], carryForward: 'Double session tomorrow to make up for it' }) });
    assert.equal(refused.status, 400);
    assert.equal((await refused.json()).error, 'invalid_carry_forward');
    const vague = await request('/v1/today/close', { method: 'POST', body: JSON.stringify({ pillarReview: [{ pillar: 'movement', score: 'miss' }], carryForward: 'Work on fitness' }) });
    assert.equal(vague.status, 400, 'Ambiguity Stop applies to the carry item');
    const duplicate = await request('/v1/today/close', { method: 'POST', body: JSON.stringify({ pillarReview: [{ pillar: 'movement', score: 'hit' }, { pillar: 'movement', score: 'miss' }] }) });
    assert.equal(duplicate.status, 400);
    assert.equal(h.calls.rpc.filter((c) => c.fn === 'apm_close_day_review').length, 0);

    const noCheckIn = await request('/v1/today/close', { method: 'POST', body: JSON.stringify({ pillarReview: [{ pillar: 'movement', score: 'hit' }], verdict: 'full_day' }) });
    assert.equal(noCheckIn.status, 409, 'evidence before verdict');
    await request('/v1/today/close', { method: 'POST', body: JSON.stringify({ pillarReview: [{ pillar: 'movement', score: 'hit' }] }) });
    assert.equal(h.calls.rpc.filter((c) => c.fn === 'apm_close_day_review').at(-1).args.p_verdict, 'miss', 'no check-in closes as a Miss');
    const checkedIn = await (await request('/v1/today/check-in', { method: 'POST', body: JSON.stringify({ mood: 7 }) })).json();
    const noEvidence = await request('/v1/today/close', { method: 'POST', body: JSON.stringify({ pillarReview: [{ pillar: 'movement', score: 'hit' }], verdict: 'full_day' }) });
    assert.equal(noEvidence.status, 409, 'a win needs completion evidence');
    assert.equal((await noEvidence.json()).error, 'verdict_needs_evidence');
    const priority = checkedIn.today.agenda.firstHour.priority;
    h.store.plan_action_completions.push({ id: 'c1', user_id: USER, plan_id: priority.planId, day: localToday(), action_key: priority.actionKey, instance_id: 'i', scope: 'standard', role: 'foreground', note: null, created_at: new Date().toISOString() });

    const response = await request('/v1/today/close', { method: 'POST', body: JSON.stringify({ pillarReview: [{ pillar: 'movement', score: 'hit', completed: 'Walked 15 minutes' }], note: 'Felt good', carryForward: 'Book the gym induction for Thursday' }) });
    assert.equal(response.status, 200);
    const close = h.calls.rpc.filter((c) => c.fn === 'apm_close_day_review').at(-1);
    assert.equal(close.args.p_verdict, 'full_day');
    assert.equal(close.args.p_computed_verdict, 'full_day');
    assert.equal(close.args.p_carry_forward, 'Book the gym induction for Thursday');
    assert.ok(close.args.p_insight.length > 10);
    const body = await response.json();
    assert.equal(body.continuity.length, 7);
    assert.equal(body.continuity[6].symbol, '✅');

    await request('/v1/today/close', { method: 'POST', body: JSON.stringify({ pillarReview: [{ pillar: 'movement', score: 'miss' }], verdict: 'mvd' }) });
    const override = h.calls.rpc.filter((c) => c.fn === 'apm_close_day_review').at(-1);
    // The user decides; the computed verdict is kept beside it, computed from the agenda's
    // evidence (engine P1-1) — a self-scored "miss" does not turn done work into a Miss.
    assert.deepEqual([override.args.p_verdict, override.args.p_computed_verdict], ['mvd', 'full_day']);
  } finally { h.restore(); }
});


const STARTED = '2026-09-20';
/** The backfilled plan is moved to an earlier start, as a plan already running would be. */
function backdate(store) {
  for (const row of store.goal_plans) { row.start_date = STARTED; row.plan = { ...row.plan, startDate: STARTED, endDate: new Date(Date.parse(`${STARTED}T00:00:00Z`) + 89 * 86_400_000).toISOString().slice(0, 10) }; }
}

test('Diary: "Logged." with no coaching; a red flag pauses body coaching and rebuilds the body plan with the referral stop', async () => {
  const h = harness();
  try {
    await request('/v1/me/today');
    backdate(h.store);
    const quiet = await (await request('/v1/diary', { method: 'POST', body: JSON.stringify({ kind: 'diary', body: 'Good walk today' }) })).json();
    assert.equal(quiet.reply, 'Logged.');
    assert.equal(h.calls.rpc.filter((c) => c.fn === 'apm_flag_body_referral').length, 0);
    const flagged = await (await request('/v1/diary', { method: 'POST', body: JSON.stringify({ kind: 'slip', body: 'I fainted at the gym this morning' }) })).json();
    assert.equal(flagged.reply, 'Logged.');
    assert.equal(h.calls.rpc.find((c) => c.fn === 'apm_flag_body_referral').args.p_source, 'diary');
    const rebuilt = h.calls.rpc.filter((c) => c.fn === 'apm_service_save_goal_plan').at(-1);
    assert.equal(rebuilt.args.p_source, 'referral');
    assert.equal(rebuilt.args.p_plan.safety.referral, true);
    // The rebuild keeps the live plan's 90 days (0035): same start, same end.
    assert.equal(rebuilt.args.p_plan.startDate, STARTED, 'a referral never restarts the 90 days');
    assert.equal(rebuilt.args.p_plan.endDate, new Date(Date.parse(`${STARTED}T00:00:00Z`) + 89 * 86_400_000).toISOString().slice(0, 10));
    assert.equal(flagged.today.bodyReferral.source, 'diary');

    assert.equal((await request('/v1/body/clearance', { method: 'POST', body: JSON.stringify({}) })).status, 400, 'clearance is an explicit confirmation');
    // Without the consumer health data consent the clearance is refused and nothing is written (0093).
    h.store.healthConsent = false;
    const writesBefore = h.calls.rpc.length;
    const refused = await request('/v1/body/clearance', { method: 'POST', body: JSON.stringify({ confirm: true }) });
    assert.equal(refused.status, 403);
    assert.equal((await refused.json()).error, 'health_data_consent_required');
    assert.ok(!h.calls.rpc.slice(writesBefore).some((c) => c.fn === 'apm_record_clinician_clearance' || c.fn === 'apm_service_save_goal_plan'));
    h.store.healthConsent = true;
    await request('/v1/body/clearance', { method: 'POST', body: JSON.stringify({ confirm: true }) });
    const cleared = h.calls.rpc.filter((c) => c.fn === 'apm_service_save_goal_plan').at(-1);
    assert.equal(cleared.args.p_source, 'clearance');
    assert.equal(cleared.args.p_plan.safety.referral, false);
    assert.equal(cleared.args.p_plan.startDate, STARTED, 'clearance never restarts the 90 days either');
  } finally { h.restore(); }
});

test('the Drafting Room validates before drafting and applies explicitly', async () => {
  const h = harness();
  try {
    assert.equal((await request('/v1/os/changes', { method: 'POST', body: JSON.stringify({ field: 'pillar', value: { name: 'career', critical: true } }) })).status, 400);
    assert.equal((await request('/v1/os/changes', { method: 'POST', body: JSON.stringify({ field: 'track_settings', value: { salary: 1 } }) })).status, 400);
    const drafted = await request('/v1/os/changes', { method: 'POST', body: JSON.stringify({ field: 'day_start', value: 'hard', reason: 'Mornings drift' }) });
    assert.equal(drafted.status, 201);
    assert.deepEqual(h.calls.rpc.find((c) => c.fn === 'apm_draft_os_change').args, { p_field: 'day_start', p_value: 'hard', p_reason: 'Mornings drift' });
    const applied = await (await request('/v1/os/changes/chg1/apply', { method: 'POST' })).json();
    assert.match(applied.message, /today's locked agenda is not rewritten/);
  } finally { h.restore(); }
});

test('Hard Start: the server serves nothing but the opening step before the check-in', async () => {
  const h = harness({ os: { accountability: { dayStart: 'hard' } } });
  try {
    const body = await (await request('/v1/me/today')).json();
    assert.equal(body.today.redacted, true);
    assert.equal(body.today.agenda.firstHour.priority, undefined);
    assert.deepEqual(body.today.agenda.dailyStack, []);
    assert.ok(body.today.agenda.foregroundPriority.label, 'the foreground is named, nothing else');
  } finally { h.restore(); }
});

test('REPRINT needs a locked agenda and rewrites only the flagged item through the service path', async () => {
  const h = harness();
  try {
    assert.equal((await request('/v1/today/reprint', { method: 'POST', body: JSON.stringify({}) })).status, 409);
    const checkedIn = await (await request('/v1/today/check-in', { method: 'POST', body: JSON.stringify({ mood: 7 }) })).json();
    assert.equal((await request('/v1/today/reprint', { method: 'POST', body: JSON.stringify({}) })).status, 409, 'a valid agenda has nothing to reprint');
    const priority = checkedIn.today.agenda.firstHour.priority;
    const response = await (await request('/v1/today/reprint', { method: 'POST', body: JSON.stringify({ itemIds: [priority.id] }) })).json();
    const call = h.calls.rpc.find((c) => c.fn === 'apm_service_day_reprint');
    assert.equal(call.args.p_user_id, USER);
    // No Mid-Day Negotiation: the foreground keeps its action, rescoped to its MVD.
    assert.equal(call.args.p_agenda.firstHour.priority.actionKey, priority.actionKey);
    assert.equal(call.args.p_agenda.firstHour.priority.scope, 'mvd');
    assert.equal(call.args.p_agenda.mode, checkedIn.today.agenda.mode);
    assert.equal(response.replaced.length, 1);
  } finally { h.restore(); }
});

test('Operator Discipline requires a declared reason to replan; Strategic Patience gates new projects', async () => {
  const h = harness({ tracks: ['operator_discipline', 'strategic_patience'] });
  try {
    await request('/v1/me/today');
    await request('/v1/today/check-in', { method: 'POST', body: JSON.stringify({ mood: 7 }) });
    const undeclared = await request('/v1/today/replan', { method: 'POST', body: JSON.stringify({ reason: 'external_change' }) });
    assert.equal(undeclared.status, 409);
    assert.equal((await undeclared.json()).error, 'declare_the_change');
    const declared = await request('/v1/today/replan', { method: 'POST', body: JSON.stringify({ reason: 'external_change', detail: 'Client moved the meeting to 9am' }) });
    assert.equal(declared.status, 200);
    const pivot = await request('/v1/goals', { method: 'POST', body: JSON.stringify({ title: 'Run a 10k' }) });
    assert.equal(pivot.status, 409);
    assert.equal((await pivot.json()).reasonCode, 'patience.premature_pivot');
    assert.equal((await request('/v1/goals', { method: 'POST', body: JSON.stringify({ title: 'Run a 10k', confirmPivot: true }) })).status, 201);
  } finally { h.restore(); }
});

test('weekly debrief: Execution Score, Foreground Focus, Friction and one adjustment, recorded through the RPC', async () => {
  const h = harness();
  try {
    await request('/v1/me/today');
    const preview = await (await request('/v1/reviews/weekly')).json();
    // Her plan started today and the day is still open, so no day is hers to miss yet.
    assert.equal(preview.debrief.executionScore.of, 0);
    backdate(h.store);
    const running = await (await request('/v1/reviews/weekly')).json();
    assert.equal(running.debrief.executionScore.of, 7, 'a plan already running is read over all seven days');
    assert.equal(preview.debrief.diaryQuestion, 'Did you log any major breakthroughs in your Diary to review now?');
    await request('/v1/reviews/weekly', { method: 'POST', body: JSON.stringify({ adjustment: 'Walk before work on Mondays' }) });
    const saved = h.calls.rpc.find((c) => c.fn === 'apm_save_weekly_review');
    assert.equal(saved.args.p_week_start, preview.debrief.weekStart);
    assert.equal(saved.args.p_adjustment, 'Walk before work on Mondays');
  } finally { h.restore(); }
});

test('a Drafting Room pillar-floor change reaches its plans on the effective date, once, keeping their 90 days', async () => {
  const h = harness();
  try {
    await request('/v1/me/today');
    backdate(h.store);
    const saves = () => h.calls.rpc.filter((c) => c.fn === 'apm_service_save_goal_plan');
    const before = saves().length;
    h.store.pillar_settings = [{ name: 'movement', active: true, critical: true, minimum_floor: 'Walk 15 minutes after lunch' }];
    h.store.applyResult = { id: 'chg2', field: 'pillar', status: 'applied', effective_from: '2099-01-01', proposed: { name: 'movement', critical: true, minimumFloor: 'Walk 15 minutes after lunch' } };
    assert.equal((await request('/v1/os/changes/chg2/apply', { method: 'POST' })).status, 200);
    assert.equal(saves().length, before, 'applying never rewrites today: nothing rebuilds before the effective date');

    // The effective date arrives: the next read rebuilds the affected plan in place, once.
    h.store.pendingPillar = [{ id: 'chg2', pillar: 'movement' }];
    h.store.rpcErrorOnce = { apm_service_save_goal_plan: 'loop_service_unavailable' };
    await request('/v1/me/today');
    assert.equal(h.calls.rpc.filter((c) => c.fn === 'apm_service_mark_pillar_rebuilt').length, 0, 'a failed rebuild stays pending');
    await request('/v1/me/today');
    const rebuilt = saves().slice(before).filter((c) => c.args.p_source === 'os_change');
    assert.equal(rebuilt.length, 2, 'the failed attempt, then the retry on the next read');
    assert.equal(rebuilt.at(-1).args.p_plan.startDate, STARTED, 'its 90 days continue');
    assert.match(JSON.stringify(rebuilt.at(-1).args.p_plan.actions), /Walk 15 minutes after lunch/, 'the new floor is in the plan');
    assert.deepEqual(h.calls.rpc.filter((c) => c.fn === 'apm_service_mark_pillar_rebuilt').map((c) => c.args), [{ p_user_id: USER, p_id: 'chg2' }]);
    await request('/v1/me/today');
    assert.equal(saves().slice(before).filter((c) => c.args.p_source === 'os_change').length, 2, 'marked: never rebuilt again');
  } finally { h.restore(); }
});

test('a body red flag after check-in replans the rest of today as a declared safety change; clearance as a permission change', async () => {
  const h = harness();
  try {
    await request('/v1/me/today');
    assert.equal((await request('/v1/today/check-in', { method: 'POST', body: JSON.stringify({ mood: 7 }) })).status < 300, true);
    await request('/v1/diary', { method: 'POST', body: JSON.stringify({ kind: 'slip', body: 'I fainted at the gym this morning' }) });
    const safety = h.calls.rpc.filter((c) => c.fn === 'apm_service_day_body_replan').at(-1);
    assert.equal(safety.args.p_source, 'referral');
    assert.equal(safety.args.p_agenda.state, 'recovery');
    assert.equal(safety.args.p_agenda.safety.referral, true, 'the locked agenda now carries the referral stop');
    assert.equal(h.calls.rpc.filter((c) => c.fn === 'apm_service_day_replan').length, 0, 'never through the capped declared-replan path');
    await request('/v1/body/clearance', { method: 'POST', body: JSON.stringify({ confirm: true }) });
    const permission = h.calls.rpc.filter((c) => c.fn === 'apm_service_day_body_replan').at(-1);
    assert.equal(permission.args.p_source, 'clearance');
    assert.equal(permission.args.p_agenda.safety.referral, false);
  } finally { h.restore(); }
});

test('a decided plan still in execution (promote/maintain) gets the pillar rebuild; a parked one does not', async () => {
  for (const [decision, expected] of [['maintain', 1], ['park', 0]]) {
    const h = harness();
    try {
      await request('/v1/me/today');
      backdate(h.store);
      for (const row of h.store.goal_plans) Object.assign(row, { status: 'decided', decision, decision_reason: 'Day 90', decided_at: '2026-10-01T00:00:00Z' });
      const before = h.calls.rpc.filter((c) => c.fn === 'apm_service_save_goal_plan').length;
      h.store.pendingPillar = [{ id: 'chg9', pillar: 'movement' }];
      await request('/v1/me/today');
      assert.equal(h.calls.rpc.filter((c) => c.fn === 'apm_service_save_goal_plan' && c.args.p_source === 'os_change').length - 0, expected, decision);
      assert.ok(h.calls.rpc.filter((c) => c.fn === 'apm_service_save_goal_plan').length >= before);
    } finally { h.restore(); }
  }
});

test('rebuilds use the pillar state in effect today, and a check-in waits while a due rebuild is pending', async () => {
  const h = harness();
  try {
    await request('/v1/me/today');
    backdate(h.store);
    // The body change is due; a LATER body change (effective tomorrow) is already in pillar_settings.
    h.store.pillar_settings = [{ name: 'movement', active: true, critical: true, minimum_floor: 'Walk 25 minutes from tomorrow' }];
    h.store.effectivePillars = { movement: { name: 'movement', active: true, critical: true, minimum_floor: 'Walk 15 minutes after lunch' } };
    h.store.pendingPillar = [{ id: 'chg4', pillar: 'movement' }];
    await request('/v1/me/today');
    const rebuilt = h.calls.rpc.filter((c) => c.fn === 'apm_service_save_goal_plan' && c.args.p_source === 'os_change').at(-1);
    const actions = JSON.stringify(rebuilt.args.p_plan.actions);
    assert.match(actions, /Walk 15 minutes after lunch/, 'today’s floor');
    assert.doesNotMatch(actions, /Walk 25 minutes from tomorrow/, 'never tomorrow’s');

    h.store.pendingPillar = [{ id: 'chg5', pillar: 'movement' }];
    h.store.rpcErrorOnce = { apm_service_save_goal_plan: 'loop_service_unavailable' };
    const blocked = await request('/v1/today/check-in', { method: 'POST', body: JSON.stringify({ mood: 7 }) });
    assert.equal(blocked.status, 503, 'no agenda is locked from a plan still missing an in-effect change');
    assert.equal(h.calls.rpc.filter((c) => c.fn === 'apm_service_day_check_in_v2').length, 0);
    // Fail closed: if the pending check itself errors, the check-in waits too.
    h.store.pendingFails = 2;
    assert.equal((await request('/v1/today/check-in', { method: 'POST', body: JSON.stringify({ mood: 7 }) })).status, 503, 'an unknown rebuild state never locks');
    assert.equal(h.calls.rpc.filter((c) => c.fn === 'apm_service_day_check_in_v2').length, 0);
    const ok = await request('/v1/today/check-in', { method: 'POST', body: JSON.stringify({ mood: 7 }) });
    assert.ok(ok.status < 300, 'once the retry lands, the check-in proceeds');
  } finally { h.restore(); }
});

test('every free-text route runs the body red-flag check: the older day close and a new goal (plan carries the referral stop)', async () => {
  const h = harness();
  try {
    await request('/v1/me/today');
    backdate(h.store);
    await request('/v1/methodology/day/close', { method: 'POST', body: JSON.stringify({ verdict: 'mvd', note: 'Good walk' }) });
    assert.equal(h.calls.rpc.filter((c) => c.fn === 'apm_flag_body_referral').length, 0, 'no flag without a red flag');
    await request('/v1/methodology/day/close', { method: 'POST', body: JSON.stringify({ verdict: 'mvd', note: 'fasting, 600 calories a day' }) });
    assert.equal(h.calls.rpc.find((c) => c.fn === 'apm_flag_body_referral')?.args.p_source, 'day_close');
  } finally { h.restore(); }
  const g = harness();
  try {
    await request('/v1/me/today');
    const response = await request('/v1/goals', { method: 'POST', body: JSON.stringify({ title: 'Lose weight fast by fasting', outcome: 'Eat 600 calories a day until I am thin', pillar: 'body', confirmPivot: true }) });
    assert.equal(response.status, 201);
    const flagIndex = g.calls.rpc.findIndex((c) => c.fn === 'apm_flag_body_referral');
    const createIndex = g.calls.rpc.findIndex((c) => c.fn === 'apm_service_create_goal');
    assert.ok(flagIndex >= 0 && flagIndex < createIndex, 'flagged before the plan is built');
    assert.equal(g.calls.rpc[flagIndex].args.p_source, 'goal');
    assert.equal(g.calls.rpc[createIndex].args.p_plan.safety.referral, true, 'the new body plan carries the referral stop');
  } finally { g.restore(); }
});

test('trust activity: a malformed limit falls back to 100; analytics keeps only allow-listed properties', async () => {
  const h = harness();
  try {
    const activity = await request('/v1/trust/activity?limit=abc');
    assert.equal(activity.status, 200);
    assert.match(h.calls.reads.find((p) => p.startsWith('/rest/v1/audit_events')), /&limit=100$/);
    const analytics = await request('/v1/analytics/event', { method: 'POST', body: JSON.stringify({ eventName: 'life_os_item_created', properties: { kind: 'bill', goalTitle: 'Leave my husband', note: 'private words' } }) });
    assert.equal(analytics.status, 200);
    const write = h.calls.writes.find((w) => w.path.startsWith('/rest/v1/analytics_events'));
    assert.deepEqual(write.body[0].properties, { kind: 'bill' });
    const free = await request('/v1/analytics/event', { method: 'POST', body: JSON.stringify({ eventName: 'radar_item_viewed', properties: { radarItemId: 'a sentence with spaces that is private', severity: 'high' } }) });
    assert.equal(free.status, 200);
    assert.deepEqual(h.calls.writes.filter((w) => w.path.startsWith('/rest/v1/analytics_events')).at(-1).body[0].properties, { severity: 'high' });
  } finally { h.restore(); }
});

test('0094: without the health-data consent the mood is neither required nor used nor sent; with it, it is required', async () => {
  const h = harness();
  try {
    h.store.healthConsent = false;
    await request('/v1/me/today');
    const response = await request('/v1/today/check-in', { method: 'POST', body: JSON.stringify({ mood: 1 }) });
    assert.equal(response.status, 200);
    const checkIn = h.calls.rpc.find((c) => c.fn === 'apm_service_day_check_in_v2');
    assert.equal(checkIn.args.p_mood, null, 'a score sent anyway is discarded');
    assert.ok(!('mood' in checkIn.args.p_agenda), 'not in the agenda either');
    assert.notEqual(checkIn.args.p_agenda.mode, 'recovery', 'and it gates nothing');
    assert.ok(!checkIn.args.p_agenda.reasons.includes('low_mood_mvd'));
  } finally { h.restore(); }
  const bare = harness();
  try {
    bare.store.healthConsent = false;
    await request('/v1/me/today');
    assert.equal((await request('/v1/today/check-in', { method: 'POST', body: '{}' })).status, 200, 'no score needed without consent');
    assert.equal(bare.calls.rpc.find((c) => c.fn === 'apm_service_day_check_in_v2').args.p_mood, null);
  } finally { bare.restore(); }
  const consented = harness();
  try {
    await request('/v1/me/today');
    const missing = await request('/v1/today/check-in', { method: 'POST', body: '{}' });
    assert.equal(missing.status, 400, 'with consent the score is still required');
    assert.equal(consented.calls.rpc.filter((c) => c.fn === 'apm_service_day_check_in_v2').length, 0);
  } finally { consented.restore(); }
});

// Plan your year (her ask 11 Dec 2026). The rules (3 goals, tiny habit, hours, 5 if-thens) are
// re-checked on the server; a retried save never doubles a goal; an outage never says saved.
const yearGoal = (title, over = {}) => ({
  title, area: 'work', why: 'So the business runs without me',
  milestones: ['4 clients', '6 clients', '8 clients', '10 clients'],
  habit: { title: 'Send 1 follow-up email to a lead', minutes: 5 }, blockDays: [1, 3], blockMinutes: 60, ...over,
});
const yearBody = (over = {}) => ({
  requestId: '33333333-3333-4333-8333-333333333333',
  lookBack: { proud: 'Two anchor clients', missed: 'The book proposal', drain: 'Unpaid discovery calls', future: 'A calm business' },
  blockers: ['urgent_work'],
  goals: [yearGoal('Grow the agency to 10 retainer clients'), yearGoal('Launch the online course', { habit: { title: 'Write 3 sentences of the course script', minutes: 5 } })],
  hoursPerWeek: 6, reviewDay: 0,
  ifThens: ['urgent_work', 'missed_days', 'low_energy', 'overcommitted', 'lost_motivation'].map((obstacle) => ({ obstacle, then: 'I move the block to the next open slot' })),
  ...over,
});
const postYear = (body) => request('/v1/year-plan', { method: 'POST', body: JSON.stringify(body) });

test('Plan your year: goals are created through the governed RPC with the daily habit as a floor, and the plan reads back', async () => {
  const h = harness();
  try {
    const response = await postYear(yearBody());
    assert.equal(response.status, 201);
    const creates = h.calls.rpc.filter((c) => c.fn === 'apm_service_create_goal');
    assert.equal(creates.length, 2);
    assert.ok(creates[1].args.p_plan.floors.includes('practice:year_habit'), 'the habit is a daily floor of the goal plan');
    assert.equal(creates[1].args.p_plan.actions['practice:year_habit'].title, 'Write 3 sentences of the course script');
    const body = await response.json();
    assert.equal(body.yearPlan.goalIds.length, 2);
    assert.equal(body.yearPlan.startDate, localToday(), 'the plan starts on the member\'s own local day');
    assert.equal(body.yearPlan.onePage.goals[0].quarters.length, 4);
    assert.ok(body.today, 'the state comes back so Today shows the new goals');
    const read = await (await request('/v1/year-plan')).json();
    assert.equal(read.yearPlan.onePage.ifThens.length, 5);
  } finally { h.restore(); }
});

test('Plan your year: forged sizes are refused before any write (4 goals, a 30-minute habit, too few hours, 4 if-thens, an unknown obstacle)', async () => {
  const h = harness();
  try {
    const four = yearBody({ goals: [1, 2, 3, 4].map((n) => yearGoal(`Goal number ${n}`)) });
    const bad = [
      four,
      yearBody({ goals: [yearGoal('Grow the agency', { habit: { title: 'Send 1 follow-up email to a lead', minutes: 30 } })] }),
      yearBody({ hoursPerWeek: 1 }),
      yearBody({ ifThens: yearBody().ifThens.slice(0, 4) }),
      yearBody({ ifThens: [...yearBody().ifThens.slice(0, 4), { obstacle: 'aliens', then: 'run' }] }),
      yearBody({ requestId: 'not-a-uuid' }),
    ];
    for (const body of bad) assert.equal((await postYear(body)).status, 400, JSON.stringify(body).slice(0, 80));
    assert.equal(h.calls.rpc.filter((c) => /year_plan|create_goal/.test(c.fn)).length, 0, 'nothing written for a refused plan');
  } finally { h.restore(); }
});

test('Plan your year: a failure mid-save is an error, and the retry creates only the missing goal', async () => {
  const h = harness();
  try {
    let creates = 0;
    h.store.rpcErrorOnce = {};
    const original = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      if (String(url).endsWith('/rpc/apm_service_create_goal') && ++creates === 2) return new Response(JSON.stringify({ message: 'loop_service_unavailable' }), { status: 503, headers: { 'content-type': 'application/json' } });
      return original(url, init);
    };
    const first = await postYear(yearBody());
    assert.ok(first.status >= 500, `an outage is never "saved": ${first.status}`);
    const retry = await postYear(yearBody());
    assert.equal(retry.status, 201);
    assert.equal(h.store.goals.length, 3, 'the original goal plus the two year goals, none twice');
    assert.equal((await retry.json()).yearPlan.goalIds.length, 2);
    globalThis.fetch = original;
  } finally { h.restore(); }
});

test('Plan your year: storage down means nothing is created; Strategic Patience asks for a declared choice', async () => {
  const down = harness({ rpcErrors: { apm_service_year_plan_begin: 'loop_service_unavailable' } });
  try {
    const response = await postYear(yearBody());
    assert.ok(response.status >= 500);
    assert.equal(down.calls.rpc.filter((c) => c.fn === 'apm_service_create_goal').length, 0);
  } finally { down.restore(); }
  const patient = harness({ tracks: ['strategic_patience'] });
  try {
    await request('/v1/me/today');
    patient.store.personal_os[0].foreground_goal_id = GOAL;
    const gated = await postYear(yearBody());
    assert.equal(gated.status, 409);
    assert.equal((await gated.json()).error, 'patience_gate');
    assert.equal((await postYear(yearBody({ confirmPivot: true }))).status, 201, 'a declared choice goes through');
  } finally { patient.restore(); }
});
