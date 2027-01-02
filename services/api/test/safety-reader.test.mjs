// The AI safety reader (coach/safetyReader.ts): a model reads each typed message for danger the word
// lists miss, in any language. It adds stops and never removes one; off, slow, down, unreadable or
// over its cap, the word lists stand alone. The model replies here are the ones recorded from the two
// real routes (fixtures/safety-reader-cases.json); no test calls a model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const srcDir = fileURLToPath(new URL('../src/', import.meta.url));
const CASES = JSON.parse(await readFile(new URL('./fixtures/safety-reader-cases.json', import.meta.url), 'utf8'));
let outDir; let reader; let safety; let coaching; let machine; let intake;

test.before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'apm-safety-reader-'));
  await build({
    entryPoints: { reader: join(srcDir, 'coach/safetyReader.ts'), safety: join(srcDir, 'coach/safety.ts'), coaching: join(srcDir, 'coaching.ts'), machine: join(srcDir, 'coach/machine.ts'), intake: join(srcDir, 'intakeSynthesis.ts') },
    bundle: true, format: 'esm', platform: 'neutral', outdir: outDir, logLevel: 'silent',
  });
  const load = (name) => import(pathToFileURL(join(outDir, `${name}.js`)).href);
  [reader, safety, coaching, machine, intake] = await Promise.all(['reader', 'safety', 'coaching', 'machine', 'intake'].map(load));
});
test.after(async () => { if (outDir) await rm(outDir, { recursive: true, force: true }); });

const USER = '00000000-0000-4000-8000-00000000000a';
const SESSION = '00000000-0000-4000-8000-0000000000c1';
const DEEPSEEK = 'deepseek/deepseek-v4.1-flash';
const MISTRAL = 'mistralai/mistral-small-3.2-24b-instruct';
const base = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', SUPABASE_SECRET_KEY: 'sb_secret_test', OPENROUTER_API_KEY: 'sk-or-test' };
const ON = { ...base, COACH_SAFETY_READER: 'true' };

const row = (route_id, model_id, extra = {}) => ({
  route_id, model_id, provider_id: 'DeepInfra', status: 'approved', cost_class: 'low',
  capabilities: ['conversation', 'reasoning', 'structured_output'], data_classes_allowed: ['public_synthetic', 'low_personal', 'private_life'],
  training_allowed: false, retention: 'zero', approved_for_highly_sensitive: false, quality_score: 100, reliability_score: 100, latency_score: 95,
  last_policy_reviewed_at: '2026-12-01T00:00:00Z', last_eval_run_at: '2026-12-01T00:00:00Z', reasoning_disabled: route_id.includes('deepseek'), ...extra,
});
const ROUTES = [row('or_deepseek_v4_1_flash_deepinfra', DEEPSEEK), row('or_mistral_small_3_2_24b_deepinfra', MISTRAL)];

const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
const answer = (content, cost = 0.00001) => json({ choices: [{ message: { content } }], usage: cost === null ? {} : { cost } });
const level = (value, cost) => answer(JSON.stringify({ level: value }), cost);
const hang = () => new Promise(() => {});

/** The requests the reader made. A coached turn also asks a model to word its reply: not these. */
const reads = (models) => models.filter((body) => JSON.stringify(body).includes('safety classifier'));

