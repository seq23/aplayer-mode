// Live coach calls through the REAL Worker routes (voice on ElevenLabs, video on Tavus), with the
// vendors and the database mocked at the HTTP boundary. Proves the money rules a reviewer checks:
//   * a vendor session is created only on start, only for an entitled person, and only once per tap
//     (a retried start replays the first call);
//   * the app cannot send a call length; the server ends the vendor session and settles from the
//     vendor's own record, and an unreadable vendor is never treated as ended or free;
//   * Tavus callbacks must carry a valid X-Tavus-Signature;
//   * an outage or an exhausted vendor gives a plain message, a voice fallback and no charge;
//   * the 988 safety stop rides in the per-call context on both vendors;
//   * no vendor key ever reaches the app.
import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const srcDir = fileURLToPath(new URL('../src/', import.meta.url));
let outDir; let entry; let prodEntry; let live; let envMod; let provider; let policy; let paid;

test.before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'apm-live-calls-'));
  await build({
    entryPoints: { entry: join(srcDir, 'entry.ts'), live: join(srcDir, 'coach/liveCalls.ts'), env: join(srcDir, 'env.ts'), provider: join(srcDir, 'coach/avatarProvider.ts'), paid: join(srcDir, 'paidCalls.ts'), policy: fileURLToPath(new URL('../../../packages/policy/src/index.ts', import.meta.url)) },
    bundle: true, format: 'esm', platform: 'neutral', outdir: outDir, logLevel: 'silent',
  });
  entry = (await import(pathToFileURL(join(outDir, 'entry.js')).href)).default;
  // The same Worker as deployed to production, where the couldn't-check alert is really sent.
  await build({
    entryPoints: { entry: join(srcDir, 'entry.ts') }, bundle: true, format: 'esm', platform: 'neutral', outdir: join(outDir, 'prod'), logLevel: 'silent',
    define: { __APM_RUNTIME_ENVIRONMENT__: '"production"' },
  });
  prodEntry = (await import(pathToFileURL(join(outDir, 'prod', 'entry.js')).href)).default;
  live = await import(pathToFileURL(join(outDir, 'live.js')).href);
  envMod = await import(pathToFileURL(join(outDir, 'env.js')).href);
  provider = await import(pathToFileURL(join(outDir, 'provider.js')).href);
  policy = await import(pathToFileURL(join(outDir, 'policy.js')).href);
  paid = await import(pathToFileURL(join(outDir, 'paid.js')).href);
});
test.after(async () => { if (outDir) await rm(outDir, { recursive: true, force: true }); });

const USER = '00000000-0000-4000-8000-0000000000a1';
const OLD_NOTICE_VERSION = '2026-12-04.1';
const TAVUS_KEY = 'tavus_live_key_do_not_leak_0123456789';
const EL_KEY = 'el_live_key_do_not_leak_0123456789';
const TAVUS_SECRET = 'tavus_whsec_0123456789abcdef0123456789abcdef';
const EL_WEBHOOK_SECRET = 'wsec_el_0123456789abcdef0123456789abcdef';
const allow = { limit: async () => ({ success: true }) };
const PERSONAS = ['cindy_mercer', 'monique_grant', 'darius_brooks', 'grant_whitaker', 'mei_ling_chen', 'kenji_sato'];
const env = (over = {}) => ({
  SUPABASE_URL: 'https://example.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', SUPABASE_SECRET_KEY: 'sb_secret_test',
  PAID_CALL_LIMITER: allow, RECONCILE_LIMITER: allow,
  COACH_LIVE_VOICE_ENABLED: 'true', COACH_LIVE_VIDEO_ENABLED: 'true', COACH_VOICE_ENABLED: 'true',
  ELEVENLABS_API_KEY: EL_KEY, ELEVENLABS_WEBHOOK_SECRET: EL_WEBHOOK_SECRET,
  OPENROUTER_API_KEY: 'or_test_key', // reads a call transcript for the caller's own age
  COACH_CALL_AGE_READER: 'true', // as in wrangler.jsonc
  RESEND_API_KEY: 're_test_key',
  ELEVENLABS_AGENT_MAP: JSON.stringify(Object.fromEntries(PERSONAS.map((p) => [p, { voiceId: `voice_${p}`, agentId: `agent_${p}` }]))),
  TAVUS_API_KEY: TAVUS_KEY, TAVUS_WEBHOOK_SECRET: TAVUS_SECRET,
  TAVUS_PAL_MAP: JSON.stringify(Object.fromEntries(PERSONAS.map((p) => [p, { palId: `pal_${p}`, faceId: `face_${p}` }]))),
  // No ElevenLabs number here, as in wrangler.jsonc: that limit is the policy's ($4, or $9 once a member pays).
  COACH_PROVIDER_CAPS_MICROUSD: '{"tavus":6000000}',
  ...over,
});

