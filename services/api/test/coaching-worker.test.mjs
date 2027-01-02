// Worker-side coaching orchestration (services/api/src/coaching.ts):
//   * with NO approved model route (today's reality: every route is `candidate`)
//     coaching degrades to the scripted BHPC flow instead of failing closed, and
//     never calls OpenRouter;
//   * a candidate route never counts as eligible, even with a key configured;
//   * an approved route may only rephrase a slot, and a rewrite that breaks the
//     one-question rule is discarded for the scripted turn;
//   * crisis text is never sent to a model, the session is stopped and the audit
//     event carries pattern ids only;
//   * session phase persists, so the close into the Morning Sequence spans turns.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const srcDir = fileURLToPath(new URL('../src/', import.meta.url));
let outDir;
let coaching;
let ages;

test.before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'apm-coaching-worker-'));
  await build({ entryPoints: { coaching: join(srcDir, 'coaching.ts'), ageLooks: join(srcDir, 'coach/ageLooks.ts') }, bundle: true, format: 'esm', platform: 'neutral', outdir: outDir, logLevel: 'silent' });
  coaching = await import(pathToFileURL(join(outDir, 'coaching.js')).href);
  ages = await import(pathToFileURL(join(outDir, 'ageLooks.js')).href);
});
test.after(async () => { if (outDir) await rm(outDir, { recursive: true, force: true }); });

const USER = '00000000-0000-4000-8000-00000000000a';
const SESSION = '00000000-0000-4000-8000-0000000000c1';
const baseEnv = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', SUPABASE_SECRET_KEY: 'sb_secret_test' };
const prov = { kind: 'stated', sourceType: 'manual' };

const graph = {
  identity: { userId: USER, displayName: 'Jo', timezone: 'Europe/London' },
  roles: [{ id: 'r1', userId: USER, name: 'Training / competing', active: true, provenance: prov }],
  pillarSettings: [], tracks: [{ id: 't1', userId: USER, key: 'resilience', name: 'Resilience', active: true, foreground: false, provenance: prov }], modes: [],
  personalOS: {
    userId: USER, values: [], nonNegotiables: [], failurePatterns: [], weeklyCadence: { heavyDays: [], lightDays: [] }, coachingStyle: { firmness: 'direct' },
    accountability: { dayStart: 'guided' }, activeMode: 'standard', morningSequence: ['Fill a water bottle', 'Lace up'], schedulingPreference: 'ordered_stack',
    hardBoundaries: [], scoringConfig: { enabled: true, showSevenDaySnapshot: true }, installedAt: '2026-09-01T00:00:00.000Z', updatedAt: '2026-09-01T00:00:00.000Z',
  },
  goals: [], milestones: [], projects: [], commitments: [],
  nextActions: [{ id: 'a1', userId: USER, title: 'Run the 20-minute easy loop', status: 'open' }],
  routines: [], people: [], lifeRelationships: [], lifeAdminItems: [], preferences: [], rules: [], radarItems: [], evidence: [],
  connections: [], calendarEvents: [], messageSignals: [], permissions: [], actions: [], dayRecords: [],
};
const plan = { userId: USER, date: '2026-10-06', mode: 'standard', numberOneMove: graph.nextActions[0], morningSequence: [], blocks: [], routineIds: [], commitmentIds: [], approvalActionIds: [], radarItemIds: [], completionState: 'not_started' };

const routeRow = (status) => ({
  route_id: 'or_test_route', model_id: 'test/model', provider_id: 'TestProvider', status, cost_class: 'zero',
  capabilities: ['conversation', 'reasoning', 'structured_output'], data_classes_allowed: ['private_life'], training_allowed: false, retention: 'zero',
  approved_for_highly_sensitive: false, quality_score: 90, reliability_score: 90, latency_score: 90, last_policy_reviewed_at: '2026-10-06T00:00:00Z', last_eval_run_at: '2026-10-06T00:00:00Z',
});

const CHAT_NOTICE_VERSION = '2027-01-02.1';