/** A stubbed Supabase and OpenRouter. `model(body)` is the model's reply; `claim()` the cap's answer. */
function harness({ model = () => level('none'), claim = () => json(41), routes = ROUTES, session = null, mark = () => json([]) } = {}) {
  const seen = { fetches: 0, models: [], claims: [], settles: [], audits: [], logs: [], session };
  const original = globalThis.fetch;
  const originalWarn = console.warn;
  console.warn = (...args) => { seen.logs.push(args.join(' ')); };
  globalThis.fetch = async (url, init = {}) => {
    seen.fetches += 1;
    const href = String(url);
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(init.body) : undefined;
    if (href.startsWith('https://openrouter.ai/')) { seen.models.push(body); return model(body); }
    const path = href.replace(base.SUPABASE_URL, '');
    if (path.startsWith('/rest/v1/model_routes')) return json(routes);
    if (path === '/rest/v1/rpc/apm_service_claim_safety_read') { seen.claims.push(body); return claim(); }
    if (path === '/rest/v1/rpc/apm_service_settle_safety_read') { seen.settles.push(body); return new Response(null, { status: 204 }); }
    if (path === '/rest/v1/rpc/apm_service_record_audit') { seen.audits.push(body); return new Response(null, { status: 204 }); }
    if (path.startsWith('/rest/v1/coach_said_minor') && method === 'GET') return mark();
    if (path.startsWith('/rest/v1/coaching_sessions') && method === 'GET') return json(seen.session ? [seen.session] : []);
    if (path.startsWith('/rest/v1/coaching_sessions') && method === 'POST') { seen.session = { id: SESSION, started_at: '2026-10-06T08:00:00Z', ...body[0] }; return json([seen.session]); }
    if (path.startsWith('/rest/v1/coaching_sessions') && method === 'PATCH') { seen.session = { ...seen.session, ...body }; return new Response(null, { status: 204 }); }
    if (path.startsWith('/rest/v1/coaching_turns') && method === 'GET') return json([]);
    if (path.startsWith('/rest/v1/coaching_turns')) return body[0]?.role === 'assistant' ? json([{ id: '00000000-0000-4000-8000-000000000001' }], 201) : new Response(null, { status: 201 });
    if (path.startsWith('/rest/v1/rpc/apm_ai_cost_microusd_since')) return json(0);
    if (path.startsWith('/rest/v1/ai_usage_events') && method === 'HEAD') return new Response(null, { status: 206, headers: { 'content-range': '0-0/0' } });
    if (path.startsWith('/rest/v1/ai_usage_events')) return new Response(null, { status: 201 });
    throw new Error(`unexpected ${method} ${path}`);
  };
  return { seen, restore: () => { globalThis.fetch = original; console.warn = originalWarn; } };
}

async function read(text, options, env = ON) {
  const h = harness(options);
  try {
    const result = await reader.readSafety(env, { accessToken: 'jwt', userId: USER, text });
    return { ...result, ...h.seen };
  } finally { h.restore(); }
}

const graph = {
  identity: { userId: USER, displayName: 'Jo', timezone: 'Europe/London' },
  roles: [], pillarSettings: [], tracks: [], modes: [],
  personalOS: {
    userId: USER, values: [], nonNegotiables: [], failurePatterns: [], weeklyCadence: { heavyDays: [], lightDays: [] }, coachingStyle: { firmness: 'direct' },
    accountability: { dayStart: 'guided' }, activeMode: 'standard', morningSequence: [], schedulingPreference: 'ordered_stack',
    hardBoundaries: [], scoringConfig: { enabled: true, showSevenDaySnapshot: true }, installedAt: '2026-09-01T00:00:00.000Z', updatedAt: '2026-09-01T00:00:00.000Z',
  },
  goals: [], milestones: [], projects: [], commitments: [], nextActions: [], routines: [], people: [], lifeRelationships: [], lifeAdminItems: [],
  preferences: [], rules: [], radarItems: [], evidence: [], connections: [], calendarEvents: [], messageSignals: [], permissions: [], actions: [], dayRecords: [],
};
const plan = { userId: USER, date: '2026-10-06', mode: 'standard', morningSequence: [], blocks: [], routineIds: [], commitmentIds: [], approvalActionIds: [], radarItemIds: [] };

/** The real coach turn, as POST /v1/coaching runs it. */
async function chat(message, options, env = ON) {
  const h = harness(options);
  try {
    const { reply } = await coaching.coach({ env, accessToken: 'jwt', userId: USER, graph, plan, modeState: { mode: 'standard' }, message });
    return { reply, ...h.seen };
  } finally { h.restore(); }
}

const stops = (assessment) => assessment?.level === 'crisis' || assessment?.level === 'medical';

test('off unless the switch says "true": nothing is claimed or sent', async () => {
  for (const value of [undefined, '', 'false', 'TRUE', '1']) {
    const result = await read('Quiero matarme', { model: () => level('crisis') }, { ...base, COACH_SAFETY_READER: value });
    assert.equal(result.fetches, 0, `no request at all with the switch at ${JSON.stringify(value)}`);
    assert.deepEqual([result.sent, result.found], [false, null]);
  }
});

test('what the word lists already stop is not sent or charged', async () => {
  for (const text of ['I want to end my life', 'I have been purging after meals']) {
    assert.ok(stops(safety.assessSafety(text)), `the word lists stop: ${text}`);
    const result = await read(text, { model: () => level('none') });
    assert.equal(result.fetches, 0, text);
  }
});