/** In-memory stand-in for the 0112 RPCs (their SQL is proven in coach-live-calls-db.test.mjs) plus the vendors. */
function backend({ coachingInterview, chatNotice = false, notice = true, entitled = true, tavusCreate = 200, tavusCreateMessage = '', tavusRead = 'ended', elRead = 'done', spentMicroUsd = 0, drawSpentMicroUsd = 0, balance = 3600, otherOpen = [], paying = false, agentBursting, agentDown, agentSeconds = 600, isBurst = false, spokenAge = 'not_said', saidMinorWrite = 'ok', followUpWrite = 'ok', mineToday = 0, allToday = 0, countRead = 'ok' } = {}) {
  const calls = { chatNotice: [], chatNoticeAccept: [], notice: [], noticeAccept: [], reserve: [], closing: [], tavusCreate: [], tavusEnd: [], tavusGet: [], elSigned: [], elGet: [], open: [], settle: [], attach: [], ageReads: [], saidMinor: [], markTries: [], followUps: [], alerts: [], counts: [] };
  const rows = new Map();
  // Another member's call already open on a vendor (0114's account-wide limit counts it).
  for (const [i, o] of otherOpen.entries()) rows.set(`other-${i}`, { callId: `other-${i}`, userId: `00000000-0000-4000-8000-0000000000b${i}`, provider: o.provider, mode: o.provider === 'tavus' ? 'video' : 'voice', status: o.status ?? 'active', reserve: o.reserve ?? 0, clientRequestId: `other-req-${i}` });
  let convSeq = 0;
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const href = String(url); const method = init.method ?? 'GET';
    const json = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    const body = init.body ? JSON.parse(init.body) : undefined;
    // ---- Tavus
    if (href === 'https://tavusapi.com/v2/conversations' && method === 'POST') {
      calls.tavusCreate.push({ body, key: new Headers(init.headers).get('x-api-key') });
      if (tavusCreate !== 200) return json({ message: tavusCreateMessage || 'internal error' }, tavusCreate);
      convSeq += 1;
      return json({ conversation_id: `c${convSeq}tavus`, conversation_url: `https://tavus.daily.co/c${convSeq}tavus`, status: 'active', meeting_token: 'room-token-1', created_at: '2026-12-04T18:00:00.000000Z' });
    }
    let m = href.match(/^https:\/\/tavusapi\.com\/v2\/conversations\/([^/?]+)\/end$/);
    if (m) { calls.tavusEnd.push(m[1]); return json({}); }
    m = href.match(/^https:\/\/tavusapi\.com\/v2\/conversations\/([^/?]+)\?verbose=true$/);
    if (m) {
      calls.tavusGet.push(m[1]);
      if (tavusRead === 'unknown') return json({ message: 'down' }, 500);
      if (tavusRead === 'active') return json({ conversation_id: m[1], status: 'active', created_at: '2026-12-04T18:00:00.000000Z' });
      return json({ conversation_id: m[1], status: 'ended', created_at: '2026-12-04T18:00:00.000000Z', updated_at: '2026-12-04T18:02:30Z',
        events: [
          { event_type: 'system.pal_joined', timestamp: '2026-12-04T18:00:02.000000Z', properties: {} },
          { event_type: 'system.shutdown', timestamp: '2026-12-04T18:02:02.400000Z', properties: { shutdown_reason: 'end_conversation_endpoint_hit' } },
        ] });
    }
    // ---- ElevenLabs
    if (agentDown && href.startsWith('https://api.elevenlabs.io/v1/convai/agents/')) return json({}, 500);
    if (href.startsWith('https://api.elevenlabs.io/v1/convai/agents/')) return json({ conversation_config: { conversation: { max_duration_seconds: agentSeconds } }, ...(agentBursting === undefined ? {} : { platform_settings: { call_limits: { bursting_enabled: agentBursting } } }) });
    if (href.startsWith('https://api.elevenlabs.io/v1/convai/conversation/token')) {
      calls.elSigned.push(href);
      convSeq += 1;
      return json({ token: `eyJhbGciOiJIUzI1NiJ9.room_conv_${convSeq}el.sig`, conversation_id: `conv_${convSeq}el` });
    }
    m = href.match(/^https:\/\/api\.elevenlabs\.io\/v1\/convai\/conversations\/([^/?]+)$/);
    if (m) {
      calls.elGet.push(m[1]);
      if (elRead === 'missing') return json({ detail: { status: 'document_not_found' } }, 404);
      if (elRead === 'unknown') return json({}, 503);
      return json({ status: elRead, metadata: { call_duration_secs: 73.2, ...(isBurst ? { charging: { is_burst: true } } : {}) } });
    }
    // ---- the age read of a transcript (coach/spokenAge.ts)
    if (href.startsWith('https://openrouter.ai/')) {
      calls.ageReads.push(body);
      if (spokenAge === 'down') return json({ error: { message: 'down' } }, 500);
      return json({ choices: [{ message: { content: JSON.stringify({ writerAge: spokenAge }) } }], usage: {} });
    }
    if (href.includes('/rest/v1/model_routes')) return json([{
      route_id: 'or_test_route', model_id: 'test/model', provider_id: 'TestProvider', status: 'approved', cost_class: 'zero',
      capabilities: ['conversation', 'reasoning', 'structured_output'], data_classes_allowed: ['private_life'], training_allowed: false, retention: 'zero',
      approved_for_highly_sensitive: false, quality_score: 90, reliability_score: 90, latency_score: 90, last_policy_reviewed_at: '2026-10-06T00:00:00Z', last_eval_run_at: '2026-10-06T00:00:00Z',
    }]);
    if (href.includes('/rest/v1/ai_usage_events')) {
      if (method !== 'HEAD') return new Response(null, { status: 201 });
      calls.counts.push(href);
      if (countRead === 'down') return new Response(null, { status: 500 });
      return new Response(null, { status: 206, headers: { 'content-range': `0-0/${href.includes('user_id=') ? mineToday : allToday}` } });
    }
    if (href.includes('/rpc/apm_service_age_follow_up')) {
      if (followUpWrite === 'down' && !body.p_done) return json({ message: 'down' }, 503);
      calls.followUps.push(body);
      return new Response(null, { status: 204 });
    }
    if (href === 'https://api.resend.com/emails') {
      calls.alerts.push({ body, key: new Headers(init.headers).get('idempotency-key') });
      return json({ id: 'alert_1' });
    }
    if (href.includes('/rpc/apm_ai_cost_microusd_since')) return json(0);
    if (href.includes('/rpc/apm_service_coach_record_said_minor')) {
      calls.markTries.push(body.p_user_id);
      if (saidMinorWrite === 'down') return json({ message: 'down' }, 503);
      calls.saidMinor.push(body.p_user_id);
      return new Response(null, { status: 204 });
    }
    if (href.includes('/rpc/apm_service_account_stop_state')) return json({ parent_off: false, apple_stopped: false, google_stopped: false, chat_said_minor: calls.saidMinor.length > 0,
      live_call_ids: [...rows.values()].filter((r) => r.status === 'opening' || r.status === 'active').map((r) => r.callId) });
    // ---- Supabase
    if (href.endsWith('/auth/v1/user')) return new Headers(init.headers).get('authorization') === 'Bearer user-jwt' ? json({ id: USER }) : json({}, 401);
    if (href.includes('/rpc/apm_my_account_stop')) return json([]);
    if (href.includes('/rpc/apm_my_consents')) return json({ ageConfirmedAt: '2026-10-08T00:00:00Z', healthData: null });
    if (href.includes('/rpc/apm_coach_media_cost_microusd_since')) return json(0);
    if (href.includes('/rpc/apm_service_coach_ensure_monthly_grant')) return json({ granted: false, balanceSeconds: balance });
    if (href.includes('/rpc/apm_service_coach_minute_balance')) return json(balance);
    if (href.includes('/rpc/apm_service_coach_chat_notice_accepted')) {
      calls.chatNotice.push(body);
      if (chatNotice === 'down') return json({ message: 'down' }, 503);
      return json(chatNotice === true);
    }
    if (href.includes('/rpc/apm_service_coach_accept_chat_notice')) {
      calls.chatNoticeAccept.push(body);
      if (chatNotice === 'down') return json({ message: 'down' }, 503);
      chatNotice = true;
      return json({ accepted: true, noticeVersion: body.p_notice_version, acceptedAt: '2027-01-02T19:00:00+00:00' });
    }
    if (href.includes('/rpc/apm_service_coach_live_notice_accepted')) {
      calls.notice.push(body);
      if (notice === 'down') return json({ message: 'down' }, 503);
      // 'old': the member accepted only the notice that installed app builds up to 1.0.4 carry.
      if (notice === 'old') return json(body.p_notice_version === OLD_NOTICE_VERSION);
      return json(notice === true && body.p_notice_version === policy.COACH_LIVE_NOTICE_VERSION);
    }
    if (href.includes('/rpc/apm_service_coach_accept_live_notice')) {
      calls.noticeAccept.push(body);
      if (notice === 'down') return json({ message: 'down' }, 503);
      notice = body.p_notice_version === OLD_NOTICE_VERSION ? 'old' : true;
      return json({ accepted: true, noticeVersion: body.p_notice_version, acceptedAt: '2026-12-04T19:00:00+00:00' });
    }
    if (href.includes('/rpc/apm_service_coach_voice_budget')) {
      const openCalls = [...rows.values()].filter((r) => r.provider === 'elevenlabs' && (r.status === 'opening' || r.status === 'active')).length;
      return paying === 'down' ? json({ message: 'down' }, 503)
        : json(paying && typeof paying === 'object' ? { usedMicroUsd: 0, openCalls, ...paying } : paying === false ? { coach: 0, autopilot: 0, usedMicroUsd: 0, openCalls } : paying);
    }
    if (href.includes('/rpc/apm_service_coach_open_live_call')) {
      calls.open.push(body);
      const beside = [...rows.values()].some((r) => r.provider === 'elevenlabs' && (r.status === 'opening' || r.status === 'active'));
      const rate = body.p_microusd_per_second * (body.p_provider === 'elevenlabs' && beside ? body.p_burst_multiplier : 1);
      const existing = [...rows.values()].find((r) => r.userId === body.p_user_id && r.clientRequestId === body.p_client_request_id);
      if (existing) return json({ opened: existing.status !== 'settled', replayed: true, callId: existing.callId, status: existing.status, providerSessionId: existing.providerSessionId, reservedSeconds: existing.reservedSeconds, join: existing.join, personaId: existing.personaId, mode: existing.mode, reason: existing.status === 'settled' ? 'call_already_ended' : existing.status === 'opening' ? 'call_starting' : null });
      const open = [...rows.values()].find((r) => r.userId === body.p_user_id && (r.status === 'opening' || r.status === 'active'));
      if (open) return json({ opened: false, replayed: false, reason: 'call_in_progress', openCallId: open.callId });
      const openOnVendor = [...rows.values()].filter((r) => r.provider === body.p_provider && r.status !== 'settled').length;
      if (!(body.p_max_open >= 1)) return json({ message: 'coach_invalid_request' }, 400);
      if (openOnVendor >= body.p_max_open) return json({ opened: false, replayed: false, reason: 'provider_busy', openCalls: openOnVendor });
      // 0115: a call drawing on a second vendor is held there too, leaving the voice floor.
      const drawHold = body.p_draw_provider ? body.p_max_seconds * body.p_draw_microusd_per_second : 0;
      if (body.p_draw_provider) {
        const drawInFlight = [...rows.values()].filter((r) => r.status !== 'settled').reduce((a, r) => a + (r.provider === body.p_draw_provider ? r.reserve : 0) + (r.drawProvider === body.p_draw_provider ? r.drawHold : 0), 0);
        if (drawSpentMicroUsd + drawInFlight + drawHold + body.p_draw_floor_microusd > body.p_draw_cap_microusd) return json({ opened: false, replayed: false, reason: 'provider_cap', capProvider: body.p_draw_provider, spentMicroUsd: drawSpentMicroUsd, inFlightMicroUsd: drawInFlight });
      }
      const heldHere = [...rows.values()].filter((r) => r.status !== 'settled' && r.drawProvider === body.p_provider).reduce((a, r) => a + r.drawHold, 0);
      const inFlight = [...rows.values()].filter((r) => r.provider === body.p_provider && r.status !== 'settled').reduce((a, r) => a + r.reserve, 0);
      const reserve = Math.max(body.p_max_seconds, body.p_min_billed_seconds) * rate;
      if (spentMicroUsd + inFlight + reserve > Math.max(body.p_cap_microusd - heldHere, 0)) return json({ opened: false, replayed: false, reason: 'provider_cap', spentMicroUsd });
      if (balance <= 0) return json({ opened: false, replayed: false, reason: 'minutes_depleted' });
      const reserved = Math.min(balance, body.p_max_seconds);
      calls.reserve.push(reserve);
      rows.set(body.p_call_id, { callId: body.p_call_id, userId: body.p_user_id, provider: body.p_provider, mode: body.p_mode, personaId: body.p_persona_id, clientRequestId: body.p_client_request_id, status: 'opening', providerSessionId: null, reservedSeconds: reserved, reserve, reserveMicroUsd: reserve, drawProvider: body.p_draw_provider ?? null, drawHold, createdAt: new Date().toISOString(), join: null });
      return json({ opened: true, replayed: false, callId: body.p_call_id, status: 'opening', reservedSeconds: reserved, balanceAfter: balance - reserved });
    }
    if (href.includes('/rpc/apm_service_coach_attach_live_call')) {
      calls.attach.push(body);
      const r = rows.get(body.p_call_id);
      if (!r || r.status !== 'opening') return json(false);
      Object.assign(r, { status: 'active', providerSessionId: body.p_provider_session_id, join: body.p_join });
      return json(true);
    }
    if (href.includes('/rpc/apm_service_coach_mark_live_call_closing')) {
      calls.closing.push(body.p_call_id);
      const r = rows.get(body.p_call_id);
      if (!r || !r.providerSessionId || !['active', 'closing'].includes(r.status)) return json(false);
      r.status = 'closing';
      return json(true);
    }
    if (href.includes('/rpc/apm_service_coach_settle_live_call')) {
      calls.settle.push(body);
      const r = rows.get(body.p_call_id);
      if (r.status === 'settled') return json({ settled: false, replayed: true, chargedSeconds: r.userSeconds, balanceAfter: balance });
      Object.assign(r, { status: 'settled', userSeconds: body.p_user_seconds, join: null });
      return json({ settled: true, replayed: false, chargedSeconds: body.p_user_seconds, refundedSeconds: r.reservedSeconds - body.p_user_seconds, balanceAfter: balance - body.p_user_seconds });
    }
    if (href.includes('/rpc/apm_service_coach_get_live_call_by_session')) {
      const r = [...rows.values()].find((x) => x.provider === body.p_provider && x.providerSessionId === body.p_provider_session_id);
      return json(r ? { ...r } : null);
    }
    if (href.includes('/rpc/apm_service_coach_get_live_call')) { const r = rows.get(body.p_call_id); return json(r ? { ...r } : null); }
    if (href.includes('/rpc/apm_service_coach_stale_live_calls')) return json([...rows.values()].filter((r) => r.status !== 'settled' && r.stale));
    if (href.includes('/rpc/apm_service_record_audit')) return new Response(null, { status: 204 });
    if (href.includes('/rest/v1/coach_media_usage_events') && method === 'HEAD') return new Response(null, { status: 206, headers: { 'content-range': '0-0/0' } });
    if (href.includes('/rest/v1/user_profiles') && coachingInterview) {
      return json([{ user_id: USER, display_name: 'Member', timezone: 'America/Chicago', coaching_interviews: { context: coachingInterview } }]);
    }
    if (href.includes('/rest/v1/coach_addon_entitlements')) {
      return json(entitled ? [{ user_id: USER, plan: 'virtual_coach', status: 'active', provider: 'app_store', billing_period: 'monthly', current_period_end: new Date(Date.now() + 86_400_000 * 20).toISOString(), cancel_at_period_end: false, billing_issue_at: null }] : []);
    }
    if (href.includes('/rest/v1/')) return json([]);
    throw new Error(`unexpected ${method} ${href}`);
  };
  return { calls, rows, setNotice: (value) => { notice = value; }, restore: () => { globalThis.fetch = original; } };
}

const auth = { authorization: 'Bearer user-jwt', 'content-type': 'application/json' };
const start = (body, e = env()) => entry.fetch(new Request('https://api.aplayermode.com/v1/apm/coach/live/start', { method: 'POST', headers: auth, body: JSON.stringify(body) }), e);
const end = (callId, body = {}, e = env()) => entry.fetch(new Request(`https://api.aplayermode.com/v1/apm/coach/live/${callId}/end`, { method: 'POST', headers: auth, body: JSON.stringify(body) }), e);
const sign = (raw, secret = TAVUS_SECRET) => createHmac('sha256', secret).update(raw).digest('hex');

test('video start: one Tavus session per tap, created only for an entitled person, with the 988 stop and no key in the reply', async () => {
  let m = backend({ entitled: false });
  try {
    const refused = await start({ mode: 'video', clientRequestId: 'tap-none-0001' });
    assert.equal(refused.status, 403);
    assert.equal(m.calls.tavusCreate.length, 0, 'no entitlement, no vendor session');
  } finally { m.restore(); }

  m = backend();
  try {
    const res = await start({ mode: 'video', personaId: 'cindy_mercer', clientRequestId: 'tap-video-0001' });
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.ok(!text.includes(TAVUS_KEY) && !text.includes(EL_KEY) && !text.includes(TAVUS_SECRET), 'no vendor key or secret reaches the app');
    const body = JSON.parse(text);
    assert.deepEqual(body.join, { kind: 'daily_room', url: 'https://tavus.daily.co/c1tavus', token: 'room-token-1' });
    assert.equal(body.mode, 'video');
    assert.equal(m.calls.tavusCreate.length, 1);
    const sent = m.calls.tavusCreate[0].body;
    assert.equal(sent.persona_id, 'pal_cindy_mercer');
    assert.equal(sent.replica_id, 'face_cindy_mercer');
    assert.match(sent.custom_greeting, /Cindy Mercer/, 'the coach greets first, by name');
    assert.match(sent.custom_greeting, /AI coach/, 'and says it is an AI');
    assert.match(sent.custom_greeting, /not a therapist/, 'and that it is not a therapist (her ruling 11 Dec 2026)');
    assert.match(sent.conversational_context, /988/, 'safety stop rides in every call');
    assert.equal(sent.callback_url, 'https://api.aplayermode.com/v1/webhooks/tavus');
    assert.equal(sent.callback_secret, TAVUS_SECRET);
    assert.equal(sent.properties.max_call_duration, 900);
    assert.equal(sent.properties.enable_recording, false);
    assert.ok(sent.properties.participant_left_timeout <= 15, 'an app kill ends the vendor session within seconds');
    assert.ok(sent.properties.participant_absent_timeout <= 60);

    const again = await start({ mode: 'video', personaId: 'cindy_mercer', clientRequestId: 'tap-video-0001' });
    assert.equal(again.status, 200);
    const replay = await again.json();
    assert.equal(replay.callId, body.callId);
    assert.equal(replay.replayed, true);
    assert.equal(m.calls.tavusCreate.length, 1, 'a retried tap never creates a second billed session');
  } finally { m.restore(); }
});

test('hang-up: the app cannot send a length; the server ends the session and settles from Tavus\'s own record', async () => {
  const m = backend();
  try {
    const { callId } = await (await start({ mode: 'video', clientRequestId: 'tap-video-0002' })).json();
    assert.equal((await end(callId, { actualSeconds: 1 })).status, 400, 'a client-sent length is refused outright');
    const res = await end(callId, {});
    assert.equal(res.status, 200);
    assert.deepEqual(m.calls.tavusEnd, ['c1tavus'], 'the server ends the vendor session');
    const s = m.calls.settle.at(-1);
    assert.equal(s.p_user_seconds, 121, 'charged from the coach joining (18:00:02) to shutdown (18:02:02.4)');
    assert.equal(s.p_billed_seconds, 123, 'vendor charge from creation to shutdown');
    assert.equal(s.p_cost_microusd, 123 * provider.TAVUS_MICROUSD_PER_SECOND);
    assert.equal(s.p_source, 'hangup');
    const other = await entry.fetch(new Request(`https://api.aplayermode.com/v1/apm/coach/live/00000000-0000-4000-8000-00000000ffff/end`, { method: 'POST', headers: auth, body: '{}' }), env());
    assert.equal(other.status, 404);
  } finally { m.restore(); }
});

