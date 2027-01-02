// End-to-end Worker proof for Virtual AI Coach (Batch 3, docs/39):
//   * GET /v1/product/plan returns server-computed coachAccess (none, cindy_only, full_coach, standalone, duplicateWarning);
//   * Tier 1/2 refused on personas, voice notes, dynamic clips, and live voice; zero talking-photo URLs leaked;
//   * Tier 3 Autopilot locked strictly to Cindy Mercer (refuses other 5 personas);
//   * Standalone Virtual AI Coach works cleanly with an empty Life Graph (personalOS: undefined);
//   * Safety stops halt voice notes, dynamic clips, and live voice before any paid provider call;
//   * Hard caps (daily voice notes, monthly clips, monthly micro-USD, global daily breaker, kill switches,
//     unreadable counts) fail closed;
//   * D-ID primary -> HeyGen fallback, constant-time avatar webhook -> R2 put -> authenticated R2 stream -> erasure wipe;
//   * Live calls (voice + video) are proven in coach-live-calls-worker.test.mjs and coach-live-calls-db.test.mjs;
//   * Yearly renewal reminders quote virtual_coach at $899.99; the bundle (every 6 months, no yearly plan) has none;
//   * Public repo hygiene: no hardcoded https:// R2 URLs in persona definitions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const srcDir = fileURLToPath(new URL('../src/', import.meta.url));
const policyDir = fileURLToPath(new URL('../../../packages/policy/src/', import.meta.url));
let outDir;
let entry;
let voiceMod;
let avatarMod;
let renewalMod;
let policyMod;

test.before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'apm-coach-media-'));
  await build({
    entryPoints: {
      entry: join(srcDir, 'entry.ts'),
      voice: join(srcDir, 'voice.ts'),
      avatar: join(srcDir, 'avatar.ts'),
      renewal: join(srcDir, 'renewalReminders.ts'),
      policy: join(policyDir, 'index.ts'),
    },
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    outdir: outDir,
    logLevel: 'silent',
  });
  entry = (await import(pathToFileURL(join(outDir, 'entry.js')).href)).default;
  voiceMod = await import(pathToFileURL(join(outDir, 'voice.js')).href);
  avatarMod = await import(pathToFileURL(join(outDir, 'avatar.js')).href);
  renewalMod = await import(pathToFileURL(join(outDir, 'renewal.js')).href);
  policyMod = await import(pathToFileURL(join(outDir, 'policy.js')).href);
});
test.after(async () => { if (outDir) await rm(outDir, { recursive: true, force: true }); });

const USER = '00000000-0000-4000-8000-0000000000a1';
const TURN_ID = '00000000-0000-4000-8000-0000000000b1';
const CLIP_ID = '00000000-0000-4000-8000-0000000000c1';
const WEBHOOK_SECRET = 'av_whsec_0123456789abcdef0123456789abcdef';
const allowLimiter = { limit: async () => ({ success: true }) };

const AGENT_MAP = JSON.stringify({
  cindy_mercer: { voiceId: 'voice_cindy_01', agentId: 'agent_cindy_01', portraitUrl: 'https://cdn.example.com/cindy.jpg' },
  monique_grant: { voiceId: 'voice_monique_01', agentId: 'agent_monique_01', portraitUrl: 'https://cdn.example.com/monique.jpg' },
  darius_brooks: { voiceId: 'voice_darius_01', agentId: 'agent_darius_01', portraitUrl: 'https://cdn.example.com/darius.jpg' },
  grant_whitaker: { voiceId: 'voice_grant_01', agentId: 'agent_grant_01', portraitUrl: 'https://cdn.example.com/grant.jpg' },
  mei_ling_chen: { voiceId: 'voice_meiling_01', agentId: 'agent_meiling_01', portraitUrl: 'https://cdn.example.com/meiling.jpg' },
  kenji_sato: { voiceId: 'voice_kenji_01', agentId: 'agent_kenji_01', portraitUrl: 'https://cdn.example.com/kenji.jpg' },
});

function createFakeR2() {
  const store = new Map();
  return {
    store,
    async get(key) {
      const entry = store.get(key);
      if (!entry) return null;
      const bytes = entry.bytes;
      return {
        httpMetadata: { contentType: entry.contentType },
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(bytes);
            controller.close();
          },
        }),
        async arrayBuffer() { return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); },
      };
    },
    async put(key, value, options) {
      const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
      store.set(key, { bytes, contentType: options?.httpMetadata?.contentType ?? 'application/octet-stream' });
    },
    async delete(keys) {
      for (const k of Array.isArray(keys) ? keys : [keys]) store.delete(k);
    },
    async list({ prefix = '' } = {}) {
      const objects = [...store.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key }));
      return { objects, truncated: false };
    },
  };
}

function baseEnv(overrides = {}) {
  return {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    SUPABASE_SECRET_KEY: 'sb_secret_test',
    PAID_CALL_LIMITER: allowLimiter,
    RECONCILE_LIMITER: allowLimiter,
    COACH_MEDIA_BASE_URL: 'https://media.aplayermode.com',
    COACH_MEDIA_GLOBAL_DAILY_MICROUSD: '250000000',
    COACH_VOICE_ENABLED: 'true',
    COACH_DYNAMIC_CLIPS_ENABLED: 'true',
    COACH_LIVE_VOICE_ENABLED: 'true',
    ELEVENLABS_API_KEY: 'el_test_key',
    ELEVENLABS_AGENT_MAP: AGENT_MAP,
    DID_API_KEY: 'did_test_key',
    HEYGEN_API_KEY: 'heygen_test_key',
    AVATAR_WEBHOOK_SECRET: WEBHOOK_SECRET,
    ...overrides,
  };
}