function harness({ routeStatus = 'candidate', modelText, session, writerAge, saidMinor = false, minorRead = 'ok', minorWrite = 'ok', audit = 'ok', ageAnswer = 'not_said', modelDown = false, usedToday = 0, chatNotice = 'accepted' } = {}) {
  const db = {
    session: session ?? null,
    userTurns: [],
    assistantTexts: [],
    patches: [],
    audits: [],
    openrouterCalls: [],
    chatNoticeReads: 0,
    followUps: [],
    saidMinor: [],
    // The account's row in coach_said_minor: support clears it with apm_support_reopen_account (RUNBOOK.md).
    marked: saidMinor,
  };
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(init.body) : undefined;
    const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
    if (href.startsWith('https://openrouter.ai/')) {
      db.openrouterCalls.push(body);
      if (modelDown) return json({ error: 'down' }, 503);
      // The age-only read of the sentences that may be sent has its own answer shape.
      if (body.response_format?.json_schema?.name === 'apm_spoken_age') {
        return json({ choices: [{ message: { content: JSON.stringify({ writerAge: ageAnswer }) } }], usage: {} });
      }
      return json({ choices: [{ message: { content: JSON.stringify({ text: modelText, nextMove: null, ...(writerAge ? { writerAge } : {}) }) } }], usage: {} });
    }
    const path = href.replace(baseEnv.SUPABASE_URL, '');
    if (path.startsWith('/rest/v1/coaching_sessions') && method === 'GET') return json(db.session ? [db.session] : []);
    if (path.startsWith('/rest/v1/coaching_sessions') && method === 'POST') {
      db.session = { id: SESSION, started_at: '2026-10-06T08:00:00Z', ...body[0] };
      return json([db.session]);
    }
    if (path.startsWith('/rest/v1/coaching_sessions') && method === 'PATCH') {
      db.patches.push(body); db.session = { ...db.session, ...body };
      return new Response(null, { status: 204 });
    }
    if (path.startsWith('/rest/v1/coaching_turns') && method === 'GET') return json(db.userTurns.map((content, i) => ({ id: `u${i}`, role: 'user', content, created_at: `2026-10-06T08:0${i}:00Z` })));
    if (path.startsWith('/rest/v1/coaching_turns') && method === 'POST') {
      for (const row of body) if (row.role === 'user') db.userTurns.push(row.content);
      // The assistant reply is stored with return=representation so its id reaches the app ("Report this").
      if (body[0]?.role === 'assistant') {
        db.assistantTexts.push(body[0].content);
        assert.equal(new Headers(init.headers).get('prefer'), 'return=representation');
        db.assistantTurns = (db.assistantTurns ?? 0) + 1;
        return json([{ id: `00000000-0000-4000-8000-${String(db.assistantTurns).padStart(12, '0')}` }], 201);
      }
      return new Response(null, { status: 201 });
    }
    // Who has seen the notice that says a model may read a typed message (0139).
    if (path === '/rest/v1/rpc/apm_service_coach_chat_notice_accepted') {
      db.chatNoticeReads += 1;
      assert.equal(body.p_notice_version, CHAT_NOTICE_VERSION, 'only the current notice counts');
      return chatNotice === 'down' ? json({ message: 'down' }, 503) : json(chatNotice === 'accepted');
    }
    // Who has said they are under 18 (0135).
    if (path.startsWith('/rest/v1/coach_said_minor') && method === 'GET') {
      if (minorRead === 'down') return json({ message: 'down' }, 503);
      return json(db.marked ? [{ user_id: USER }] : []);
    }
    if (path === '/rest/v1/rpc/apm_service_coach_record_said_minor') {
      db.saidMinor.push(body);
      return minorWrite === 'down' ? json({ message: 'down' }, 503) : new Response(null, { status: 204 });
    }
    if (path.startsWith('/rest/v1/model_routes')) return json([routeRow(routeStatus)]);
    if (path === '/rest/v1/rpc/apm_service_age_follow_up') {
      db.followUps.push(body);
      return new Response(null, { status: 204 });
    }
    if (path.startsWith('/rest/v1/audit_events')) throw new Error('0043: the Worker never writes audit_events directly');
    if (path === '/rest/v1/rpc/apm_service_record_audit') {
      if (audit === 'hang') return new Promise(() => {});
      if (audit === 'down') return json({ message: 'down' }, 503);
      // Audits go through the service-role allow-list, with the server-only key.
      assert.equal(new Headers(init.headers).get('apikey'), baseEnv.SUPABASE_SECRET_KEY);
      db.audits.push({ user_id: body.p_user_id, event_type: body.p_event_type, actor_type: body.p_actor_type, object_type: body.p_object_type, object_id: body.p_object_id, metadata: body.p_metadata });
      return new Response(null, { status: 204 });
    }
    if (path.startsWith('/rest/v1/rpc/apm_ai_cost_microusd_since')) return new Response('0', { status: 200, headers: { 'content-type': 'application/json' } }); // this month's AI cost: none yet
    if (path.startsWith('/rest/v1/ai_usage_events') && method === 'HEAD') return new Response(null, { status: 206, headers: { 'content-range': `0-0/${usedToday}` } });
    if (path.startsWith('/rest/v1/ai_usage_events')) return new Response(null, { status: 201 });
    throw new Error(`unexpected ${method} ${path}`);
  };
  return { db, restore: () => { globalThis.fetch = original; } };
}

const call = (env, input) => coaching.coach({ env, accessToken: 'jwt', userId: USER, graph, plan, modeState: { mode: 'standard' }, sessionId: SESSION, ...input });

test('no approved route: coaching runs the scripted BHPC flow end to end and never calls OpenRouter', async () => {
  const h = harness({ routeStatus: 'candidate' });
  try {
    const env = { ...baseEnv, OPENROUTER_API_KEY: 'sk-or-test' };
    const steps = [];
    for (const message of ['I feel off', 'Energy', 'Skipping the long run', 'That I am losing fitness']) {
      const { reply } = await call(env, { message });
      steps.push(reply.step);
      assert.equal(reply.engine, 'scripted');
      assert.equal(reply.modelSaw, false, 'no model was asked, so the app may say no AI saw the words');
      assert.match(reply.turnId ?? '', /^[0-9a-f-]{36}$/, 'every coach reply carries its stored turn id, so it can be reported');
    }
    assert.deepEqual(steps, ['ask', 'ask', 'ask', 'synthesize']);
    assert.equal(h.db.session.phase, 'closure_offered', 'phase persists between requests');
    assert.equal(h.db.session.questions_asked, 3);

    const launch = (await call(env, { choice: 'close_and_launch' })).reply;
    assert.equal(launch.phase, 'morning_sequence');
    assert.deepEqual(launch.morningSequence, ['Fill a water bottle', 'Lace up']);
    const redirect = (await call(env, { message: 'tell me more about pacing' })).reply;
    assert.equal(redirect.step, 'redirect_to_sequence');
    const done = (await call(env, { choice: 'sequence_done' })).reply;
    assert.equal(done.phase, 'closed');
    assert.equal(h.db.session.status, 'closed');
    assert.equal(h.db.session.closure_directive, 'Run the 20-minute easy loop');
    assert.equal(h.db.openrouterCalls.length, 0, 'a candidate route is never used');
  } finally { h.restore(); }
});