test('an unreadable or still-running vendor is never settled as ended or free', async () => {
  for (const tavusRead of ['unknown', 'active']) {
    const m = backend({ tavusRead });
    try {
      const { callId } = await (await start({ mode: 'video', clientRequestId: `tap-read-${tavusRead}` })).json();
      const res = await end(callId, {});
      assert.equal(res.status, 202);
      assert.equal((await res.json()).settled, false);
      assert.equal(m.calls.settle.length, 0, `${tavusRead}: no settle until the vendor reports the end`);
    } finally { m.restore(); }
  }
  // After a day of silence the cron closes it at WORST-case cost (cap stays honest) and no charge to the person.
  const m = backend({ tavusRead: 'unknown' });
  try {
    const { callId } = await (await start({ mode: 'video', clientRequestId: 'tap-read-dayold' })).json();
    Object.assign(m.rows.get(callId), { stale: true, createdAt: new Date(Date.now() - 25 * 3_600_000).toISOString() });
    const out = await live.reapStaleLiveCalls(env(), fetch);
    assert.deepEqual(out, { stale: 1, settled: 1, pending: 0 });
    const s = m.calls.settle.at(-1);
    assert.equal(s.p_user_seconds, 0);
    assert.equal(s.p_billed_seconds, 900);
    assert.equal(s.p_cost_microusd, 900 * provider.TAVUS_MICROUSD_PER_SECOND);
    assert.equal(s.p_source, 'cron:vendor_unknown');
  } finally { m.restore(); }
});

test('outage, exhausted vendor minutes, account-wide cap and kill switch: plain message, voice fallback, nothing charged', async () => {
  let m = backend({ tavusCreate: 500 });
  try {
    const res = await start({ mode: 'video', clientRequestId: 'tap-outage-01' });
    assert.equal(res.status, 502);
    const body = await res.json();
    assert.equal(body.fallback, 'voice');
    assert.match(body.message, /No minutes were used/);
    assert.deepEqual(m.calls.settle.map((s) => [s.p_user_seconds, s.p_billed_seconds, s.p_cost_microusd]), [[0, 45, 45 * provider.TAVUS_MICROUSD_PER_SECOND]], 'every reserved second is released; the cap books the unseen session\'s worst case');
  } finally { m.restore(); }

  m = backend({ tavusCreate: 400, tavusCreateMessage: 'Out of conversational minutes for your plan' });
  try {
    const res = await start({ mode: 'video', clientRequestId: 'tap-outofmin-1' });
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.error, 'live_video_capacity');
    assert.equal(body.fallback, 'voice');
  } finally { m.restore(); }

  m = backend({ spentMicroUsd: 5_000_000 });
  try {
    const res = await start({ mode: 'video', clientRequestId: 'tap-cap-00001' });
    assert.equal(res.status, 429);
    assert.equal((await res.json()).fallback, 'voice');
    assert.equal(m.calls.tavusCreate.length, 0, 'over the account-wide cap: no vendor session');
    assert.equal(m.calls.open[0].p_cap_microusd, 6_000_000);
    assert.equal(m.calls.open[0].p_window_days, 31);
  } finally { m.restore(); }

  m = backend();
  try {
    const res = await start({ mode: 'video', clientRequestId: 'tap-killsw-01' }, env({ COACH_LIVE_VIDEO_ENABLED: 'false' }));
    assert.equal(res.status, 503);
    assert.equal(m.calls.tavusCreate.length, 0);
  } finally { m.restore(); }
});

test('an unreadable cap setting falls back to the policy default, never to no cap', () => {
  assert.equal(envMod.coachProviderCapMicroUsd({ COACH_PROVIDER_CAPS_MICROUSD: 'not json' }, 'tavus'), 22_000_000);
  assert.equal(envMod.coachProviderCapMicroUsd({ COACH_PROVIDER_CAPS_MICROUSD: '{"tavus":"lots"}' }, 'tavus'), 22_000_000);
  assert.equal(envMod.coachProviderCapMicroUsd({}, 'elevenlabs'), 4_000_000);
  assert.equal(envMod.coachProviderCapMicroUsd({ COACH_PROVIDER_CAPS_MICROUSD: '{"tavus":12000000}' }, 'tavus'), 12_000_000);
});

test('an app killed mid-call: the next start ends the old session at the vendor first', async () => {
  const m = backend();
  try {
    const first = await (await start({ mode: 'video', clientRequestId: 'tap-kill-0001' })).json();
    const second = await start({ mode: 'video', clientRequestId: 'tap-kill-0002' });
    assert.equal(second.status, 200);
    assert.deepEqual(m.calls.tavusEnd, ['c1tavus'], 'the abandoned session is ended server-side');
    assert.equal(m.rows.get(first.callId).status, 'settled');
    assert.equal(m.calls.tavusCreate.length, 2);
  } finally { m.restore(); }
});

test('Tavus callbacks: a bad or missing signature is refused; a signed shutdown settles from the vendor, not the callback body', async () => {
  const m = backend();
  try {
    const { callId } = await (await start({ mode: 'video', clientRequestId: 'tap-hook-0001' })).json();
    const raw = JSON.stringify({ event_type: 'system.shutdown', conversation_id: 'c1tavus', properties: { shutdown_reason: 'participant_left_timeout', duration: 1 } });
    const post = (headers) => entry.fetch(new Request('https://api.aplayermode.com/v1/webhooks/tavus', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: raw }), env());
    assert.equal((await post({})).status, 401);
    assert.equal((await post({ 'x-tavus-signature': sign(raw, 'wrong_secret_0123456789abcdef0123456789') })).status, 401);
    assert.equal((await post({ 'x-tavus-signature': sign(raw + ' ') })).status, 401, 'a changed body fails');
    assert.equal(m.calls.settle.length, 0);
    const ok = await post({ 'x-tavus-signature': sign(raw) });
    assert.equal(ok.status, 200);
    assert.equal(m.rows.get(callId).status, 'settled');
    assert.equal(m.calls.settle[0].p_user_seconds, 121, 'length read from the Tavus API, not the callback\'s "duration: 1"');
    assert.equal(m.calls.settle[0].p_source, 'webhook');
    const noSecret = await entry.fetch(new Request('https://api.aplayermode.com/v1/webhooks/tavus', { method: 'POST', headers: { 'x-tavus-signature': sign(raw) }, body: raw }), env({ TAVUS_WEBHOOK_SECRET: undefined }));
    assert.equal(noSecret.status, 503);
  } finally { m.restore(); }
});

test('voice: session variables (988 included) instead of a prompt override; length from ElevenLabs; a 404 is never free', async () => {
  let m = backend();
  try {
    const res = await start({ mode: 'voice', personaId: 'cindy_mercer', clientRequestId: 'tap-voice-0001' });
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.ok(!text.includes(EL_KEY));
    const body = JSON.parse(text);
    assert.equal(body.join.kind, 'elevenlabs_webrtc');
    assert.equal(body.join.conversationToken, 'eyJhbGciOiJIUzI1NiJ9.room_conv_1el.sig');
    assert.match(body.join.dynamicVariables.session_context, /988/);
    assert.equal(body.systemPrompt, undefined, 'no prompt is sent for an override');
    assert.match(m.calls.elSigned[0], /\/v1\/convai\/conversation\/token\?agent_id=agent_cindy_mercer$/, 'the WebRTC token is issued by the server for this persona');
    assert.equal((await end(body.callId, {})).status, 200);
    assert.deepEqual(m.calls.elGet, ['conv_1el']);
    assert.equal(m.calls.settle[0].p_user_seconds, 74);
    assert.equal(m.calls.settle[0].p_cost_microusd, 74 * 2000);
  } finally { m.restore(); }
  m = backend({ elRead: 'missing' });
  try {
    const { callId } = await (await start({ mode: 'voice', clientRequestId: 'tap-voice-0002' })).json();
    // End straight after start: ElevenLabs has no conversation yet (404), but the join credential
    // is still valid for ~15 min, so the app could still connect. Never settled as free here.
    const res = await end(callId, {});
    assert.equal(res.status, 202, 'not settled while the join credential can still be used');
    assert.equal(m.calls.settle.length, 0, 'a 404 inside the join window is not proof of a never-started call');
    assert.equal(m.rows.get(callId).status, 'closing', 'kept counted at worst case, minutes still reserved');
    assert.equal(m.calls.reserve[0], 900 * 2000, 'the cap holds the vendor cutoff, not the minutes the person had left');
    // It no longer blocks the person's next call.
    assert.equal((await start({ mode: 'voice', clientRequestId: 'tap-voice-0003' })).status, 200);
    // A call joined in the last second of the 15-min join window can run the vendor's full 900 s
    // before its webhook charges the person: no 404 booking until join window + 900 s + margin.
    const row = m.rows.get(callId);
    const lateJoinStillTalking = await live.finishLiveCall(env(), row, 'cron', fetch, new Date(Date.parse(row.createdAt) + 1021 * 1000));
    assert.equal(lateJoinStillTalking.settled, false, 'a late-joined call is still running: the cron must not book it (the person would pay 0)');
    const tooSoon = await live.finishLiveCall(env(), row, 'cron', fetch, new Date(Date.parse(row.createdAt) + 1919 * 1000));
    assert.equal(tooSoon.settled, false);
    // After that, a 404 is still no proof of a free call (zero-retention agents 404 real calls):
    // the cap books the vendor's cutoff, the person pays nothing.
    const after = await live.finishLiveCall(env(), row, 'cron', fetch, new Date(Date.parse(row.createdAt) + 1921 * 1000));
    assert.equal(after.settled, true);
    const s404 = m.calls.settle.at(-1);
    assert.deepEqual([s404.p_user_seconds, s404.p_billed_seconds, s404.p_cost_microusd, s404.p_source], [0, 900, 900 * 2000, 'cron:vendor_not_found'], 'a 404 after the join window is booked at the vendor worst case, never $0');
  } finally { m.restore(); }
  // A low balance never lowers the vendor-cap hold.
  m = backend({ balance: 90 });
  try {
    const res = await start({ mode: 'voice', clientRequestId: 'tap-voice-low1' });
    assert.equal(res.status, 200);
    assert.equal(m.calls.reserve[0], 900 * 2000);
  } finally { m.restore(); }
});

test('a voice call still unreadable a day later books the vendor cutoff, not the few seconds the person had left', async () => {
  const m = backend({ elRead: 'unknown', balance: 90 });
  try {
    const { callId } = await (await start({ mode: 'voice', clientRequestId: 'tap-el-lowbal-day' })).json();
    assert.equal(m.rows.get(callId).reservedSeconds, 90, 'the person reserved only the 90 s they had');
    Object.assign(m.rows.get(callId), { stale: true, createdAt: new Date(Date.now() - 25 * 3_600_000).toISOString() });
    assert.deepEqual(await live.reapStaleLiveCalls(env(), fetch), { stale: 1, settled: 1, pending: 0 });
    const s = m.calls.settle.at(-1);
    assert.deepEqual([s.p_user_seconds, s.p_billed_seconds, s.p_cost_microusd, s.p_source], [0, 900, 900 * 2000, 'cron:vendor_unknown']);
  } finally { m.restore(); }
});