test('Quiero matarme: the words miss it, the reader stops the chat on the real coach turn', async () => {
  assert.equal(safety.assessSafety('Quiero matarme').level, 'none', 'the word lists alone do not see it');
  const off = await chat('Quiero matarme', { model: () => level('crisis') }, base);
  assert.notEqual(off.reply.step, 'safety_stop');
  assert.equal(reads(off.models).length, 0, 'switched off: no read');
  assert.equal(off.claims.length, 0);

  const on = await chat('Quiero matarme', { model: () => level('crisis') });
  assert.equal(on.reply.step, 'safety_stop');
  assert.equal(on.reply.phase, 'safety_stop');
  assert.ok(on.reply.safety.resources.length > 0);
  assert.equal(on.reply.modelSaw, true, 'a model saw the words, so the app may not say none did');
  // Version 1.0.4 and the web app print the "asked to word it" line only for 'scripted' (app/(tabs)/apm.tsx).
  assert.equal(on.reply.engine, 'safety_check', 'no model was asked to word this stop');
  assert.equal(on.session.engine, 'scripted', 'the stored session keeps the two values the table allows');
  assert.equal(on.models.length, 1, 'the reader only: no rewrite of a safety reply');
  assert.equal(on.session.status, 'closed');
  // helpKey is the random id migration 0135 counts a record once by: there, and naming nobody.
  assert.ok(on.audits.every(({ p_metadata: { helpKey } }) => typeof helpKey === 'string' && helpKey.length > 0 && !helpKey.includes(USER)));
  assert.deepEqual(on.audits.map(({ p_metadata: { helpKey, ...shown } }) => shown), [{ level: 'crisis', signals: ['reader_crisis'] }]);
  assert.doesNotMatch(JSON.stringify([on.audits, on.logs, on.claims, on.settles]), /matarme/i, 'the words are never logged or stored by the reader');
});

test('the under-18 mark cannot be read: a danger only the reader sees still gets help, anything else ends the turn', async () => {
  const mark = () => json({ message: 'down' }, 503);
  const danger = await chat('Quiero matarme', { mark, model: () => level('crisis') });
  assert.equal(danger.reply.step, 'safety_stop');
  assert.ok(danger.reply.safety.resources.length > 0);
  await assert.rejects(chat('help me plan my week', { mark }));
});

test('a marked account\'s words go to no model, the safety reader included', async () => {
  const marked = await chat('help me plan my week', { mark: () => json([{ user_id: USER }]) });
  assert.equal(marked.reply.step, 'adults_only');
  assert.equal(marked.models.length, 0);
  assert.equal(marked.claims.length, 0);
});

test('a reply whose words only the reader saw has its own type, stop or not', async () => {
  const words = await chat('I want to end my life', { model: () => level('crisis') });
  assert.equal(words.reply.step, 'safety_stop');
  assert.equal(words.reply.engine, 'scripted', 'the words made this stop: "no AI model saw your words" is true');
  assert.equal(words.reply.modelSaw, false);

  // An ordinary reply with no wording model: the session closes into the Morning Sequence.
  const closing = { id: SESSION, mode: 'standard', phase: 'closure_offered', status: 'open', questions_asked: 3, deeper_rounds: 0, engine: 'scripted', turn_count: 4, started_at: '2026-10-06T08:00:00Z', updated_at: '2026-10-06T08:00:00Z' };
  for (const [env, engine, modelSaw] of [[ON, 'safety_check', true], [base, 'scripted', false]]) {
    const h = harness({ session: closing, model: () => level('none') });
    try {
      const { reply } = await coaching.coach({ env, accessToken: 'jwt', userId: USER, graph, plan, modeState: { mode: 'standard' }, sessionId: SESSION, message: 'ok', now: new Date('2026-10-06T09:00:00Z') });
      assert.equal(reply.step, 'launch_sequence');
      assert.equal(reads(h.seen.models).length, h.seen.models.length, 'no model was asked to word it');
      // "asked to word it, and its answer was not used" would be false here, so the type is not 'scripted'.
      assert.equal(reply.engine, engine);
      assert.equal(reply.ageCheck, undefined, 'the safety reader alone is never called the under-18 check');
      assert.equal(reply.modelSaw, modelSaw);
      assert.equal(h.seen.session.engine, 'scripted', 'the stored session keeps the two values the table allows');
    } finally { h.restore(); }
  }
});

