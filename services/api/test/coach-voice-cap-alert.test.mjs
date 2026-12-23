// The early warning before members' shared voice-call allowance runs out (0125, voiceCapAlert.ts),
// on the REAL migration chain in PGlite with a fake Resend. Proves: each level emails once per
// window; a jump past 80% is one email; paid seconds count only real bought plans; numbers that
// cannot be read say "couldn't check"; a failed send is tried again; no client can call it.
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
  RESEND_API_KEY: 're_test', COACH_LIVE_VOICE_ENABLED: 'true', COACH_PROVIDER_CAPS_MICROUSD: '{"tavus":22000000,"elevenlabs":4000000}',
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
  await h.admin('delete from public.coach_addon_entitlements');
  await h.admin('delete from public.subscription_entitlements');
  await h.admin(`delete from public.audit_events where event_type = 'coach.voice_cap_alert'`);
  logged = [];
  console.error = (...args) => logged.push(args.join(' '));
  console.log = () => {};
});
test.afterEach(() => { globalThis.fetch = realFetch; console.error = realError; console.log = realLog; });

/** Supabase (routed to PGlite as service_role) + Resend (recorded). */
function fake({ resendStatus = 200, rpc } = {}) {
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

let people = 0;
async function member({ addon, plan, coach = false, status = 'active', provider = 'web', billing = 'production' }) {
  people += 1;
  const id = U(500 + people);
  await h.admin('insert into auth.users (id, email) values ($1, $2)', [id, `member${people}@example.test`]);
  if (addon) await h.admin(`insert into public.coach_addon_entitlements (user_id, status, provider, billing_environment) values ($1, $2, $3, $4)`, [id, status, provider, billing]);
  // Sign-up already gave them a free row; a purchase updates it.
  if (plan) await h.admin(`update public.subscription_entitlements set plan = $2, status = $3, provider = $4, includes_virtual_coach = $5, billing_environment = $6 where user_id = $1`, [id, plan, status, provider, coach, billing]);
  return id;
}

test('50% emails once, with minutes left, the member count and both steps to add money; a new window emails again', async () => {
  const f = fake();
  await spend(1_999_999);
  assert.deepEqual((await run(f)).emailed, [], 'under half: nothing');
  await spend(1);
  assert.deepEqual((await run(f)).emailed, ['use_50']);
  assert.deepEqual((await run(f)).emailed, []);
  assert.deepEqual((await run(f, {}, new Date(NOW.getTime() + 86_400_000))).emailed, [], 'the next day, same window');
  assert.equal(f.emails.length, 1);
  const [mail] = f.emails;
  assert.deepEqual(mail.to, ['seq.taylor@gmail.com']);
  assert.equal(mail.key, `apm-voice-cap/use_50/${NOW.toISOString().slice(0, 10)}`);
  assert.match(mail.text, /\$4 per 31 days, about 33 minutes/);
  assert.match(mail.text, /Used in the last 31 days: \$2 \(50%\)/);
  assert.match(mail.text, /Minutes left: about 16\./);
  assert.match(mail.text, /new 15-minute calls \(Virtual AI Coach\) are still accepted/);
  assert.match(mail.text, /Members who can make live calls: 0\./);
  assert.match(mail.text, /What to add: \$2\./);
  assert.match(mail.text, /Buy \$2 of ElevenLabs credit/);
  assert.match(mail.text, /Raise the cap from \$4 to \$6: COACH_PROVIDER_CAPS_MICROUSD/);
  // A window later the mark is old; still half used means she is told again.
  await h.admin(`update public.audit_events set created_at = now() - interval '32 days' where event_type = 'coach.voice_cap_alert'`);
  assert.deepEqual((await run(f)).emailed, ['use_50']);
});

test('80% emails once more; a jump from nothing to past 80% is one email, not two', async () => {
  const f = fake();
  await spend(2_000_000);
  await run(f);
  await spend(1_199_999);
  assert.deepEqual((await run(f)).emailed, []);
  await spend(1);
  assert.deepEqual((await run(f)).emailed, ['use_80']);
  assert.deepEqual((await run(f)).emailed, []);
  assert.equal(f.emails.length, 2);
  assert.match(f.emails[1].text, /\(80%\)/);
  assert.match(f.emails[1].text, /Minutes left: about 6\./);
  assert.match(f.emails[1].text, /\(Virtual AI Coach\) are REFUSED now and new 10-minute calls \(Autopilot\) are REFUSED now/);
  assert.match(f.emails[1].text, /What to add: \$4\./);

  await h.admin(`delete from public.audit_events where event_type = 'coach.voice_cap_alert'`);
  const jump = fake();
  assert.deepEqual((await run(jump)).emailed, ['use_80']);
  assert.deepEqual((await run(jump)).emailed, []);
  // The 50% mark expiring first must not send a "half used" email on top of the 80% one.
  await h.admin(`update public.audit_events set created_at = now() - interval '32 days' where object_id = 'use_50'`);
  assert.deepEqual((await run(jump)).emailed, []);
});

test('spend older than the window and other vendors do not count', async () => {
  const f = fake();
  await spend(3_000_000, 32);
  await h.admin(`insert into private.coach_provider_spend (provider, cost_microusd) values ('tavus', 9000000)`);
  assert.deepEqual((await run(f)).emailed, []);
});

test('a call that never closed counts once it is older than any call; a call that is on now does not', async () => {
  const id = await member({ addon: true, status: 'cancelled' });
  const hold = (n, ageMinutes, extra = '') => h.admin(
    `insert into private.coach_live_calls (call_id, user_id, provider, mode, persona_id, client_request_id, reserved_seconds, reserve_microusd, status, draw_provider, draw_reserve_microusd, created_at)
     values ($1, $2, $3, $4, 'cindy_mercer', $5, 900, $6, 'closing', $7, $8, now() - make_interval(mins => $9))`,
    [U(900 + n), id, extra ? 'tavus' : 'elevenlabs', extra ? 'video' : 'voice', `request-${n}-0000`, extra ? 2_750_000 : 1_200_000, extra ? 'elevenlabs' : null, extra ? 1_000_000 : 0, ageMinutes]);
  await hold(1, 5);
  await hold(2, 5, 'draw');
  const f = fake();
  assert.deepEqual((await run(f)).emailed, []);
  await h.admin(`update private.coach_live_calls set created_at = now() - interval '31 minutes'`);
  assert.deepEqual((await run(f)).emailed, ['use_50']);
  assert.match(f.emails[0].text, /\$2\.20 \(55%\)/, 'the voice hold and the video draw, never the Tavus hold');
});

test('paid minutes past what the allowance covers email once, counting only real bought plans', async () => {
  const f = fake();
  await member({ addon: true, status: 'trialing' });
  await member({ addon: true, billing: 'sandbox' });
  await member({ addon: true, provider: null });
  await member({ plan: 'autopilot', coach: true, status: 'cancelled' });
  await member({ plan: 'life_os' });
  assert.deepEqual((await run(f)).emailed, [], 'trial, sandbox, hand-set and ended plans are not sold minutes');
  await member({ plan: 'autopilot' });
  await member({ plan: 'autopilot' });
  assert.deepEqual((await run(f)).emailed, [], '2 x 15 minutes fits in 33');
  await member({ plan: 'autopilot' });
  assert.deepEqual((await run(f)).emailed, ['oversold']);
  assert.deepEqual((await run(f)).emailed, []);
  assert.match(f.emails[0].subject, /more coach minutes are sold/);
  assert.match(f.emails[0].text, /Paid coach minutes sold per 31 days: 45\./);
  // Everyone who can call today: trial, sandbox, hand-set and the three Autopilot members.
  assert.match(f.emails[0].text, /Members who can make live calls: 6\./);
  assert.doesNotMatch(f.emails[0].text, /@example\.test|00000000-0000/);
});

test('one Virtual AI Coach member alone is more than the allowance, and the amount covers every paid minute', async () => {
  const f = fake();
  const id = await member({ addon: true });
  await h.admin(`update public.subscription_entitlements set plan = 'autopilot', status = 'active', provider = 'web', billing_environment = 'production' where user_id = $1`, [id]);
  assert.deepEqual((await run(f)).emailed, ['oversold']);
  assert.match(f.emails[0].text, /sold per 31 days: 60\./, 'one person counts once, at the larger allowance');
  // (3,600 paid + 900 held) x $0.002 = $9 needed, $4 there.
  assert.match(f.emails[0].text, /What to add: \$5\./);
  assert.match(f.emails[0].text, /Raise the cap from \$4 to \$9/);
});

test('numbers that cannot be read say "couldn\'t check", once a day, never fine', async () => {
  for (const rpc of [
    () => new Response('{"message":"down"}', { status: 500 }),
    () => new Response(JSON.stringify({ usedMicroUsd: null, paidSeconds: 0, members: 0, sent: [] }), { status: 200 }),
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
  await spend(2_000_000);
  const down = fake({ resendStatus: 500 });
  const out = await run(down);
  assert.deepEqual([out.emailed, out.failed], [[], ['use_50']]);
  assert.ok(logged.some((line) => line.includes('VOICE_CAP_ALERT_NOT_SENT')));
  const noKey = fake();
  assert.deepEqual((await run(noKey, { RESEND_API_KEY: undefined })).failed, ['use_50']);
  assert.equal(noKey.emails.length, 0);
  assert.deepEqual((await run(fake())).emailed, ['use_50']);
});

test('nothing is sent outside production or with live voice off', async () => {
  await spend(3_500_000);
  const f = fake();
  assert.equal((await devMod.runVoiceCapAlert(env, NOW, f.fetcher)).reason, 'not_production');
  assert.equal((await run(f, { COACH_LIVE_VOICE_ENABLED: 'false' })).reason, 'live_voice_off');
  assert.equal(f.emails.length, 0);
});

test('the Worker cron runs the check', async () => {
  await spend(2_000_000);
  const f = fake();
  const waits = [];
  await entry.scheduled({ scheduledTime: NOW.getTime(), cron: '*/15 * * * *' }, env, { waitUntil: (p) => waits.push(p) });
  await Promise.allSettled(waits);
  assert.equal(f.emails.filter((m) => /voice-call allowance/.test(m.subject)).length, 1);
});

test('no client can read the numbers or mark a warning as sent', async () => {
  for (const role of ['anon', 'authenticated']) {
    await rejects(h.asRole(role, U(1), 'select public.apm_service_coach_voice_cap_status(31, 3600, 900)'), /permission denied/);
    await rejects(h.asRole(role, U(1), `select public.apm_service_coach_voice_cap_mark(array['use_50'])`), /permission denied/);
  }
});