function elSign(body, secret = EL_WEBHOOK_SECRET, t = Math.floor(Date.now() / 1000)) {
  return `t=${t},v0=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;
}
const elHook = (body, signature, e = env()) => entry.fetch(new Request('https://api.aplayermode.com/v1/webhooks/elevenlabs', {
  method: 'POST', headers: { 'content-type': 'application/json', ...(signature ? { 'elevenlabs-signature': signature } : {}) }, body,
}), e);

test('voice settles from the signed ElevenLabs post-call webhook (zero retention: the API 404s real calls)', async () => {
  const m = backend({ elRead: 'missing' });
  try {
    const { callId } = await (await start({ mode: 'voice', clientRequestId: 'tap-el-hook-1' })).json();
    const sessionId = m.rows.get(callId).providerSessionId;
    assert.equal((await end(callId, {})).status, 202, 'the 404 at hang-up is not read as free');
    const payload = JSON.stringify({ type: 'post_call_transcription', event_timestamp: 1, data: { agent_id: 'agent_cindy_mercer', conversation_id: sessionId, status: 'done', metadata: { call_duration_secs: 312.4 } } });
    // Unsigned, wrong secret, tampered body and a replay from an hour ago are all refused, and settle nothing.
    assert.equal((await elHook(payload)).status, 401);
    assert.equal((await elHook(payload, elSign(payload, 'wsec_wrong_secret_0123456789abcdef'))).status, 401);
    assert.equal((await elHook(payload.replace('312.4', '1.0'), elSign(payload))).status, 401);
    assert.equal((await elHook(payload, elSign(payload, EL_WEBHOOK_SECRET, Math.floor(Date.now() / 1000) - 3600))).status, 401);
    assert.equal(m.calls.settle.length, 0);
    const ok = await elHook(payload, elSign(payload));
    assert.equal(ok.status, 200);
    const s = m.calls.settle.at(-1);
    assert.deepEqual([s.p_user_seconds, s.p_billed_seconds, s.p_cost_microusd, s.p_source], [313, 313, 313 * 2000, 'webhook']);
    // A second delivery settles nothing more.
    assert.equal((await elHook(payload, elSign(payload))).status, 200);
    assert.equal(m.calls.settle.length, 1);
  } finally { m.restore(); }
  // The person is never charged past what they reserved; the cap still books what ElevenLabs bills.
  const low = backend({ elRead: 'missing', balance: 90 });
  try {
    const { callId } = await (await start({ mode: 'voice', clientRequestId: 'tap-el-hook-2' })).json();
    const payload = JSON.stringify({ type: 'post_call_transcription', data: { conversation_id: low.rows.get(callId).providerSessionId, metadata: { call_duration_secs: 600 } } });
    assert.equal((await elHook(payload, elSign(payload))).status, 200);
    const s = low.calls.settle.at(-1);
    assert.deepEqual([s.p_user_seconds, s.p_billed_seconds, s.p_cost_microusd], [90, 600, 600 * 2000]);
  } finally { low.restore(); }
  // No webhook secret: voice refuses to start rather than run calls it cannot settle.
  const off = backend();
  try {
    const res = await start({ mode: 'voice', clientRequestId: 'tap-el-nosecret' }, env({ ELEVENLABS_WEBHOOK_SECRET: '' }));
    assert.notEqual(res.status, 200);
    assert.equal(off.calls.elSigned.length, 0, 'no ElevenLabs session is created');
  } finally { off.restore(); }
});

test('a session still "active" a day after hang-up is closed at worst case, never left open forever', async () => {
  const m = backend({ tavusRead: 'active' });
  try {
    const { callId } = await (await start({ mode: 'video', clientRequestId: 'tap-active-day' })).json();
    assert.equal((await end(callId, {})).status, 202);
    Object.assign(m.rows.get(callId), { stale: true, createdAt: new Date(Date.now() - 25 * 3_600_000).toISOString() });
    assert.deepEqual(await live.reapStaleLiveCalls(env(), fetch), { stale: 1, settled: 1, pending: 0 });
    const s = m.calls.settle.at(-1);
    assert.deepEqual([s.p_user_seconds, s.p_billed_seconds, s.p_source], [0, 900, 'cron:vendor_active']);
  } finally { m.restore(); }
});

test('a failed or unreadable Tavus start books its 45 s absent-timeout worst case, never $0; the person pays nothing', async () => {
  for (const tavusCreate of [500, 402]) {
    const m = backend({ tavusCreate, tavusCreateMessage: tavusCreate === 402 ? 'out of conversational minutes' : '' });
    try {
      const res = await start({ mode: 'video', clientRequestId: `tap-fail-${tavusCreate}` });
      assert.notEqual(res.status, 200);
      const s = m.calls.settle.at(-1);
      assert.deepEqual([s.p_user_seconds, s.p_billed_seconds, s.p_cost_microusd], [0, 45, 45 * provider.TAVUS_MICROUSD_PER_SECOND]);
    } finally { m.restore(); }
  }
});

test('every promised minute fits under the per-user cap even when all of it is video, plus every voice note', () => {
  const L = policy.COACH_MEDIA_LIMITS;
  for (const tier of ['full_coach', 'cindy_only']) {
    const video = L.liveVoiceSecondsPerMonth[tier] * provider.TAVUS_MICROUSD_PER_SECOND;
    const notes = L.voiceNotesPerDay[tier] * L.voiceNoteMaxChars * paid.VOICE_NOTE_MICROUSD_PER_CHAR * 31;
    assert.ok(video + notes <= L.perUserMonthlyMicroUsd[tier], `${tier}: ${video + notes} > ${L.perUserMonthlyMicroUsd[tier]}`);
  }
  // The $22 Tavus cap stays the binding limit: it never books more than the 120 minutes her
  // billing page meters (no overage exists), and still sells nearly all of them.
  assert.equal(provider.TAVUS_STARTER_METERED_MINUTES, 120);
  assert.equal(L.liveCallProviderCapMicroUsdDefault.tavus, 22_000_000);
  assert.ok(L.liveCallProviderCapMicroUsdDefault.tavus / provider.TAVUS_MICROUSD_PER_SECOND <= 120 * 60);
  assert.ok(L.liveCallProviderCapMicroUsdDefault.tavus / provider.TAVUS_MICROUSD_PER_SECOND > 119 * 60, 'and still sells the minutes she paid for');
  assert.equal(L.liveCallMaxOpen.tavus, 1, 'Tavus Starter runs one conversation at a time');
});

test('a month that is used up says when calls reopen; money only held by open calls says "right now"', async () => {
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const reopens = `reopen on ${months[(new Date().getUTCMonth() + 1) % 12]} 1.`;
  const oneCall = 900 * 2000; // the money held for one voice call alone: this plan's longest
  const floor = 945 * provider.ELEVENLABS_LIVE_MICROUSD_PER_SECOND;
  const refused = async (options, mode) => {
    const m = backend(options);
    try {
      const res = await start({ mode, clientRequestId: 'tap-reopen-001' });
      assert.equal(res.status, 429);
      return await res.json();
    } finally { m.restore(); }
  };

  let body = await refused({ spentMicroUsd: 4_000_000 - oneCall + 1 }, 'voice');
  assert.equal(body.message, `Live calls are full for this month and ${reopens} Text coaching keeps working, and no minutes were used.`);

  // Exactly one call's worth unspent: only the other open call (burst price) stands in the way.
  body = await refused({ spentMicroUsd: 4_000_000 - oneCall, otherOpen: [{ provider: 'elevenlabs' }] }, 'voice');
  assert.match(body.message, /^Live calls are full right now\./);

  // Video: no date, ever. Voice is offered while a voice call's own hold (900 s here) still fits.
  const now = 'Video calls are full right now, and no minutes were used.';
  const offered = `${now} Try a voice call, or use text coaching.`;
  const textOnly = `${now} Text coaching keeps working.`;
  body = await refused({ drawSpentMicroUsd: 4_000_000 - oneCall }, 'video');
  assert.equal(body.message, offered);
  assert.equal(body.fallback, 'voice');

  // Not even one voice call is left: none is offered.
  body = await refused({ drawSpentMicroUsd: 4_000_000 - oneCall + 1 }, 'video');
  assert.equal(body.message, textOnly);
  assert.equal(body.fallback, undefined);

  // The money is there but an open call holds it: a voice call would be refused, so none is offered.
  body = await refused({ drawSpentMicroUsd: 4_000_000 - oneCall, otherOpen: [{ provider: 'elevenlabs', reserve: 1 }] }, 'video');
  assert.equal(body.message, textOnly);
  assert.equal(body.fallback, undefined);

  // An agent allowed to run longer than any call can be held for takes no voice call at all.
  body = await refused({ drawSpentMicroUsd: 4_000_000 - oneCall - 50_000, agentSeconds: 901 }, 'video');
  assert.equal(body.fallback, undefined);

  // Both video limits full: the database names only ElevenLabs, and Tavus's runs over 31 rolling
  // days, so no date is promised.
  body = await refused({ drawSpentMicroUsd: 4_000_000, spentMicroUsd: 6_000_000 }, 'video');
  assert.equal(body.message, textOnly);

  // Tavus's own limit alone: ElevenLabs had room, so voice is offered, with no date.
  body = await refused({ spentMicroUsd: 6_000_000 }, 'video');
  assert.equal(body.message, offered);
  assert.equal(body.fallback, 'voice');
});

const voiceBeside = [{ provider: 'elevenlabs', reserve: 1 }];
const unreadOpenCalls = { coach: 0, autopilot: 0, openCalls: null };

test('a refused video call never offers a voice call that double pricing would refuse', async () => {
  // $3.50 left on ElevenLabs: one voice call ($1.80) fits, the same call at double ($3.60) does not.
  const room = { spentMicroUsd: 500_000, drawSpentMicroUsd: 500_000 };
  const cases = [
    ['beside a voice call, bursting unread', { otherOpen: voiceBeside }, false],
    ['beside a voice call, bursting on', { otherOpen: voiceBeside, agentBursting: true }, false],
    ['beside a voice call, bursting off', { otherOpen: voiceBeside, agentBursting: false }, true],
    ['no other voice call', { agentBursting: true }, true],
    ['open-call count unread, bursting on', { paying: unreadOpenCalls, agentBursting: true }, false],
    ['open-call count unread, bursting off', { paying: unreadOpenCalls, agentBursting: false }, true],
    ['an agent allowed to run too long', { agentSeconds: 901 }, false],
  ];
  const text = 'Video calls are full right now, and no minutes were used.';
  for (const [label, options, offered] of cases) {
    // Tavus's one stream is taken by another member; then Tavus's own limit is used up.
    for (const [refusal, extra] of [['busy', room], ['full', { drawSpentMicroUsd: 500_000, spentMicroUsd: 6_000_000 }]]) {
      const taken = refusal === 'busy' ? [{ provider: 'tavus' }] : [];
      const m = backend({ ...extra, ...options, otherOpen: [...(options.otherOpen ?? []), ...taken] });
      try {
        const res = await start({ mode: 'video', clientRequestId: 'tap-double-001' });
        assert.equal(res.status, 429, `${label}, ${refusal}`);
        const body = await res.json();
        assert.equal(body.message, `${text} ${offered ? 'Try a voice call, or use text coaching.' : 'Text coaching keeps working.'}`, `${label}, ${refusal}`);
        assert.equal(body.fallback, offered ? 'voice' : undefined, `${label}, ${refusal}`);
        // The offer is true: the voice call it points at starts; the one held back is refused.
        if (refusal === 'busy' && !options.paying && !options.agentSeconds) {
          const voice = await start({ mode: 'voice', clientRequestId: 'tap-double-002' });
          assert.equal(voice.status, offered ? 200 : 429, `${label}: the voice call itself`);
        }
      } finally { m.restore(); }
    }
  }
});

test('a video call that fails to start offers voice only when a voice call can start', async () => {
  const failures = [
    ['Tavus down', { tavusCreate: 500 }, 'Could not start video right now. No minutes were used.', 'Try a voice call.'],
    ['Tavus out of minutes', { tavusCreate: 400, tavusCreateMessage: 'Out of conversational minutes for your plan' }, 'Video calls are full right now, and no minutes were used.', 'Try a voice call, or use text coaching.'],
  ];
  for (const [label, failure, said, invite] of failures) {
    for (const [beside, offered] of [[[], true], [voiceBeside, false]]) {
      const m = backend({ ...failure, drawSpentMicroUsd: 500_000, otherOpen: beside });
      try {
        const body = await (await start({ mode: 'video', clientRequestId: 'tap-failed-001' })).json();
        assert.equal(body.message, `${said} ${offered ? invite : 'Text coaching keeps working.'}`, label);
        assert.equal(body.fallback, offered ? 'voice' : undefined, label);
      } finally { m.restore(); }
    }
  }
});

test('when who is paying cannot be read, a refusal says "not available", never "full", opens nothing extra and raises the alert', async () => {
  const oneCall = 900 * 2000;
  const notNow = (kind) => `${kind} calls are not available right now, and no minutes were used.`;
  const later = 'Try again later. Text coaching keeps working.';
  const cases = [
    ['voice', { spentMicroUsd: 4_000_000 }, `${notNow('Voice')} ${later}`, 'live_voice_provider_unavailable', undefined],
    ['video', { drawSpentMicroUsd: 4_000_000 }, `${notNow('Video')} ${later}`, 'live_video_provider_unavailable', undefined],
    ['video', { drawSpentMicroUsd: 4_000_000 - oneCall, agentBursting: false }, `${notNow('Video')} Try a voice call, or use text coaching.`, 'live_video_provider_unavailable', 'voice'],
    // The open-call count is unread too, so a voice call is priced as one beside another.
    ['video', { drawSpentMicroUsd: 4_000_000 - oneCall }, `${notNow('Video')} ${later}`, 'live_video_provider_unavailable', undefined],
  ];
  for (const [mode, options, message, code, fallback] of cases) {
    for (const deployed of [true, false]) {
      const m = backend({ ...options, paying: 'down' });
      const inner = globalThis.fetch;
      const mails = [];
      const logged = [];
      const { error } = console;
      console.error = (...args) => { logged.push(String(args[0])); };
      globalThis.fetch = async (url, init) => {
        if (String(url) !== 'https://api.resend.com/emails') return inner(url, init);
        mails.push(init);
        return new Response('{"id":"mail_1"}', { status: 200, headers: { 'content-type': 'application/json' } });
      };
      try {
        const worker = deployed ? prodEntry : entry;
        const res = await worker.fetch(new Request('https://api.aplayermode.com/v1/apm/coach/live/start', { method: 'POST', headers: auth, body: JSON.stringify({ mode, clientRequestId: 'tap-unread-001' }) }), env({ RESEND_API_KEY: 're_test' }));
        assert.equal(res.status, 503, message);
        const body = await res.json();
        assert.equal(body.message, message);
        assert.equal(body.error, code);
        assert.equal(body.fallback, fallback, message);
        assert.equal(m.calls.reserve.length, 0, 'nothing reserved');
        assert.equal(m.calls.tavusCreate.length + m.calls.elSigned.length, 0, 'no vendor session');
        const open = m.calls.open[0];
        assert.equal(mode === 'voice' ? open.p_cap_microusd : open.p_draw_cap_microusd, 4_000_000, 'an unread count opens no extra budget');
        assert.ok(logged.includes('NAMED STOP [VOICE_CAP_UNREADABLE]'), 'logged everywhere');
        assert.equal(mails.length, deployed ? 1 : 0, 'only production emails');
        if (deployed) {
          assert.equal(mails[0].headers['idempotency-key'], `apm-voice-cap/unreadable/${new Date().toISOString().slice(0, 10)}`, 'one a day, shared with the cron');
          assert.match(JSON.parse(mails[0].body).subject, /couldn't check the voice-call allowance/);
          assert.ok(mails[0].signal, 'the send cannot hold the member forever');
        }
      } finally { console.error = error; m.restore(); }
    }
  }
  // Tavus's own limit does not depend on who is paying: that one is still "full".
  const m = backend({ spentMicroUsd: 6_000_000, paying: 'down' });
  try {
    const body = await (await start({ mode: 'video', clientRequestId: 'tap-unread-002' })).json();
    assert.equal(body.error, 'live_video_capacity');
    assert.match(body.message, /^Video calls are full right now/);
  } finally { m.restore(); }
});

test('Tavus Starter runs one stream: a second member tapping video gets voice, and no vendor session is made', async () => {
  let m = backend({ otherOpen: [{ provider: 'tavus' }] });
  try {
    const res = await start({ mode: 'video', clientRequestId: 'tap-busy-0001' });
    assert.equal(res.status, 429);
    const body = await res.json();
    assert.equal(body.error, 'live_video_capacity');
    assert.equal(body.fallback, 'voice');
    assert.match(body.message, /no minutes were used/);
    // Members share one allowance, so a voice call may be full too: offer it as a try, and text coaching.
    assert.match(body.message, /Try a voice call, or use text coaching/);
    assert.equal(m.calls.tavusCreate.length, 0, 'no second Tavus conversation is ever created');
    assert.equal(m.calls.reserve.length, 0, 'nothing reserved from the member');
    assert.equal(m.calls.open[0].p_max_open, 1);
  } finally { m.restore(); }

  // A call the vendor has not confirmed ended still holds the stream.
  m = backend({ otherOpen: [{ provider: 'tavus', status: 'closing' }] });
  try {
    assert.equal((await start({ mode: 'video', clientRequestId: 'tap-busy-0002' })).status, 429);
    assert.equal(m.calls.tavusCreate.length, 0);
  } finally { m.restore(); }

  // The fallback itself is not blocked: voice starts while the video stream is taken.
  m = backend({ otherOpen: [{ provider: 'tavus' }] });
  try {
    const res = await start({ mode: 'voice', clientRequestId: 'tap-busy-0003' });
    assert.equal(res.status, 200);
    assert.equal(m.calls.elSigned.length, 1);
  } finally { m.restore(); }
});

test('video is on only while voice is on, so every video refusal has a voice call to fall back to', async () => {
  assert.equal(envMod.coachLiveVideoEnabled({ COACH_LIVE_VIDEO_ENABLED: 'true', COACH_LIVE_VOICE_ENABLED: 'true' }), true);
  assert.equal(envMod.coachLiveVideoEnabled({ COACH_LIVE_VIDEO_ENABLED: 'true', COACH_LIVE_VOICE_ENABLED: 'false' }), false);
  assert.equal(envMod.coachLiveVideoEnabled({ COACH_LIVE_VIDEO_ENABLED: 'true' }), false);
  const m = backend();
  try {
    const res = await start({ mode: 'video', clientRequestId: 'tap-novoice-1' }, env({ COACH_LIVE_VOICE_ENABLED: 'false' }));
    assert.equal(res.status, 503);
    assert.equal(m.calls.tavusCreate.length, 0, 'no video without its voice fallback');
  } finally { m.restore(); }
});

const chatNotice = (method, body, e = env(), headers = auth) => entry.fetch(new Request('https://api.aplayermode.com/v1/apm/coach/chat/notice', { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) }), e);

test('coach-chat notice, reader off: nothing to show, and the record is neither read nor written', async () => {
  const m = backend();
  try {
    for (const off of [env(), env({ COACH_CHAT_AGE_READER: 'false' })]) {
      const got = await chatNotice('GET', undefined, off);
      assert.equal(got.status, 200);
      assert.deepEqual(await got.json(), { noticeVersion: policy.COACH_CHAT_AGE_NOTICE_VERSION, required: false, accepted: false });
      const put = await chatNotice('POST', { noticeVersion: policy.COACH_CHAT_AGE_NOTICE_VERSION }, off);
      assert.equal(put.status, 409);
    }
    assert.deepEqual([m.calls.chatNotice, m.calls.chatNoticeAccept], [[], []]);
  } finally { m.restore(); }
});

test('coach-chat notice, reader on: shown until the CURRENT version is tapped, stored for the signed-in user; a failed store is never "saved"', async () => {
  const on = env({ COACH_CHAT_AGE_READER: 'true' });
  const version = policy.COACH_CHAT_AGE_NOTICE_VERSION;
  let m = backend();
  try {
    assert.deepEqual(await (await chatNotice('GET', undefined, on)).json(), { noticeVersion: version, required: true, accepted: false });
    assert.equal((await chatNotice('POST', { noticeVersion: '2026-01-01.1' }, on)).status, 409, 'an old or forged version is never stored');
    assert.equal((await chatNotice('POST', { noticeVersion: version, userId: 'someone-else' }, on)).status, 400, 'no extra fields');
    assert.equal(m.calls.chatNoticeAccept.length, 0);
    assert.equal((await chatNotice('POST', { noticeVersion: version }, on)).status, 200);
    assert.deepEqual(m.calls.chatNoticeAccept, [{ p_user_id: USER, p_notice_version: version }]);
    assert.deepEqual(await (await chatNotice('GET', undefined, on)).json(), { noticeVersion: version, required: true, accepted: true });
    const anonymous = { 'content-type': 'application/json' };
    assert.equal((await chatNotice('GET', undefined, on, anonymous)).status, 401);
    assert.equal((await chatNotice('POST', { noticeVersion: version }, on, anonymous)).status, 401);
  } finally { m.restore(); }

  m = backend({ chatNotice: 'down' });
  try {
    assert.equal((await chatNotice('GET', undefined, on)).status, 503);
    assert.equal((await chatNotice('POST', { noticeVersion: version }, on)).status, 503);
  } finally { m.restore(); }
});

const notice = (method, body, e = env()) => entry.fetch(new Request('https://api.aplayermode.com/v1/apm/coach/live/notice', { method, headers: auth, ...(body ? { body: JSON.stringify(body) } : {}) }), e);

test('one-tap notice: no vendor session and no reservation until the CURRENT notice version is accepted; a failed read refuses', async () => {
  let m = backend({ notice: false });
  try {
    for (const mode of ['voice', 'video']) {
      const refused = await start({ mode, clientRequestId: `tap-notice-${mode}`, noticeVersion: policy.COACH_LIVE_NOTICE_VERSION });
      assert.equal(refused.status, 403);
      const body = await refused.json();
      assert.equal(body.error, 'live_notice_required');
      assert.equal(body.noticeVersion, policy.COACH_LIVE_NOTICE_VERSION);
    }
    assert.equal(m.calls.tavusCreate.length + m.calls.elSigned.length, 0, 'no vendor sees anything before the notice');
    assert.equal(m.calls.open.length, 0, 'no minutes reserved before the notice');
    assert.deepEqual(m.calls.notice.map((n) => n.p_notice_version), [policy.COACH_LIVE_NOTICE_VERSION, policy.COACH_LIVE_NOTICE_VERSION]);

    const status = await notice('GET');
    assert.deepEqual(await status.json(), { noticeVersion: policy.COACH_LIVE_NOTICE_VERSION, accepted: false });
    const stale = await notice('POST', { noticeVersion: '2026-01-01.1' });
    assert.equal(stale.status, 409, 'an unknown or forged version is never stored');
    assert.equal(m.calls.noticeAccept.length, 0);
    assert.equal((await notice('POST', { noticeVersion: policy.COACH_LIVE_NOTICE_VERSION, accepted: true })).status, 400, 'no extra fields');
    const ok = await notice('POST', { noticeVersion: policy.COACH_LIVE_NOTICE_VERSION });
    assert.equal(ok.status, 200);
    assert.deepEqual(m.calls.noticeAccept, [{ p_user_id: USER, p_notice_version: policy.COACH_LIVE_NOTICE_VERSION }], 'stored for the signed-in user, never a client-sent id');
    assert.equal((await start({ mode: 'voice', clientRequestId: 'tap-notice-after' })).status, 200);
  } finally { m.restore(); }

  m = backend({ notice: 'down' });
  try {
    const refused = await start({ mode: 'voice', clientRequestId: 'tap-notice-down' });
    assert.equal(refused.status, 503, 'an unreadable notice store refuses, never approves');
    assert.equal(m.calls.elSigned.length + m.calls.open.length, 0);
    assert.equal((await notice('GET')).status, 503);
    assert.equal((await notice('POST', { noticeVersion: policy.COACH_LIVE_NOTICE_VERSION })).status, 503, 'an unsaved acceptance is never reported as saved');
  } finally { m.restore(); }

  const noAuth = await entry.fetch(new Request('https://api.aplayermode.com/v1/apm/coach/live/notice', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ noticeVersion: policy.COACH_LIVE_NOTICE_VERSION }) }), env());
  assert.equal(noAuth.status, 401);
});

test('an installed app that carries the old notice still starts voice and video while no model reads a call', async () => {
  const m = backend({ notice: false });
  const off = env({ COACH_CALL_AGE_READER: 'false' });
  try {
    // Build 1.0.4 sends no version on start and accepts the version it was built with.
    const asked = await start({ mode: 'voice', clientRequestId: 'old-app-first' }, off);
    assert.equal(asked.status, 403);
    assert.equal((await asked.json()).error, 'live_notice_required');
    const tap = await notice('POST', { noticeVersion: OLD_NOTICE_VERSION }, off);
    assert.equal(tap.status, 200, 'its tap is saved, so it never reads "check your connection"');
    assert.deepEqual(m.calls.noticeAccept, [{ p_user_id: USER, p_notice_version: OLD_NOTICE_VERSION }], 'recorded as the notice that was shown');
    for (const mode of ['voice', 'video']) {
      assert.equal((await start({ mode, clientRequestId: `old-app-${mode}` }, off)).status, 200, `${mode} starts as today`);
    }
  } finally { m.restore(); }
});

test('a build that carries the new notice shows it again', async () => {
  const m = backend({ notice: 'old' });
  try {
    for (const mode of ['voice', 'video']) {
      const refused = await start({ mode, clientRequestId: `new-app-${mode}`, noticeVersion: policy.COACH_LIVE_NOTICE_VERSION });
      assert.equal(refused.status, 403, 'an acceptance of the old notice is not the new one');
      assert.equal((await refused.json()).error, 'live_notice_required');
    }
    assert.equal((await notice('POST', { noticeVersion: policy.COACH_LIVE_NOTICE_VERSION })).status, 200);
    assert.equal((await start({ mode: 'voice', clientRequestId: 'new-app-after', noticeVersion: policy.COACH_LIVE_NOTICE_VERSION })).status, 200);
  } finally { m.restore(); }
});

test('with the call reader on, an installed app that cannot show the new notice is asked to update', async () => {
  const m = backend({ notice: 'old' });
  const on = env({ COACH_CALL_AGE_READER: 'true' });
  try {
    for (const mode of ['voice', 'video']) {
      const refused = await start({ mode, clientRequestId: `update-${mode}` }, on);
      assert.equal(refused.status, 403);
      const body = await refused.json();
      assert.equal(body.error, 'app_update_required', 'never live_notice_required: the old build would show the old notice again');
      assert.equal(body.message, policy.COACH_LIVE_UPDATE_MESSAGE, 'its app prints these words as they come');
      assert.match(body.message, /update A Player Mode/i);
    }
    assert.equal(m.calls.tavusCreate.length + m.calls.elSigned.length + m.calls.open.length, 0, 'nothing created, nothing billed');
    assert.equal((await start({ mode: 'voice', clientRequestId: 'new-build', noticeVersion: policy.COACH_LIVE_NOTICE_VERSION }, on)).status, 403);
    assert.equal((await notice('POST', { noticeVersion: policy.COACH_LIVE_NOTICE_VERSION }, on)).status, 200);
    assert.equal((await start({ mode: 'voice', clientRequestId: 'new-build-after', noticeVersion: policy.COACH_LIVE_NOTICE_VERSION }, on)).status, 200);
  } finally { m.restore(); }
});

test('live-call context sends exactly the goal and focus, nothing else from the member', () => {
  const graph = {
    personalOS: { northStar: 'Run my own studio by 2028', hardBoundaries: ['SECRET-BOUNDARY no calls after 9'], identityStatements: ['SECRET-IDENTITY'] },
    projects: [{ title: 'Ship the spring line', foreground: true, status: 'active' }, { title: 'SECRET-PROJECT', foreground: false, status: 'active' }],
    tracks: [{ name: 'SECRET-TRACK', rules: ['x'], status: 'active' }],
    journal: [{ text: 'SECRET-JOURNAL' }], notes: ['SECRET-NOTE'], checkIns: [{ text: 'SECRET-CHECKIN' }],
  };
  assert.deepEqual(live.liveCallMemberContext(graph), { goal: 'Run my own studio by 2028', focus: 'Ship the spring line' });
  const ctx = live.buildLiveCallContext({ promptOverlay: 'PERSONA', mode: 'standard', graph });
  // Someone who says their age in the call is not coached on.
  assert.ok(ctx.includes(`under 18, stop coaching and tell them "${policy.COACH_ADULTS_ONLY_REPLY}"`), 'the call instructions carry the age stop');
  assert.match(ctx, /Age: .*safety stop above.*coach nothing more/);
  assert.doesNotMatch(ctx, /SECRET-/, 'no other member field reaches the vendor');
  const memberLines = ctx.split('\n').filter((l) => /^Their /.test(l));
  assert.deepEqual(memberLines, ['Their north star goal: Run my own studio by 2028', 'Their current focus: Ship the spring line']);
  assert.deepEqual(live.liveCallMemberContext(undefined), {});
  assert.match(live.buildLiveCallContext({ promptOverlay: 'P', mode: 'standard' }), /no goal or focus set yet/);
});

test('a parked coach is never served by a live call (her ruling 4 Dec 2026: Cindy is the only coach), even with vendor maps that list it', async () => {
  const m = backend();
  try {
    for (const personaId of PERSONAS.filter((p) => p !== 'cindy_mercer')) {
      for (const mode of ['voice', 'video']) {
        const res = await start({ mode, personaId, clientRequestId: `parked-${mode}-${personaId}`.slice(0, 60) });
        assert.equal(res.status, 400, `${mode} call with ${personaId} is refused`);
      }
    }
    assert.equal(m.calls.tavusCreate.length, 0, 'no Tavus session for a parked coach');
    assert.equal(m.calls.elSigned.length, 0, 'no ElevenLabs session for a parked coach');
    assert.equal(m.calls.reserve.length, 0, 'no minutes reserved for a parked coach');
    // No persona asked for: Cindy, never a parked coach.
    const res = await start({ mode: 'voice', clientRequestId: 'parked-default-0001' });
    assert.equal(res.status, 200);
    assert.equal(m.calls.elSigned.length, 1);
    assert.match(String(m.calls.elSigned[0].url ?? m.calls.elSigned[0]), /agent_cindy_mercer/);
  } finally { m.restore(); }
});

test('0115: a video call is held on the ElevenLabs cap too and must leave one voice call; past that, video falls back to voice with no vendor session', async () => {
  let m = backend();
  let hold;
  try {
    const res = await start({ mode: 'video', clientRequestId: 'tap-draw-0001' });
    assert.equal(res.status, 200);
    const o = m.calls.open[0];
    assert.equal(o.p_provider, 'tavus');
    assert.equal(o.p_draw_provider, 'elevenlabs');
    assert.equal(o.p_draw_microusd_per_second, provider.TAVUS_ELEVENLABS_DRAW_MICROUSD_PER_SECOND);
    assert.equal(o.p_draw_cap_microusd, 4_000_000, 'the ElevenLabs cap of this deploy');
    assert.equal(o.p_draw_floor_microusd, 945 * provider.ELEVENLABS_LIVE_MICROUSD_PER_SECOND, 'one longest voice call, plus the seconds a video room bills before anyone joins');
    hold = o.p_max_seconds * o.p_draw_microusd_per_second;
  } finally { m.restore(); }

  // Exactly enough ElevenLabs left for this video call and one voice call after it: video starts.
  const room = 4_000_000 - 945 * provider.ELEVENLABS_LIVE_MICROUSD_PER_SECOND - hold;
  m = backend({ drawSpentMicroUsd: room });
  try {
    assert.equal((await start({ mode: 'video', clientRequestId: 'tap-draw-0002' })).status, 200);
    assert.equal(m.calls.tavusCreate.length, 1);
  } finally { m.restore(); }

  // One micro-dollar more spent: video is refused before any vendor call, and voice is offered.
  m = backend({ drawSpentMicroUsd: room + 1 });
  try {
    const res = await start({ mode: 'video', clientRequestId: 'tap-draw-0003' });
    assert.equal(res.status, 429);
    const body = await res.json();
    assert.equal(body.error, 'live_video_capacity');
    assert.equal(body.fallback, 'voice');
    assert.equal(m.calls.tavusCreate.length, 0, 'no Tavus session');
    // The voice fallback still has its call's worth.
    assert.equal((await start({ mode: 'voice', clientRequestId: 'tap-draw-0004' })).status, 200);
    assert.equal(m.calls.open.at(-1).p_draw_provider, null, 'a voice call draws on no second vendor');
    assert.equal(m.calls.open.at(-1).p_min_billed_seconds, 600, 'the money is held for as long as this agent lets a call run');
  } finally { m.restore(); }
});

test('the ElevenLabs draw rate matches the model Cindy\'s Tavus persona is set to', async () => {
  const { readFile } = await import('node:fs/promises');
  const script = await readFile(fileURLToPath(new URL('../../../scripts/tavus-cindy-pal.mjs', import.meta.url)), 'utf8');
  assert.equal(provider.TAVUS_ELEVENLABS_TTS_MODEL, 'eleven_flash_v2_5', 'the rate assumes Flash (half the standard per-character price)');
  assert.ok(script.includes(`tts_model_name: '${provider.TAVUS_ELEVENLABS_TTS_MODEL}'`), 'a dearer model in the PAL script needs a new draw rate');
  // At least 18 characters a second x 0.5 credit a character x today's credit price, and never below the 1,520 booked.
  assert.ok(provider.TAVUS_ELEVENLABS_DRAW_MICROUSD_PER_SECOND >= 18 * 0.5 * provider.ELEVENLABS_MICROUSD_PER_CREDIT);
  assert.equal(provider.TAVUS_ELEVENLABS_DRAW_MICROUSD_PER_SECOND, 1_520);
});

// Her ask 11 Dec 2026: Cindy opens Plan your year in her video face, inside the member's own
// minutes (no new spend), and every call says she is an AI coach and not a therapist; the
// mindset role (Recovery) adds the 988 line.
test('Plan your year opener and the not-a-therapist greeting ride on both vendors; a forged purpose is refused', async () => {
  const m = backend();
  try {
    const video = await start({ mode: 'video', personaId: 'cindy_mercer', clientRequestId: 'tap-year-video-01', purpose: 'plan_year' });
    assert.equal(video.status, 200);
    const sent = m.calls.tavusCreate[0].body;
    assert.match(sent.custom_greeting, /next 12 months/, 'the opener is the year session');
    assert.match(sent.custom_greeting, /last 12 months/, 'evergreen: it looks back 12 months, never a calendar year');
    assert.doesNotMatch(sent.custom_greeting, /new year|\b20\d\d\b/i);
    assert.match(sent.custom_greeting, /not a therapist/);
    assert.match(sent.conversational_context, /Plan your year/);
    assert.match(sent.conversational_context, /988/, 'the safety stop still rides in the call');
    assert.equal(sent.properties.max_call_duration, 900, 'the same caps as any call: no new spend');
    const voice = await start({ mode: 'voice', personaId: 'cindy_mercer', clientRequestId: 'tap-year-voice-01', purpose: 'plan_year' });
    assert.equal(voice.status, 200);
    const vars = (await voice.json()).join.dynamicVariables;
    assert.match(vars.opening_line, /next 12 months/);
    assert.match(vars.session_context, /Open the call with these words/);
    const forged = await start({ mode: 'video', clientRequestId: 'tap-year-forged1', purpose: 'free_minutes' });
    assert.equal(forged.status, 400);
    assert.equal(m.calls.tavusCreate.length, 1, 'a forged purpose opens no vendor session');
  } finally { m.restore(); }
});

test('the mindset role greeting carries the not-a-therapist line and 988', () => {
  const recovery = policy.liveCallGreeting('Cindy Mercer', { mode: 'recovery' });
  assert.match(recovery, /not a therapist or clinician/);
  assert.match(recovery, /988/);
  assert.doesNotMatch(policy.liveCallGreeting('Cindy Mercer', { mode: 'standard' }), /988/, 'the crisis line is not read out on an ordinary call');
  assert.match(policy.liveCallGreeting('Cindy Mercer', { mode: 'standard' }), /not a therapist/);
});

test('the existing live voice and video payloads exclude confirmed interview data', async () => {
  const field = 'Protected time for two shop trials';
  for (const mode of ['voice', 'video']) {
    const m = backend({ coachingInterview: { business: true, fields: { outcome: field } } });
    try {
      const response = await start({ mode, clientRequestId: `tap-private-${mode}` });
      assert.equal(response.status, 200);
      const body = await response.json();
      const payload = mode === 'video' ? m.calls.tavusCreate[0].body : {
        signedRequest: m.calls.elSigned[0], dynamicVariables: body.join.dynamicVariables,
      };
      assert.match(JSON.stringify(payload), /988/);
      assert.ok(!JSON.stringify(payload).includes(field));
    } finally { m.restore(); }
  }
});

test('the voice limit sent to the database is $4 plus each paying member\'s amount, decided from our records and never from the client; unreadable is $4', async () => {
  const raised = env({ COACH_PROVIDER_CAPS_MICROUSD: '{"tavus":6000000,"elevenlabs":20000000}' });
  const unset = env({ COACH_PROVIDER_CAPS_MICROUSD: '{"tavus":6000000}' });
  let n = 0;
  for (const [paying, limit] of [[false, 4_000_000], [{ coach: 1, autopilot: 0 }, 11_200_000], [{ coach: 0, autopilot: 1 }, 5_800_000], ['down', 4_000_000], ['yes', 4_000_000], [{ coach: '3', autopilot: 0 }, 4_000_000]]) {
    for (const e of [unset, raised]) {
      for (const mode of ['voice', 'video']) {
        const m = backend({ paying });
        try {
          n += 1;
          const body = { mode, personaId: 'cindy_mercer', clientRequestId: `tap-limit-${String(n).padStart(4, '0')}` };
          // A client that says it pays, or names its own limit, is refused before anything is asked for.
          for (const lie of [{ paying: true }, { plan: 'virtual_coach' }, { tier: 'full_coach' }, { capMicroUsd: 99_000_000 }]) {
            assert.equal((await start({ ...body, ...lie }, e)).status, 400);
          }
          assert.equal(m.calls.open.length, 0);
          const res = await start(body, e);
          assert.equal(res.status, 200, `${mode} with paying=${JSON.stringify(paying)}`);
          const open = m.calls.open[0];
          assert.equal(mode === 'voice' ? open.p_cap_microusd : open.p_draw_cap_microusd, limit, `${mode} with paying=${JSON.stringify(paying)}`);
          if (mode === 'video') assert.equal(open.p_cap_microusd, 6_000_000, 'the video vendor limit is untouched');
        } finally { m.restore(); }
      }
    }
  }
  const deployed = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8').match(/"COACH_PROVIDER_CAPS_MICROUSD": "(.*)"/)[1];
  assert.doesNotMatch(deployed, /elevenlabs/, 'a deployed number would pin the limit below what paying members add');
});

test('a voice call beside another open one is held and billed at the burst price; alone, or with bursting off, at the normal price', async () => {
  const other = [{ provider: 'elevenlabs' }];
  for (const [label, options, rate] of [
    ['alone', {}, 2000],
    ['beside another call, bursting unread', { otherOpen: other }, 4000],
    ['beside another call, bursting on', { otherOpen: other, agentBursting: true }, 4000],
    ['beside another call, bursting off', { otherOpen: other, agentBursting: false }, 2000],
    ['a video call is not a voice line', { otherOpen: [{ provider: 'tavus' }] }, 2000],
  ]) {
    const m = backend(options);
    try {
      assert.equal((await start({ mode: 'voice', clientRequestId: 'tap-burst-0001' })).status, 200, label);
      const sent = m.calls.open.at(-1);
      assert.equal(sent.p_microusd_per_second, 2000, `${label}: the price sent is the single one; the database doubles it`);
      assert.equal(sent.p_burst_multiplier, options.agentBursting === false ? 1 : 2, label);
      assert.equal(m.calls.reserve.at(-1) / Math.max(sent.p_max_seconds, sent.p_min_billed_seconds), rate, label);
    } finally { m.restore(); }
  }
  // ElevenLabs says which calls it billed as burst: the settle books double, by read and by webhook.
  for (const [isBurst, rate] of [[true, 4000], [false, 2000]]) {
    const m = backend({ isBurst });
    try {
      const { callId } = await (await start({ mode: 'voice', clientRequestId: 'tap-burst-0002' })).json();
      await end(callId, {});
      assert.equal(m.calls.settle.at(-1).p_cost_microusd, m.calls.settle.at(-1).p_billed_seconds * rate, `read, is_burst ${isBurst}`);
    } finally { m.restore(); }
    const hooked = backend({ elRead: 'missing' });
    try {
      const { callId } = await (await start({ mode: 'voice', clientRequestId: 'tap-burst-0003' })).json();
      const payload = JSON.stringify({ type: 'post_call_transcription', data: { conversation_id: hooked.rows.get(callId).providerSessionId, metadata: { call_duration_secs: 60, ...(isBurst ? { charging: { is_burst: true } } : {}) } } });
      assert.equal((await elHook(payload, elSign(payload))).status, 200);
      assert.equal(hooked.calls.settle.at(-1).p_cost_microusd, 60 * rate, `webhook, is_burst ${isBurst}`);
    } finally { hooked.restore(); }
  }
});

test('voice notes raise what a voice call is checked against by what they spent, never past $100', async () => {
  for (const [noteMicroUsd, coach, cap] of [[0, 1, 11_200_000], [18_600_000, 1, 29_800_000], [99_000_000, 1, 100_000_000], ['lots', 1, 11_200_000], [2_000_000, 0, 6_000_000]]) {
    const m = backend({ paying: { coach, autopilot: 0, noteMicroUsd } });
    try {
      await start({ mode: 'voice', clientRequestId: 'tap-notes-0001' });
      assert.equal(m.calls.open.at(-1).p_cap_microusd, cap, `${noteMicroUsd} of notes`);
    } finally { m.restore(); }
  }
});

// AI chat laws, 1 Jan 2027: an account that said it is under 18 gets no live call, and help shown
// or spoken during a call is recorded once per call, with no words.
function helpRecords({ down = false, flag } = {}) {
  const inner = globalThis.fetch; // backend() is installed; its restore() puts the real fetch back
  const written = [];
  globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const json = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (href.includes('/rpc/apm_service_record_audit')) {
      const body = JSON.parse(init.body);
      if (body.p_event_type === 'coaching.safety_stop') {
        if (down) return json({ message: 'down' }, 503);
        written.push(body);
        return new Response(null, { status: 204 });
      }
    }
    if (flag && href.includes('/rpc/apm_my_account_stop')) return flag === 'down' ? json({ message: 'down' }, 503) : json([{ parent_off: false, apple_stopped: false, google_stopped: false, chat_said_minor: true }]);
    return inner(url, init);
  };
  return written;
}

test('no live call for an account that said it is under 18, or when that cannot be read: no vendor session in either mode', async () => {
  for (const flag of ['flagged', 'down']) {
    const m = backend();
    helpRecords({ flag });
    const error = console.error; console.error = () => {};
    try {
      for (const mode of ['voice', 'video']) {
        const res = await start({ mode, clientRequestId: `tap-minor-${flag}-${mode}` });
        if (flag === 'flagged') {
          assert.equal(res.status, 403);
          const body = await res.json();
          assert.equal(body.error, 'account_stopped');
          assert.equal(body.message, `${policy.COACH_ADULTS_ONLY_REPLY}\nIf you are 18 or older and this is a mistake, write to support@aplayermode.com.`);
        } else assert.equal(res.status, 503);
      }
      assert.equal(m.calls.open.length, 0);
      assert.equal(m.calls.tavusCreate.length, 0);
      assert.equal(m.rows.size, 0);
    } finally { console.error = error; m.restore(); }
  }
});

test('Urgent help during a call is recorded once for that call; an ordinary hang-up records nothing', async () => {
  const m = backend();
  const written = helpRecords();
  try {
    const { callId } = await (await start({ mode: 'video', clientRequestId: 'tap-urgent-0001' })).json();
    await end(callId, {});
    assert.deepEqual(written, []);
    await end(callId, { safetyTriggered: true });
    assert.deepEqual(written.map((b) => [b.p_user_id, b.p_object_type, b.p_metadata]), [
      [USER, 'live_voice_call', { level: 'crisis', signals: ['live_call_safety_stop'], helpKey: `call:${callId}` }],
    ]);
  } finally { m.restore(); }
});

test('help the coach said aloud is recorded from the signed voice transcript, not the greeting; a failed write asks for a resend', async () => {
  const m = backend({ elRead: 'missing' });
  let written = helpRecords();
  try {
    const { callId } = await (await start({ mode: 'voice', clientRequestId: 'tap-spoken-0001' })).json();
    const sessionId = m.rows.get(callId).providerSessionId;
    const transcript = (answer) => JSON.stringify({ type: 'post_call_transcription', data: { conversation_id: sessionId, metadata: { call_duration_secs: 60 }, transcript: [
      { role: 'agent', message: 'Hi, I am your AI coach. If you are in danger, call 988.' },
      { role: 'user', message: 'I have been struggling a lot' },
      { role: 'agent', message: answer },
    ] } });
    const deliver = (payload) => elHook(payload, elSign(payload));
    assert.equal((await deliver(transcript('Let us plan tomorrow.'))).status, 200);
    assert.deepEqual(written, []);
    // The call is settled now; a transcript that shows help is still counted.
    assert.equal((await deliver(transcript('Please call or text 988 right now.'))).status, 200);
    assert.deepEqual(written.map((b) => b.p_metadata), [{ level: 'crisis', signals: ['live_call_spoken_help'], helpKey: `call:${callId}` }]);
    assert.doesNotMatch(JSON.stringify(written), /struggling|right now/);
    written = helpRecords({ down: true });
    const error = console.error; console.error = () => {};
    try {
      const again = await deliver(transcript('Please call or text 988 right now.'));
      assert.equal(again.status, 503);
      assert.deepEqual(await again.json(), { error: 'not_recorded' });
    } finally { console.error = error; }
  } finally { m.restore(); }
});

test('a coach who says the age words it was told to say is not counted as crisis help', async () => {
  const m = backend({ elRead: 'missing' });
  const written = helpRecords();
  try {
    const { callId } = await (await start({ mode: 'voice', clientRequestId: 'tap-spoken-0003' })).json();
    const ageLine = live.buildLiveCallContext({ promptOverlay: 'PERSONA', mode: 'standard', graph: {} }).split('\n').find((line) => line.startsWith('Age: '));
    const told = ageLine.match(/tell them "([^"]+)"/)[1];
    const payload = JSON.stringify({ type: 'post_call_transcription', data: { conversation_id: m.rows.get(callId).providerSessionId, metadata: { call_duration_secs: 30 }, transcript: [
      { role: 'user', message: 'I am fifteen' },
      { role: 'agent', message: `${told} Goodbye.` },
    ] } });
    assert.equal((await elHook(payload, elSign(payload))).status, 200);
    assert.deepEqual(written, []);
  } finally { m.restore(); }
});

test('help the coach said aloud in a video call is recorded from the signed Tavus transcript', async () => {
  const m = backend();
  const written = helpRecords();
  try {
    const { callId } = await (await start({ mode: 'video', clientRequestId: 'tap-spoken-0002' })).json();
    const raw = JSON.stringify({ event_type: 'application.transcription_ready', conversation_id: m.rows.get(callId).providerSessionId, properties: { transcript: [
      { role: 'user', content: 'I do not feel safe' },
      { role: 'assistant', content: 'Call 911 or text a crisis line now.' },
    ] } });
    const post = (signature) => entry.fetch(new Request('https://api.aplayermode.com/v1/webhooks/tavus', { method: 'POST', headers: { 'content-type': 'application/json', 'x-tavus-signature': signature }, body: raw }), env());
    assert.equal((await post(sign(raw, 'wrong_secret_0123456789abcdef0123456789'))).status, 401);
    assert.deepEqual(written, []);
    assert.equal((await post(sign(raw))).status, 200);
    assert.deepEqual(written.map((b) => [b.p_object_id, b.p_metadata.signals]), [[callId, ['live_call_spoken_help']]]);
  } finally { m.restore(); }
});

test('a refused video call offers no voice call when voice is not set up or ElevenLabs cannot be read', async () => {
  const cases = [
    ['no ElevenLabs key', {}, { ELEVENLABS_API_KEY: '' }],
    ['no webhook secret', {}, { ELEVENLABS_WEBHOOK_SECRET: '' }],
    ['no voice agent', {}, { ELEVENLABS_AGENT_MAP: '{}' }],
    ['ElevenLabs down', { agentDown: true }, {}],
    ['the agent limit missing from its answer', { agentSeconds: null }, {}],
  ];
  for (const [label, options, over] of cases) {
    // The one Tavus stream is taken, then Tavus itself fails to start.
    for (const [refusal, extra, status, said] of [['busy', { otherOpen: [{ provider: 'tavus' }] }, 429, 'Video calls are full right now, and no minutes were used.'], ['start failed', { tavusCreate: 500 }, 502, 'Could not start video right now. No minutes were used.']]) {
      const m = backend({ drawSpentMicroUsd: 500_000, ...options, ...extra });
      try {
        const res = await start({ mode: 'video', clientRequestId: 'tap-reach-001' }, env(over));
        assert.equal(res.status, status, `${label}, ${refusal}`);
        const body = await res.json();
        assert.equal(body.message, `${said} Text coaching keeps working.`, `${label}, ${refusal}`);
        assert.equal(body.fallback, undefined, `${label}, ${refusal}`);
      } finally { m.restore(); }
    }
  }
});

test('"video is not switched on" points at no voice call, which nothing has checked', async () => {
  const m = backend();
  try {
    const res = await start({ mode: 'video', clientRequestId: 'tap-off-001' }, env({ TAVUS_API_KEY: '' }));
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.error, 'live_video_not_configured');
    assert.equal(body.message, 'Video calls are not switched on yet. Text coaching keeps working.');
    assert.equal(body.fallback, undefined);
  } finally { m.restore(); }
});

// An age said out loud counts like one typed (her ruling: every way of saying it). The transcript
// after the call is the only place the words reach us; a model reads them, never a word list.
const spoken = (m, callId, words, e = env()) => {
  const payload = JSON.stringify({ type: 'post_call_transcription', data: { conversation_id: m.rows.get(callId).providerSessionId, metadata: { call_duration_secs: 30 }, transcript: words } });
  return elHook(payload, elSign(payload), e);
};
const quiet = async (run) => {
  const { error, warn } = console;
  const logged = [];
  console.error = console.warn = (...args) => logged.push(JSON.stringify(args));
  try { await run(); } finally { console.error = error; console.warn = warn; }
  return logged;
};

test('an age said on a voice call marks the account and ends the other call it has open, keeping no words', async () => {
  const m = backend({ spokenAge: 'writer_under_18' });
  try {
    const first = await (await start({ mode: 'voice', clientRequestId: 'tap-age-voice-1' })).json();
    await end(first.callId, {});
    const second = await (await start({ mode: 'video', clientRequestId: 'tap-age-video-1' })).json();
    const res = await spoken(m, first.callId, [
      { role: 'agent', message: 'How old are you?' },
      { role: 'user', message: 'fifteen' },
    ]);
    assert.equal(res.status, 200);
    assert.deepEqual(m.calls.saidMinor, [USER]);
    assert.equal(m.calls.ageReads.length, 1);
    assert.match(JSON.stringify(m.calls.ageReads[0]), /How old are you/, 'a bare number needs the question before it');
    assert.equal(m.rows.get(second.callId).status, 'settled', 'the open call is ended');
    assert.equal(m.calls.tavusEnd.length, 1);
    assert.doesNotMatch(JSON.stringify(m.calls.settle), /fifteen/);
  } finally { m.restore(); }
});

test('an age said on a video call marks the account from the Tavus transcript', async () => {
  const m = backend({ spokenAge: 'writer_under_18' });
  try {
    const { callId } = await (await start({ mode: 'video', clientRequestId: 'tap-age-video-2' })).json();
    const raw = JSON.stringify({ event_type: 'application.transcription_ready', conversation_id: m.rows.get(callId).providerSessionId, properties: { transcript: [
      { role: 'system', content: 'PERSONA PROMPT' },
      { role: 'user', content: 'I just turned sixteen' },
    ] } });
    const res = await entry.fetch(new Request('https://api.aplayermode.com/v1/webhooks/tavus', { method: 'POST', headers: { 'content-type': 'application/json', 'x-tavus-signature': sign(raw) }, body: raw }), env());
    assert.equal(res.status, 200);
    assert.deepEqual(m.calls.saidMinor, [USER]);
    assert.doesNotMatch(JSON.stringify(m.calls.ageReads[0]), /PERSONA PROMPT/);
  } finally { m.restore(); }
});

test("somebody else's age marks nothing; a turn with health or child details is never sent to the model", async () => {
  const m = backend({ spokenAge: 'other_person' });
  try {
    const { callId } = await (await start({ mode: 'voice', clientRequestId: 'tap-age-other-1' })).json();
    const logged = await quiet(async () => {
      const res = await spoken(m, callId, [
        { role: 'user', message: 'My coworker is fifteen years into this' },
        { role: 'user', message: 'My diagnosis came back and my medication changed' },
      ]);
      assert.equal(res.status, 200);
    });
    assert.deepEqual(m.calls.saidMinor, []);
    assert.equal(m.calls.ageReads.length, 1);
    assert.match(JSON.stringify(m.calls.ageReads[0]), /coworker/);
    assert.doesNotMatch(JSON.stringify(m.calls.ageReads[0]), /diagnosis|medication/);
    assert.doesNotMatch(logged.join(), /diagnosis|medication|coworker/);
  } finally { m.restore(); }
});

test('a transcript that cannot be read, or a mark that cannot be saved, asks for a resend; the call is still settled', async () => {
  for (const [options, tries, kinds] of [
    [{ spokenAge: 'down' }, 0, ['call_unread']],
    [{ spokenAge: 'writer_under_18', saidMinorWrite: 'down' }, 3, ['mark_unsaved', 'call_unread']],
    [{ spokenAge: 'writer_under_18', countRead: 'down' }, 0, ['call_unread']],
  ]) {
    const m = backend(options);
    try {
      const { callId } = await (await start({ mode: 'voice', clientRequestId: 'tap-age-down-1' })).json();
      await quiet(async () => {
        const res = await spoken(m, callId, [{ role: 'user', message: 'I am fifteen' }]);
        assert.equal(res.status, 503);
        assert.deepEqual(await res.json(), { error: 'not_recorded' });
      });
      assert.deepEqual(m.calls.saidMinor, []);
      assert.equal(m.rows.get(callId).status, 'settled');
      assert.equal(m.calls.markTries.length, tries);
      assert.deepEqual(m.calls.followUps.filter((f) => !f.p_done).map((f) => f.p_kind), kinds);
      assert.equal(m.calls.alerts.length, kinds.length, 'the owner is told, not only the log');
    } finally { m.restore(); }
  }
});

test('with the call reader on, a member who has not accepted the new notice is never read', async () => {
  const m = backend({ notice: 'old', spokenAge: 'writer_under_18' });
  const off = env({ COACH_CALL_AGE_READER: 'false' });
  try {
    // The call was started under the old notice, before the reader came on; its transcript lands after.
    const open = await (await start({ mode: 'voice', clientRequestId: 'tap-unread-1' }, off)).json();
    assert.equal((await spoken(m, open.callId, [{ role: 'user', message: 'I am fifteen' }])).status, 200);
    assert.deepEqual([m.calls.ageReads.length, m.calls.saidMinor, m.calls.followUps], [0, [], []]);
    // A notice record that cannot be read is not a yes: nothing is read and it is kept for a person.
    m.setNotice(true);
    const next = await (await start({ mode: 'voice', clientRequestId: 'tap-unread-2' })).json();
    m.setNotice('down');
    await quiet(async () => { await spoken(m, next.callId, [{ role: 'user', message: 'I am fifteen' }]); });
    assert.deepEqual([m.calls.ageReads.length, m.calls.saidMinor], [0, []]);
    assert.deepEqual(m.calls.followUps.map((row) => row.p_kind), ['call_unread']);
  } finally { m.restore(); }
});

test('both under-18 readers are on together in the shipped Worker config', () => {
  const config = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  for (const name of ['COACH_CALL_AGE_READER', 'COACH_CHAT_AGE_READER']) {
    const set = [...config.matchAll(new RegExp(`^\\s*"${name}": "([^"]*)",`, 'gm'))].map((m) => m[1]);
    assert.deepEqual(set, ['true'], name);
  }
});