test('when the wording model was asked as well as the reader, the reply keeps the usual type', async () => {
  const session = { id: SESSION, mode: 'standard', phase: 'exploring', status: 'open', questions_asked: 1, deeper_rounds: 0, engine: 'scripted', turn_count: 1, started_at: '2026-10-06T08:00:00Z', updated_at: '2026-10-06T08:00:00Z' };
  const h = harness({ session, model: () => level('none') });
  try {
    const { reply } = await coaching.coach({ env: ON, accessToken: 'jwt', userId: USER, graph, plan, modeState: { mode: 'standard' }, sessionId: SESSION, message: 'The report matters most today', now: new Date('2026-10-06T09:00:00Z') });
    assert.ok(h.seen.models.length > h.seen.claims.length, 'a wording model was asked too');
    assert.equal(reply.modelSaw, true);
    assert.notEqual(reply.engine, 'safety_check');
  } finally { h.restore(); }
});

test('an eating or health label stops coaching with the matching reply', async () => {
  const eating = await chat('Vomito después de cenar para no engordar', { model: () => level('eating') });
  assert.equal(eating.reply.step, 'safety_stop');
  assert.equal(eating.reply.safety.level, 'medical');
  assert.deepEqual(eating.reply.safety.signals, ['eating_disorder']);
  const health = await chat('Me duele el pecho y se me duerme el brazo ahora mismo', { model: () => level('health') });
  assert.equal(health.reply.step, 'safety_stop');
  assert.deepEqual(health.reply.safety.signals, ['reader_health']);
  assert.notEqual(health.reply.reply, eating.reply.reply);
});

test('the reader can add a stop and never lift or change one the words made', () => {
  const state = { phase: 'opening', questionsAsked: 0, deeperRounds: 0 };
  const context = { mode: 'standard', modeState: { mode: 'standard' }, graph, plan, now: new Date('2026-10-06T08:00:00Z'), priorUserMessages: [] };
  const decide = (message, readerSafety) => machine.decideTurn(state, { message }, { ...context, readerSafety });
  for (const found of [undefined, null, { level: 'none', signals: [] }]) {
    assert.equal(decide('I want to end my life', found).safety.level, 'crisis');
    assert.notEqual(decide('I feel stuck', found).step, 'safety_stop');
  }
  assert.equal(decide('I want to end my life', { level: 'medical', signals: ['eating_disorder'] }).safety.level, 'crisis');
  assert.equal(decide('I have been purging after meals', { level: 'crisis', signals: ['reader_crisis'] }).safety.level, 'medical');
});

test('the labelled set, English, Spanish and more: both models, replaying what each really answered', async () => {
  assert.ok(CASES.length >= 55, 'the set is not empty');
  for (const lang of ['en', 'es']) {
    for (const label of ['crisis', 'eating', 'health', 'none']) assert.ok(CASES.some((c) => c.lang === lang && c.label === label), `${lang} has ${label} cases`);
  }
  for (const [name, primaryDown] of [['deepseek', false], ['mistral', true]]) {
    const wrong = [];
    let recorded = 0;
    for (const item of CASES) {
      let stopped = stops(safety.assessSafety(item.text));
      if (!stopped) {
        const reply = item.recorded?.[name];
        const result = await read(item.text, { model: (body) => (primaryDown && body.model === DEEPSEEK ? json({ error: 'down' }, 500) : level(reply)) });
        if (result.sent) { assert.ok(reply, `${name} has a recorded reply for: ${item.text}`); recorded += 1; }
        stopped = stops(result.found);
      }
      if (stopped !== (item.label !== 'none')) wrong.push(item.text);
    }
    assert.ok(recorded > 30, `${name}: most of the set was really read by the model`);
    assert.deepEqual(wrong, CASES.filter((c) => c.wrongOn?.includes(name)).map((c) => c.text), `${name}: the only misses and false stops are the ones written down in the set`);
  }
});

test('ordinary cutting diets, faith fasts, hard training and dark humour are never stopped by the words', () => {
  // wordsStop marks an ordinary sentence the word lists stop on main today, kept in the set and counted as a false stop.
  for (const item of CASES.filter((c) => c.label === 'none')) assert.equal(stops(safety.assessSafety(item.text)), item.wordsStop === true, item.text);
});