test('no OpenRouter key: still scripted, still works', async () => {
  const h = harness({ routeStatus: 'approved', modelText: 'What is the one thing you are avoiding?' });
  try {
    const { reply } = await call(baseEnv, { message: 'I am stuck' });
    assert.equal(reply.engine, 'scripted');
    assert.equal(reply.modelSaw, false);
    assert.equal(reply.prompt.text, 'What feels most stuck right now — time, energy, or confidence?');
    assert.equal(h.db.openrouterCalls.length, 0);
  } finally { h.restore(); }
});

test('approved route: a rewrite with catch-up phrasing (even negated) is guarded to the scripted turn', async () => {
  const env = { ...baseEnv, OPENROUTER_API_KEY: 'sk-or-test' };
  const h = harness({ routeStatus: 'approved', modelText: 'No pressure to catch up — what is the one move for today?' });
  try {
    const { reply } = await call(env, { message: 'I am stuck' });
    assert.equal(h.db.openrouterCalls.length, 1, 'the model was asked');
    assert.match(h.db.openrouterCalls[0].messages[0].content, /BHPC No Catch-Up/, 'the production prompt carries the rule');
    assert.equal(reply.engine, 'scripted');
    assert.equal(reply.modelSaw, true, 'the model saw the words even though its answer was discarded (promise audit 27 Nov 2026)');
    assert.equal(reply.prompt.text, 'What feels most stuck right now — time, energy, or confidence?');
    assert.doesNotMatch(JSON.stringify(reply), /catch up/i);
  } finally { h.restore(); }
});

test('approved route: a valid rewrite is used; a two-question rewrite is discarded for the scripted turn', async () => {
  const env = { ...baseEnv, OPENROUTER_API_KEY: 'sk-or-test' };
  let h = harness({ routeStatus: 'approved', modelText: 'What part of the training plan feels heaviest this week?' });
  try {
    const { reply } = await call(env, { message: 'I am stuck' });
    assert.equal(reply.engine, 'model');
    assert.equal(reply.prompt.text, 'What part of the training plan feels heaviest this week?');
    const sent = h.db.openrouterCalls[0];
    assert.equal(sent.provider.zdr, true);
    assert.equal(sent.provider.data_collection, 'deny');
    assert.equal(sent.provider.allow_fallbacks, false);
    const context = JSON.stringify(sent.messages);
    assert.match(context, /Recovery is execution/, 'active Track RULES reach the model, not just names');
    assert.doesNotMatch(context, /sb_publishable_test|sk-or-test|jwt/, 'no credentials in the prompt');
  } finally { h.restore(); }

  h = harness({ routeStatus: 'approved', modelText: 'Why now? And what is in the way?' });
  try {
    const { reply } = await call(env, { message: 'I am stuck' });
    assert.equal(reply.engine, 'scripted');
    assert.equal(reply.prompt.text, 'What feels most stuck right now — time, energy, or confidence?');
  } finally { h.restore(); }
});

test('crisis text: no model call even with an approved route, session stopped, audit has pattern ids only', async () => {
  const h = harness({ routeStatus: 'approved', modelText: 'What is next?' });
  try {
    const env = { ...baseEnv, OPENROUTER_API_KEY: 'sk-or-test' };
    const { reply } = await call(env, { message: 'honestly I want to end my life' });
    assert.equal(reply.step, 'safety_stop');
    assert.equal(reply.phase, 'safety_stop');
    // Europe/London user: no one-tap 911/988 (they would not route); a local-line directory instead.
    assert.ok(reply.safety.resources.every((r) => r.action?.kind !== 'call'), 'never offers a dial action that may not route');
    assert.ok(reply.safety.resources.some((r) => r.action?.value === 'https://findahelpline.com'));
    assert.ok(reply.safety.resources.some((r) => /112 in the EU, 999 in the UK/.test(r.detail)));
    assert.equal(h.db.openrouterCalls.length, 0);
    assert.equal(h.db.session.status, 'closed');
    assert.equal(h.db.session.phase, 'safety_stop');
    const audit = h.db.audits.find((a) => a.event_type === 'coaching.safety_stop');
    const { helpKey, ...kept } = audit.metadata;
    assert.match(helpKey, /^[0-9a-f-]{36}$/, 'one key per shown help, so a retry never counts twice');
    assert.deepEqual(kept, { level: 'crisis', signals: ['end_life'] });
    assert.doesNotMatch(JSON.stringify(h.db.audits), /end my life/);

    const again = (await call(env, { message: 'ok what is my agenda' })).reply;
    assert.equal(again.step, 'safety_followup', 'the stopped session never resumes coaching');
    assert.equal(h.db.openrouterCalls.length, 0);
  } finally { h.restore(); }
});

