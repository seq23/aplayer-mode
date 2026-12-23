// The early warning before members' shared voice-call allowance runs out (0125, voiceCapAlert.ts),
// on the REAL migration chain in PGlite with a fake Resend. Proves: a warning comes while one more
// call still fits; a level is told once and again after it falls back; promised minutes past the
// limit say so; the limit is $4 until a member pays for a coach, then $9 and never more; numbers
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

let h; let mod; let devMod; let entry; let outDir;
const realFetch = globalThis.fetch;
const realError = console.error; const realLog = console.log;
let logged = [];

test.before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'apm-voice-cap-'));
  const common = { bundle: true, format: 'esm', platform: 'neutral', logLevel: 'silent' };
  await build({ ...common, entryPoints: { alert: src('coach/voiceCapAlert.ts'), entry: src('entry.ts') }, outdir: join(outDir, 'prod'), define: { __APM_RUNTIME_ENVIRONMENT__: '"production"' } });
  await build({ ...common, entryPoints: { alert: src('coach/voiceCapAlert.ts') }, outdir: join(outDir, 'dev') });
  mod = await import(pathToFileURL(join(outDir, 'prod/alert.js')).href);
  entry = (await import(pathToFileURL(join(outDir, 'prod/entry.js')).href)).default;
  devMod = await import(pathToFileURL(join(outDir, 'dev/alert.js')).href);
  h = await realChain();
});
test.after(async () => { if (outDir) await rm(outDir, { recursive: true, force: true }); });
test.beforeEach(async () => {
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

/** Supabase (routed to PGlite as service_role) + Resend (recorded). `down` names RPCs that fail. */
function fake({ resendStatus = 200, rpc, down = [] } = {}) {
  const emails = [];
  const fetcher = async (url, init) => {
    const href = String(url);
    if (href === 'https://api.resend.com/emails') {
      emails.push({ ...JSON.parse(init.body), key: init.headers['idempotency-key'] });
      return new Response('{"id":"re_1"}', { status: resendStatus });
    }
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
  return { emails, fetcher };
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
const paying = async () => (await h.service('select public.apm_service_coach_paying_member_exists() as r')).rows[0].r;
const FULL_CALL = 1_800_000; // 900 s x $0.002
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
  await spend(2_500_000, 3);
  await spend(1_500_000);
  const f = fake();
  assert.deepEqual((await run(f)).emailed, ['calls_full', 'calls_cindy']);
  const [mail] = f.emails;
  assert.match(mail.subject, /being refused/);
  assert.match(mail.text, /is \$4 per 31 days, about 33 minutes in total\. \$4 is used\./);
  assert.ok(mail.text.includes(`Refused now. They reopen on ${day(28)} (UTC)`), mail.text);
  assert.ok(mail.text.includes(`The oldest use drops off on ${day(28)} (UTC).`), mail.text);
  assert.match(mail.text, /Buying ElevenLabs credit does not reopen these calls; this is the app's own limit\./);
  assert.match(mail.text, /The limit stays as you set it\./);
  assert.match(mail.text, /coach voice notes, which also use ElevenLabs\. The real ElevenLabs balance is not read\./);
  assert.doesNotMatch(mail.text, NO_ADVICE);
  assert.doesNotMatch(mail.text, /\$9|couldn't check|@example\.test|00000000-0000/i);
});

test('once use falls back the level is armed again: day 0 warning, use drops off, day 8 run-out sends again', async () => {
  await handSet();
  await spend(FULL_CALL, 24);
  const f = fake();
  assert.deepEqual((await run(f)).emailed, ['calls_full', 'calls_cindy']);
  await age(8); // day 8: that use is 32 days old, outside the window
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
  assert.match(f.emails[0].text, /is \$0 per 31 days/);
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
    assert.match(f.emails[0].text, /is \$4 per 31 days/);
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

test('who is paying comes from our own billing rows: trial, hand-set, sandbox, failed renewal, ended and coachless plans do not count', async () => {
  await member({ addon: true, status: 'trialing' });
  await member({ addon: true, provider: null });
  await member({ addon: true, billing: 'sandbox' });
  await member({ addon: true, issue: true });
  await member({ addon: true, status: 'cancelled' });
  await member({ addon: true, ends: -1 });
  await member({ plan: 'autopilot', coach: false });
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

test('the first paying coach member raises the limit to $9, the email shows it, and the last one leaving brings back $4', async () => {
  await handSet();
  await spend(FULL_CALL);
  const f = fake();
  assert.deepEqual((await run(f)).emailed, ['calls_full', 'calls_cindy']);
  const id = await member({ addon: true });
  assert.deepEqual((await run(f)).emailed, [], 'at $9 nothing is nearly out');
  await spend(3_700_000);
  assert.deepEqual((await run(f)).emailed, ['calls_full'], 'armed again by the higher limit');
  assert.match(f.emails[1].text, /is \$9 per 31 days, about 75 minutes in total\. \$5\.50 is used\./);
  await h.admin(`update public.coach_addon_entitlements set status = 'expired' where user_id = $1`, [id]);
  assert.deepEqual((await run(f)).emailed, ['calls_cindy'], 'back to $4, so the short call is refused too');
  assert.match(f.emails[2].text, /is \$4 per 31 days/);
});

test('no config takes the voice limit above $9, or above $4 with nobody paying', async () => {
  await handSet();
  await spend(9_000_000);
  const high = { COACH_PROVIDER_CAPS_MICROUSD: '{"elevenlabs":20000000}' };
  const unpaid = fake();
  await run(unpaid, high);
  assert.match(unpaid.emails[0].text, /is \$4 per 31 days/);
  await h.admin(`delete from public.audit_events where event_type in ('coach.voice_cap_alert','coach.voice_cap_rearm')`);
  await member({ addon: true });
  const f = fake();
  await run(f, high);
  assert.match(f.emails[0].text, /is \$9 per 31 days/);
  assert.match(f.emails[0].text, /Refused now/);
});

test('when the paying-member lookup is down the limit is $4 and the email says it couldn\'t check', async () => {
  await member({ addon: true });
  await spend(FULL_CALL);
  const f = fake({ down: ['apm_service_coach_paying_member_exists'] });
  assert.ok((await run(f)).emailed.includes('calls_full'));
  assert.match(f.emails[0].text, /is \$4 per 31 days/);
  assert.match(f.emails[0].text, /Couldn't check whether anyone is paying for a Virtual AI Coach, so the lower limit is the one in force\./);
});

/** The call itself, as liveCalls.ts opens it: the real database function with the limit passed in. */
let calls = 0;
async function openVoice(userId, cap) {
  calls += 1;
  await h.service(`select public.apm_service_coach_ensure_monthly_grant($1, to_char(now() at time zone 'UTC', 'YYYY-MM'), 3600)`, [userId]);
  const r = await h.service(`select public.apm_service_coach_open_live_call_drawing($1, $2, 'elevenlabs', 'voice', 'cindy_mercer', $3, 900, 2000, 0, $4, 31, 50, null, null, null, null) as r`,
    [U(700 + calls), userId, `cap-request-${calls}-0000`, cap]);
  return { callId: U(700 + calls), ...r.rows[0].r };
}

test('exactly $9 is reached and no further; a call in progress when the last coach member leaves is not cut off', async () => {
  const payer = await member({ addon: true });
  const other = await handSet();
  await spend(9_000_000 - FULL_CALL);
  const running = await openVoice(payer, 9_000_000);
  assert.deepEqual([running.opened, running.reservedSeconds], [true, 900], 'the last call takes the limit to exactly $9');
  assert.equal((await openVoice(other, 9_000_000)).reason, 'provider_cap');
  await h.admin(`update public.coach_addon_entitlements set status = 'expired' where user_id = $1`, [payer]);
  assert.equal(await paying(), false);
  assert.equal((await openVoice(other, 4_000_000)).reason, 'provider_cap', 'no new call at $4');
  const row = (await h.admin('select status, reserved_seconds from private.coach_live_calls where call_id = $1', [running.callId])).rows[0];
  assert.deepEqual([row.status, row.reserved_seconds], ['opening', 900], 'the running call keeps its full length');
  const done = (await h.service(`select public.apm_service_coach_settle_live_call($1, 900, 900, $2, 'test') as r`, [running.callId, FULL_CALL])).rows[0].r;
  assert.equal(done.settled, true);
});

test('numbers that cannot be read say "couldn\'t check", once a day, never fine', async () => {
  for (const rpc of [
    () => new Response('{"message":"down"}', { status: 500 }),
    () => new Response(JSON.stringify({ usedMicroUsd: null, promisedSeconds: 0, members: 0, sent: [], rearmed: 0, drops: [] }), { status: 200 }),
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
  }
});
