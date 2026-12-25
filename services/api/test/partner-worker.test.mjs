// Partner trace (docs/43) through the real Worker against a fake Supabase, partner program and mail:
// every partner step is made to throw, and the webhook's answer is the same as without it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const srcDir = fileURLToPath(new URL('../src/', import.meta.url));
let outDir; let entry; let partner;

test.before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'apm-partner-worker-'));
  await build({
    entryPoints: { entry: join(srcDir, 'entry.ts'), partner: join(srcDir, 'partner.ts') }, bundle: true, format: 'esm', platform: 'neutral', outdir: outDir, logLevel: 'silent',
    define: { __APM_RUNTIME_ENVIRONMENT__: '"production"' },
  });
  entry = (await import(pathToFileURL(join(outDir, 'entry.js')).href)).default;
  partner = await import(pathToFileURL(join(outDir, 'partner.js')).href);
});
test.after(async () => { if (outDir) await rm(outDir, { recursive: true, force: true }); });

const SECRET = 'rc_whsec_0123456789abcdef0123456789abcdef';
const USER = '00000000-0000-4000-8000-0000000000c1';
const CODE = 'APM-ABCD23';
const env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', SUPABASE_SECRET_KEY: 'sb_secret_test', REVENUECAT_WEBHOOK_SECRET: SECRET, RESEND_API_KEY: 're_test' };
const on = { ...env, APM_REFERRAL_TOKEN: 'test-token' };
const TWO_PM = Date.UTC(2026, 11, 25, 14, 0);
const SALE = { order_ref: 'txn-1', kind: 'sale', code: CODE, amount_cents: 2499, refunded_cents: 0, occurred_at: TWO_PM - 1000 };
const BACK = { ...SALE, order_ref: 'txn-2', kind: 'reversal', refunded_cents: 500 };

