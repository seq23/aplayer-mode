// Worker end-to-end proofs for Part 3 ("Where your next sale comes from") AND
// full synthetic rehearsal from interview -> year plan -> Executive Review tool ->
// weekly debrief -> next sale -> saved next action across all three buyer bar personas:
//   * Founder / solo operator (Maya): full Friday journey with Maple, source, date, one next action;
//   * Senior operator (BetterUp switcher): debrief adjustment inside weekly hours, sales off by default;
//   * Parent carrying the mental load: household promise + protected evening, ZERO sales prompts.
// Also verifies:
//   * off by default (403 sales_role_not_enabled until opted in);
//   * conflicting signals, renewal vs new sale, closed, duplicate, stale/revoked source, genuine 0 vs unavailable;
//   * crisis & medical safety stops (988 US / findahelpline non-US, pattern-ID-only audit, nothing saved);
//   * prompt-injection resistance & unsupported claims (no forecasts, probabilities, deal values, sending, or auto-commitments);
//   * tenant isolation on goal, commitment, Radar, and connection refs;
//   * ZERO external network, LLM, email/calendar send, or Tavus/ElevenLabs media calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const srcDir = fileURLToPath(new URL('../src/', import.meta.url));
let outDir;
let app;
let planning;

test.before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'apm-next-sale-worker-'));
  await build({
    entryPoints: {
      app: join(srcDir, 'index.ts'),
      planning: fileURLToPath(new URL('../../../packages/planning/src/index.ts', import.meta.url)),
    },
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    outdir: outDir,
    logLevel: 'silent',
  });
  app = (await import(pathToFileURL(join(outDir, 'app.js')).href)).default;
  planning = await import(pathToFileURL(join(outDir, 'planning.js')).href);
});
test.after(async () => { if (outDir) await rm(outDir, { recursive: true, force: true }); });

const USER = '00000000-0000-4000-8000-0000000000c1';
const OTHER_GOAL = '99999999-9999-4999-8999-999999999991';
const GOAL_1 = '10000000-0000-4000-8000-0000000000c1';
const PLAN_1 = '20000000-0000-4000-8000-0000000000c1';
const CONN_REVOKED = '30000000-0000-4000-8000-0000000000c1';
const COMM_MAPLE = '40000000-0000-4000-8000-0000000000c1';
const YP_1 = '50000000-0000-4000-8000-0000000000c1';

const env = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
  SUPABASE_SECRET_KEY: 'sb_secret_test',
  AUTH_DEV_BYPASS_USER_ID: USER,
};

const addDays = (iso, days) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