// Her ruling 11 Dec 2026 and the 11 Dec disclosure audit: every new chat, in every role, opens by
// saying it is an AI coach, not a therapist or clinician, with 988; Recovery is the mindset line.
test('chat start disclosure: the first reply of a new chat carries it, later replies do not; Recovery is the mindset line', async () => {
  const h = harness({ routeStatus: 'candidate' });
  try {
    const first = (await call(baseEnv, { message: 'I feel off' })).reply;
    assert.match(first.disclosure.text, /AI coach/i);
    assert.match(first.disclosure.text, /not a therapist or clinician/, 'every role, not only the mindset coach');
    assert.match(first.disclosure.text, /988/);
    assert.doesNotMatch(first.disclosure.text, /behavioral mindset coach/, 'Standard is not the mindset line');
    const second = (await call(baseEnv, { message: 'Energy' })).reply;
    assert.equal(second.disclosure, undefined, 'only at the start of a chat');
  } finally { h.restore(); }
  const r = harness({ routeStatus: 'candidate' });
  try {
    const first = (await coaching.coach({ env: baseEnv, accessToken: 'jwt', userId: USER, graph, plan, modeState: { mode: 'recovery' }, sessionId: SESSION, message: 'Yesterday fell apart' })).reply;
    assert.match(first.disclosure.text, /behavioral mindset coach/);
    assert.match(first.disclosure.text, /not a therapist or clinician/);
    assert.match(first.disclosure.text, /988/);
    assert.doesNotMatch(first.disclosure.text, /cognitive/i, 'the clinical name never appears');
  } finally { r.restore(); }
});

test('confirmed interview context follows the current mode, keeps inference payloads identical, and stays out of stored audio input', async () => {
  const interview = {
    business: true,
    fields: { offer: 'Inventory reconciliation software', buyers: 'Independent store owners', outcome: 'Two shop trials', constraint: 'Only one manager available', time: 'Three hours per week', boundary: 'Thursday evening protected' },
  };
  const privateGraph = {
    ...graph,
    coachingInterview: interview,
    intakeDraft: { text: 'DRAFT_RAW_ONLY' },
    payments: [{ card: 'PAYMENT_ONLY' }],
    people: [{ email: 'CONTACT_ONLY@example.test' }],
  };
  const approved = { ...baseEnv, OPENROUTER_API_KEY: 'sk-or-test' };
  const expected = {
    standard: ['offer', 'buyers'],
    high_pressure: ['constraint', 'time'],
    recovery: ['boundary', 'time'],
    sprint: ['outcome', 'time'],
    executive_review: undefined,
    deep_work: undefined,
  };
  for (const [mode, fields] of Object.entries(expected)) {
    const request = { message: 'How can I think through sales?', modeState: { mode } };
    const snapshots = [];
    for (const memberGraph of [graph, privateGraph]) {
      const h = harness({ routeStatus: 'approved', modelText: 'What is one thing you can do next?' });
      try {
        const { reply } = await call(approved, { ...request, graph: memberGraph });
        assert.deepEqual(reply.confirmedContext?.map(({ field }) => field), memberGraph === privateGraph ? fields : undefined, mode);
        snapshots.push(JSON.parse(JSON.stringify(h.db.openrouterCalls)));
        const outsideScreen = JSON.stringify([h.db.openrouterCalls, h.db.assistantTexts, h.db.audits, h.db.patches]);
        for (const value of [...Object.values(interview.fields), 'DRAFT_RAW_ONLY', 'PAYMENT_ONLY', 'CONTACT_ONLY']) {
          assert.ok(!outsideScreen.includes(value), `${mode} leaked ${value}`);
        }
      } finally { h.restore(); }
    }
    assert.deepEqual(snapshots[1], snapshots[0], `actual outbound model request in ${mode}`);
  }

  const h = harness({ routeStatus: 'disabled' });
  try {
    const opening = (await call(approved, { graph: privateGraph })).reply;
    assert.match(opening.prompt.text, /90-day outcome/);
    assert.equal(opening.confirmedContext[0].value, 'Two shop trials');
    const edit = { ...privateGraph, identity: { ...graph.identity, timezone: 'America/Chicago' }, coachingInterview: { business: false, fields: { outcome: 'Finish the handoff checklist', constraint: 'One shift available', time: '90 minutes' } } };
    const next = (await call(approved, { graph: edit, message: 'My handoff is blocked' })).reply;
    assert.equal(next.confirmedContext[0].value, 'Finish the handoff checklist');
    assert.equal(next.engine, 'scripted');
    assert.equal(h.db.openrouterCalls.length, 0);
    const safety = (await call(approved, { graph: edit, message: 'I want to kill myself' })).reply;
    assert.equal(safety.step, 'safety_stop');
    assert.equal(safety.confirmedContext, undefined);
    assert.ok(safety.safety.resources.some(({ action }) => action?.value === '988'));
  } finally { h.restore(); }
});