const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
/** Every request the code makes; `answers` overrides one by the last part of its path. */
async function world(answers, run) {
  const calls = [];
  const lines = [];
  const originals = { fetch: globalThis.fetch, error: console.error, log: console.log };
  const defaults = {
    apm_service_billing_apply_event: () => json({ outcome: 'applied', replayed: false }),
    apm_service_partner_record: () => json('queued'),
    apm_service_partner_due: () => json([]),
    apm_service_partner_result: () => json(false),
    apm_service_partner_notices: () => json([]),
    apm_service_partner_told: () => json(null),
    conversions: () => json({ ok: true }),
    reversals: () => json({ ok: true }),
    emails: () => json({ id: 'mail-1' }),
  };
  const fake = async (url, init = {}) => {
    const name = String(url).split('/').pop();
    calls.push({ name, url: String(url), headers: new Headers(init.headers), body: init.body ? JSON.parse(init.body) : undefined });
    const answer = answers[name] ?? defaults[name];
    return answer ? answer() : json({ message: `unexpected ${url}` }, 500);
  };
  globalThis.fetch = fake;
  console.error = (...args) => { lines.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')); };
  console.log = () => {};
  try {
    return await run({ calls, lines, fake, named: (name) => calls.filter((c) => c.name === name) });
  } finally {
    Object.assign(console, { error: originals.error, log: originals.log });
    globalThis.fetch = originals.fetch;
  }
}
const boom = () => { throw new Error('network down'); };
const down = () => json({ message: 'down' }, 500);

const body = (extra = {}) => ({
  api_version: '1.0',
  event: {
    id: 'evt-1', type: 'INITIAL_PURCHASE', app_user_id: USER, product_id: 'apm_web_cos_monthly', period_type: 'NORMAL', store: 'RC_BILLING', environment: 'PRODUCTION',
    event_timestamp_ms: TWO_PM, purchased_at_ms: TWO_PM, expiration_at_ms: TWO_PM + 2_592_000_000, transaction_id: 'txn-1',
    price: 24.99, price_in_purchased_currency: 24.99, currency: 'USD', tax_percentage: 0.08, country_code: 'US', metadata: { partner_code: CODE }, ...extra,
  },
});
const request = (b) => new Request('https://api.example.com/v1/billing/revenuecat/webhook', {
  method: 'POST', headers: { 'content-type': 'application/json', authorization: SECRET }, body: JSON.stringify(b),
});
async function webhook(e, b = body()) {
  const waiting = [];
  const res = await entry.fetch(request(b), e, { waitUntil: (p) => waiting.push(p), passThroughOnException() {} });
  const answer = { status: res.status, body: await res.json() };
  return { answer, waiting };
}
const APPLIED = { status: 200, body: { ok: true, outcome: 'applied', replayed: false } };

test('a web purchase is noted after the answer, with the code and only the facts needed', async () => {
  await world({}, async ({ named }) => {
    const { answer, waiting } = await webhook(on);
    assert.deepEqual(answer, APPLIED);
    await Promise.all(waiting);
    assert.deepEqual(named('apm_service_partner_record').map((c) => c.body), [{ p: {
      kind: 'purchase', event_id: 'evt-1', user_id: USER, at_ms: TWO_PM, order_ref: `txn-1-${TWO_PM}`, transaction_id: 'txn-1', first_purchase: true, code: CODE, cents: 2499, hold: null,
    } }]);
    assert.equal(JSON.stringify(named('apm_service_billing_apply_event')[0].body).includes(CODE), false, 'billing is not given the code');
  });
});

test('the answer does not wait for the partner step', async () => {
  await world({ apm_service_partner_record: () => new Promise(() => {}) }, async () => {
    const { answer, waiting } = await webhook(on);
    assert.deepEqual(answer, APPLIED);
    assert.ok(waiting.length >= 1);
  });
});

test('every partner step can fail and the purchase is answered exactly as without it', async () => {
  const failures = [
    { apm_service_partner_record: boom },
    { apm_service_partner_record: down },
    { apm_service_partner_record: boom, emails: boom },
    { apm_service_partner_record: down, emails: down },
    { apm_service_partner_record: () => new Response('not json', { status: 200 }) },
  ];
  for (const answers of failures) {
    await world(answers, async ({ lines }) => {
      const { answer, waiting } = await webhook(on);
      assert.deepEqual(answer, APPLIED);
      await Promise.all(waiting);
      assert.ok(lines.some((l) => l.includes('NAMED STOP [PARTNER_SALE_NOT_QUEUED]')), lines.join('\n'));
    });
  }
  // With no request context the step is awaited, and still cannot change the answer.
  await world({ apm_service_partner_record: boom }, async () => {
    const res = await entry.fetch(request(body()), on);
    assert.deepEqual({ status: res.status, body: await res.json() }, APPLIED);
  });
});

test('a purchase billing did not apply is not noted', async () => {
  await world({ apm_service_billing_apply_event: down }, async ({ named }) => {
    const { answer, waiting } = await webhook(on);
    assert.equal(answer.status, 500);
    await Promise.all(waiting);
    assert.equal(named('apm_service_partner_record').length, 0);
  });
});

test('a sale that could not be noted is mailed to the owner, payment id only, only while switched on', async () => {
  await world({ apm_service_partner_record: down }, async ({ named }) => {
    const { waiting } = await webhook(on);
    await Promise.all(waiting);
    const [mail] = named('emails');
    assert.match(mail.body.text, /Payment ID: txn-1/);
    for (const secret of [CODE, USER, '2499', '24.99']) assert.equal(JSON.stringify(mail.body).includes(secret), false, secret);
  });
  await world({ apm_service_partner_record: down }, async ({ named }) => {
    const { waiting } = await webhook(env);
    await Promise.all(waiting);
    assert.equal(named('emails').length, 0);
  });
});

test('with no key nothing is sent and the database is not asked what is owed', async () => {
  await world({}, async ({ calls, fake }) => {
    assert.deepEqual(await partner.runPartnerReports(env, fake, TWO_PM), { status: 'off', sent: 0, failed: 0, told: 0 });
    assert.equal(calls.length, 0);
  });
});

test('the run sends each sale and refund total with the key, and records what happened', async () => {
  await world({ apm_service_partner_due: () => json([SALE, BACK]) }, async ({ named, fake }) => {
    assert.deepEqual(await partner.runPartnerReports(on, fake, TWO_PM), { status: 'ran', sent: 2, failed: 0, told: 0 });
    const [sale] = named('conversions');
    assert.equal(sale.url, 'https://boss.sequoiataylor.com/api/boss/outreach/referrals/conversions');
    assert.equal(sale.headers.get('authorization'), 'Bearer test-token');
    assert.deepEqual(sale.body, { code: CODE, order_ref: 'txn-1', amount_cents: 2499, occurred_at: SALE.occurred_at });
    assert.deepEqual(named('reversals')[0].body, { code: CODE, order_ref: 'txn-2', refunded_cents: 500, occurred_at: TWO_PM });
    assert.deepEqual(named('apm_service_partner_result').map((c) => [c.body.p_order_ref, c.body.p_outcome, c.body.p_reversed_cents]), [['txn-1', 'sent', 0], ['txn-2', 'sent', 500]]);
  });
});

test('a failed send is kept as failed, an unknown code as rejected, and a stuck one is named', async () => {
  const outcome = async (answers, extra = {}) => world({ apm_service_partner_due: () => json([SALE]), ...answers, ...extra }, async ({ named, lines, fake }) => {
    const run = await partner.runPartnerReports(on, fake, TWO_PM);
    return { run, sent: named('apm_service_partner_result')[0].body.p_outcome, lines };
  });
  for (const conversions of [boom, down, () => json({ error: 'bad amount' }, 400)]) {
    const { run, sent } = await outcome({ conversions });
    assert.deepEqual([sent, run.sent, run.failed], ['failed', 0, 1]);
  }
  const unknown = await outcome({ conversions: () => json({ error: 'No partner holds the code' }, 400) });
  assert.deepEqual([unknown.sent, unknown.run.failed], ['rejected', 0]);
  const stuck = await outcome({ conversions: down }, { apm_service_partner_result: () => json(true) });
  assert.ok(stuck.lines.some((l) => l.includes('NAMED STOP [PARTNER_REPORT_STUCK]')));
});

test('a database step that fails in the run is named and never thrown', async () => {
  for (const step of ['apm_service_partner_due', 'apm_service_partner_result', 'apm_service_partner_notices', 'apm_service_partner_told']) {
    for (const failure of [boom, down]) {
      const answers = { apm_service_partner_due: () => json([SALE]), apm_service_partner_notices: () => json([{ order_ref: 'held-1-1000', payment_id: 'held-1' }]), [step]: failure };
      await world(answers, async ({ lines, fake }) => {
        const run = await partner.runPartnerReports(on, fake, TWO_PM);
        assert.equal(run.status, 'failed', step);
        assert.ok(lines.some((l) => l.includes('NAMED STOP [PARTNER_REPORT_RUN_FAILED]')), step);
      });
    }
  }
});

test('held payments: one email on the first tick of 14:00 UTC, ids only, marked only when it went', async () => {
  const held = { apm_service_partner_notices: () => json([
    { order_ref: 'held-1-1000', payment_id: 'held-1', notice: 'non_usd' }, { order_ref: 'held-2-2000', payment_id: 'held-2', notice: 'below_price' },
  ]) };
  await world(held, async ({ named, fake }) => {
    assert.equal((await partner.runPartnerReports(on, fake, TWO_PM)).told, 2);
    const [mail] = named('emails');
    assert.equal(named('emails').length, 1);
    assert.ok(mail.body.text.endsWith('held-1\nheld-2'));
    assert.equal(mail.headers.get('idempotency-key'), 'partner-held/2026-12-25');
    assert.deepEqual(named('apm_service_partner_told')[0].body, { p_order_refs: ['held-1-1000', 'held-2-2000'] });
  });
  for (const at of [TWO_PM + 15 * 60_000, TWO_PM + 60 * 60_000, TWO_PM - 60_000]) {
    await world(held, async ({ named, fake }) => {
      await partner.runPartnerReports(on, fake, at);
      assert.equal(named('emails').length, 0);
    });
  }
  await world({}, async ({ named, fake }) => {
    await partner.runPartnerReports(on, fake, TWO_PM);
    assert.equal(named('emails').length, 0, 'nothing held, no email');
  });
  for (const emails of [boom, down]) {
    await world({ ...held, emails }, async ({ named, lines, fake }) => {
      assert.equal((await partner.runPartnerReports(on, fake, TWO_PM)).told, 0);
      assert.equal(named('apm_service_partner_told').length, 0);
      assert.ok(lines.some((l) => l.includes('NAMED STOP [PARTNER_NOTICE_NOT_SENT]')));
    });
  }
});

test('the 15-minute cron runs the partner reports', async () => {
  await world({ apm_service_partner_due: () => json([SALE]) }, async ({ named }) => {
    const waiting = [];
    await entry.scheduled({ scheduledTime: TWO_PM, cron: '*/15 * * * *' }, on, { waitUntil: (p) => waiting.push(p) });
    await Promise.allSettled(waiting);
    assert.equal(named('conversions').length, 1);
  });
});