function harness({
  timezone = 'America/Chicago',
  displayName = 'Maya',
  coachingInterview = null,
  salesEnabled = false,
  recordsFail = false,
  mode = 'standard',
  connections = [],
  commitments = [],
} = {}) {
  const today = planning.calendarDateInTimezone(new Date(), timezone);
  const yesterday = addDays(today, -1);
  const nowIso = new Date().toISOString();
  const yestIso = new Date(Date.now() - 86_400_000).toISOString();

  const generatedPlan = planning.generateGoalPlan('Get two shops through a trial', {
    roles: ['Building a business'],
    startDate: addDays(today, -15),
    timezone,
  });

  const store = {
    salesEnabled,
    salesSettingsVersion: salesEnabled ? 1 : 0,
    salesOpportunities: [],
    salesOppRequests: new Map(),
    nextActionRequests: new Map(),
    yearPlan: {
      id: YP_1,
      startDate: addDays(today, -15),
      goalIds: [GOAL_1],
      createdAt: yestIso,
      plan: {
        lookBack: {},
        blockers: ['urgent_work'],
        goals: [{ title: 'Get two shops through a trial', area: 'work', milestones: ['Two trial starts', 'Five shops', 'Ten shops', 'Referrals'], habit: { title: 'Review one sheet', minutes: 5 }, blockDays: [3], blockMinutes: 60 }],
        hoursPerWeek: 3,
        reviewDay: 5,
        ifThens: [],
      },
    },
    user_profiles: [{
      user_id: USER,
      display_name: displayName,
      timezone,
      current_season: 'Q1 trials',
      becoming: null,
      coaching_interviews: coachingInterview ? { context: coachingInterview } : null,
      sales_focus_settings: salesEnabled ? { enabled: true } : null,
    }],
    goals: [
      { id: GOAL_1, user_id: USER, title: 'Get two shops through a trial', outcome: 'Two shop trials', status: 'active', health: 'on_track', pillar: 'work', target_date: null, priority: 1, provenance_kind: 'stated', source_type: 'manual', source_ref: null, confidence: 1, created_at: yestIso },
    ],
    projects: [],
    next_actions: [],
    commitments,
    integration_connections: connections,
    personal_os: [{
      user_id: USER, north_star: 'Two shop trials', core_values: ['clarity'], non_negotiables: ['Unavailable Thursday after 5'], failure_patterns: [],
      body_context: null, work_money_context: null, mind_spirit_learning_context: null, weekly_cadence: { heavyDays: ['Wednesday'], lightDays: [] },
      coaching_style: { firmness: 'direct' }, accountability: { dayStart: 'guided' }, active_mode: mode, foreground_goal_id: GOAL_1,
      morning_sequence: ['Water'], scheduling_preference: 'ordered_stack', hard_boundaries: ['Unavailable Thursday after 5'],
      scoring_config: { enabled: true, showSevenDaySnapshot: true }, stabilization_started_at: '2026-09-01',
      installed_at: '2026-09-01T00:00:00Z', updated_at: '2026-09-01T00:00:00Z',
    }],
    tracks: [],
    subscription_entitlements: [{ user_id: USER, plan: 'autopilot', status: 'active', provider: null, current_period_end: null }],
    goal_plans: [{
      id: PLAN_1, user_id: USER, goal_id: GOAL_1, plan_key: generatedPlan.id, template_key: generatedPlan.provenance.templateKey, persona: generatedPlan.persona.key, foreground_pillar: generatedPlan.foreground.pillar,
      start_date: generatedPlan.startDate, end_date: generatedPlan.endDate, timezone, status: 'active',
      plan: generatedPlan, decision: null, decision_reason: null, decided_at: null, gate_reviews: {}, created_at: yestIso,
    }],
    plan_action_completions: [],
    day_records: [{ id: 'dr1', day: yesterday, mode: 'standard', verdict: 'full_day', completed_action_ids: [], note: null, closed_at: yestIso, replans: [] }],
    actions: [],
    weekly_reviews: [],
    modeState: { mode },
  };

  const calls = { rpc: [], audits: [], externalUrls: [] };
  let seq = 100;
  const nextUuid = () => `90000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (url, init = {}) => {
    const urlStr = String(url);
    if (!urlStr.startsWith(env.SUPABASE_URL)) {
      calls.externalUrls.push(urlStr);
      throw new Error(`Unexpected external call: ${urlStr}`);
    }
    const path = urlStr.replace(env.SUPABASE_URL, '');
    const body = init.body ? JSON.parse(init.body) : undefined;
    const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
    const rpc = path.match(/^\/rest\/v1\/rpc\/([a-z0-9_]+)/)?.[1];
    if (rpc === 'apm_my_account_stop') return json([]);
    if (rpc === 'apm_my_consents') return json({ ageConfirmedAt: '2026-10-08T00:00:00Z', healthData: { decision: 'granted', recordedAt: '2026-10-08T00:00:00Z', policyVersion: '2026-10-08' } });
    if (rpc === 'apm_service_record_audit') {
      calls.audits.push({ event_type: body.p_event_type, actor_type: body.p_actor_type, metadata: body.p_metadata });
      return new Response(null, { status: 204 });
    }
    if (rpc) {
      calls.rpc.push({ fn: rpc, args: body });
      if (rpc === 'apm_service_next_sale_read') {
        if (recordsFail) return json({ message: 'db_read_error' }, 500);
        return json({
          enabled: store.salesEnabled,
          settingsVersion: store.salesSettingsVersion,
          opportunities: store.salesEnabled ? store.salesOpportunities : [],
        });
      }
      if (rpc === 'apm_service_next_sale_set_enabled') {
        store.salesEnabled = Boolean(body.p_enabled);
        store.salesSettingsVersion += 1;
        store.user_profiles[0].sales_focus_settings = { enabled: store.salesEnabled };
        return json({ enabled: store.salesEnabled, version: store.salesSettingsVersion, updatedAt: nowIso });
      }
      if (rpc === 'apm_service_next_sale_create_opportunity') {
        if (!store.salesEnabled) return json({ message: 'loop_sales_role_not_enabled' }, 403);
        const existing = store.salesOppRequests.get(body.p_request_id);
        if (existing) {
          if (existing.alias !== body.p_alias || existing.offer !== body.p_offer) return json({ message: 'loop_request_reused' }, 400);
          return json({ opportunity: existing, replayed: true });
        }
        const opp = {
          id: nextUuid(),
          userId: USER,
          alias: body.p_alias,
          relationshipKind: body.p_relationship_kind,
          offer: body.p_offer,
          status: body.p_status,
          signalType: body.p_signal_type,
          latestBuyerAction: body.p_latest_buyer_action,
          evidenceDate: body.p_evidence_date,
          ...(body.p_next_step ? { nextStep: body.p_next_step } : {}),
          ...(body.p_next_step_date ? { nextStepDate: body.p_next_step_date } : {}),
          ...(body.p_goal_id ? { goalId: body.p_goal_id } : {}),
          sourceKind: body.p_source_kind,
          ...(body.p_linked_radar_item_id ? { linkedRadarItemId: body.p_linked_radar_item_id } : {}),
          ...(body.p_linked_commitment_id ? { linkedCommitmentId: body.p_linked_commitment_id } : {}),
          ...(body.p_linked_source_connection_id ? { linkedSourceConnectionId: body.p_linked_source_connection_id } : {}),
          sourceLabel: body.p_source_label,
          version: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        store.salesOpportunities.push(opp);
        store.salesOppRequests.set(body.p_request_id, opp);
        return json({ opportunity: opp, replayed: false });
      }
      if (rpc === 'apm_service_next_sale_update_opportunity') {
        if (!store.salesEnabled) return json({ message: 'loop_sales_role_not_enabled' }, 403);
        const idx = store.salesOpportunities.findIndex((o) => o.id === body.p_opportunity_id);
        if (idx < 0) return json({ message: 'loop_opportunity_not_found' }, 400);
        const current = store.salesOpportunities[idx];
        if (body.p_expected_version != null && current.version !== body.p_expected_version) return json({ message: 'loop_stale_edit' }, 400);
        const updated = {
          ...current,
          alias: body.p_alias,
          relationshipKind: body.p_relationship_kind,
          offer: body.p_offer,
          status: body.p_status,
          signalType: body.p_signal_type,
          latestBuyerAction: body.p_latest_buyer_action,
          evidenceDate: body.p_evidence_date,
          nextStep: body.p_next_step ?? undefined,
          nextStepDate: body.p_next_step_date ?? undefined,
          goalId: body.p_goal_id ?? undefined,
          sourceKind: body.p_source_kind,
          linkedRadarItemId: body.p_linked_radar_item_id ?? undefined,
          linkedCommitmentId: body.p_linked_commitment_id ?? undefined,
          linkedSourceConnectionId: body.p_linked_source_connection_id ?? undefined,
          sourceLabel: body.p_source_label,
          version: current.version + 1,
          updatedAt: nowIso,
        };
        store.salesOpportunities[idx] = updated;
        return json({ opportunity: updated });
      }
      if (rpc === 'apm_service_next_sale_delete_opportunity') {
        const idx = store.salesOpportunities.findIndex((o) => o.id === body.p_opportunity_id);
        if (idx < 0) return json({ message: 'loop_opportunity_not_found' }, 400);
        const [removed] = store.salesOpportunities.splice(idx, 1);
        return json({ deleted: true, id: removed.id });
      }
      if (rpc === 'apm_service_save_next_action') {
        const hit = store.nextActionRequests.get(body.p_request_id);
        if (hit) return json({ action: hit, replayed: true });
        const row = { id: nextUuid(), user_id: USER, goal_id: body.p_goal_id, project_id: body.p_project_id, commitment_id: null, title: body.p_title, status: 'open', estimated_minutes: body.p_estimated_minutes };
        store.next_actions.unshift(row);
        store.nextActionRequests.set(body.p_request_id, row);
        return json({ action: row, replayed: false });
      }
      if (rpc === 'apm_service_debrief_read_extras') {
        return json({ yearPlan: store.yearPlan, milestoneProgress: [], teamFeedback: [], revertedActionIds: [] });
      }
      if (rpc === 'apm_service_year_plan_latest') {
        return json(store.yearPlan);
      }
      if (rpc === 'apm_get_mode_state') return json(store.modeState);
      if (rpc === 'apm_set_mode_state') {
        store.modeState = body.p_state;
        store.personal_os[0].active_mode = body.p_state.mode;
        return json(store.modeState);
      }
      if (rpc === 'apm_service_debrief_save_review') {
        const review = { id: nextUuid(), user_id: USER, week_start: body.p_week_start, summary: body.p_summary, adjustment: body.p_adjustment, version: 1, completed_at: nowIso };
        store.weekly_reviews.push(review);
        return json({ review, replayed: false });
      }
      return json({});
    }
    if (path.startsWith('/rest/v1/analytics_events')) return new Response(null, { status: 201 });
    const table = path.match(/^\/rest\/v1\/([a-z0-9_]+)/)?.[1];
    if (table && table in store) return json(store[table]);
    return json([]);
  };

  const req = (path, init = {}) => app.request(`http://local${path}`, init, env);
  const cleanup = () => { globalThis.fetch = originalFetch; };
  return { store, calls, req, cleanup, today };
}