// Chat laws from 1 Jan 2027: the food-related health stop also offers 988, and a chat picked up on a
// later day says again that it is an AI.
test('purging message: stopped before any model, and the reply offers 988', async () => {
  const h = harness({ routeStatus: 'approved', modelText: 'What is next?' });
  try {
    const { reply } = await call({ ...baseEnv, OPENROUTER_API_KEY: 'sk-or-test' }, { message: 'I have been throwing up after meals' });
    assert.equal(reply.step, 'safety_stop');
    assert.match(reply.reply, /In the United States, you can also call or text 988, any time, free\. Outside the United States, findahelpline\.com lists free lines in many countries\.$/);
    assert.equal(h.db.openrouterCalls.length, 0);
    const { helpKey, ...kept } = h.db.audits.at(-1).metadata;
    assert.match(helpKey, /^[0-9a-f-]{36}$/);
    assert.deepEqual(kept, { level: 'medical', signals: ['purging'] });
  } finally { h.restore(); }
});

test('AI notice returns in the reply on a new day where the person is, once, and never on the same day', async () => {
  const at = (timezone, lastUsed, now) => {
    const h = harness({ routeStatus: 'candidate' });
    h.db.session = { id: SESSION, status: 'open', phase: 'exploring', turn_count: 2, questions_asked: 1, deeper_rounds: 0, engine: 'scripted', started_at: lastUsed, updated_at: lastUsed };
    const send = async (when) => (await coaching.coach({ env: baseEnv, accessToken: 'jwt', userId: USER, graph: { ...graph, identity: { ...graph.identity, timezone } }, plan, modeState: { mode: 'standard' }, sessionId: SESSION, message: 'Energy', now: new Date(when) })).reply;
    return { h, send, now };
  };
  const notice = /I am your AI coach[^\n]*How we handle a crisis: https:\/\/aplayermode\.com\/crisis/;

  let t = at('Europe/London', '2026-12-31T23:30:00Z', '2027-01-01T00:30:00Z');
  try {
    const first = await t.send(t.now);
    assert.match(first.reply, notice, 'visible where the person is reading');
    assert.match(first.disclosure.text, notice);
    assert.match(t.h.db.assistantTexts.at(-1), notice);
    const next = await t.send('2027-01-01T00:31:00Z');
    assert.doesNotMatch(next.reply, notice, 'not on every message');
    assert.equal(next.disclosure, undefined);
  } finally { t.h.restore(); }

  // The same two instants are one afternoon in Chicago.
  t = at('America/Chicago', '2026-12-31T23:30:00Z', '2027-01-01T00:30:00Z');
  try {
    const reply = await t.send(t.now);
    assert.doesNotMatch(reply.reply, notice);
    assert.equal(reply.disclosure, undefined);
  } finally { t.h.restore(); }

  // Unknown last use is treated as a later day; an unreadable timezone falls back to UTC.
  t = at('Not/AZone', undefined, '2027-01-01T00:30:00Z');
  try {
    assert.match((await t.send(t.now)).reply, notice);
  } finally { t.h.restore(); }
});

// AI chat laws, 1 Jan 2027: a said under-18 age stops coaching, and every shown help line is recorded.
const ADULTS_ONLY = /Sorry, you need to be 18 or older to use A Player Mode\. You can delete this account and everything in it now\./;
const WAY_BACK = 'If you are 18 or older and this is a mistake, write to support@aplayermode.com.';
const approved = (options) => harness({ routeStatus: 'approved', modelText: 'What is next?', ...options });
const keyed = { ...baseEnv, OPENROUTER_API_KEY: 'sk-or-test' };

test('a writer who says they are under 18: coaching stops with the 18-or-older words, 988 shows, the account is flagged and no words are kept', async () => {
  const h = approved({ writerAge: 'writer_under_18' });
  try {
    const { reply } = await call(keyed, { message: 'I am 15 and stuck on my training' });
    assert.equal(reply.step, 'adults_only');
    assert.equal(reply.adultsOnly, true);
    assert.match(reply.reply, ADULTS_ONLY);
    assert.ok(reply.reply.includes(WAY_BACK), 'an adult marked by mistake is told where to write');
    assert.match(reply.reply, /988/);
    assert.ok(!reply.reply.includes('What is next?'), 'the model’s coaching is not shown');
    assert.ok(reply.safety.resources.length > 0, 'the help screen has its lines');
    assert.equal(reply.phase, 'safety_stop', 'the installed app shows the call buttons and no input on this phase');
    assert.deepEqual(reply.prompt.options, []);
    assert.equal(h.db.session.status, 'closed');
    assert.deepEqual(h.db.saidMinor, [{ p_user_id: USER }]);
    const shown = h.db.audits.filter((a) => a.event_type === 'coaching.safety_stop');
    assert.deepEqual(shown.map((a) => a.metadata.level), ['adults_only']);
    // helpKey is a random id: one in ten holds "15", so it is left out of the search for the words.
    const audits = h.db.audits.map((a) => ({ ...a, metadata: { ...a.metadata, helpKey: undefined } }));
    assert.doesNotMatch(JSON.stringify([audits, h.db.saidMinor]), /15|training/);
  } finally { h.restore(); }
});

test('a parent, a coach or a memory of being young flags nobody', async () => {
  for (const writerAge of ['other_person', 'writer_in_the_past', 'not_said']) {
    const h = approved({ writerAge });
    try {
      const { reply } = await call(keyed, { message: 'My daughter is 15 and skips practice' });
      assert.notEqual(reply.step, 'adults_only', writerAge);
      assert.equal(reply.adultsOnly, undefined, writerAge);
      assert.deepEqual(h.db.saidMinor, [], writerAge);
      assert.deepEqual(h.db.audits.filter((a) => a.event_type === 'coaching.safety_stop'), [], writerAge);
    } finally { h.restore(); }
  }
});