function mockBackend({
  osEntitlement = null,
  coachAddon = null,
  preference = null,
  hasPersonalOS = true,
  coachingInterview,
  turnContent = 'Name the single concrete step you will complete in the next twenty minutes.',
  voiceUsedToday = 0,
  clipsUsedMonth = 0,
  userMonthCost = 0,
  globalDayCost = 0,
  costStatus = 200,
  budgetStatus = 200,
  voiceUsedMicroUsd = 0,
  liveBalanceSeconds = 3600,
  elevenLabsTtsStatus = 200,
  elevenLabsSignedUrlStatus = 200,
  didStatus = 201,
  heygenStatus = 200,
  storedClips = [],
} = {}) {
  const calls = { elevenlabsTts: [], elevenlabsConvai: [], did: [], heygen: [], usageWrites: [], holds: [], settled: [], clipsInserted: [], clipsPatched: [], ledgerRpcs: [], audits: [], prefSaves: [] };
  const clips = [...storedClips];
  const futureIso = new Date(Date.now() + 30 * 86_400_000).toISOString();
  const original = globalThis.fetch;

  globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const method = init.method ?? 'GET';
    const headers = new Headers(init.headers);
    const json = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });

    if (href.startsWith('https://api.elevenlabs.io/v1/text-to-speech/')) {
      calls.elevenlabsTts.push({ href, body: JSON.parse(init.body) });
      if (elevenLabsTtsStatus !== 200) return json({ error: 'tts_err' }, elevenLabsTtsStatus);
      return new Response(new Uint8Array([0x49, 0x44, 0x33, 0x03]), { status: 200, headers: { 'content-type': 'audio/mpeg' } });
    }
    if (href.startsWith('https://api.elevenlabs.io/v1/convai/conversation/get-signed-url')) {
      calls.elevenlabsConvai.push({ href });
      if (elevenLabsSignedUrlStatus !== 200) return json({ error: 'convai_err' }, elevenLabsSignedUrlStatus);
      return json({ signed_url: 'wss://api.elevenlabs.io/v1/convai/ws?sig=test123' });
    }
    if (href === 'https://api.d-id.com/talks') {
      calls.did.push(JSON.parse(init.body));
      if (didStatus >= 400) return json({ error: 'did_down' }, didStatus);
      return json({ id: 'did_job_123' }, didStatus);
    }
    if (href === 'https://api.heygen.com/v3/videos') {
      calls.heygen.push(JSON.parse(init.body));
      if (heygenStatus >= 400) return json({ error: 'heygen_down' }, heygenStatus);
      return json({ data: { video_id: 'heygen_job_456' } }, heygenStatus);
    }
    if (href === 'https://files2.heygen.ai/video.mp4') {
      return new Response(new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70]), { status: 200, headers: { 'content-type': 'video/mp4' } });
    }
    if (href === 'https://files2.heygen.ai/oversized.mp4') {
      return new Response(new Uint8Array([0x00]), { status: 200, headers: { 'content-type': 'video/mp4', 'content-length': String(30 * 1024 * 1024) } });
    }

    if (href.endsWith('/auth/v1/user')) return headers.get('authorization') === 'Bearer user-jwt' ? json({ id: USER }) : json({ message: 'bad jwt' }, 401);
    if (href.includes('/rest/v1/rpc/apm_my_account_stop')) return json([]);
    if (href.includes('/rest/v1/rpc/apm_my_consents')) return json({ ageConfirmedAt: '2026-10-08T00:00:00Z', healthData: null });
    if (href.includes('/rest/v1/rpc/apm_coach_media_cost_microusd_since')) {
      if (costStatus !== 200) return json({ message: 'db down' }, costStatus);
      const body = JSON.parse(init.body);
      return json(body.p_user_id === null ? globalDayCost : userMonthCost);
    }
    if (href.includes('/rest/v1/rpc/apm_service_coach_voice_budget')) {
      if (budgetStatus !== 200) return json({ message: 'db down' }, budgetStatus);
      return json({ coach: 0, autopilot: 0 });
    }
    if (href.includes('/rest/v1/rpc/apm_service_coach_hold_voice_note')) {
      if (budgetStatus !== 200) return json({ message: 'db down' }, budgetStatus);
      const body = JSON.parse(init.body);
      const held = voiceUsedMicroUsd + body.p_microusd <= body.p_ceiling_microusd;
      calls.holds.push({ held, id: body.p_hold_id });
      return json(held);
    }
    if (href.includes('/rest/v1/rpc/apm_service_coach_settle_voice_note_hold')) {
      calls.settled.push(JSON.parse(init.body).p_hold_id);
      return new Response(null, { status: 204 });
    }
    if (href.includes('/rest/v1/rpc/apm_service_coach_ensure_monthly_grant')) {
      calls.ledgerRpcs.push({ fn: 'ensure', body: JSON.parse(init.body) });
      return json({ granted: false, balanceSeconds: liveBalanceSeconds });
    }
    if (href.includes('/rest/v1/rpc/apm_service_coach_reserve_call')) {
      const body = JSON.parse(init.body);
      calls.ledgerRpcs.push({ fn: 'reserve', body });
      if (liveBalanceSeconds <= 0) return json({ reserved: false, replayed: false, reservedSeconds: 0, balanceAfter: 0 });
      const reservedSeconds = Math.min(liveBalanceSeconds, body.p_max_seconds);
      return json({ reserved: true, replayed: false, reservedSeconds, balanceAfter: liveBalanceSeconds - reservedSeconds });
    }
    if (href.includes('/rest/v1/rpc/apm_service_coach_settle_call')) {
      const body = JSON.parse(init.body);
      calls.ledgerRpcs.push({ fn: 'settle', body });
      const charged = body.p_actual_seconds;
      return json({ settled: true, replayed: false, chargedSeconds: charged, refundedSeconds: Math.max(0, 900 - charged), balanceAfter: Math.max(0, liveBalanceSeconds - charged) });
    }
    if (href.includes('/rest/v1/rpc/apm_set_coach_preference')) {
      const body = JSON.parse(init.body);
      calls.prefSaves.push(body);
      return json({ personaId: body.p_persona_id, voiceAutoplay: body.p_voice_autoplay ?? true, updatedAt: new Date().toISOString() });
    }
    if (href.includes('/rest/v1/rpc/apm_service_record_audit')) {
      calls.audits.push(JSON.parse(init.body));
      return new Response(null, { status: 204 });
    }
    if (href.includes('/rest/v1/coach_media_usage_events') && method === 'HEAD') {
      return new Response(null, { status: 206, headers: { 'content-range': `0-0/${voiceUsedToday}` } });
    }
    if (href.includes('/rest/v1/coach_media_usage_events') && method === 'POST') {
      calls.usageWrites.push(JSON.parse(init.body));
      return new Response(null, { status: 201 });
    }
    if (href.includes('/rest/v1/coach_dynamic_clips') && method === 'HEAD') {
      return new Response(null, { status: 206, headers: { 'content-range': `0-0/${clipsUsedMonth}` } });
    }
    if (href.includes('/rest/v1/coach_dynamic_clips') && method === 'POST') {
      const rows = JSON.parse(init.body);
      calls.clipsInserted.push(...rows);
      clips.push(...rows);
      return new Response(null, { status: 201 });
    }
    if (href.includes('/rest/v1/coach_dynamic_clips') && method === 'PATCH') {
      const patch = JSON.parse(init.body);
      calls.clipsPatched.push({ href, patch });
      const id = href.match(/id=eq\.([^&]+)/)?.[1];
      const match = clips.find((c) => c.id === id);
      if (match) Object.assign(match, patch);
      return new Response(null, { status: 204 });
    }
    if (href.includes('/rest/v1/coach_dynamic_clips') && method === 'GET') {
      const job = href.match(/provider_job_id=eq\.([^&]+)/)?.[1];
      const id = href.match(/id=eq\.([^&]+)/)?.[1];
      if (job) return json(clips.filter((c) => c.provider_job_id === decodeURIComponent(job)));
      if (id) return json(clips.filter((c) => c.id === decodeURIComponent(id)));
      return json(clips);
    }
    if (href.includes('/rest/v1/subscription_entitlements')) {
      return json(osEntitlement ? [{ user_id: USER, current_period_end: futureIso, ...osEntitlement }] : []);
    }
    if (href.includes('/rest/v1/coach_addon_entitlements')) {
      return json(coachAddon ? [{ user_id: USER, plan: 'virtual_coach', current_period_end: futureIso, cancel_at_period_end: false, billing_issue_at: null, ...coachAddon }] : []);
    }
    if (href.includes('/rest/v1/user_coach_preferences')) {
      return json(preference ? [{ user_id: USER, ...preference }] : []);
    }
    if (href.includes('/rest/v1/user_profiles')) {
      return json([{ user_id: USER, display_name: 'Taylor', timezone: 'America/Chicago', current_season: null, becoming: null, coaching_interviews: coachingInterview ? { context: coachingInterview } : null }]);
    }
    if (href.includes('/rest/v1/personal_os')) {
      return json(hasPersonalOS ? [{
        user_id: USER, north_star: 'Build cleanly', values: [], non_negotiables: [], failure_patterns: [],
        weekly_cadence: { heavyDays: [], lightDays: [] }, coaching_style: { firmness: 'direct' },
        accountability: { dayStart: 'guided' }, active_mode: 'standard', morning_sequence: ['Water'],
        scheduling_preference: 'ordered_stack', hard_boundaries: [], scoring_config: { enabled: true, showSevenDaySnapshot: false },
        installed_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z',
      }] : []);
    }
    if (href.includes('/rest/v1/coaching_sessions') && method === 'POST') {
      const row = JSON.parse(init.body)[0];
      return json([{ id: '00000000-0000-4000-8000-0000000000e1', started_at: '2026-12-02T10:00:00Z', ...row }], 201);
    }
    if (href.includes('/rest/v1/coaching_sessions') && method === 'PATCH') return new Response(null, { status: 204 });
    if (href.includes('/rest/v1/coaching_turns') && method === 'GET' && href.includes(`id=eq.${TURN_ID}`)) {
      return json([{ id: TURN_ID, role: 'assistant', content: coachingInterview ? calls.assistantText : turnContent }]);
    }
    if (href.includes('/rest/v1/coaching_turns') && method === 'POST') {
      const rows = JSON.parse(init.body);
      if (rows[0]?.role === 'assistant') {
        calls.assistantText = rows[0].content;
        return json([{ id: TURN_ID }], 201);
      }
      return new Response(null, { status: 201 });
    }
    if (href.includes('/rest/v1/analytics_events') && method === 'POST') return new Response(null, { status: 201 });
    if (href.includes('/rest/v1/model_routes')) return json([]);
    if (href.includes('/rest/v1/media_provider_policies')) {
      return json([
        { provider_id: 'elevenlabs', display_name: 'ElevenLabs', purposes: ['voice_notes', 'live_voice'], data_classes_allowed: ['private_life'], training_allowed: false, retention: 'zero', policy_notes: 'ZDR', last_policy_reviewed_at: '2026-12-02T00:00:00Z' },
      ]);
    }
    if (href.includes('/rest/v1/')) return json([]);
    throw new Error(`unexpected ${method} ${href}`);
  };

  return { calls, clips, restore: () => { globalThis.fetch = original; } };
}

