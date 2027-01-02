// The early warning before members' shared voice-call allowance runs out (0125, voiceCapAlert.ts),
// on the REAL migration chain in PGlite with a fake Resend. Proves: a warning comes while one more
// call still fits; a level is told once and again after it falls back; promised minutes past the
// limit say so; the limit is $4 and grows with each paying member, never past $100; the vendor
// balance and the video plan are warned about before they bite; numbers
// that cannot be read say "couldn't check"; a failed send is tried again; no client can call it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { realChain, rejects, U } from './helpers/real-chain.mjs';

const src = (path) => fileURLToPath(new URL(`../src/${path}`, import.meta.url));
const NOW = new Date();
const env = {
  SUPABASE_URL: 'https://sb.test', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', SUPABASE_SECRET_KEY: 'sb_secret_test',
  RESEND_API_KEY: 're_test', COACH_LIVE_VOICE_ENABLED: 'true', COACH_PROVIDER_CAPS_MICROUSD: '{"tavus":22000000}',
};

let h; let LIMITS; let mod; let envMod; let liveCalls; let voiceMod; let NOTICE; let devMod; let entry; let outDir;
const realFetch = globalThis.fetch;
const realError = console.error; const realLog = console.log;
let logged = [];

test.before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'apm-voice-cap-'));
  const common = { bundle: true, format: 'esm', platform: 'neutral', logLevel: 'silent' };
  await build({ ...common, entryPoints: { alert: src('coach/voiceCapAlert.ts'), calls: src('coach/liveCalls.ts'), voice: src('voice.ts'), entry: src('entry.ts'), env: src('env.ts'), policy: fileURLToPath(new URL('../../../packages/policy/src/personas.ts', import.meta.url)) }, outdir: join(outDir, 'prod'), define: { __APM_RUNTIME_ENVIRONMENT__: '"production"' } });
  await build({ ...common, entryPoints: { alert: src('coach/voiceCapAlert.ts') }, outdir: join(outDir, 'dev') });
  mod = await import(pathToFileURL(join(outDir, 'prod/alert.js')).href);
  liveCalls = await import(pathToFileURL(join(outDir, "prod/calls.js")).href);
  voiceMod = await import(pathToFileURL(join(outDir, 'prod/voice.js')).href);
  envMod = await import(pathToFileURL(join(outDir, 'prod/env.js')).href);
  const policy = await import(pathToFileURL(join(outDir, 'prod/policy.js')).href);
  NOTICE = policy.COACH_LIVE_NOTICE_VERSION;
  LIMITS = policy.COACH_MEDIA_LIMITS;
  entry = (await import(pathToFileURL(join(outDir, 'prod/entry.js')).href)).default;
  devMod = await import(pathToFileURL(join(outDir, 'dev/alert.js')).href);
  h = await realChain();
});
test.after(async () => { if (outDir) await rm(outDir, { recursive: true, force: true }); });
test.beforeEach(async () => {
  await h.admin('delete from public.coach_media_usage_events');
  await h.admin('delete from private.coach_provider_spend');
  await h.admin('delete from private.coach_live_calls');
  await h.admin('delete from private.coach_provider_spend');
  await h.admin('delete from public.coach_addon_entitlements');
  await h.admin('delete from public.subscription_entitlements');
  await h.admin(`delete from public.audit_events where event_type in ('coach.voice_cap_alert','coach.voice_cap_rearm')`);
  logged = [];
  console.error = (...args) => logged.push(args.join(' '));
  console.log = () => {};
});
test.afterEach(() => { globalThis.fetch = realFetch; console.error = realError; console.log = realLog; });

/** Supabase (routed to PGlite as service_role) + Resend (recorded). `down` names RPCs that fail.
 * `credits` is what ElevenLabs says is left; null means the balance read fails. */
function fake({ resendStatus = 200, rpc, down = [], vendor, credits = 10_000_000, account = {} } = {}) {
  const emails = [];
  const outbound = [];
  const fetcher = async (url, init) => {
    const href = String(url);
    outbound.push(`${init?.method ?? 'GET'} ${href}`);
    if (href === 'https://api.resend.com/emails') {
      emails.push({ ...JSON.parse(init.body), key: init.headers['idempotency-key'] });
      return new Response('{"id":"re_1"}', { status: resendStatus });
    }
    if (href === 'https://api.elevenlabs.io/v1/user/subscription') {
      return credits === null ? new Response('{}', { status: 500 })
        : new Response(JSON.stringify({ character_count: 100, character_limit: 100 + credits, ...account }), { status: 200 });
    }
    if (vendor && href.startsWith('https://api.elevenlabs.io/')) return vendor(href);
    const fn = href.match(/\/rest\/v1\/rpc\/(\w+)$/)?.[1];
    if (!fn) return new Response('{}', { status: 404 });
    if (rpc) return rpc(fn);
    if (down.includes(fn)) return new Response('{"message":"down"}', { status: 500 });
    const args = JSON.parse(init.body || '{}');
    const names = Object.keys(args);
    try {
      const r = await h.service(`select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as r`, names.map((n) => args[n]));
      return new Response(JSON.stringify(r.rows[0].r), { status: 200 });
    } catch (error) {
      return new Response(JSON.stringify({ message: String(error.message) }), { status: 400 });
    }
  };
  globalThis.fetch = fetcher;
  return { emails, fetcher, outbound };
}
const run = (f, extra = {}, at = NOW) => mod.runVoiceCapAlert({ ...env, ...extra }, at, f.fetcher);

const spend = (microUsd, daysAgo = 0) =>
  h.admin(`insert into private.coach_provider_spend (provider, cost_microusd, created_at) values ('elevenlabs', $1, now() - make_interval(days => $2))`, [microUsd, daysAgo]);
const age = (days) => h.admin(`update private.coach_provider_spend set created_at = created_at - make_interval(days => $1)`, [days]);
const day = (daysFromNow) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.now() + daysFromNow * 86_400_000));