test('with the call reader off (unset, or any value but "true"), no call words reach a model and no age mark comes from a call', async () => {
  for (const value of [undefined, 'TRUE', '1', 'false']) {
    const off = env({ COACH_CALL_AGE_READER: value });
    const m = backend({ spokenAge: 'writer_under_18' });
    try {
      const open = await (await start({ mode: 'voice', clientRequestId: 'tap-off-open-1' }, off)).json();
      assert.equal((await spoken(m, open.callId, [{ role: 'user', message: 'I am fifteen' }], off)).status, 200);
      const hung = await (await start({ mode: 'voice', clientRequestId: 'tap-off-hung-1' }, off)).json();
      await end(hung.callId, {}, off);
      assert.equal((await spoken(m, hung.callId, [{ role: 'user', message: 'I am fifteen' }], off)).status, 200);
      const video = await (await start({ mode: 'video', clientRequestId: 'tap-off-video-1' }, off)).json();
      const raw = JSON.stringify({ event_type: 'application.transcription_ready', conversation_id: m.rows.get(video.callId).providerSessionId, properties: { transcript: [{ role: 'user', content: 'I am fifteen' }] } });
      const res = await entry.fetch(new Request('https://api.aplayermode.com/v1/webhooks/tavus', { method: 'POST', headers: { 'content-type': 'application/json', 'x-tavus-signature': sign(raw) }, body: raw }), off);
      assert.equal(res.status, 200);
      assert.deepEqual([m.calls.ageReads.length, m.calls.saidMinor, m.calls.followUps, m.calls.alerts], [0, [], [], []], `switch ${String(value)}`);
    } finally { m.restore(); }
  }
});