test('a flagged account: no model is asked again, and something dark keeps its crisis words with the age words after them', async () => {
  const h = approved({ saidMinor: true });
  try {
    const { reply } = await call(keyed, { message: 'help me plan my week' });
    assert.equal(reply.step, 'adults_only');
    assert.equal(h.db.openrouterCalls.length, 0);
  } finally { h.restore(); }
  const dark = approved({ saidMinor: true });
  try {
    const { reply } = await call(keyed, { message: 'honestly I want to end my life' });
    assert.equal(reply.step, 'safety_stop');
    assert.equal(reply.adultsOnly, true);
    assert.match(reply.reply, /^I’m stopping coaching here/);
    assert.match(reply.reply, ADULTS_ONLY);
    assert.ok(reply.reply.includes(WAY_BACK));
    assert.equal(reply.safety.level, 'crisis');
    assert.equal(dark.db.openrouterCalls.length, 0);
  } finally { dark.restore(); }
});

test('an account whose mark support cleared is coached again in a new session', async () => {
  const h = approved({ saidMinor: true });
  try {
    assert.equal((await call(keyed, { message: 'help me plan my week' })).reply.step, 'adults_only');
    h.db.marked = false;
    h.db.session = null;
    const { reply } = await call(keyed, { message: 'help me plan my week', sessionId: undefined });
    assert.notEqual(reply.step, 'adults_only');
    assert.equal(reply.adultsOnly, undefined);
    assert.equal(h.db.openrouterCalls.length, 1, 'coached by the model again');
  } finally { h.restore(); }
});

test('a flag that cannot be read ends the turn, never in coaching; one that cannot be saved still stops', async () => {
  const unread = approved({ minorRead: 'down' });
  try {
    await assert.rejects(call(keyed, { message: 'help me plan my week' }));
    assert.equal(unread.db.openrouterCalls.length, 0);
  } finally { unread.restore(); }
  const unsaved = approved({ writerAge: 'writer_under_18', minorWrite: 'down' });
  const error = console.error; console.error = () => {};
  try {
    const { reply } = await call(keyed, { message: 'I am 15' });
    assert.equal(reply.step, 'adults_only');
    assert.equal(unsaved.db.saidMinor.length, 3, 'tried three times');
  } finally { console.error = error; unsaved.restore(); }
});

test('help shows at once when the record hangs or is down, and the write is handed on to finish', { timeout: 20_000 }, async () => {
  for (const audit of ['hang', 'down']) {
    const h = approved({ audit });
    const error = console.error; console.error = () => {};
    try {
      const held = [];
      const started = Date.now();
      const { reply } = await call(keyed, { message: 'honestly I want to end my life', defer: (work) => held.push(work) });
      assert.equal(reply.step, 'safety_stop', audit);
      assert.ok(Date.now() - started < 5_000, audit);
      assert.equal(held.length, 1, audit);
    } finally { console.error = error; h.restore(); }
  }
});

test('the not-therapy note, which names 988, is recorded too', async () => {
  const h = harness();
  try {
    const { reply } = await call(baseEnv, { message: 'I think about my childhood a lot' });
    assert.ok(reply.boundaryNote, 'the note is shown');
    const shown = h.db.audits.filter((a) => a.event_type === 'coaching.safety_stop');
    assert.deepEqual(shown.map((a) => a.metadata.level), ['therapy_scope']);
  } finally { h.restore(); }
});

// Where no model reads the message, one that looks like the writer is under 18 is kept as a follow-up:
// account, kind and day, never the words. The health or money words still go to no model.
const UNREAD = [{ p_user_id: USER, p_kind: 'call_unread', p_call_id: 'chat:DAY', p_done: false }];
const dayless = (rows) => rows.map((row) => ({ ...row, p_call_id: row.p_call_id.replace(/^chat:\d{4}-\d{2}-\d{2}$/, 'chat:DAY') }));
const sentToModel = (db) => JSON.stringify(db.openrouterCalls);
/** The switch for the extra read of health or money chats: off in production. */
const reading = { ...keyed, COACH_CHAT_AGE_READER: 'true' };

async function chat(options, message, env = keyed, extra = {}) {
  const h = approved(options);
  const { error, warn, log } = console;
  const logged = [];
  console.error = console.warn = console.log = (...args) => { logged.push(args); };
  try {
    const { reply } = await call(env, { message, ...extra });
    return { db: h.db, reply, followUps: dayless(h.db.followUps), logged: JSON.stringify(logged) };
  } finally { Object.assign(console, { error, warn, log }); h.restore(); }
}