let people = 0;
/** A member row as billing would leave it. Active + a store or web provider + production is a PAYING one. */
async function member({ addon, plan, coach = false, status = 'active', provider = 'web', billing = 'production', issue = false, ends = 30 }) {
  people += 1;
  const id = U(500 + people);
  await h.admin('insert into auth.users (id, email) values ($1, $2)', [id, `member${people}@example.test`]);
  if (addon) await h.admin(`insert into public.coach_addon_entitlements (user_id, status, provider, billing_environment, billing_issue_at, current_period_end) values ($1, $2, $3, $4, case when $5 then now() end, now() + make_interval(days => $6))`, [id, status, provider, billing, issue, ends]);
  // Sign-up already gave them a free row; a purchase updates it.
  if (plan) await h.admin(`update public.subscription_entitlements set plan = $2, status = $3, provider = $4, includes_virtual_coach = $5, billing_environment = $6, billing_issue_at = case when $7 then now() end, current_period_end = now() + make_interval(days => $8) where user_id = $1`, [id, plan, status, provider, coach, billing, issue, ends]);
  return id;
}
/** Can call, pays nothing: a plan set by hand. Keeps the $4 limit. */
const handSet = () => member({ plan: 'autopilot', provider: null });
const budget = async () => (await h.service('select public.apm_service_coach_voice_budget() as r')).rows[0].r;
const paying = async () => { const b = await budget(); return b.coach + b.autopilot > 0; };
const capNow = async () => envMod.coachProviderCapMicroUsd({}, 'elevenlabs', await budget());
const FULL_CALL = 1_800_000; // 900 s x $0.002
const monthStart = (offset = 0) => new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + offset, 1));
/** The day this month's voice-call use leaves the limit. */
const NEXT_MONTH = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(monthStart(1));
const spendAt = (provider, microUsd, at) =>
  h.admin('insert into private.coach_provider_spend (provider, cost_microusd, created_at) values ($1, $2, $3)', [provider, microUsd, at.toISOString()]);
const note = (userId, microUsd, at = new Date()) =>
  h.service(`insert into public.coach_media_usage_events (user_id, kind, provider, units, cost_microusd, created_at) values ($1, 'voice_note', 'elevenlabs', 100, $2, $3)`, [userId, microUsd, at.toISOString()]);
const VIDEO_CALL = 2_750_400; // 900 s x $0.003056
const NO_ADVICE = /what to add|raise|top up|upgrade|you (should|need|can)|buy \$|add \$/i;

test('two full calls fit in $4: the warning comes while one still fits, before anyone is refused', async () => {
  await handSet();
  const f = fake();
  assert.deepEqual((await run(f)).emailed, [], 'two full calls still fit');
  await spend(FULL_CALL);
  assert.deepEqual((await run(f)).emailed, ['calls_full', 'calls_cindy'], 'one more of either fits, the one after would be refused');
  assert.match(f.emails[0].subject, /nearly out/);
  assert.match(f.emails[0].text, /Full 15-minute calls \(Virtual AI Coach\) left: 1\./);
  assert.doesNotMatch(f.emails[0].text, /Refused now/);
  assert.deepEqual(f.emails[0].to, ['seq.taylor@gmail.com']);
  assert.deepEqual((await run(f, {}, new Date(NOW.getTime() + 86_400_000))).emailed, [], 'told once');
});