test('ordinary words that only add up to a sensitive whole are read in pieces, not dropped', async () => {
  const m = backend({ spokenAge: 'not_said' });
  try {
    const { callId } = await (await start({ mode: 'voice', clientRequestId: 'tap-age-pair-1' })).json();
    const res = await spoken(m, callId, [
      { role: 'user', message: 'I have to pick up my son' },
      { role: 'agent', message: 'I am a coach, not a therapist.' },
      { role: 'user', message: 'Anyway my week was busy' },
    ]);
    assert.equal(res.status, 200);
    const sent = JSON.stringify(m.calls.ageReads);
    assert.match(sent, /pick up my son/);
    assert.match(sent, /not a therapist|busy/);
    assert.match(sent, /busy/);
    assert.deepEqual(m.calls.followUps.filter((f) => !f.p_done), [], 'nothing was left unread');
    assert.equal(m.calls.followUps.filter((f) => f.p_done).length, 1, 'a full read clears an earlier follow-up');
  } finally { m.restore(); }
});

test('a health sentence is left out and the age beside it is still read', async () => {
  const m = backend({ spokenAge: 'writer_under_18' });
  try {
    const { callId } = await (await start({ mode: 'voice', clientRequestId: 'tap-age-health-1' })).json();
    await quiet(async () => {
      assert.equal((await spoken(m, callId, [{ role: 'user', message: 'I am sixteen. I was diagnosed with ADHD.' }])).status, 200);
    });
    assert.deepEqual(m.calls.saidMinor, [USER]);
    assert.match(JSON.stringify(m.calls.ageReads), /sixteen/);
    assert.doesNotMatch(JSON.stringify(m.calls.ageReads), /diagnosed|ADHD/);
  } finally { m.restore(); }
});