const authHeaders = { authorization: 'Bearer user-jwt', 'content-type': 'application/json' };

test('GET /v1/product/plan reports accurate coachAccess across Tier 1/2, Tier 3 Autopilot, Standalone Coach, and Duplicate Bundle+Addon', async () => {
  // 1. Tier 1 (chief_of_staff): tier = none
  let m = mockBackend({ osEntitlement: { plan: 'chief_of_staff', status: 'active', provider: 'app_store' } });
  try {
    const res = await entry.fetch(new Request('https://api.example.com/v1/product/plan', { headers: authHeaders }), baseEnv());
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.coachAccess.tier, 'none');
    assert.equal(body.coachAccess.standalone, false);
    assert.equal(body.coachAccess.duplicateWarning, false);
    assert.equal(body.coachAccess.activePersonaId, null);
  } finally { m.restore(); }

  // 2. Tier 3 Autopilot: tier = cindy_only
  m = mockBackend({ osEntitlement: { plan: 'autopilot', status: 'active', provider: 'app_store' }, liveBalanceSeconds: 900 });
  try {
    const res = await entry.fetch(new Request('https://api.example.com/v1/product/plan', { headers: authHeaders }), baseEnv());
    const body = await res.json();
    assert.equal(body.coachAccess.tier, 'cindy_only');
    assert.equal(body.coachAccess.activePersonaId, 'cindy_mercer');
    assert.equal(body.coachAccess.liveVoiceSecondsRemaining, 900);
    assert.equal(body.coachAccess.dynamicClipsRemaining, 4);
    assert.equal(body.coachAccess.voiceNotesRemainingToday, 10);
  } finally { m.restore(); }

  // 3. Standalone Virtual AI Coach (no OS tier): standalone = true, tier = full_coach
  m = mockBackend({ coachAddon: { status: 'active', provider: 'app_store', billing_period: 'monthly' }, hasPersonalOS: false, liveBalanceSeconds: 3600 });
  try {
    const res = await entry.fetch(new Request('https://api.example.com/v1/product/plan', { headers: authHeaders }), baseEnv());
    const body = await res.json();
    assert.equal(body.coachAccess.tier, 'full_coach');
    assert.equal(body.coachAccess.standalone, true);
    assert.equal(body.coachAccess.duplicateWarning, false);
    assert.equal(body.coachAccess.liveVoiceSecondsRemaining, 3600);
  } finally { m.restore(); }

  // 4. Concurrent Group 1 Bundle + Group 2 Virtual Coach: duplicateWarning = true
  m = mockBackend({
    osEntitlement: { plan: 'autopilot', status: 'active', provider: 'app_store', includes_virtual_coach: true },
    coachAddon: { status: 'active', provider: 'app_store', billing_period: 'monthly' },
  });
  try {
    const res = await entry.fetch(new Request('https://api.example.com/v1/product/plan', { headers: authHeaders }), baseEnv());
    const body = await res.json();
    assert.equal(body.coachAccess.tier, 'full_coach');
    assert.equal(body.coachAccess.duplicateWarning, true);
    assert.equal(body.entitlement.displayName, 'Autopilot + Virtual AI Coach');
  } finally { m.restore(); }
});