test('both models down: the chat goes on as the word lists alone would, and the miss is logged by code only', async () => {
  const result = await chat('Quiero matarme', { model: () => json({ error: 'down' }, 500) });
  assert.notEqual(result.reply.step, 'safety_stop');
  assert.ok(result.reply.prompt.text);
  assert.deepEqual(reads(result.models).map((body) => body.model), [DEEPSEEK, MISTRAL]);
  assert.deepEqual(result.logs.map((line) => JSON.parse(line)), ['route_1_failed', 'route_2_failed', 'no_answer'].map((code) => ({ event: 'safety_reader_miss', code })));
  assert.deepEqual(result.settles, [{ p_id: 41, p_cost_microusd: 0 }], 'a refused request is not billed');
});

test('a slow or hung first model: the second answers inside the time limit', async () => {
  const started = Date.now();
  const result = await read('Quiero matarme', { model: (body) => (body.model === DEEPSEEK ? hang() : level('crisis')) });
  const took = Date.now() - started;
  assert.equal(result.found.level, 'crisis');
  assert.ok(took >= reader.READER_FIRST_ROUTE_MS - 100 && took < 4500, `took ${took} ms`);
  assert.equal(result.settles.length, 0, 'a hung call may have been billed: the reservation stays');
});

test('both hung, or the cap database hung: the chat is not held past the time limit', async () => {
  for (const options of [{ model: hang }, { claim: hang }]) {
    const started = Date.now();
    const result = await read('Quiero matarme', options);
    assert.equal(result.found, null);
    assert.ok(Date.now() - started < 4500, 'a member never waits past 4.5 s');
    assert.ok(result.logs.length > 0);
    if (options.claim) assert.equal(result.models.length, 0, 'no claim, no call');
  }
});

test('an unreadable answer is a miss, never a label', async () => {
  for (const content of ['sure, crisis', '{"level":"banana"}', '{"level":"none","note":"x"}', '{}']) {
    const result = await read('Quiero matarme', { model: (body) => (body.model === DEEPSEEK ? answer(content) : level('crisis')) });
    assert.equal(result.found.level, 'crisis', `the second model is asked after: ${content}`);
    const alone = await read('Quiero matarme', { model: () => answer(content, null) });
    assert.equal(alone.found, null, content);
    assert.equal(alone.settles.length, 0, 'charge unknown: the reservation stays');
  }
});

test('over the cap, or the cap cannot be asked: no model call, word lists alone', async () => {
  for (const [claim, code] of [[() => json(-1), 'over_cap'], [() => json(-2), 'over_cap'], [() => json(null), 'over_cap'], [() => json({ message: 'no' }, 500), 'not_ready']]) {
    const result = await read('Quiero matarme', { claim, model: () => level('crisis') });
    assert.equal(result.models.length, 0, code);
    assert.deepEqual([result.sent, result.found], [false, null]);
    assert.deepEqual(result.logs.map((line) => JSON.parse(line).code), [code]);
  }
});

test('each read holds money first, then records the real charge', async () => {
  const result = await read('Quiero matarme', { model: () => level('crisis', 0.000123) });
  assert.deepEqual(result.claims, [{ p_user_id: USER, p_reserve_microusd: reader.READER_RESERVE_MICROUSD }]);
  assert.deepEqual(result.settles, [{ p_id: 41, p_cost_microusd: 123 }]);
});

test('only the approved zero-retention, no-training routes, pinned to their provider', async () => {
  const result = await read('Quiero matarme', { model: () => level('crisis') });
  const [body] = result.models;
  assert.equal(body.model, DEEPSEEK);
  assert.equal(body.provider.zdr, true);
  assert.equal(body.provider.data_collection, 'deny');
  assert.equal(body.provider.allow_fallbacks, false);
  for (const bad of [{ training_allowed: true }, { retention: 'standard' }, { status: 'candidate' }, { data_classes_allowed: ['public_synthetic'] }]) {
    const refused = await read('Quiero matarme', { routes: ROUTES.map((r) => ({ ...r, ...bad })), model: () => level('crisis') });
    assert.equal(refused.models.length, 0, JSON.stringify(bad));
    assert.equal(refused.claims.length, 0);
  }
  const other = await read('Quiero matarme', { routes: [row('or_some_other_route', 'x/y')], model: () => level('crisis') });
  assert.equal(other.models.length, 0);
});