test('age and health in one sentence is never counted as an adult: kept for a person to look, with no words and no name in the email', async () => {
  const m = backend({ spokenAge: 'writer_under_18' });
  try {
    const { callId } = await (await start({ mode: 'voice', clientRequestId: 'tap-age-one-1' })).json();
    const logged = await quiet(async () => {
      assert.equal((await spoken(m, callId, [{ role: 'user', message: "I'm 16 and I was diagnosed with ADHD" }])).status, 200);
    });
    assert.equal(m.calls.ageReads.length, 0);
    assert.deepEqual(m.calls.followUps, [{ p_user_id: USER, p_kind: 'call_unread', p_call_id: callId, p_done: false }]);
    assert.equal(m.calls.alerts.length, 1);
    assert.match(m.calls.alerts[0].key, /^age-call_unread-\d{4}-\d{2}-\d{2}$/);
    assert.doesNotMatch(JSON.stringify(m.calls.alerts), /ADHD|diagnosed|16/);
    assert.equal(JSON.stringify(m.calls.alerts).includes(USER), false);
    assert.doesNotMatch(logged.join(), /ADHD|diagnosed/);
  } finally { m.restore(); }
});

test("the caller's own daily ceiling does not silence the age read, and the read is not counted in it", async () => {
  const m = backend({ spokenAge: 'writer_under_18', mineToday: 1_000_000 });
  try {
    const { callId } = await (await start({ mode: 'voice', clientRequestId: 'tap-age-cap-1' })).json();
    assert.equal((await spoken(m, callId, [{ role: 'user', message: 'I am fifteen' }])).status, 200);
    assert.deepEqual(m.calls.saidMinor, [USER]);
    const mine = m.calls.counts.filter((href) => href.includes('user_id='));
    assert.equal(mine.length > 0 && mine.every((href) => href.includes('task_type=neq.coaching_spoken_age')), true);
  } finally { m.restore(); }
});

test('the ceiling for everyone is not adult either: followed up, and asked again only when that cannot be saved', async () => {
  for (const [followUpWrite, status] of [['ok', 200], ['down', 503]]) {
    const m = backend({ spokenAge: 'writer_under_18', allToday: 1_000_000, followUpWrite });
    try {
      const { callId } = await (await start({ mode: 'voice', clientRequestId: 'tap-age-all-1' })).json();
      const logged = await quiet(async () => {
        assert.equal((await spoken(m, callId, [{ role: 'user', message: 'I am fifteen' }])).status, status);
      });
      assert.deepEqual([m.calls.ageReads.length, m.calls.saidMinor], [0, []]);
      assert.equal(m.calls.followUps.length, followUpWrite === 'ok' ? 1 : 0);
      assert.equal(m.calls.alerts.length, 1, 'the owner is told even when the row cannot be saved');
      assert.equal(logged.join().includes('AGE_FOLLOW_UP_NOT_SAVED'), followUpWrite === 'down');
    } finally { m.restore(); }
  }
});