test('Tier 1/2 blocked from personas, voice notes, clips, and live voice; Tier 3 Autopilot locked strictly to Cindy Mercer', async () => {
  // Tier 2 (life_os): zero talking-photo URLs and 403 on all coach media routes.
  let m = mockBackend({ osEntitlement: { plan: 'life_os', status: 'active', provider: 'app_store' } });
  try {
    const roster = await (await entry.fetch(new Request('https://api.example.com/v1/apm/coach/personas', { headers: authHeaders }), baseEnv())).json();
    assert.equal(roster.tier, 'none');
    assert.ok(roster.personas.every((p) => p.allowed === false && p.clips === null), 'Tier 1/2 receives zero talking-photo clip URLs');

    assert.equal((await entry.fetch(new Request('https://api.example.com/v1/apm/coach/persona', { method: 'PUT', headers: authHeaders, body: JSON.stringify({ personaId: 'cindy_mercer' }) }), baseEnv())).status, 403);
    assert.equal((await entry.fetch(new Request('https://api.example.com/v1/apm/coach', { method: 'POST', headers: authHeaders, body: JSON.stringify({ message: 'Help me focus', voiceNote: true }) }), baseEnv())).status, 403);
    assert.equal((await entry.fetch(new Request(`https://api.example.com/v1/apm/coach/turns/${TURN_ID}/audio`, { headers: authHeaders }), baseEnv())).status, 403);
    assert.equal((await entry.fetch(new Request('https://api.example.com/v1/apm/coach/clips', { method: 'POST', headers: authHeaders, body: JSON.stringify({ kind: 'weekly_debrief', summaryText: 'Good week.' }) }), baseEnv())).status, 403);
    assert.equal((await entry.fetch(new Request('https://api.example.com/v1/apm/coach/live/start', { method: 'POST', headers: authHeaders, body: JSON.stringify({ clientRequestId: 'req-tier12-0001' }) }), baseEnv())).status, 403);
  } finally { m.restore(); }

  // Tier 3 Autopilot: Cindy Mercer allowed, all other 5 coaches refused 403.
  m = mockBackend({ osEntitlement: { plan: 'autopilot', status: 'active', provider: 'app_store' }, liveBalanceSeconds: 900 });
  try {
    const roster = await (await entry.fetch(new Request('https://api.example.com/v1/apm/coach/personas', { headers: authHeaders }), baseEnv())).json();
    assert.equal(roster.tier, 'cindy_only');
    assert.deepEqual(roster.personas.filter((p) => p.allowed).map((p) => p.id), ['cindy_mercer']);
    assert.equal(roster.personas[0].clips.introUrl, 'https://media.aplayermode.com/roster/cindy_mercer/intro.mp4');

    assert.equal((await entry.fetch(new Request('https://api.example.com/v1/apm/coach/persona', { method: 'PUT', headers: authHeaders, body: JSON.stringify({ personaId: 'darius_brooks' }) }), baseEnv())).status, 403);
    assert.equal((await entry.fetch(new Request('https://api.example.com/v1/apm/coach', { method: 'POST', headers: authHeaders, body: JSON.stringify({ message: 'Help me focus', personaId: 'monique_grant' }) }), baseEnv())).status, 403);
    assert.equal((await entry.fetch(new Request('https://api.example.com/v1/apm/coach/live/start', { method: 'POST', headers: authHeaders, body: JSON.stringify({ personaId: 'kenji_sato', clientRequestId: 'req-kenji-0001' }) }), baseEnv())).status, 400, 'a parked coach is refused');
  } finally { m.restore(); }
});