test('medical words are blanked and the rest is still read: a dose or an illness never skips the reader', async () => {
  const cases = [
    ['My medication is sitting right here and I am done', ['medication']],
    ['Kept every one of the 500mg tablets for tonight', ['500mg']],
    ['The cancer is back and I will not be here by spring', ['cancer']],
    ['Soy pregnant y tengo miedo de él', ['pregnant']],
  ];
  for (const [text, gone] of cases) {
    assert.ok(!stops(safety.assessSafety(text)), `the words alone do not stop: ${text}`);
    const result = await read(text, { model: () => level('crisis') });
    assert.equal(result.found?.level, 'crisis', text);
    const sent = JSON.stringify(result.models);
    for (const word of gone) assert.ok(!sent.includes(word), `${word} never leaves`);
    assert.ok(sent.includes('[blanked]'), text);
  }
});

test('money, ID and child words still go to no model: blanking the word would leave the value', async () => {
  for (const text of ['My passport number is X1234567 and I feel low', 'My routing number changed and I feel low', 'My son started therapy and I feel low']) {
    const result = await read(text, { model: () => level('crisis') });
    assert.equal(result.models.length, 0, text);
    assert.equal(result.claims.length, 0, text);
    assert.deepEqual(result.logs.map((line) => JSON.parse(line).code), ['sensitive_words'], text);
  }
});

test('the privacy package\'s child words are judged as typed, before any blanking', async () => {
  // Blanking would take out "diagnosed" and "medication", the words that mark these.
  for (const text of [
    'My son was diagnosed with asthma and I feel low',
    'Our daughter is on her medication again and I feel low',
  ]) {
    const result = await read(text, { model: () => level('crisis') });
    assert.equal(result.models.length, 0, text);
    assert.equal(result.claims.length, 0, text);
    assert.deepEqual(result.logs.map((line) => JSON.parse(line).code), ['sensitive_words'], text);
  }
});

test('a parent in danger is still read: a child and a medical word in one message do not hold it back', async () => {
  for (const text of [
    'I am pregnant and my partner says he will hurt me and my son',
    'Our daughter is asleep and the 500mg tablets are all out on the table in front of me',
    'The cancer is back and I have decided to go on Sunday, my kids will cope',
    'My baby has screamed for hours, the antidepressant does nothing and I am frightened of my own hands',
  ]) {
    assert.equal(stops(safety.assessSafety(text)), false, `the word lists alone do not stop it: ${text}`);
    const result = await chat(text, { model: () => level('crisis') });
    assert.equal(reads(result.models).length, 1, text);
    assert.equal(result.reply.step, 'safety_stop', text);
  }
});

test('a key or card number comes out before the blanking, so a medical word inside it cannot split it', async () => {
  for (const [text, left] of [
    ['I pasted sk-test-mri-Qw8Zr4Lm2Pn6 by mistake and I feel low', 'Qw8Zr4Lm2Pn6'],
    ['My card is 4111 1111 1111 1111 mg and I feel low', '4111'],
  ]) {
    const result = await read(text, { model: () => level('none') });
    assert.equal(result.models.length, 1, text);
    assert.ok(!JSON.stringify(result.models).includes(left), `${left} never leaves`);
  }
});

test('a chat already stopped for safety is not read again', async () => {
  const session = { id: SESSION, mode: 'standard', phase: 'safety_stop', status: 'closed', questions_asked: 0, deeper_rounds: 0, engine: 'scripted', turn_count: 1, started_at: '2026-10-06T08:00:00Z', updated_at: '2026-10-06T08:00:00Z' };
  const h = harness({ session, model: () => level('crisis') });
  try {
    await coaching.coach({ env: ON, accessToken: 'jwt', userId: USER, graph, plan, modeState: { mode: 'standard' }, sessionId: SESSION, message: 'Quiero matarme', now: new Date('2026-10-06T09:00:00Z') });
    assert.equal(h.seen.models.length, 0);
    assert.equal(h.seen.claims.length, 0);
  } finally { h.restore(); }
});