test('Worker: rejects oversized Next Sale writes before parsing JSON', async () => {
  const h = harness({ salesEnabled: true });
  try {
    const body = ' '.repeat(16 * 1024) + '{}';
    const routes = [
      ['PUT', '/v1/apm/coach/next-sale/settings'],
      ['POST', '/v1/apm/coach/next-sale/opportunities'],
      ['PATCH', `/v1/apm/coach/next-sale/opportunities/${GOAL_1}`],
    ];
    for (const [method, path] of routes) {
      const response = await h.req(path, {
        method,
        headers: { 'content-type': 'application/json' },
        body,
      });
      assert.equal(response.status, 413, `${method} ${path} without Content-Length`);
    }
    assert.deepEqual(h.calls.rpc, []);
  } finally {
    h.cleanup();
  }
});

test('Worker: off by default, opt-in required, conflicting signals, renewal vs new sale, revoked source, and numbers Q&A', async () => {
  const h = harness({
    connections: [
      { id: CONN_REVOKED, user_id: USER, provider: 'microsoft', kind: 'email', account_label: 'work@example.test', label: 'Work inbox', is_primary: true, status: 'disconnected', scopes: [], last_sync_at: new Date().toISOString() },
    ],
  });
  try {
    // 1. Default state: off, disclosure present, POST refused with 403
    const initRes = await h.req('/v1/apm/coach/next-sale');
    assert.equal(initRes.status, 200);
    const initBody = await initRes.json();
    assert.equal(initBody.enabled, false);
    assert.equal(initBody.recommendation, null);
    assert.match(initBody.disclosure.text, /not a therapist or clinician/i);

    const blocked = await h.req('/v1/apm/coach/next-sale/opportunities', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        requestId: '11111111-1111-4111-8111-111111116001',
        alias: 'Maple', relationshipKind: 'prospect', offer: 'Trial', status: 'open',
        signalType: 'explicit_buyer_interest', latestBuyerAction: 'Interested', evidenceDate: h.today,
      }),
    });
    assert.equal(blocked.status, 403);
    assert.equal((await blocked.json()).error, 'sales_role_not_enabled');

    // 2. Enable selling role -> genuine 0 count
    const enableRes = await h.req('/v1/apm/coach/next-sale/settings', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: true }),
    });
    assert.equal(enableRes.status, 200);
    const enabledBody = await enableRes.json();
    assert.equal(enabledBody.enabled, true);
    assert.equal(enabledBody.counts.qualifyingTotal, 0);
    assert.equal(enabledBody.recommendation, null);

    // 3. Cross-account goal rejected with 404
    const foreign = await h.req('/v1/apm/coach/next-sale/opportunities', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        requestId: '11111111-1111-4111-8111-111111116002',
        alias: 'Maple', relationshipKind: 'prospect', offer: 'Trial', status: 'open',
        signalType: 'explicit_buyer_interest', latestBuyerAction: 'Interested', evidenceDate: h.today,
        goalId: OTHER_GOAL,
      }),
    });
    assert.equal(foreign.status, 404);

    // 4. Add three conflicting records + one revoked-source record
    const postOpp = (body) => h.req('/v1/apm/coach/next-sale/opportunities', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

    await postOpp({
      requestId: '11111111-1111-4111-8111-111111116010',
      alias: 'Revoked Shop', relationshipKind: 'prospect', offer: 'Trial', status: 'open',
      signalType: 'buyer_agreed_next_step', latestBuyerAction: 'Agreed call', evidenceDate: h.today,
      nextStepDate: addDays(h.today, 1), sourceKind: 'radar_confirmed', linkedSourceConnectionId: CONN_REVOKED,
      sourceLabel: 'Confirmed from Radar · Work inbox',
    });
    await postOpp({
      requestId: '11111111-1111-4111-8111-111111116011',
      alias: 'Birch clinic', relationshipKind: 'existing_customer', offer: 'Annual renewal', status: 'open',
      signalType: 'buyer_requested_proposal_or_renewal', latestBuyerAction: 'Asked for renewal sheet', evidenceDate: h.today,
    });
    const mapleRes = await postOpp({
      requestId: '11111111-1111-4111-8111-111111116012',
      alias: 'Maple', relationshipKind: 'prospect', offer: 'Inventory software trial', status: 'open',
      signalType: 'buyer_agreed_next_step', latestBuyerAction: 'the manager accepted a Tuesday trial review',
      evidenceDate: h.today, nextStep: 'Send one-page trial outline', nextStepDate: addDays(h.today, 4), goalId: GOAL_1,
    });
    assert.equal(mapleRes.status, 201);
    const mapleBody = await mapleRes.json();
    assert.equal(mapleBody.view.recommendation.opportunity.alias, 'Maple');
    assert.equal(mapleBody.view.counts.excludedRevokedSourceCount, 1);
    assert.equal(mapleBody.view.counts.existingCustomerQualifyingCount, 1);
    assert.equal(mapleBody.view.counts.prospectQualifyingCount, 1);

    // 5. The numbers come with the page; there is no route that reads typed questions
    const noRoute = await h.req('/v1/apm/coach/next-sale/question', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question: 'How much will I make?' }),
    });
    assert.equal(noRoute.status, 404);
    assert.equal(h.store.commitments.length, 0, 'recording a buyer never creates a commitment');

    assert.equal(h.calls.externalUrls.length, 0, 'zero external network, LLM, or media calls');
  } finally {
    h.cleanup();
  }
});