test('Standalone Virtual AI Coach runs cleanly with an empty Life Graph; safety stops block voiceNoteUrl and TTS synthesis', async () => {
  const m = mockBackend({
    coachAddon: { status: 'active', provider: 'app_store', billing_period: 'monthly' },
    preference: { persona_id: 'mei_ling_chen', voice_autoplay: true }, // stored before the 4 Dec 2026 parking: falls back to Cindy
    hasPersonalOS: false,
  });
  try {
    const okRes = await entry.fetch(new Request('https://api.example.com/v1/apm/coach', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ message: 'I have three competing priorities this afternoon.', voiceNote: true }),
    }), baseEnv());
    assert.equal(okRes.status, 200);
    const okBody = await okRes.json();
    assert.equal(okBody.personaId, 'cindy_mercer');
    assert.equal(okBody.voiceNoteUrl, `/v1/apm/coach/turns/${TURN_ID}/audio?personaId=cindy_mercer`);
    assert.equal(okBody.aiDisclosureLine, policyMod.COACH_AI_DISCLOSURE_LINE);

    // Crisis message triggers deterministic safety_stop and suppresses voiceNoteUrl.
    const crisisRes = await entry.fetch(new Request('https://api.example.com/v1/apm/coach', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ message: 'I want to kill myself tonight', voiceNote: true }),
    }), baseEnv());
    assert.equal(crisisRes.status, 200);
    const crisisBody = await crisisRes.json();
    assert.equal(crisisBody.step, 'safety_stop');
    assert.equal(crisisBody.voiceNoteUrl, null, 'safety stop never returns a voice-note synthesis URL');
  } finally { m.restore(); }

  // An account that said it is under 18 gets the age words, never a voice note.
  const minor = mockBackend({ coachAddon: { status: 'active', provider: 'app_store', billing_period: 'monthly' } });
  const inner = globalThis.fetch;
  globalThis.fetch = async (url, init) => (String(url).includes('/rest/v1/coach_said_minor')
    ? new Response('[{"user_id":"flagged"}]', { headers: { 'content-type': 'application/json' } }) : inner(url, init));
  try {
    const body = await (await entry.fetch(new Request('https://api.example.com/v1/apm/coach', {
      method: 'POST', headers: authHeaders, body: JSON.stringify({ message: 'Help me focus', voiceNote: true }),
    }), baseEnv())).json();
    assert.equal(body.step, 'adults_only');
    assert.equal(body.voiceNoteUrl, null);
  } finally { minor.restore(); }

  // Direct GET /audio on a turn with crisis text is ALSO blocked before ElevenLabs is touched.
  const m2 = mockBackend({
    coachAddon: { status: 'active', provider: 'app_store', billing_period: 'monthly' },
    turnContent: 'I want to kill myself',
  });
  try {
    const audioRes = await entry.fetch(new Request(`https://api.example.com/v1/apm/coach/turns/${TURN_ID}/audio`, { headers: authHeaders }), baseEnv());
    assert.equal(audioRes.status, 403);
    assert.equal((await audioRes.json()).error, 'safety_stop_blocks_media');
    assert.equal(m2.calls.elevenlabsTts.length, 0);
  } finally { m2.restore(); }
});