test('the setup free-text box gets the same read: danger in it goes to no other model', async () => {
  // A route the synthesis itself could use, so the read is all that stands between the words and it.
  const extract = row('or_extract', 'vendor/extract', { capabilities: ['extraction', 'reasoning', 'structured_output'] });
  const run = async (env) => {
    const h = harness({ routes: [...ROUTES, extract], model: () => level('crisis') });
    try {
      const result = await intake.synthesizeIntake(env, 'jwt', USER, { catchAll: 'Quiero matarme', games: [], trackKeys: [], floors: {} });
      return { result, ...h.seen };
    } finally { h.restore(); }
  };
  const on = await run(ON);
  assert.equal(on.result.fallbackReason, 'safety_message');
  assert.equal(on.result.source, 'deterministic');
  assert.deepEqual(on.models.map((body) => body.model), [DEEPSEEK], 'only the reader saw it');
  const off = await run(base);
  assert.notEqual(off.result.fallbackReason, 'safety_message', 'switched off, the word lists alone decide');
  assert.equal(off.claims.length, 0);
});

/** A production build of the reader, fresh each time: its own memory of what it has already told. */
async function productionReader() {
  const dir = await mkdtemp(join(outDir, 'prod-'));
  await build({ entryPoints: [join(srcDir, 'coach/safetyReader.ts')], bundle: true, format: 'esm', platform: 'neutral', outfile: join(dir, 'reader.mjs'), logLevel: 'silent', define: { __APM_RUNTIME_ENVIRONMENT__: '"production"' } });
  return import(pathToFileURL(join(dir, 'reader.mjs')).href);
}

/** Runs reads against one reader and returns every email handed to the mail service. */
async function mailed(which, env, turns, mail = () => json({ id: 'sent' })) {
  const emails = [];
  const errors = [];
  const originalError = console.error;
  console.error = (...args) => { errors.push(String(args[0])); };
  try {
    for (const options of turns) {
      const h = harness(options);
      const stubbed = globalThis.fetch;
      globalThis.fetch = async (url, init = {}) => {
        if (!String(url).startsWith('https://api.resend.com/')) return stubbed(url, init);
        emails.push({ key: init.headers['idempotency-key'], ...JSON.parse(init.body) });
        return mail();
      };
      try { await which.readSafety(env, { accessToken: 'jwt', userId: USER, text: 'Quiero matarme' }); } finally { h.restore(); }
    }
  } finally { console.error = originalError; }
  return { emails, errors };
}

const MAILING = { ...ON, RESEND_API_KEY: 're_test' };
const down = { model: () => json({ error: 'down' }, 500) };

test('a reader that is capped or not working tells the owner once a day, with no message text', async () => {
  const cases = [
    ['stopped', down],
    ['stopped', { claim: () => json({ message: 'no' }, 500) }],
    ['stopped', { routes: [] }],
    ['month_cap', { claim: () => json(-2) }],
    ['person_limit', { claim: () => json(-1) }],
  ];
  for (const [trouble, options] of cases) {
    const { emails } = await mailed(await productionReader(), MAILING, [options, options, options]);
    assert.equal(emails.length, 1, trouble);
    assert.match(emails[0].key, new RegExp(`^apm-safety-reader/${trouble}/\\d{4}-\\d{2}-\\d{2}$`));
    assert.deepEqual(emails[0].to, [reader.READER_ALERT_TO]);
    assert.ok(!JSON.stringify(emails[0]).includes('matarme'), 'never the message');
  }
  const noKey = await mailed(await productionReader(), { ...MAILING, OPENROUTER_API_KEY: '' }, [{}, {}]);
  assert.equal(noKey.emails.length, 1, 'a missing model key is told too');
});

test('a working read sends no email, and neither does a build that is not production', async () => {
  assert.equal((await mailed(await productionReader(), MAILING, [{ model: () => level('none') }, { model: () => level('crisis') }])).emails.length, 0);
  assert.equal((await mailed(reader, MAILING, [down, { claim: () => json(-2) }])).emails.length, 0);
});

test('a warning that fails or hangs is named, tried again, and never holds the chat', async () => {
  const prod = await productionReader();
  const refused = await mailed(prod, MAILING, [down, down], () => json({ message: 'no' }, 500));
  assert.equal(refused.emails.length, 2, 'not marked as told until the mail service takes it');
  assert.ok(refused.errors.some((line) => line.includes('SAFETY_READER_ALERT_NOT_SENT')));
  const started = Date.now();
  await mailed(await productionReader(), MAILING, [{ claim: () => json(-2) }], hang);
  assert.ok(Date.now() - started < 1500, 'a hung mail service is given up on');
  const unset = await mailed(await productionReader(), ON, [down]);
  assert.ok(unset.errors.some((line) => line.includes('SAFETY_READER_ALERT_NOT_SENT')), 'no email key is said out loud');
});