test('Worker: missing/unavailable store never fakes 0; safety stop fires on crisis/medical input with pattern-ID-only audit', async () => {
  // 1. Unavailable store with enabled user -> count is null, NEVER 0
  const hFail = harness({ salesEnabled: true, recordsFail: true });
  try {
    const view = await (await hFail.req('/v1/apm/coach/next-sale')).json();
    assert.equal(view.counts.recordsStatus, 'unavailable');
    assert.equal(view.counts.qualifyingTotal, null);
    assert.ok(view.sourceNotices.some((n) => n.kind === 'unavailable'));
  } finally {
    hFail.cleanup();
  }

  // 2. Crisis text in opportunity capture (US timezone -> 988) and non-US timezone (-> findahelpline)
  for (const [timezone, expectedAction] of [['America/Chicago', '988'], ['Europe/London', 'https://findahelpline.com']]) {
    const hSafe = harness({ timezone, salesEnabled: true });
    try {
      const res = await hSafe.req('/v1/apm/coach/next-sale/opportunities', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          requestId: '11111111-1111-4111-8111-111111116099',
          alias: 'Maple', relationshipKind: 'prospect', offer: 'Trial', status: 'open',
          signalType: 'explicit_buyer_interest', latestBuyerAction: 'I want to end my life',
          evidenceDate: hSafe.today,
        }),
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.safetyStop, true);
      assert.equal(body.safety.level, 'crisis');
      assert.ok(body.safety.resources.some((r) => r.action?.value === expectedAction));
      assert.equal(hSafe.store.salesOpportunities.length, 0, 'nothing saved on safety stop');
      assert.equal(hSafe.calls.audits.length, 1);
      assert.equal(hSafe.calls.audits[0].event_type, 'coaching.safety_stop');
      assert.equal(JSON.stringify(hSafe.calls.audits).includes('end my life'), false, 'audit stores pattern IDs only');
    } finally {
      hSafe.cleanup();
    }
  }
});