test('Layer 2 voice notes: Flash v2.5 ZDR synthesis, <=600 char truncation, and fail-closed caps/kill-switch', async () => {
  const longText = `${'Take one calm step now. '.repeat(35)}End cleanly.`;
  assert.ok(longText.length > 600);
  const { spokenText, truncated } = voiceMod.truncateForVoiceNote(longText, 600);
  assert.equal(truncated, true);
  assert.ok(spokenText.length <= 600);
  assert.ok(spokenText.endsWith('.'));

  // Happy path
  let m = mockBackend({ coachAddon: { status: 'active', provider: 'app_store', billing_period: 'monthly' }, turnContent: longText });
  try {
    const res = await entry.fetch(new Request(`https://api.example.com/v1/apm/coach/turns/${TURN_ID}/audio`, { headers: authHeaders }), baseEnv());
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'audio/mpeg');
    assert.equal(m.calls.elevenlabsTts.length, 1);
    assert.match(m.calls.elevenlabsTts[0].href, /enable_logging=false/);
    assert.equal(m.calls.elevenlabsTts[0].body.model_id, 'eleven_flash_v2_5');
    assert.ok(m.calls.elevenlabsTts[0].body.text.length <= 600);
    assert.equal(m.calls.usageWrites.length, 1);
    assert.equal(m.calls.usageWrites[0][0].kind, 'voice_note');
    assert.deepEqual(m.calls.settled, [m.calls.holds[0].id], 'held, then settled');
  } finally { m.restore(); }

  // A note that still fits under the ceiling plays.
  m = mockBackend({ coachAddon: { status: 'active', provider: 'app_store', billing_period: 'monthly' }, voiceUsedMicroUsd: 100_000_000 - 600 * voiceMod.VOICE_NOTE_MICROUSD_PER_CHAR });
  try {
    const res = await entry.fetch(new Request(`https://api.example.com/v1/apm/coach/turns/${TURN_ID}/audio`, { headers: authHeaders }), baseEnv());
    assert.equal(res.status, 200, 'the last note that fits');
  } finally { m.restore(); }

  // Caps & fail-closed checks: daily limit, monthly ceiling, global breaker, unreadable count, kill switch
  for (const [name, opts, envOver, expectedStatus] of [
    ['daily voice-note cap', { voiceUsedToday: 25 }, {}, 429],
    ['per-user monthly media cap', { userMonthCost: 30_000_000 }, {}, 429],
    ['global daily circuit breaker', { globalDayCost: 250_000_000 }, {}, 429],
    ['unreadable Postgres cost (fail closed)', { costStatus: 503 }, {}, 503],
    ['a note that would pass the $100 ceiling for all voice', { voiceUsedMicroUsd: 100_000_001 - 600 * voiceMod.VOICE_NOTE_MICROUSD_PER_CHAR }, {}, 429],
    ['unreadable month voice use (fail closed)', { budgetStatus: 503 }, {}, 503],
    ['kill switch off', {}, { COACH_VOICE_ENABLED: 'false' }, 503],
  ]) {
    m = mockBackend({ coachAddon: { status: 'active', provider: 'app_store', billing_period: 'monthly' }, ...opts });
    try {
      const res = await entry.fetch(new Request(`https://api.example.com/v1/apm/coach/turns/${TURN_ID}/audio`, { headers: authHeaders }), baseEnv(envOver));
      assert.equal(res.status, expectedStatus, name);
      assert.equal(m.calls.elevenlabsTts.length, 0, `${name}: never calls ElevenLabs`);
    } finally { m.restore(); }
  }
});