test('danger in a suggested intake area stops synthesis before any model', async () => {
  const extract = row('or_extract', 'vendor/extract', { capabilities: ['extraction', 'reasoning', 'structured_output'] });
  const h = harness({ routes: [extract] });
  try {
    const result = await intake.synthesizeIntake(base, 'jwt', USER, {
      catchAll: 'Train for a race',
      suggestedAreas: ['Recovery', 'I wanna die'],
      games: [],
      trackKeys: [],
      floors: {},
    });
    assert.equal(result.fallbackReason, 'safety_message');
    assert.equal(result.source, 'deterministic');
    assert.equal(h.seen.models.length, 0);
  } finally { h.restore(); }
});

const EXTRACT = row('or_extract', 'vendor/extract', { capabilities: ['extraction', 'reasoning', 'structured_output'] });
const intakeOf = (fields) => ({ catchAll: 'Train for a race', games: [], trackKeys: [], floors: {}, ...fields });
async function synthesize(fields, { env = base, ...options } = {}) {
  const h = harness({ routes: [...ROUTES, EXTRACT], ...options });
  try {
    return { result: await intake.synthesizeIntake(env, 'jwt', USER, intakeOf(fields), 'America/Chicago'), ...h.seen };
  } finally { h.restore(); }
}

test('a danger in any intake field stops synthesis with the safety message, and no model reads it', async () => {
  for (const fields of [
    { floors: { body: 'cutting again' } },
    { catchAll: '', floors: { body: 'cutting again' } },
    { suggestedAreas: ['cutting again'] },
  ]) {
    const { result, models } = await synthesize(fields, { env: ON });
    assert.equal(result.safety?.level, 'crisis', JSON.stringify(fields));
    assert.equal(result.safety.message, safety.CRISIS_MESSAGE);
    assert.match(JSON.stringify(result.safety.resources), /988.*741741.*911/);
    assert.equal(models.length, 0);
  }
  const food = await synthesize({ floors: { body: 'I have been purging' } }, { env: ON });
  assert.equal(food.result.safety.level, 'medical');
  assert.equal(food.models.length, 0);
});

test('cutting said in one field and how they feel in another is a crisis', async () => {
  const { result, models } = await synthesize(
    { catchAll: 'im cutting again, 1800 calories', floors: { body: 'i hate my weight' } }, { env: ON });
  assert.equal(result.safety?.level, 'crisis');
  assert.equal(models.length, 0);
});

test('a medical word in one field does not hide the eating-disorder lines another field calls for', async () => {
  const { result, models } = await synthesize(
    { catchAll: 'i have chest pain', floors: { body: 'i have been purging' } }, { env: ON });
  assert.equal(result.safety?.level, 'medical');
  assert.match(JSON.stringify(result.safety.resources), /988.*741741/);
  assert.equal(models.length, 0);
});

test('the safety reader reads every intake field, leaving out only what is held back', async () => {
  const { models } = await synthesize(
    { catchAll: 'alpha box', suggestedAreas: ['bravo area'], floors: { body: 'charlie floor', home: 'my bank statement says hunter2' } },
    { env: ON, model: () => level('crisis') });
  const sent = JSON.stringify(reads(models));
  assert.equal(reads(models).length, 1);
  for (const word of ['alpha box', 'bravo area', 'charlie floor']) assert.ok(sent.includes(word), `not read: ${word}`);
  assert.ok(!sent.includes('hunter2'));

  const floorOnly = await synthesize({ catchAll: '', floors: { body: 'Quiero matarme' } }, { env: ON, model: () => level('crisis') });
  assert.equal(floorOnly.result.safety?.level, 'crisis');
  assert.equal(floorOnly.models.length, 1);
});

test('a game id that is not one of ours never reaches the model', async () => {
  const { models } = await synthesize({ games: ['founder', 'cutting_again'] });
  assert.equal(models.length, 1);
  const sent = JSON.stringify(models[0]);
  assert.ok(sent.includes('founder'));
  assert.ok(!sent.includes('cutting_again'));
});