test('the shorter call warns too, with the reopen date read from the records and no advice', async () => {
  await handSet();
  await spendAt('elevenlabs', 2_500_000, monthStart());
  await spend(1_500_000);
  const f = fake();
  assert.deepEqual((await run(f)).emailed, ['calls_full', 'calls_cindy']);
  const [mail] = f.emails;
  assert.match(mail.subject, /being refused/);
  assert.match(mail.text, /is \$4 per calendar month \(UTC\), about 33 minutes in total\. Calls have used \$4\./);
  assert.ok(mail.text.includes(`Refused now. They reopen on ${NEXT_MONTH} (UTC).`), mail.text);
  assert.ok(mail.text.includes(`This month's recorded use drops off on ${NEXT_MONTH} (UTC).`), mail.text);
  assert.match(mail.text, /Buying ElevenLabs credit does not reopen these calls; this is the app's own limit\./);
  assert.match(mail.text, /No coach voice notes are on record this month\.\nElevenLabs balance: about \$[0-9.]+\./);
  assert.doesNotMatch(mail.text, /31 days/);
  assert.doesNotMatch(mail.text, NO_ADVICE);
  assert.doesNotMatch(mail.text, /\$9|couldn't check|@example\.test|00000000-0000/i);
});

test('once use falls back the level is armed again: warning, the month turns, a new run-out sends again', async () => {
  await handSet();
  await spend(FULL_CALL);
  const f = fake();
  assert.deepEqual((await run(f)).emailed, ['calls_full', 'calls_cindy']);
  await age(32); // that use is now in an earlier month
  assert.deepEqual((await run(f)).emailed, []);
  await spend(FULL_CALL);
  assert.deepEqual((await run(f)).emailed, ['calls_full', 'calls_cindy']);
  assert.equal(f.emails.length, 2);
  assert.notEqual(f.emails[1].key, f.emails[0].key, 'the same day, but Resend must not swallow it');
});

test('a limit of 0 with calls refused sends a notice', async () => {
  await handSet();
  const f = fake();
  assert.deepEqual((await run(f, { COACH_PROVIDER_CAPS_MICROUSD: '{"elevenlabs":0}' })).emailed, ['calls_full', 'calls_cindy', 'oversold']);
  assert.match(f.emails[0].subject, /being refused/);
  assert.match(f.emails[0].text, /is \$0 per calendar month \(UTC\)/);
  assert.match(f.emails[0].text, /smaller than one such call holds, so none reopen/);
});

test('promised minutes past the limit count trial and hand-set members', async () => {
  for (const who of [{ addon: true, status: 'trialing' }, { plan: 'autopilot', coach: true, provider: null }]) {
    await h.admin('delete from public.coach_addon_entitlements');
    await h.admin('delete from public.subscription_entitlements');
    await h.admin(`delete from public.audit_events where event_type in ('coach.voice_cap_alert','coach.voice_cap_rearm')`);
    await member(who);
    const f = fake();
    assert.deepEqual((await run(f)).emailed, ['oversold'], JSON.stringify(who));
    assert.match(f.emails[0].text, /Minutes promised to them: 60, more than the limit covers\./);
    assert.match(f.emails[0].text, /is \$4 per calendar month \(UTC\)/);
  }
});

test('one and two Autopilot members are counted whenever their minutes exceed the limit', async () => {
  await handSet();
  const low = { COACH_PROVIDER_CAPS_MICROUSD: '{"elevenlabs":1700000}' };
  assert.ok((await run(fake(), low)).emailed.includes('oversold'), 'one member, 15 minutes, $1.70');
  await h.admin(`delete from public.audit_events where event_type in ('coach.voice_cap_alert','coach.voice_cap_rearm')`);
  await handSet();
  assert.ok(!(await run(fake())).emailed.includes('oversold'), 'two members, 30 minutes, fit in $4');
  await handSet();
  assert.ok((await run(fake())).emailed.includes('oversold'), 'three do not');
});

test('who is paying comes from our own billing rows: trial, hand-set, sandbox, failed renewal and ended plans do not count', async () => {
  await member({ addon: true, status: 'trialing' });
  await member({ addon: true, provider: null });
  await member({ addon: true, billing: 'sandbox' });
  await member({ addon: true, issue: true });
  await member({ addon: true, status: 'cancelled' });
  await member({ addon: true, ends: -1 });
  await member({ plan: 'life_os', coach: true });
  await member({ plan: 'autopilot', coach: true, status: 'trialing' });
  await member({ plan: 'autopilot', coach: true, provider: null });
  await member({ plan: 'autopilot', coach: true, billing: 'sandbox' });
  assert.equal(await paying(), false);
  for (const who of [{ addon: true }, { addon: true, provider: 'app_store', billing: null }, { plan: 'autopilot', coach: true, provider: 'google_play' }]) {
    const id = await member(who);
    assert.equal(await paying(), true, JSON.stringify(who));
    await h.admin('delete from public.coach_addon_entitlements where user_id = $1', [id]);
    await h.admin('delete from public.subscription_entitlements where user_id = $1', [id]);
  }
});

test('each paying member adds their own amount once; lapsed, refunded, review and sandbox accounts add nothing', async () => {
  assert.deepEqual(await budget(), { coach: 0, autopilot: 0, noteMicroUsd: 0, openCalls: 0 });
  assert.equal(await capNow(), 4_000_000, 'nobody paying: today\'s limit');
  await member({ addon: true });
  assert.equal(await capNow(), 11_200_000);
  await member({ plan: 'autopilot', coach: true, provider: 'app_store' });
  assert.equal(await capNow(), 18_400_000);
  await member({ plan: 'autopilot' });
  assert.equal(await capNow(), 20_200_000);
  await member({ plan: 'autopilot', addon: true });
  assert.equal(await capNow(), 27_400_000, 'a coach add-on on Autopilot is one coach member, not two members');
  await member({ addon: true, ends: -1 }); // lapsed
  await member({ addon: true, status: 'expired' }); // refunded: the billing event ends the row
  await member({ plan: 'autopilot', billing: 'sandbox' });
  await member({ plan: 'autopilot', provider: null });
  const reviewer = await member({ addon: true });
  await h.admin(`insert into private.beta_allowlist (email, granted_until, review_plan) select lower(email), now() + interval '30 days', 'autopilot' from auth.users where id = $1`, [reviewer]);
  assert.equal(await capNow(), 27_400_000);
  await h.admin('delete from private.beta_allowlist where email like \'member%\'');
});

test('$100 a month is the ceiling for all voice, whatever the member count or config says', async () => {
  assert.equal(envMod.coachProviderCapMicroUsd({}, 'elevenlabs', { coach: 13, autopilot: 1 }), 99_400_000);
  assert.equal(envMod.coachProviderCapMicroUsd({}, 'elevenlabs', { coach: 14, autopilot: 0 }), 100_000_000);
  assert.equal(envMod.coachProviderCapMicroUsd({ COACH_PROVIDER_CAPS_MICROUSD: '{"elevenlabs":900000000}' }, 'elevenlabs', { coach: 5000, autopilot: 5000 }), 100_000_000);
  for (let i = 0; i < 20; i += 1) await member({ addon: true });
  assert.equal(await capNow(), 100_000_000);
  await spend(100_000_000);
  const f = fake();
  await run(f);
  assert.match(f.emails[0].text, /is \$100 per calendar month \(UTC\)/);
});

test('a balance smaller than what the limit still allows is warned once, and nothing is bought', async () => {
  await member({ addon: true }); // limit $11.20
  const low = { credits: 37_388 }; // what the account held on 1 Jan 2027: about $3 at the sourced price
  const f = fake(low);
  assert.deepEqual((await run(f)).emailed, ['balance_low']);
  assert.match(f.emails[0].subject, /balance is lower than the voice limit/);
  assert.match(f.emails[0].text, /balance is about \$2\.99; the limit still allows \$11\.20 of calls this month\. Nothing was bought/);
  // The only thing ever said to ElevenLabs is the balance read: no top-up, no plan change.
  assert.deepEqual(f.outbound.filter((r) => new URL(r.split(' ')[1]).hostname.split('.').slice(-2).join('.') === 'elevenlabs.io'), ['GET https://api.elevenlabs.io/v1/user/subscription']);
  const blind = fake({ credits: null });
  assert.deepEqual((await run(blind)).emailed, ['unreadable']);
  assert.match(blind.emails[0].subject, /couldn't check the ElevenLabs balance/);
  assert.deepEqual((await run(fake(low))).emailed, [], 'an unread balance did not re-arm the warning');
  assert.deepEqual((await run(fake())).emailed, [], 'topped up');
  assert.deepEqual((await run(fake(low))).emailed, ['balance_low'], 'low again is told again');
});

test('a balance that covers what is left says nothing', async () => {
  assert.deepEqual((await run(fake({ credits: 50_500 }))).emailed, [], '$4.04 covers the $4 limit');
});

test('ElevenLabs usage billing being on is warned once; off or not said is not warned', async () => {
  for (const account of [{ max_credit_limit_extension: 0, current_overage: { amount: '0' } }, {}]) {
    assert.deepEqual((await run(fake({ account }))).emailed, [], JSON.stringify(account));
  }
  for (const account of [{ max_credit_limit_extension: 10_000 }, { max_credit_limit_extension: 'unlimited' }, { max_credit_limit_extension: 0, current_overage: { amount: '1.20' } }]) {
    await h.admin(`delete from public.audit_events where event_type in ('coach.voice_cap_alert','coach.voice_cap_rearm')`);
    const f = fake({ account });
    assert.deepEqual((await run(f)).emailed, ['overage_on'], JSON.stringify(account));
    assert.equal(f.emails[0].subject, 'A Player Mode: ElevenLabs usage billing is on');
    assert.match(f.emails[0].text, /it can charge past the balance without a top-up\. Nothing was changed/);
    assert.deepEqual((await run(f)).emailed, [], 'told once');
  }
});

test('the second paying coach member is warned that the video plan is full at the third', async () => {
  const video = { COACH_LIVE_VIDEO_ENABLED: 'true' };
  await member({ addon: true });
  assert.deepEqual((await run(fake(), video)).emailed, []);
  await member({ addon: true });
  assert.deepEqual((await run(fake())).emailed, [], 'video off: no video plan to fill');
  const f = fake();
  assert.deepEqual((await run(f, video)).emailed, ['video_plan_full']);
  assert.match(f.emails[0].subject, /video plan is full/);
  assert.match(f.emails[0].text, /sold 120 live minutes a month and the video plan \(Tavus Starter\) holds 120/);
  assert.match(f.emails[0].text, /not changed without your yes/);
  // With the count unread the limit really is $4, so the promised minutes no longer fit: say so.
  const unread = fake({ down: ['apm_service_coach_voice_budget'] });
  assert.deepEqual((await run(unread, video)).emailed, ['oversold']);
  assert.match(unread.emails[0].text, /couldn't check/i);
  assert.deepEqual((await run(fake(), video)).emailed, [], 'an unread count did not re-arm it');
});

test('the first paying coach member raises the limit by $7.20, the email shows it, and the last one leaving brings back $4', async () => {
  await handSet();
  await spend(FULL_CALL);
  const f = fake();
  assert.deepEqual((await run(f)).emailed, ['calls_full', 'calls_cindy']);
  const id = await member({ addon: true });
  assert.deepEqual((await run(f)).emailed, [], 'at $11.20 nothing is nearly out');
  await spend(5_900_000);
  assert.deepEqual((await run(f)).emailed, ['calls_full'], 'armed again by the higher limit');
  assert.match(f.emails[1].text, /is \$11\.20 per calendar month \(UTC\), about 93 minutes in total\. Calls have used \$7\.70\./);
  await h.admin(`update public.coach_addon_entitlements set status = 'expired' where user_id = $1`, [id]);
  assert.deepEqual((await run(f)).emailed, ['calls_cindy'], 'back to $4, so the short call is refused too');
  assert.match(f.emails[2].text, /is \$4 per calendar month \(UTC\)/);
});

test('no config takes the voice limit above what paying members add, or above $4 with nobody paying', async () => {
  await handSet();
  await spend(11_200_000);
  const high = { COACH_PROVIDER_CAPS_MICROUSD: '{"elevenlabs":20000000}' };
  const unpaid = fake();
  await run(unpaid, high);
  assert.match(unpaid.emails[0].text, /is \$4 per calendar month \(UTC\)/);
  await h.admin(`delete from public.audit_events where event_type in ('coach.voice_cap_alert','coach.voice_cap_rearm')`);
  await member({ addon: true });
  const f = fake();
  await run(f, high);
  assert.match(f.emails[0].text, /is \$11\.20 per calendar month \(UTC\)/);
  assert.match(f.emails[0].text, /Refused now/);
});

test('12 paying coach members: the owner is warned once, before the $100 ceiling stops covering every 60 minutes', async () => {
  const ids = [];
  for (let i = 0; i < 11; i += 1) ids.push(await member({ addon: true }));
  const f = fake();
  const told = async () => (await run(f)).emailed.includes('coach_near_ceiling');
  assert.equal(await told(), false, '11 is not yet');
  ids.push(await member({ addon: true }));
  assert.equal(await told(), true);
  const mail = f.emails.at(-1);
  assert.match(mail.subject, /^A Player Mode: 12 paying coach members, close to the \$100 voice ceiling$/);
  assert.match(mail.text, /12 paying Virtual AI Coach members\. Each is promised 60 live voice minutes a month/);
  assert.match(mail.text, /covers about 833 minutes of calls, so with 14 paying coach members not every promised minute can be covered/);
  assert.doesNotMatch(mail.text, NO_ADVICE);
  assert.equal(await told(), false, 'told once');
  // A count that cannot be read neither ends the warning nor arms it again.
  assert.equal((await run(fake({ down: ['apm_service_coach_voice_budget'] }))).emailed.includes('coach_near_ceiling'), false);
  assert.equal(await told(), false, 'an unreadable count did not re-arm it');
  await h.admin(`update public.coach_addon_entitlements set status = 'expired' where user_id = $1`, [ids[0]]);
  assert.equal(await told(), false, 'back to 11');
  await member({ addon: true });
  assert.equal(await told(), true, 'armed again once it had fallen back');
});

test('when the paying-member count fails the limit falls back to $4 and the email says it couldn\'t check', async () => {
  await member({ addon: true });
  await spend(FULL_CALL);
  const f = fake({ down: ['apm_service_coach_voice_budget'] });
  assert.ok((await run(f)).emailed.includes('calls_full'));
  assert.match(f.emails[0].text, /is \$4 per calendar month \(UTC\)/);
  assert.match(f.emails[0].text, /Couldn't check who is paying, so the base limit is the one in force\./);
});

/** The call itself, as liveCalls.ts opens it: the real database function with the limit passed in. */
let calls = 0;
async function openVoice(userId, cap) {
  calls += 1;
  const n = calls;
  await h.service(`select public.apm_service_coach_ensure_monthly_grant($1, to_char(now() at time zone 'UTC', 'YYYY-MM'), 3600)`, [userId]);
  const r = await h.service(`select public.apm_service_coach_open_live_call_drawing($1, $2, 'elevenlabs', 'voice', 'cindy_mercer', $3, 900, 2000, 0, $4, 31, 50, null, null, null, null) as r`,
    [U(700 + n), userId, `cap-request-${n}-0000`, cap]);
  return { callId: U(700 + n), ...r.rows[0].r };
}

test('exactly the limit is reached and no further; a call in progress when the last coach member leaves is not cut off', async () => {
  const payer = await member({ addon: true });
  const other = await handSet();
  await spend(11_200_000 - FULL_CALL);
  const running = await openVoice(payer, 11_200_000);
  assert.deepEqual([running.opened, running.reservedSeconds], [true, 900], 'the last call takes the limit to exactly $11.20');
  assert.equal((await openVoice(other, 11_200_000)).reason, 'provider_cap');
  await h.admin(`update public.coach_addon_entitlements set status = 'expired' where user_id = $1`, [payer]);
  assert.equal(await paying(), false);
  assert.equal((await openVoice(other, 4_000_000)).reason, 'provider_cap', 'no new call at $4');
  const row = (await h.admin('select status, reserved_seconds from private.coach_live_calls where call_id = $1', [running.callId])).rows[0];
  assert.deepEqual([row.status, row.reserved_seconds], ['opening', 900], 'the running call keeps its full length');
  const done = (await h.service(`select public.apm_service_coach_settle_live_call($1, 900, 900, $2, 'test') as r`, [running.callId, FULL_CALL])).rows[0].r;
  assert.equal(done.settled, true);
});

const GOOD_STATUS = { usedMicroUsd: 0, promisedSeconds: 0, members: 0, sent: [], rearmed: 0, drops: [], noteMicroUsd: 0, videoUsedMicroUsd: 0, videoDrops: [] };

test('numbers that cannot be read say "couldn\'t check", once a day, never fine', async () => {
  for (const rpc of [
    () => new Response('{"message":"down"}', { status: 500 }),
    () => new Response(JSON.stringify({ ...GOOD_STATUS, usedMicroUsd: null }), { status: 200 }),
    () => new Response(JSON.stringify({ ...GOOD_STATUS, noteMicroUsd: undefined }), { status: 200 }),
    () => new Response(JSON.stringify({ ...GOOD_STATUS, videoUsedMicroUsd: undefined }), { status: 200 }),
    () => new Response(JSON.stringify({ ...GOOD_STATUS, videoDrops: [{ microUsd: 1, at: 'soon' }] }), { status: 200 }),
    () => { throw new Error('network'); },
  ]) {
    logged = [];
    const f = fake({ rpc });
    const out = await run(f);
    assert.equal(out.status, 'unreadable');
    assert.deepEqual(out.emailed, ['unreadable']);
    await run(f);
    assert.equal(f.emails[0].key, `apm-voice-cap/unreadable/${NOW.toISOString().slice(0, 10)}`);
    assert.deepEqual(f.emails[1], f.emails[0], 'same key and same body, so Resend sends it once');
    assert.match(f.emails[0].subject, /couldn't check/);
    assert.ok(logged.some((line) => line.includes('VOICE_CAP_UNREADABLE')));
  }
});

test('a send that fails is not marked as told, so the next tick tries again', async () => {
  await handSet();
  await spend(FULL_CALL);
  const down = fake({ resendStatus: 500 });
  const out = await run(down);
  assert.deepEqual([out.emailed, out.failed], [[], ['calls_full', 'calls_cindy']]);
  assert.ok(logged.some((line) => line.includes('VOICE_CAP_ALERT_NOT_SENT')));
  const noKey = fake();
  assert.deepEqual((await run(noKey, { RESEND_API_KEY: undefined })).failed, ['calls_full', 'calls_cindy']);
  assert.equal(noKey.emails.length, 0);
  assert.deepEqual((await run(fake())).emailed, ['calls_full', 'calls_cindy']);
});

test('nothing is sent outside production or with live voice off', async () => {
  await handSet();
  await spend(3_500_000);
  const f = fake();
  assert.equal((await devMod.runVoiceCapAlert(env, NOW, f.fetcher)).reason, 'not_production');
  assert.equal((await run(f, { COACH_LIVE_VOICE_ENABLED: 'false' })).reason, 'live_voice_off');
  assert.equal(f.emails.length, 0);
});

test('the Worker cron runs the check', async () => {
  await handSet();
  await spend(FULL_CALL);
  const f = fake();
  const waits = [];
  await entry.scheduled({ scheduledTime: NOW.getTime(), cron: '*/15 * * * *' }, env, { waitUntil: (p) => waits.push(p) });
  await Promise.allSettled(waits);
  assert.equal(f.emails.filter((m) => /voice calls are nearly out/.test(m.subject)).length, 1);
});

test('no client can read the numbers or mark a warning as sent', async () => {
  for (const role of ['anon', 'authenticated']) {
    await rejects(h.asRole(role, U(1), 'select public.apm_service_coach_voice_cap_status(31, 3600, 900)'), /permission denied/);
    await rejects(h.asRole(role, U(1), `select public.apm_service_coach_voice_cap_mark(array['calls_full'], false)`), /permission denied/);
    await rejects(h.asRole(role, U(1), 'select public.apm_service_coach_paying_member_exists()'), /permission denied/);
    await rejects(h.asRole(role, U(1), 'select public.apm_service_coach_voice_budget()'), /permission denied/);
  }
});

const COACH_ENV = {
  ...env, ELEVENLABS_API_KEY: 'xi_test', ELEVENLABS_WEBHOOK_SECRET: 'whsec_test_0123456789abcdef',
  ELEVENLABS_AGENT_MAP: JSON.stringify({ cindy_mercer: { agentId: 'agent_cindy' } }),
  PAID_CALL_LIMITER: { limit: async () => ({ success: true }) },
};

/** ElevenLabs: the agent's own call limit (null = the read fails) and the call tokens. */
function elevenLabs(agentMax, bursting = false) {
  const asked = [];
  const vendor = (href) => {
    asked.push(href);
    if (href.includes('/convai/agents/')) {
      return agentMax === null ? new Response('{}', { status: 500 }) : new Response(JSON.stringify({ conversation_config: { conversation: { max_duration_seconds: agentMax } }, platform_settings: { call_limits: { bursting_enabled: bursting } } }), { status: 200 });
    }
    return new Response(JSON.stringify({ token: 'tok_'.padEnd(40, 'x'), conversation_id: `conv_${asked.length}` }), { status: 200 });
  };
  return { asked, vendor };
}

/** A member who can make calls, starting one through the real start path. */
async function startVoice(f) {
  const userId = await handSet();
  assert.equal((await liveCalls.acceptLiveNotice(COACH_ENV, userId, NOTICE)).ok, true);
  return liveCalls.startLiveCall({ env: COACH_ENV, userId, accessTier: 'cindy_only', callMode: 'voice', clientRequestId: `req-${userId}`, operatingMode: 'balanced', callbackUrl: 'https://api.test/cb', fetcher: f.fetcher });
}

test('seven starts with every call running as long as ElevenLabs lets it never pass the limit', async () => {
  // 600: the read is used. 900: the longest. null: unreadable, so the longest is held. Bursting on, or
  // unreadable, holds every call beside another at double.
  for (const [agentMax, open, bursting] of [[900, 6, false], [null, 3, false], [600, 7, false], [900, 3, true]]) {
    await h.admin('delete from public.coach_addon_entitlements');
    await h.admin('delete from private.coach_live_calls');
    await h.admin('delete from private.coach_provider_spend');
    logged = [];
    await member({ addon: true }); // one paying member, so the limit is $11.20
    const f = fake({ vendor: elevenLabs(agentMax, bursting).vendor });
    const results = [];
    for (let i = 0; i < 7; i += 1) results.push(await startVoice(f));
    assert.equal(results.filter((r) => r.ok).length, open, `agent limit ${agentMax}: ${JSON.stringify(results.at(-1))}`);
    assert.equal(logged.some((line) => line.includes('VOICE_AGENT_LIMIT_UNREADABLE')), agentMax === null);
    const ran = agentMax ?? 900;
    for (const r of results.filter((x) => x.ok)) {
      await h.service(`select public.apm_service_coach_settle_live_call($1, 600, $2, $3, 'test')`, [r.callId, ran, ran * 2000]);
    }
    const spent = Number((await h.admin(`select sum(cost_microusd) as c from private.coach_provider_spend where provider = 'elevenlabs'`)).rows[0].c);
    assert.equal(spent, open * ran * 2000);
    assert.ok(spent <= 11_200_000, `spent ${spent}`);
  }
});

test('only a running call counts as open: one beside it is held double, one after it is ended is not', async () => {
  await member({ addon: true });
  const newest = async () => Number((await h.admin('select reserve_microusd from private.coach_live_calls order by created_at desc, reserve_microusd desc limit 1')).rows[0].reserve_microusd);
  const f = fake({ vendor: elevenLabs(900, true).vendor });
  const opened = async () => assert.equal((await startVoice(f)).ok, true);
  await opened();
  assert.equal(await newest(), 900 * 2000);
  await opened();
  assert.equal(await newest(), 900 * 4000);
  await h.admin(`update private.coach_live_calls set status = 'closing', created_at = now() - interval '1 minute'`);
  await opened();
  assert.equal(await newest(), 900 * 2000);
});

test('an agent that would let a call run past 15 minutes gets no call at all', async () => {
  await member({ addon: true });
  const eleven = elevenLabs(901);
  const out = await startVoice(fake({ vendor: eleven.vendor }));
  assert.equal(out.ok, false);
  assert.equal(eleven.asked.some((href) => href.includes('token')), false, 'no call token was asked for');
  assert.ok(logged.some((line) => line.includes('VOICE_AGENT_TOO_LONG')));
  assert.equal((await h.admin('select count(*)::int as n from private.coach_live_calls')).rows[0].n, 0);
});

test('a free trial or a free period is not a paying member: the limit stays $4', async () => {
  const userId = await member({});
  let n = 0;
  const event = (type, extra) => ({
    id: `trial-${userId}-${(n += 1)}`, type, app_user_id: userId, product_id: 'apm_web_coach_monthly', store: 'RC_BILLING',
    environment: 'PRODUCTION', event_timestamp_ms: Date.now() + n * 1000, expiration_at_ms: Date.now() + 30 * 86_400_000, ...extra,
  });
  const apply = (e) => h.service('select public.apm_service_billing_apply_event($1::jsonb, false) as r', [JSON.stringify(e)]).then((r) => r.rows[0].r);
  assert.equal((await apply(event('INITIAL_PURCHASE', { period_type: 'TRIAL' }))).outcome, 'applied');
  assert.equal((await h.admin('select status from public.coach_addon_entitlements where user_id = $1', [userId])).rows[0].status, 'active', 'the store calls a trial active');
  assert.equal(await paying(), false);
  assert.equal((await apply(event('RENEWAL', { period_type: 'NORMAL' }))).outcome, 'applied');
  assert.equal(await paying(), true);
  await apply(event('RENEWAL', { period_type: 'PROMOTIONAL' }));
  assert.equal(await paying(), false);
  // A sandbox event never speaks for the real subscription.
  await apply(event('RENEWAL', { period_type: 'NORMAL' }));
  await apply(event('RENEWAL', { period_type: 'TRIAL', environment: 'SANDBOX' }));
  assert.equal(await paying(), true);
});

test('voice calls count the calendar month (UTC) in the real open path; video keeps the last 31 days', async () => {
  const caller = await handSet();
  const before = new Date(monthStart().getTime() - 1000);
  await spendAt('elevenlabs', 4_000_000, before);
  await spendAt('tavus', 5_000_000, before);
  const status = (await h.service('select public.apm_service_coach_voice_cap_status(31, 3600, 900) as r')).rows[0].r;
  assert.deepEqual([status.usedMicroUsd, status.videoUsedMicroUsd], [0, 5_000_000]);
  assert.equal((await openVoice(caller, 4_000_000)).opened, true, 'last month refuses nobody this month');
  await h.admin('delete from private.coach_live_calls');
  await spendAt('elevenlabs', 4_000_000, monthStart());
  assert.equal((await openVoice(caller, 4_000_000)).reason, 'provider_cap', 'the 1st at 00:00 UTC is this month');
});

test('voice notes never use the calls limit: the owner is told how much they spent, and calls stay open', async () => {
  const caller = await handSet();
  await note(caller, 3_000_000, new Date(monthStart().getTime() - 1000));
  await note(caller, 9_000_000);
  const f = fake();
  assert.deepEqual((await run(f)).emailed, [], '$9 of notes, and both $4 calls still fit');
  await spend(FULL_CALL);
  assert.deepEqual((await run(f)).emailed, ['calls_full', 'calls_cindy']);
  const [mail] = f.emails;
  assert.match(mail.text, /Calls have used \$1\.80\./);
  assert.match(mail.text, /Full 15-minute calls \(Virtual AI Coach\) left: 1\./);
  assert.match(mail.text, /Coach voice notes spend the same credit: \$9 so far this month\. Notes do not count against this limit\. Calls and notes together stop at \$100 a month\./);
  assert.doesNotMatch(mail.text, NO_ADVICE);
  assert.deepEqual((await run(f)).emailed, [], 'told once');
  // Near the ceiling the notes do take room from calls, and the email says how much is left.
  await note(caller, 88_000_000);
  await h.admin(`delete from public.audit_events where event_type in ('coach.voice_cap_alert','coach.voice_cap_rearm')`);
  const full = fake();
  assert.deepEqual((await run(full)).emailed, ['calls_full', 'calls_cindy']);
  assert.match(full.emails[0].text, /Calls and notes together stop at \$100 a month, which leaves calls \$1\.20\./);
});

/** The call gate as liveCalls.ts reaches it: the real budget read, the limit env.ts works out, the real open. */
async function openVoiceAsTheWorkerDoes(userId) {
  const read = await budget();
  return openVoice(userId, envMod.coachCallOpenCapMicroUsd({}, 'elevenlabs', read, read.noteMicroUsd));
}
const settleAt = (call, seconds, microUsd) =>
  h.service(`select public.apm_service_coach_settle_live_call($1, $2, $2, $3, 'test') as r`, [call.callId, seconds, microUsd]);

test('a sole coach member who sent the most notes still gets all 60 call minutes; calls and notes never pass $100', async () => {
  const payer = await member({ addon: true });
  const dailyNotes = LIMITS.voiceNotesPerDay.full_coach * LIMITS.voiceNoteMaxChars * voiceMod.VOICE_NOTE_MICROUSD_PER_CHAR * 31;
  assert.ok(dailyNotes > 11_200_000, `the most notes (${dailyNotes}) is more than the whole calls limit`);
  await note(payer, dailyNotes);
  for (let i = 0; i < 4; i += 1) {
    const call = await openVoiceAsTheWorkerDoes(payer);
    assert.deepEqual([call.opened, call.reservedSeconds], [true, 900], `call ${i + 1}: ${JSON.stringify(call)}`);
    await settleAt(call, 900, FULL_CALL);
  }
  // The calls limit is still $11.20 of calls, not $11.20 plus anything the notes left over.
  const other = await handSet();
  const more = [];
  for (let i = 0; i < 3; i += 1) {
    const call = await openVoiceAsTheWorkerDoes(other);
    more.push(call.opened ? 'opened' : call.reason);
    if (call.opened) await settleAt(call, 900, FULL_CALL);
  }
  assert.deepEqual(more, ['opened', 'opened', 'provider_cap'], '$7.20 of calls so far: two more fit, $10.80 in all');
});

test('with notes near $100, a call opens only while the total stays under it', async () => {
  await member({ addon: true });
  await note(await handSet(), 100_000_000 - FULL_CALL);
  const [a, b] = await Promise.all([openVoiceAsTheWorkerDoes(await handSet()), openVoiceAsTheWorkerDoes(await handSet())]);
  assert.equal([a, b].filter((c) => c.opened).length, 1, `one fits, not two: ${JSON.stringify([a, b])}`);
  const held = Number((await h.admin('select coalesce(sum(reserve_microusd), 0) as c from private.coach_live_calls')).rows[0].c);
  assert.equal(await usedNow() + held, 100_000_000, 'notes plus the held call are the ceiling, not past it');
});

test('the video limit warns in its own email while video is on, and only then', async () => {
  await handSet();
  await spendAt('tavus', 22_000_000 - VIDEO_CALL * 2, new Date());
  const video = { COACH_LIVE_VIDEO_ENABLED: 'true' };
  const f = fake();
  assert.deepEqual((await run(f, video)).emailed, [], 'two full video calls still fit');
  await spendAt('tavus', VIDEO_CALL, new Date());
  assert.deepEqual((await run(f)).emailed, [], 'video off: nothing to run out of');
  assert.deepEqual((await run(f, video)).emailed, ['video_full']);
  const [mail] = f.emails;
  assert.match(mail.subject, /video calls are nearly out/);
  assert.match(mail.text, /\(Tavus\) is \$22 per 31 days, about 119 minutes in total\./);
  assert.match(mail.text, /Full 15-minute video calls left: 1\./);
  assert.doesNotMatch(mail.text, NO_ADVICE);
  assert.deepEqual((await run(f, video)).emailed, [], 'told once');
  await spendAt('tavus', VIDEO_CALL, new Date());
  await spend(FULL_CALL);
  const both = fake();
  assert.deepEqual((await run(both, video)).emailed, ['calls_full', 'calls_cindy'], 'the video level was told already');
  assert.equal(both.emails.length, 1);
});

test('a video email that fails to send is tried again', async () => {
  await handSet();
  await spendAt('tavus', 22_000_000, new Date());
  const video = { COACH_LIVE_VIDEO_ENABLED: 'true' };
  assert.deepEqual((await run(fake({ resendStatus: 500 }), video)).failed, ['video_full']);
  const f = fake();
  assert.deepEqual((await run(f, video)).emailed, ['video_full']);
  assert.match(f.emails[0].subject, /video calls are being refused/);
  assert.match(f.emails[0].text, /left: 0\. A video call starts as a voice call until /);
});

const NOTE_TEXT = 'Take one calm step now.';
const noteMicroUsd = () => NOTE_TEXT.length * voiceMod.VOICE_NOTE_MICROUSD_PER_CHAR;
// The longest note's hold: 600 characters. Room for one and a half of them.
const roomForOne = () => 100_000_000 - 900 * voiceMod.VOICE_NOTE_MICROUSD_PER_CHAR;

/** The real voice-note path: the database RPCs, the usage row and its trigger, ElevenLabs recorded. */
function notes({ down = [], ttsStatus = 200 } = {}) {
  const vendor = async () => {
    await new Promise((resolve) => setTimeout(resolve, 100)); // The paid call is still running.
    return new Response(new Uint8Array([0x49, 0x44, 0x33]), { status: ttsStatus });
  };
  const f = fake({ down, vendor });
  const fetcher = async (url, init) => {
    if (String(url).includes('/rest/v1/coach_media_usage_events')) {
      if (init.method === 'HEAD') return new Response(null, { status: 200, headers: { 'content-range': '*/0' } });
      const [row] = JSON.parse(init.body);
      await h.service('insert into public.coach_media_usage_events (user_id, kind, provider, units, cost_microusd) values ($1, $2, $3, $4, $5)',
        [row.user_id, row.kind, row.provider, row.units, row.cost_microusd]);
      return new Response(null, { status: 201 });
    }
    return f.fetcher(url, init);
  };
  globalThis.fetch = fetcher;
  const noteEnv = { ...COACH_ENV, COACH_VOICE_ENABLED: 'true', ELEVENLABS_AGENT_MAP: JSON.stringify({ cindy_mercer: { agentId: 'agent_cindy', voiceId: 'voice_cindy' } }) };
  const send = (userId) => voiceMod.synthesizeVoiceNote({ env: noteEnv, userId, accessTier: 'cindy_only', text: NOTE_TEXT, fetcher });
  const sent = () => f.outbound.filter((line) => line.includes('/text-to-speech/')).length;
  return { send, sent };
}
const usedNow = async () => Number((await h.admin(`select coalesce(sum(cost_microusd), 0) as c from private.coach_provider_spend where provider = 'elevenlabs'`)).rows[0].c);

test('two voice notes at once with room for one: one is sent, and the $100 ceiling is not passed', async () => {
  assert.ok(voiceMod.VOICE_NOTE_MICROUSD_PER_CHAR >= 40, 'no note is booked below $0.04 per 1,000 characters, the list price');
  const first = await handSet();
  const second = await handSet();
  const before = roomForOne();
  await spend(before);
  const n = notes();
  const results = await Promise.allSettled([n.send(first), n.send(second)]);
  assert.equal(n.sent(), 1, 'ElevenLabs is asked once');
  assert.equal(results.filter((r) => r.status === 'fulfilled' && r.value.ok).length, 1);
  assert.equal(results.find((r) => r.status === 'rejected')?.reason.reason, 'voice_month_ceiling');
  assert.equal(await usedNow(), before + noteMicroUsd(), 'the hold is settled to the real cost');
});

test('a call opened a moment ago counts against the note ceiling; a refused or unreadable note holds nothing', async () => {
  assert.equal((await startVoice(fake({ vendor: elevenLabs(900).vendor }))).ok, true);
  await spend(98_500_000); // With the open call's $1.80 hold this is past $100.
  const userId = await handSet();
  const full = notes();
  await assert.rejects(full.send(userId), (error) => error.reason === 'voice_month_ceiling');
  assert.equal(full.sent(), 0);

  await h.admin('delete from private.coach_live_calls');
  const unread = notes({ down: ['apm_service_coach_hold_voice_note'] });
  await assert.rejects(unread.send(userId), (error) => error.reason === 'limit_unreadable');
  assert.equal(unread.sent(), 0);

  const before = await usedNow();
  assert.equal((await notes({ ttsStatus: 500 }).send(userId)).status, 502);
  assert.equal(await usedNow(), before, 'ElevenLabs refused, so nothing stays held');
});