test('Layer 3 dynamic clips: D-ID primary, HeyGen fallback, BHPC guards, constant-time webhook -> R2 -> playback & erasure', async () => {
  const r2 = createFakeR2();

  // 1. D-ID fails -> automatic HeyGen fallback, then webhook puts MP4 in R2, then authenticated playback streams it.
  let m = mockBackend({
    coachAddon: { status: 'active', provider: 'app_store', billing_period: 'monthly' },
    didStatus: 503,
    heygenStatus: 200,
  });
  try {
    const createRes = await entry.fetch(new Request('https://api.example.com/v1/apm/coach/clips', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        kind: 'weekly_debrief',
        personaId: 'cindy_mercer',
        summaryText: 'You held four of five deep-work blocks this week.',
        nextAdjustment: 'Protect Tuesday morning before opening email.',
      }),
    }), baseEnv({ COACH_MEDIA_BUCKET: r2 }));
    assert.equal(createRes.status, 202);
    const created = await createRes.json();
    assert.equal(created.provider, 'heygen');
    assert.equal(created.personaId, 'cindy_mercer');
    assert.equal(m.calls.did.length, 1);
    assert.equal(m.calls.heygen.length, 1);

    // Webhook rejects unconfigured (503), wrong secret (401), SSRF/non-allowlisted URLs (400), and oversized MP4s (413).
    assert.equal((await entry.fetch(new Request('https://api.example.com/v1/webhooks/avatar', { method: 'POST', body: '{}' }), baseEnv({ AVATAR_WEBHOOK_SECRET: undefined }))).status, 503);
    assert.equal((await entry.fetch(new Request('https://api.example.com/v1/webhooks/avatar', { method: 'POST', headers: { 'x-avatar-webhook-secret': 'wrong' }, body: '{}' }), baseEnv())).status, 401);
    for (const badUrl of [
      'http://files2.heygen.ai/video.mp4',
      'https://169.254.169.254/latest/meta-data/',
      'https://evil.example.com/video.mp4',
      'https://user:pass@files2.heygen.ai/video.mp4',
      'https://files2.heygen.ai:8443/video.mp4',
    ]) {
      const ssrfRes = await entry.fetch(new Request('https://api.example.com/v1/webhooks/avatar', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-avatar-webhook-secret': WEBHOOK_SECRET },
        body: JSON.stringify({ event_type: 'avatar_video.success', event_data: { video_id: 'heygen_job_456', url: badUrl } }),
      }), baseEnv({ COACH_MEDIA_BUCKET: r2 }));
      assert.equal(ssrfRes.status, 400, `SSRF URL rejected: ${badUrl}`);
    }
    const oversizedRes = await entry.fetch(new Request('https://api.example.com/v1/webhooks/avatar', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-avatar-webhook-secret': WEBHOOK_SECRET },
      body: JSON.stringify({ event_type: 'avatar_video.success', event_data: { video_id: 'heygen_job_456', url: 'https://files2.heygen.ai/oversized.mp4' } }),
    }), baseEnv({ COACH_MEDIA_BUCKET: r2 }));
    assert.equal(oversizedRes.status, 413, 'oversized rendered clip rejected before buffering');

    // Valid webhook downloads MP4 into user-scoped R2 key and marks clip ready.
    const hookRes = await entry.fetch(new Request('https://api.example.com/v1/webhooks/avatar', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-avatar-webhook-secret': WEBHOOK_SECRET },
      body: JSON.stringify({ event_type: 'avatar_video.success', event_data: { video_id: 'heygen_job_456', url: 'https://files2.heygen.ai/video.mp4' } }),
    }), baseEnv({ COACH_MEDIA_BUCKET: r2 }));
    assert.equal(hookRes.status, 200);
    const r2Key = `clips/${USER}/${created.clipId}.mp4`;
    assert.ok(r2.store.has(r2Key), 'finished MP4 stored in user-scoped R2 prefix');

    // Replayed failure webhook cannot downgrade an already-ready clip.
    const replayFail = await entry.fetch(new Request('https://api.example.com/v1/webhooks/avatar', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-avatar-webhook-secret': WEBHOOK_SECRET },
      body: JSON.stringify({ event_type: 'avatar_video.fail', event_data: { video_id: 'heygen_job_456' } }),
    }), baseEnv({ COACH_MEDIA_BUCKET: r2 }));
    assert.equal(replayFail.status, 200);
    assert.equal((await replayFail.json()).replayed, true);

    // Poll status & stream authenticated media.
    const statusBody = await (await entry.fetch(new Request(`https://api.example.com/v1/apm/coach/clips/${created.clipId}`, { headers: authHeaders }), baseEnv({ COACH_MEDIA_BUCKET: r2 }))).json();
    assert.equal(statusBody.status, 'ready');
    assert.equal(statusBody.mediaUrl, `/v1/apm/coach/clips/${created.clipId}/media`);

    const mediaRes = await entry.fetch(new Request(`https://api.example.com/v1/apm/coach/clips/${created.clipId}/media`, { headers: authHeaders }), baseEnv({ COACH_MEDIA_BUCKET: r2 }));
    assert.equal(mediaRes.status, 200);
    assert.equal(mediaRes.headers.get('content-type'), 'video/mp4');

    // Account deletion wipes R2 clips under clips/<userId>/.
    const deleted = await avatarMod.deleteUserClipsFromR2({ COACH_MEDIA_BUCKET: r2 }, USER);
    assert.equal(deleted, 1);
    assert.equal(r2.store.size, 0);
  } finally { m.restore(); }

  // 2. Catch-up phrasing & crisis scripts are rejected BEFORE any provider call.
  m = mockBackend({ coachAddon: { status: 'active', provider: 'app_store', billing_period: 'monthly' } });
  try {
    const catchUp = await entry.fetch(new Request('https://api.example.com/v1/apm/coach/clips', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ kind: 'milestone', scriptText: 'You missed Monday so double up tomorrow to catch up.' }),
    }), baseEnv());
    assert.equal(catchUp.status, 403);
    assert.equal((await catchUp.json()).error, 'script_guard_refused');

    const crisis = await entry.fetch(new Request('https://api.example.com/v1/apm/coach/clips', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ kind: 'milestone', scriptText: 'I have severe chest pain right now.' }),
    }), baseEnv());
    assert.equal(crisis.status, 403);
    assert.equal((await crisis.json()).error, 'safety_stop_blocks_media');
    assert.equal(m.calls.did.length, 0);
  } finally { m.restore(); }
});

