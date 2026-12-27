// Partner trace (docs/43) against the REAL migration chain in PGlite: each web event is applied by
// billing as the webhook does it, then read by partner.ts and noted by the 0131 functions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { PGlite } from '@electric-sql/pglite';

const migrationsDir = fileURLToPath(new URL('../migrations/', import.meta.url));
const migration = async (name) => (await readFile(`${migrationsDir}/${name}`, 'utf8')).replace('create extension if not exists pgcrypto;', '');
const SUBSTRATE = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  create schema auth;
  grant usage on schema auth to anon, authenticated, service_role;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}'::jsonb);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  grant execute on function auth.uid() to anon, authenticated, service_role;
`;

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 1, 12);
const CODE = 'APM-ABCD23';
const OTHER = 'APM-ZZZZ99';
const COS = 'apm_web_cos_monthly';

let db; let partner; let outDir; let seq = 0;
const admin = async (sql, params) => { await db.exec('reset role'); return db.query(sql, params); };
const asRole = (role, sql, params = []) => db.transaction(async (tx) => {
  await tx.exec(`set local role ${role};`);
  return tx.query(sql, params);
});
const service = async (sql, params) => (await asRole('service_role', sql, params)).rows[0]?.r;

const nextId = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
async function newUser() {
  const id = nextId();
  await admin('insert into auth.users (id) values ($1)', [id]);
  return id;
}

/** A RevenueCat web event as it arrives. */
function web(user, at, extra = {}) {
  seq += 1;
  return {
    id: `evt-${seq}`, type: 'INITIAL_PURCHASE', app_user_id: user, product_id: COS, store: 'RC_BILLING', environment: 'PRODUCTION',
    period_type: 'NORMAL', event_timestamp_ms: at + 2000, purchased_at_ms: at, expiration_at_ms: at + 30 * DAY, transaction_id: `txn-${seq}`,
    price: 24.99, price_in_purchased_currency: 24.99, currency: 'USD', tax_percentage: 0.08, country_code: 'US', ...extra,
  };
}
const linked = (user, at, extra = {}) => web(user, at, { metadata: { partner_code: CODE }, ...extra });

const BILLING_KEYS = ['id', 'type', 'app_user_id', 'product_id', 'store', 'environment', 'event_timestamp_ms', 'expiration_at_ms', 'cancel_reason', 'period_type'];
/** The webhook's two steps: billing applies the event, then the partner fact is noted. */
async function deliver(event) {
  const billing = Object.fromEntries(Object.entries(event).filter(([key]) => BILLING_KEYS.includes(key)));
  await service('select public.apm_service_billing_apply_event($1::jsonb, false) as r', [JSON.stringify(billing)]);
  const fact = partner.partnerFact({ event });
  if (!fact) return null;
  return service('select public.apm_service_partner_record($1::jsonb) as r', [JSON.stringify(fact)]);
}
const due = (now) => service('select public.apm_service_partner_due($1::timestamptz, 50) as r', [new Date(now).toISOString()]);
const dueFor = async (ref, now = T0 + 400 * DAY) => (await due(now)).find((row) => row.order_ref === ref);
const result = (ref, outcome, reversed, now) => service('select public.apm_service_partner_result($1, $2, $3, $4, $5::timestamptz) as r', [ref, outcome, reversed, outcome === 'failed' ? 'HTTP 500' : null, new Date(now).toISOString()]);
const notices = () => service('select public.apm_service_partner_notices() as r', []);
/** The name a sale is stored and reported under. */
const ref = (sale) => `${sale.transaction_id}-${sale.purchased_at_ms}`;
const reports = async (user) => (await admin('select order_ref, code, amount_cents::int as cents, sale_state, notice from private.partner_reports where user_id = $1 order by occurred_at', [user])).rows;
const tag = async (user) => (await admin('select code, first_paid_at from private.partner_members where user_id = $1', [user])).rows[0];
const refund = (sale, dollars, extra = {}) => web(sale.app_user_id, sale.purchased_at_ms, {
  type: 'CANCELLATION', cancel_reason: 'CUSTOMER_SUPPORT', transaction_id: sale.transaction_id,
  price: -dollars, price_in_purchased_currency: -dollars, ...extra,
});

test.before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'apm-partner-db-'));
  await build({ entryPoints: { partner: fileURLToPath(new URL('../src/partner.ts', import.meta.url)) }, bundle: true, format: 'esm', platform: 'neutral', outdir: outDir, logLevel: 'silent' });
  partner = await import(pathToFileURL(join(outDir, 'partner.js')).href);
  db = new PGlite();
  await db.exec(SUBSTRATE);
  for (const name of (await readdir(migrationsDir)).filter((n) => n.endsWith('.sql')).sort()) await db.exec(await migration(name));
});
test.after(async () => { if (outDir) await rm(outDir, { recursive: true, force: true }); });

test('the amount rule: never above the plan price, and held wherever the figure is not sure', () => {
  const read = (extra) => partner.reportableAmount(web('u', T0, extra));
  const paid = (dollars, extra = {}) => read({ price: dollars, price_in_purchased_currency: dollars, ...extra });
  assert.deepEqual(paid(24.99), { cents: 2499 }, 'equal');
  assert.deepEqual(paid(26.99), { cents: 2499 }, 'tax on top');
  assert.deepEqual(paid(28.73, { tax_percentage: null }), { cents: 2499 }, 'exactly inside 15%');
  assert.deepEqual(paid(28.74), { hold: 'above_price' }, 'one cent past 15%');
  assert.deepEqual(paid(28.74, { tax_percentage: 0 }), { hold: 'above_price' });
  assert.deepEqual(paid(24.98), { hold: 'below_price' }, 'a discount with tax');
  assert.deepEqual(paid(24.98, { tax_percentage: null }), { hold: 'below_price' }, 'a discount, tax unknown');
  assert.deepEqual(paid(20, { tax_percentage: 0 }), { cents: 2000 }, 'a discount with no tax');
  assert.deepEqual(paid(26, { tax_percentage: 0 }), { cents: 2499 });
  assert.deepEqual(paid(19.999, { tax_percentage: 0 }), { cents: 1999 }, 'rounded down');
  assert.deepEqual(paid(9.99, { period_type: 'INTRO' }), { cents: 999 }, 'the intro month');
  assert.deepEqual(paid(9.99, { product_id: 'apm_web_cos_monthly_founding' }), { cents: 999 });
  assert.deepEqual(paid(9.99), { hold: 'below_price' }, 'the intro price outside the intro period');
  assert.deepEqual(paid(249.99, { period_type: 'INTRO', product_id: 'apm_web_cos_annual' }), { cents: 24999 });
  assert.deepEqual(paid(24.99, { country_code: 'CA' }), { cents: 2499 });
  assert.deepEqual(paid(24.99, { country_code: 'DE' }), { hold: 'tax_included' });
  assert.deepEqual(paid(24.99, { country_code: undefined, tax_percentage: null }), { hold: 'tax_included' });
  assert.deepEqual(paid(24.99, { country_code: 'DE', tax_percentage: 0 }), { cents: 2499 });
  assert.deepEqual(read({ currency: 'EUR', price_in_purchased_currency: 23 }), { hold: 'non_usd' });
  assert.deepEqual(read({ price_in_purchased_currency: undefined }), { hold: 'no_price' });
  assert.deepEqual(read({ price: null, price_in_purchased_currency: null }), { hold: 'no_price' });
  assert.deepEqual(paid(24.99, { product_id: 'apm_web_unknown' }), { hold: 'unknown_plan' });
  assert.deepEqual(paid(24.99, { product_id: 'apm_cos_monthly' }), { hold: 'unknown_plan' }, 'an app store product is not a web plan');
  assert.equal(paid(0), null);
  assert.equal(paid(24.99, { period_type: 'TRIAL' }), null);
  assert.equal(paid(24.99, { period_type: 'PROMOTIONAL' }), null);
});

test('App Store, Google Play and sandbox purchases never report', async () => {
  for (const extra of [{ store: 'APP_STORE' }, { store: 'PLAY_STORE' }, { environment: 'SANDBOX' }]) {
    const user = await newUser();
    assert.equal(await deliver(linked(user, T0, extra)), null);
    assert.equal(await tag(user), undefined);
  }
});

test('only the exact code shape tags anyone', async () => {
  for (const code of ['apm-abcd23', 'APM-ABC', 'APM-ABCD234', 'APM-ABCD10', ' APM-ABCD23', "APM-ABCD23';--", 42, null]) {
    const user = await newUser();
    assert.equal(await deliver(web(user, T0, { metadata: { partner_code: code } })), 'untagged', String(code));
  }
});

test('a linked web purchase is owed once: code, payment id, plan price and time', async () => {
  const user = await newUser();
  const sale = linked(user, T0);
  assert.equal(await deliver(sale), 'queued');
  assert.equal(await deliver(sale), 'replayed');
  assert.equal((await reports(user)).length, 1);
  assert.deepEqual(await dueFor(ref(sale)), { order_ref: ref(sale), kind: 'sale', code: CODE, amount_cents: 2499, refunded_cents: 0, occurred_at: T0 });
  await result(ref(sale), 'sent', 0, T0);
  assert.equal(await dueFor(ref(sale)), undefined);
});

test('two renewals under one transaction id are two sales, and a refund takes off the one it names', async () => {
  const user = await newUser();
  await deliver(linked(user, T0));
  const renewal = (at) => web(user, at, { type: 'RENEWAL', transaction_id: 'reused/txn:1' });
  const march = renewal(T0 + 30 * DAY);
  const april = renewal(T0 + 60 * DAY);
  assert.equal(await deliver(march), 'queued');
  assert.equal(await deliver(april), 'queued');
  assert.equal(await deliver(april), 'replayed', 'the same webhook twice is one sale');
  const names = [`reused_txn_1-${T0 + 30 * DAY}`, `reused_txn_1-${T0 + 60 * DAY}`];
  assert.deepEqual((await reports(user)).map((r) => r.order_ref).slice(1), names);
  for (const name of names) await result(name, 'sent', 0, T0);
  assert.equal(await deliver(refund(march, 26.99)), 'refund_noted');
  assert.equal((await dueFor(names[0])).refunded_cents, 2499);
  assert.equal(await dueFor(names[1]), undefined, 'the other renewal is left alone');
  await result(names[0], 'sent', 2499, T0);

  // A refund of a period with no stored sale takes nothing off and is told, not guessed.
  const unknown = web(user, T0 + 90 * DAY, { type: 'RENEWAL', transaction_id: 'reused/txn:1' });
  assert.equal(await deliver(refund(unknown, 26.99)), 'refund_unmatched');
  assert.equal(await dueFor(names[1]), undefined);
  const told = (await notices()).filter((n) => n.payment_id === 'reused/txn:1');
  assert.deepEqual(told, [{ order_ref: names[1], payment_id: 'reused/txn:1', notice: 'refund_unmatched' }]);

  // With no purchase time on the refund, the latest stored sale under the id.
  await deliver(refund(april, 26.99, { purchased_at_ms: undefined }));
  assert.equal((await dueFor(names[1])).refunded_cents, 2499);
});

test('a long transaction id still makes a name the program accepts', async () => {
  const sale = linked(await newUser(), T0, { transaction_id: 'x'.repeat(200) });
  assert.equal(await deliver(sale), 'queued');
  const [{ order_ref: name }] = await reports(sale.app_user_id);
  assert.equal(name, `${'x'.repeat(200 - String(T0).length - 1)}-${T0}`);
  const none = linked(await newUser(), T0, { transaction_id: null });
  assert.equal(await deliver(none), 'held');
  assert.deepEqual((await reports(none.app_user_id)).map((r) => [r.order_ref, r.notice]), [[`event-${none.id}`, 'no_payment_id']]);
});

test('365 days from the first paid website purchase: day 364 counts, day 365 and 366 do not', async () => {
  const user = await newUser();
  await deliver(linked(user, T0));
  const renew = (at) => deliver(web(user, at, { type: 'RENEWAL' }));
  assert.equal(await renew(T0 + 364 * DAY), 'queued');
  assert.equal(await renew(T0 + 365 * DAY - 1), 'queued');
  assert.equal(await renew(T0 + 365 * DAY), 'past_window');
  assert.equal(await renew(T0 + 366 * DAY), 'past_window');
  assert.equal((await reports(user)).length, 3);
});

test('a lapse and return keeps the first code and the first date', async () => {
  const user = await newUser();
  const first = linked(user, T0);
  await deliver(first);
  await deliver(web(user, T0 + 40 * DAY, { type: 'EXPIRATION' }));
  const back = web(user, T0 + 200 * DAY, { metadata: { partner_code: OTHER } });
  assert.equal(await deliver(back), 'queued');
  assert.deepEqual((await reports(user)).map((r) => r.code), [CODE, CODE]);
  assert.equal(await deliver(web(user, T0 + 400 * DAY, { metadata: { partner_code: OTHER } })), 'past_window');
});

test('a plan change reports the new plan price in the same window', async () => {
  const user = await newUser();
  await deliver(linked(user, T0));
  const up = web(user, T0 + 30 * DAY, { type: 'RENEWAL', product_id: 'apm_web_lifeos_monthly', price: 39.99, price_in_purchased_currency: 39.99 });
  assert.equal(await deliver(up), 'queued');
  assert.deepEqual((await reports(user)).map((r) => r.cents), [2499, 3999]);
});

test('a free trial reports nothing until money is paid, and the window starts then', async () => {
  const user = await newUser();
  const trial = linked(user, T0, { period_type: 'TRIAL', price: 0, price_in_purchased_currency: 0 });
  assert.equal(await deliver(trial), 'nothing_paid');
  assert.deepEqual(await reports(user), []);
  assert.equal((await tag(user)).first_paid_at, null);
  const paid = web(user, T0 + 14 * DAY, { type: 'RENEWAL' });
  assert.equal(await deliver(paid), 'queued');
  assert.equal((await dueFor(ref(paid))).code, CODE, 'the trial did not count as having paid');
  assert.equal((await tag(user)).first_paid_at.getTime(), T0 + 14 * DAY);
});

test('the last link wins until money is paid; a member who has paid is never re-tagged', async () => {
  const trialUser = await newUser();
  await deliver(web(trialUser, T0, { period_type: 'TRIAL', price: 0, price_in_purchased_currency: 0, metadata: { partner_code: OTHER } }));
  await deliver(linked(trialUser, T0 + 20 * DAY));
  assert.deepEqual((await reports(trialUser)).map((r) => r.code), [CODE]);

  const onWeb = await newUser();
  await deliver(web(onWeb, T0));
  assert.equal(await deliver(linked(onWeb, T0 + 40 * DAY)), 'untagged');

  const inStore = await newUser();
  await deliver(web(inStore, T0, { store: 'APP_STORE', product_id: 'apm_cos_monthly' }));
  assert.equal(await deliver(linked(inStore, T0 + 40 * DAY)), 'untagged');
});

test('a recorded free period in any store does not block the first paid web referral', async () => {
  for (const [store, product_id, period_type] of [
    ['APP_STORE', 'apm_cos_monthly', 'TRIAL'],
    ['PLAY_STORE', 'apm_cos_monthly', 'PROMOTIONAL'],
    ['RC_BILLING', COS, 'TRIAL'],
  ]) {
    const user = await newUser();
    const free = web(user, T0, { store, product_id, period_type });
    // Historical billing event: billing saved the period, but partner trace did not see the event.
    const billing = Object.fromEntries(Object.entries(free).filter(([key]) => BILLING_KEYS.includes(key)));
    await service('select public.apm_service_billing_apply_event($1::jsonb, false) as r', [JSON.stringify(billing)]);
    assert.equal((await admin('select period_type from private.billing_events where event_id = $1', [free.id])).rows[0]?.period_type, period_type);
    const sale = linked(user, T0 + 40 * DAY);
    assert.equal(await deliver(sale), 'queued', store);
    assert.equal((await dueFor(ref(sale))).code, CODE);
  }
});

test('a pay-first checkout waits for its account, and drops out if that account had paid before', async () => {
  const checkout = nextId();
  const sale = linked(checkout, T0);
  assert.equal(await deliver(sale), 'queued');
  assert.equal(await dueFor(ref(sale), T0 + DAY), undefined, 'no account yet');
  const payer = await newUser();
  await deliver(web(payer, T0 - 60 * DAY, { store: 'APP_STORE', product_id: 'apm_cos_monthly' }));
  await admin('insert into private.billing_checkout_links (checkout_id, user_id) values ($1, $2)', [checkout, payer]);
  assert.equal(await dueFor(ref(sale), T0 + DAY), undefined);
  assert.equal(await tag(checkout), undefined);
  assert.equal((await admin('select count(*)::int as n from private.partner_reports where order_ref = $1', [ref(sale)])).rows[0].n, 0);

  const fresh = nextId();
  const kept = linked(fresh, T0);
  await deliver(kept);
  await admin('insert into private.billing_checkout_links (checkout_id, user_id) values ($1, $2)', [fresh, await newUser()]);
  assert.equal((await dueFor(ref(kept), T0 + DAY)).amount_cents, 2499);

  const never = linked(nextId(), T0);
  await deliver(never);
  assert.equal(await dueFor(ref(never), T0 + 6 * DAY), undefined);
  assert.equal((await dueFor(ref(never), T0 + 8 * DAY)).amount_cents, 2499, 'after seven days it goes anyway');
});

test('a full refund takes off exactly what was reported, a partial one only its part', async () => {
  const user = await newUser();
  const full = linked(user, T0);
  await deliver(full);
  await result(ref(full), 'sent', 0, T0);
  await deliver(refund(full, 26.99));
  assert.deepEqual(await dueFor(ref(full)), { order_ref: ref(full), kind: 'reversal', code: CODE, amount_cents: 2499, refunded_cents: 2499, occurred_at: T0 });
  await result(ref(full), 'sent', 2499, T0);
  assert.equal(await dueFor(ref(full)), undefined);

  const part = web(user, T0 + 30 * DAY, { type: 'RENEWAL' });
  await deliver(part);
  await result(ref(part), 'sent', 0, T0);
  await deliver(refund(part, 5, { type: 'REFUND', cancel_reason: undefined }));
  assert.equal((await dueFor(ref(part))).refunded_cents, 500);

  const foreign = web(user, T0 + 60 * DAY, { type: 'RENEWAL' });
  await deliver(foreign);
  await result(ref(foreign), 'sent', 0, T0);
  await deliver(refund(foreign, 5, { currency: 'EUR' }));
  assert.equal((await dueFor(ref(foreign))).refunded_cents, 2499, 'a refund in another currency takes the whole');
});

test('a refund before the sale is sent, or before it arrives, means nothing is reported', async () => {
  const user = await newUser();
  const before = linked(user, T0);
  await deliver(before);
  await deliver(refund(before, 26.99));
  assert.equal(await dueFor(ref(before)), undefined);
  assert.equal((await reports(user))[0].sale_state, 'cancelled');

  const late = web(user, T0 + 30 * DAY, { type: 'RENEWAL' });
  await deliver(refund(late, 26.99));
  await deliver(late);
  assert.equal(await dueFor(ref(late)), undefined);
});

test('a second part refund on one payment goes to a person, not to a guess', async () => {
  const sale = linked(await newUser(), T0);
  await deliver(sale);
  await result(ref(sale), 'sent', 0, T0);
  const first = refund(sale, 5);
  assert.equal(await deliver(first), 'refund_noted');
  assert.equal(await deliver(first), 'refund_noted', 'the same event again is one refund');
  assert.equal((await dueFor(ref(sale))).refunded_cents, 500);
  await result(ref(sale), 'sent', 500, T0);
  const told = async (one = sale) => (await notices()).filter((n) => n.order_ref === ref(one));
  assert.deepEqual(await told(), []);
  const second = refund(sale, 7);
  assert.equal(await deliver(second), 'refund_second_partial');
  assert.equal(await dueFor(ref(sale)), undefined, 'neither 700 nor 1200 is guessed');
  assert.deepEqual((await told()).map((n) => n.notice), ['refund_second_partial']);
  await service('select public.apm_service_partner_told($1::text[]) as r', [[ref(sale)]]);
  await deliver(second);
  assert.deepEqual(await told(), [], 'a redelivery is not told again');
  // Settled by hand, then one more: listed again.
  await admin("update private.partner_reports set sale_state = 'settled' where order_ref = $1", [ref(sale)]);
  await deliver(refund(sale, 1));
  assert.equal((await told()).length, 1);
  // A whole refund is not a guess: it goes through.
  const whole = linked(await newUser(), T0);
  await deliver(whole);
  await result(ref(whole), 'sent', 0, T0);
  await deliver(refund(whole, 5));
  await deliver(refund(whole, 7));
  await deliver(refund(whole, 26.99, { price_in_purchased_currency: undefined }));
  assert.equal((await dueFor(ref(whole))).refunded_cents, 2499);
  // Both parts arrive before the sale, or before it is sent: nothing is sent, a person is told.
  const early = linked(await newUser(), T0);
  await deliver(refund(early, 5));
  await deliver(refund(early, 7));
  await deliver(early);
  assert.equal(await dueFor(ref(early)), undefined);
  assert.deepEqual((await told(early)).map((n) => n.notice), ['refund_second_partial']);
});

test('a refund undone after it was taken off is told to the owner', async () => {
  const user = await newUser();
  const sale = linked(user, T0);
  await deliver(sale);
  await result(ref(sale), 'sent', 0, T0);
  await deliver(refund(sale, 26.99));
  await result(ref(sale), 'sent', 2499, T0);
  await deliver(refund(sale, 26.99, { type: 'REFUND_REVERSED', cancel_reason: undefined }));
  assert.ok((await notices()).some((n) => n.order_ref === ref(sale) && n.notice === 'refund_reversed'));
});

test('a held sale is listed until settled, and is told once', async () => {
  const user = await newUser();
  const sale = linked(user, T0, { currency: 'EUR' });
  assert.equal(await deliver(sale), 'held');
  assert.equal(await dueFor(ref(sale)), undefined);
  const listed = async () => (await notices()).filter((n) => n.order_ref === ref(sale));
  assert.equal((await listed()).length, 1);
  await service('select public.apm_service_partner_told($1::text[]) as r', [[ref(sale)]]);
  assert.equal((await listed()).length, 0);
  assert.equal((await reports(user))[0].sale_state, 'held');
});

test('a report that keeps failing is called stuck once, after seven days', async () => {
  const sale = linked(await newUser(), T0);
  await deliver(sale);
  assert.equal(await result(ref(sale), 'failed', 0, T0), false);
  assert.equal(await result(ref(sale), 'failed', 0, T0 + 7 * DAY - 1), false);
  assert.equal(await result(ref(sale), 'failed', 0, T0 + 7 * DAY), true);
  assert.equal(await result(ref(sale), 'failed', 0, T0 + 8 * DAY), false);
});

test('deleting the account removes the code and every queued payment, attached checkouts too', async () => {
  const user = await newUser();
  const checkout = nextId();
  await admin('insert into private.billing_checkout_links (checkout_id, user_id) values ($1, $2)', [checkout, user]);
  await deliver(linked(checkout, T0));
  assert.equal((await reports(user)).length, 1);
  const bystander = await newUser();
  await deliver(linked(bystander, T0));
  await admin('delete from auth.users where id = $1', [user]);
  const left = (await admin('select (select count(*) from private.partner_members where user_id in ($1, $2))::int as tags, (select count(*) from private.partner_reports where user_id in ($1, $2))::int as reports', [user, checkout])).rows[0];
  assert.deepEqual(left, { tags: 0, reports: 0 });
  assert.equal((await reports(bystander)).length, 1);
});

test('an account with partner rows, with none, and with only a checkout link all delete cleanly', async () => {
  const tagged = await newUser();
  await deliver(linked(tagged, T0));
  const plain = await newUser();
  const attached = await newUser();
  const checkout = nextId();
  await admin('insert into private.billing_checkout_links (checkout_id, user_id) values ($1, $2)', [checkout, attached]);
  // Deleted the way Supabase does it: by a role that may only touch auth.users.
  await db.exec('reset role; create role supabase_auth_admin nologin; grant usage on schema auth to supabase_auth_admin; grant select, delete on auth.users to supabase_auth_admin;');
  for (const user of [tagged, plain, attached]) {
    await asRole('supabase_auth_admin', 'delete from auth.users where id = $1', [user]);
    assert.equal((await admin('select count(*)::int as n from auth.users where id = $1', [user])).rows[0].n, 0);
  }
  assert.equal(await tag(tagged), undefined);
});

test('no signed-in or anonymous client can read or call any of it', async () => {
  for (const role of ['anon', 'authenticated']) {
    for (const sql of [
      "select public.apm_service_partner_record('{}'::jsonb)",
      'select public.apm_service_partner_due(now(), 1)',
      "select public.apm_service_partner_result('x', 'sent', 0, null, now())",
      'select public.apm_service_partner_notices()',
      "select public.apm_service_partner_told(array['x'])",
      'select * from private.partner_members',
      'select * from private.partner_reports',
    ]) await assert.rejects(asRole(role, sql), /permission denied/, `${role}: ${sql}`);
  }
});