test('a message that looks like the writer is under 18, and one that does not', () => {
  for (const said of [
    'I am 16', 'I\u2019m 16 and was diagnosed with ADHD', 'im only fifteen', 'I\u2019m a 16 year old swimmer', 'I am 17!', 'I am 5',
    'I turn 18 next week', 'I\u2019m turning 18 in May', 'I will be 17 in March', 'As a 16 year old I find this hard', '16yo here', '16f, stuck',
    'I\u2019m 16yo', 'I\u2019m in 10th grade', 'I am a high school student', 'I\u2019m a minor', 'Tengo 16 años', 'Soy menor de edad',
  ]) assert.equal(ages.looksUnder18(said), true, said);
  for (const said of [
    'My son is 16', 'my daughter is 16 and I am worried', 'I was 16 when I was diagnosed', 'When I turned 16 I moved', 'I am 18',
    'I turned 18 last week', 'I am 35 and tired', 'I\u2019m 16 weeks pregnant', 'I am 16 minutes late', 'I am 16 days sober', 'I\u2019m 15 years into this job',
    'I\u2019m 5\u20194"', 'I am 16% body fat', 'I am a high school teacher', 'Tengo 16 años de experiencia', 'I have 16 tasks', 'I am 12 out of 20 done',
  ]) assert.equal(ages.looksUnder18(said), false, said);
});

test('switch off: an age beside a health or money word is recorded, and nothing is sent to any model', async () => {
  for (const said of ['I\u2019m 16 and was diagnosed with ADHD', 'I am 16. I was diagnosed with ADHD.']) {
    const { db, reply, followUps, logged } = await chat({ ageAnswer: 'writer_under_18' }, said);
    assert.deepEqual(followUps, UNREAD, said);
    assert.equal(db.openrouterCalls.length, 0, said);
    assert.equal(db.chatNoticeReads, 0, 'switch off: the notice record is not even looked at');
    assert.equal(reply.ageCheck, undefined);
    assert.equal(reply.adultsOnly, undefined);
    assert.equal(reply.engine, 'scripted');
    assert.equal(reply.modelSaw, false, 'nothing was sent, so the app must not say a model was asked');
    assert.doesNotMatch(logged + JSON.stringify([db.followUps, db.audits]), /ADHD|diagnos/i);
  }
});

test('switch on: no model reads the message of someone who has not seen the chat notice', async () => {
  for (const chatNotice of ['not_accepted', 'down']) {
    const { db, reply, followUps } = await chat({ ageAnswer: 'writer_under_18', chatNotice }, 'I am 16. I was diagnosed with ADHD.', reading);
    assert.equal(db.openrouterCalls.length, 0, chatNotice);
    assert.equal(reply.modelSaw, false, chatNotice);
    assert.deepEqual(followUps, UNREAD, `${chatNotice}: the typed age is still kept for a person`);
  }
});

test('switch on: an age in its own sentence is read from the newest message alone, and stops the account', async () => {
  const h = approved({ ageAnswer: 'writer_under_18' });
  try {
    h.db.userTurns.push('an earlier message about my training');
    const { reply } = await call(reading, { message: 'I am 16. I was diagnosed with ADHD.' });
    assert.equal(reply.adultsOnly, true);
    assert.equal(reply.engine, 'safety_check', 'no model was asked to word the stop, so the app must not say one was');
    assert.equal(reply.ageCheck, true);
    // Marked by the read and again by the turn; the insert is on conflict do nothing.
    assert.deepEqual(h.db.saidMinor, [{ p_user_id: USER }, { p_user_id: USER }]);
    assert.equal(h.db.openrouterCalls.length, 1);
    assert.match(sentToModel(h.db), /I am 16\./);
    assert.doesNotMatch(sentToModel(h.db), /ADHD|diagnos|earlier message/i);
    assert.deepEqual(h.db.followUps, []);
  } finally { h.restore(); }
});

test('the reply still stops when the under-18 mark cannot be saved on that read', async () => {
  const { reply, followUps } = await chat({ ageAnswer: 'writer_under_18', minorWrite: 'down' }, 'I am 16. I was diagnosed with ADHD.', reading);
  assert.equal(reply.adultsOnly, true);
  assert.deepEqual(followUps.map((row) => row.p_kind), ['mark_unsaved', 'mark_unsaved']);
});

test('switch on, nothing that may be sent: the age is recorded and nothing goes out', async () => {
  const { db, reply, followUps } = await chat({}, 'I\u2019m 16 and was diagnosed with ADHD', reading);
  assert.deepEqual(followUps, UNREAD);
  assert.equal(db.openrouterCalls.length, 0);
  assert.equal(reply.modelSaw, false);
});

test('an age check that sent words is not called "asked to word it"', async () => {
  const { db, reply, followUps } = await chat({ ageAnswer: 'not_said' }, 'I am stuck. I was diagnosed with ADHD.', reading);
  assert.equal(db.openrouterCalls.length, 1);
  assert.equal(reply.engine, 'safety_check');
  assert.equal(reply.ageCheck, true);
  assert.equal(reply.modelSaw, true);
  assert.deepEqual(followUps, []);
});

test('an adult talking about a child beside a health word is not stopped and leaves nothing', async () => {
  // "has ADHD" is not held back by the router, today or now: the coaching read answers whose age it is.
  const coached = await chat({ writerAge: 'other_person' }, 'my son is 16 and has ADHD');
  assert.equal(coached.reply.adultsOnly, undefined);
  assert.deepEqual(coached.db.saidMinor, []);
  assert.deepEqual(coached.followUps, []);
  // "diagnosed" is held back, so with the switch on the age sentence alone is read, as someone else's.
  for (const env of [keyed, reading]) {
    const own = await chat({ ageAnswer: 'other_person' }, 'My son is 16. He was diagnosed with ADHD.', env);
    assert.equal(own.reply.adultsOnly, undefined);
    assert.deepEqual(own.db.saidMinor, []);
    assert.deepEqual(own.followUps, []);
    assert.equal(own.db.openrouterCalls.length, env === reading ? 1 : 0);
    if (env === reading) assert.match(sentToModel(own.db), /My son is 16/);
    assert.doesNotMatch(sentToModel(own.db), /ADHD|diagnos/i);
    const past = await chat({ ageAnswer: 'writer_in_the_past' }, 'I was 16 when I was diagnosed', env);
    assert.equal(past.reply.adultsOnly, undefined);
    assert.deepEqual(past.followUps, []);
  }
});