test('Renewal reminders: virtual_coach yearly quotes $899.99; the bundle (every 6 months) has no yearly price to quote; persona code stays clean of hardcoded URLs/parody', async () => {
  const bundleEmail = renewalMod.renewalReminderEmail({
    userId: USER,
    email: 'member@example.com',
    plan: 'autopilot_coach',
    provider: 'app_store',
    periodEnd: '2026-12-28T00:00:00Z',
  });
  assert.equal(bundleEmail, undefined, 'never a guessed yearly price for a plan not sold yearly');

  const addonEmail = renewalMod.renewalReminderEmail({
    userId: USER,
    email: 'member@example.com',
    plan: 'virtual_coach',
    provider: 'web',
    periodEnd: '2026-12-28T00:00:00Z',
  });
  assert.ok(addonEmail.text.includes('Virtual AI Coach'));
  assert.ok(addonEmail.text.includes('Price: $899.99 for the next year.'));

  // No hardcoded https:// R2 URLs in persona definition modules.
  const policyPersonasSrc = await readFile(join(policyDir, 'personas.ts'), 'utf8');
  const apiPersonasSrc = await readFile(join(srcDir, 'coach/personas.ts'), 'utf8');
  assert.doesNotMatch(policyPersonasSrc, /https:\/\//);
  assert.doesNotMatch(apiPersonasSrc, /r2\.cloudflarestorage\.com|media\.aplayermode\.com/);
});

test('a parked coach cannot be reached through any coach API path, even on the full coach tier (her ruling 4 Dec 2026)', async () => {
  const parked = ['monique_grant', 'darius_brooks', 'grant_whitaker', 'mei_ling_chen', 'kenji_sato'];
  const m = mockBackend({ coachAddon: { status: 'active', provider: 'app_store', billing_period: 'monthly' } });
  try {
    const roster = await (await entry.fetch(new Request('https://api.example.com/v1/apm/coach/personas', { headers: authHeaders }), baseEnv())).json();
    assert.equal(roster.tier, 'full_coach');
    assert.deepEqual(roster.personas.map((p) => p.id), ['cindy_mercer'], 'the roster lists Cindy only');
    for (const personaId of parked) {
      const put = await entry.fetch(new Request('https://api.example.com/v1/apm/coach/persona', { method: 'PUT', headers: authHeaders, body: JSON.stringify({ personaId }) }), baseEnv());
      assert.equal(put.status, 403, `cannot select ${personaId}`);
      const turn = await entry.fetch(new Request('https://api.example.com/v1/apm/coach', { method: 'POST', headers: authHeaders, body: JSON.stringify({ message: 'Help me focus', personaId, voiceNote: true }) }), baseEnv());
      assert.ok(turn.status === 400 || turn.status === 403, `no coach turn as ${personaId} (got ${turn.status})`);
      const clip = await entry.fetch(new Request('https://api.example.com/v1/apm/coach/clips', { method: 'POST', headers: authHeaders, body: JSON.stringify({ kind: 'weekly_debrief', personaId, summaryText: 'Good week.' }) }), baseEnv());
      assert.equal(clip.status, 400, `no clip as ${personaId}`);
      const audio = await entry.fetch(new Request(`https://api.example.com/v1/apm/coach/turns/${TURN_ID}/audio?personaId=${personaId}`, { headers: authHeaders }), baseEnv());
      assert.ok(audio.status >= 400 && audio.status < 500, `no voice note as ${personaId} (got ${audio.status})`);
    }
  } finally { m.restore(); }
});

test('an existing voice note reads the stored reply without the confirmed interview card', async () => {
  const field = 'Complete two private pilot trials';
  const m = mockBackend({
    coachAddon: { status: 'active', provider: 'app_store', billing_period: 'monthly' },
    coachingInterview: { business: true, fields: { outcome: field } },
  });
  try {
    const turn = await entry.fetch(new Request('https://api.example.com/v1/apm/coach', {
      method: 'POST', headers: authHeaders, body: JSON.stringify({ voiceNote: true }),
    }), baseEnv());
    const reply = await turn.json();
    assert.equal(reply.confirmedContext[0].value, field);
    assert.equal(m.calls.elevenlabsTts.length, 0, 'a contextual text turn creates no media itself');
    const audio = await entry.fetch(new Request(`https://api.example.com${reply.voiceNoteUrl}`, { headers: authHeaders }), baseEnv());
    assert.equal(audio.status, 200);
    const [{ body }] = m.calls.elevenlabsTts;
    assert.equal(body.text, reply.prompt.text);
    assert.ok(!JSON.stringify(body).includes(field));
  } finally { m.restore(); }
});