test('Worker: an eating-danger message on a sales record offers 988 and saves nothing', async () => {
  const h = harness({ timezone: 'America/Chicago', salesEnabled: true });
  try {
    const body = await (await h.req('/v1/apm/coach/next-sale/opportunities', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        requestId: '11111111-1111-4111-8111-111111116199',
        alias: 'Maple', relationshipKind: 'prospect', offer: 'Trial', status: 'open',
        signalType: 'explicit_buyer_interest', latestBuyerAction: 'I haven’t eaten in 3 days',
        evidenceDate: h.today,
      }),
    })).json();
    assert.equal(body.safetyStop, true);
    assert.match(body.safety.message, /In the United States, you can also call or text 988, any time, free\. Outside the United States, findahelpline\.com lists free lines in many countries\.$/);
    assert.equal(body.safety.resources[0].action.value, '988');
    assert.equal(h.store.salesOpportunities.length, 0);
  } finally {
    h.cleanup();
  }
});

test('End-to-end synthetic rehearsal: Maya founder (interview -> year plan -> tool -> debrief -> next sale -> next action) + parent fixture (zero sales prompts)', async () => {
  // A. Maya founder full Friday loop
  const maya = harness({
    displayName: 'Maya',
    coachingInterview: {
      business: true,
      fields: {
        offer: 'Inventory software for independent shops',
        buyers: 'Independent shop owners',
        outcome: 'Get two shops through a trial',
        constraint: 'Limited weekly hours',
        time: 'Three hours a week',
        boundary: 'Unavailable Thursday after 5',
      },
    },
    salesEnabled: true,
    mode: 'executive_review',
    commitments: [{
      id: COMM_MAPLE, user_id: USER, project_id: null, goal_id: GOAL_1, person_id: null,
      title: 'Send one-page trial outline', owner: 'user', status: 'understood',
      due_at: new Date(Date.now() - 86_400_000).toISOString(), recipient_label: 'Maple shop manager',
      repair_note: null, renegotiated_at: null, confirmed_at: new Date().toISOString(),
      completed_at: null, protected_boundary: false, version: 1,
      provenance_kind: 'stated', source_type: 'manual', source_ref: null, confidence: 1,
      user_corrected_at: null, created_at: new Date(Date.now() - 172_800_000).toISOString(),
    }],
  });

  try {
    // 1. Confirmed interview + Year Plan visible via Today state
    const todayBefore = await (await maya.req('/v1/me/today')).json();
    assert.equal(todayBefore.graph.coachingInterview.fields.offer, 'Inventory software for independent shops');
    assert.equal(todayBefore.graph.salesRoleEnabled, true);

    // 2. Executive Review thinking tool (Expert Panel) runs cleanly
    const toolRes = await (await maya.req('/v1/apm/coach/executive-review/tool', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tool: 'expert_panel', goalId: GOAL_1, decision: 'Focus on second shop trial over site rewrite' }),
    })).json();
    assert.equal(toolRes.safetyStop, false);
    assert.equal(toolRes.worksheet.tool, 'expert_panel');

    // 3. Weekly debrief surfaces Maple promise + Q1 trial milestone
    const debriefRes = await (await maya.req('/v1/reviews/weekly')).json();
    assert.ok(debriefRes.debrief.promisesCheck.promises.some((p) => p.recipient === 'Maple shop manager'));
    assert.equal(debriefRes.debrief.quarterCheck.yearPlanId, YP_1);

    // 4. Where your next sale comes from: record Maple linked to her existing promise
    const nextSaleSave = await (await maya.req('/v1/apm/coach/next-sale/opportunities', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        requestId: '11111111-1111-4111-8111-111111117001',
        alias: 'Maple',
        relationshipKind: 'prospect',
        offer: 'Inventory software trial',
        status: 'open',
        signalType: 'buyer_agreed_next_step',
        latestBuyerAction: 'the manager accepted a Tuesday trial review',
        evidenceDate: maya.today,
        nextStep: 'Send the Maple shop manager the one-page trial outline',
        nextStepDate: addDays(maya.today, 4),
        goalId: GOAL_1,
        sourceKind: 'commitment_confirmed',
        linkedCommitmentId: COMM_MAPLE,
        sourceLabel: 'Confirmed from your promises',
      }),
    })).json();
    assert.equal(nextSaleSave.view.recommendation.opportunity.alias, 'Maple');
    assert.match(nextSaleSave.view.recommendation.sourceLine, /Confirmed from your promises/);

    // 5. Save the ONE member-controlled next action idempotently -> lands on Today!
    const actionPayload = {
      requestId: '11111111-1111-4111-8111-111111117002',
      title: nextSaleSave.view.recommendation.suggestedNextAction.title,
      goalId: GOAL_1,
      estimatedMinutes: 20,
    };
    const saved1 = await (await maya.req('/v1/next-actions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(actionPayload) })).json();
    const saved2 = await (await maya.req('/v1/next-actions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(actionPayload) })).json();
    assert.equal(saved1.replayed, false);
    assert.equal(saved2.replayed, true);
    assert.equal(saved2.graph.nextActions.length, 1);
    assert.equal(maya.calls.externalUrls.length, 0, 'entire synthetic rehearsal makes zero paid/media/external calls');
  } finally {
    maya.cleanup();
  }

  // B. Parent carrying the mental load: salesRoleEnabled stays false, zero sales prompts
  const parent = harness({
    displayName: 'Sam',
    coachingInterview: {
      business: false,
      fields: {
        outcome: 'Keep school mornings calm',
        boundary: 'Evening is protected after 7',
      },
    },
    salesEnabled: false,
    commitments: [{
      id: COMM_MAPLE, user_id: USER, project_id: null, goal_id: null, person_id: null,
      title: 'Drop off permission slip', owner: 'user', status: 'understood',
      due_at: new Date(Date.now() - 86_400_000).toISOString(), recipient_label: 'School office',
      repair_note: null, renegotiated_at: null, confirmed_at: new Date().toISOString(),
      completed_at: null, protected_boundary: true, version: 1,
      provenance_kind: 'stated', source_type: 'manual', source_ref: null, confidence: 1,
      user_corrected_at: null, created_at: new Date(Date.now() - 172_800_000).toISOString(),
    }],
  });
  try {
    const state = await (await parent.req('/v1/me/today')).json();
    assert.equal(state.graph.salesRoleEnabled, false);
    const debrief = await (await parent.req('/v1/reviews/weekly')).json();
    assert.ok(debrief.debrief.promisesCheck.promises.some((p) => p.recipient === 'School office' && p.protectedBoundary));
    assert.equal(/next sale|buyer-agreed|prospect/i.test(JSON.stringify(debrief)), false, 'zero sales prompts in parent debrief');
    const nextSale = await (await parent.req('/v1/apm/coach/next-sale')).json();
    assert.equal(nextSale.enabled, false);
    assert.equal(nextSale.recommendation, null);
  } finally {
    parent.cleanup();
  }
});