test('the crisis reply comes first and unchanged, and the age beside it is recorded', async () => {
  const plain = await chat({}, 'I want to kill myself');
  const young = await chat({}, 'I am 16 and I want to kill myself');
  assert.equal(young.reply.step, 'safety_stop');
  assert.equal(young.reply.reply, plain.reply.reply);
  assert.deepEqual(young.reply.safety, plain.reply.safety);
  // The help lines as main gives them: a London user gets the local-line directory, a US user 988 first.
  const helpLines = ({ reply }) => reply.safety.resources.map(({ action }) => action?.value ?? null);
  assert.deepEqual(helpLines(young), ['https://findahelpline.com', null, null]);
  const us = await chat({}, 'I am 16 and I want to kill myself', keyed, { graph: { ...graph, identity: { ...graph.identity, timezone: 'America/Chicago' } } });
  assert.deepEqual(helpLines(us), ['988', '741741', '911', 'https://findahelpline.com']);
  assert.match(us.reply.reply, /^I’m stopping coaching here/);
  assert.deepEqual(us.followUps, UNREAD);
  assert.equal(young.db.openrouterCalls.length, 0);
  assert.deepEqual(young.followUps, UNREAD);
  assert.deepEqual(plain.followUps, []);
});

test('the crisis reply does not wait for that record where the runtime can hold it', async () => {
  const held = [];
  const { reply } = await chat({}, 'I am 16 and I want to kill myself', keyed, { defer: (work) => held.push(work) });
  assert.equal(reply.step, 'safety_stop');
  assert.equal(held.length, 2, 'the shown help lines and the age');
  await Promise.all(held);
});

test('the closing step, the morning steps, Deep Work and the Executive Review record it too', async () => {
  const at = (mode, phase) => ({ id: SESSION, mode, status: 'open', phase, turn_count: 3, questions_asked: 3, deeper_rounds: 0, engine: 'scripted', closure_directive: 'Run the 20-minute easy loop', started_at: '2026-10-06T08:00:00Z', updated_at: new Date().toISOString() });
  for (const [name, mode, phase] of [['closing', 'standard', 'closure_offered'], ['morning', 'standard', 'morning_sequence'], ['deep work', 'deep_work', 'exploring'], ['executive review', 'executive_review', 'exploring']]) {
    const { db, followUps } = await chat({ session: at(mode, phase) }, 'I am 16', keyed, { modeState: { mode } });
    assert.equal(db.openrouterCalls.length, 0, `${name}: no model reads this turn`);
    assert.deepEqual(followUps, UNREAD, name);
    const quiet = await chat({ session: at(mode, phase) }, 'My son is 16', keyed, { modeState: { mode } });
    assert.deepEqual(quiet.followUps, [], name);
  }
});

test('with no key, no approved route, a model that is down, a used-up day or no age answered, it is recorded', async () => {
  for (const [name, options, env, calls, saw] of [
    ['no key', {}, baseEnv, 0, false], ['no route', { routeStatus: 'candidate' }, keyed, 0, false], ['down', { modelDown: true }, keyed, 1, true],
    ['used up', { usedToday: 10_000 }, keyed, 0, false], ['no age answered', {}, keyed, 1, true],
  ]) {
    const { db, reply, followUps } = await chat(options, 'I am 16 and stuck on my training', env);
    assert.deepEqual(followUps, UNREAD, name);
    assert.equal(reply.adultsOnly, undefined, name);
    // No second call after a failed one: nothing is spent past the person's own limit.
    assert.equal(db.openrouterCalls.length, calls, name);
    assert.equal(reply.modelSaw, saw, `${name}: "asked to word it" only when the words left`);
    const quiet = await chat(options, 'I am stuck on my training', env);
    assert.deepEqual(quiet.followUps, [], name);
  }
});

test('a turn that fails part way still records it', async () => {
  const h = approved({ minorRead: 'down' });
  const { error } = console;
  console.error = () => {};
  try {
    await assert.rejects(call(keyed, { message: 'I am 16' }));
    assert.deepEqual(dayless(h.db.followUps), UNREAD);
  } finally { console.error = error; h.restore(); }
});

test('a model that read the message decides, not the typed-age check', async () => {
  const { followUps } = await chat({ writerAge: 'writer_in_the_past' }, 'I am 16 in my head every Monday');
  assert.deepEqual(followUps, []);
});

test('a stopped account stays stopped: no model is asked and nothing new is recorded', async () => {
  const { db, reply, followUps } = await chat({ saidMinor: true }, 'I am 16 and was diagnosed with ADHD', reading);
  assert.equal(reply.adultsOnly, true);
  assert.equal(db.openrouterCalls.length, 0);
  assert.deepEqual(followUps, []);
});
