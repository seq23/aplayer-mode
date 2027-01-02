// One source of truth for price: PLAN_PRICES / CHIEF_OF_STAFF_INTRO_OFFERS /
// BILLING_PRODUCTS in src/index.ts (ADR-0004 monthly, ADR-0005 annual). Every doc is pinned to those constants here: a doc that
// states any other price on a line naming a tier fails this test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BILLING_CHANNELS,
  STORE_CHANNELS,
  WEB_BILLING_CONFIG,
  BILLING_PRODUCTS,
  COACH_BILLING_PRODUCTS,
  COACH_BUNDLE_PRICE,
  COACH_PLAN_PRICES,
  COACH_REVENUECAT_CONFIG,
  RETIRED_COACH_BILLING_PRODUCTS,
  VIRTUAL_COACH_ADDON_PRICE,
  REVENUECAT_CONFIG,
  billingProductFor,
  coachBillingProductFor,
  coachLongDealLine,
  coachPackageFor,
  coachPeriodSuffix,
  CHIEF_OF_STAFF_INTRO_OFFERS,
  PLAN_PRICES,
  decideAuthority,
  formatUsdCents,
  maxAutonomyForPlan,
  planPriceLabels,
  productPlanPolicies,
} from '../.test-dist/index.js';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

const cos = formatUsdCents(PLAN_PRICES.chief_of_staff.monthlyUsdCents);
const lifeOs = formatUsdCents(PLAN_PRICES.life_os.monthlyUsdCents);
const autopilot = formatUsdCents(PLAN_PRICES.autopilot.monthlyUsdCents);
const founding = formatUsdCents(CHIEF_OF_STAFF_INTRO_OFFERS.founding100.monthlyUsdCents);
const intro = formatUsdCents(CHIEF_OF_STAFF_INTRO_OFFERS.introductory.monthlyUsdCents);
const cosYear = formatUsdCents(PLAN_PRICES.chief_of_staff.annualUsdCents);
const lifeOsYear = formatUsdCents(PLAN_PRICES.life_os.annualUsdCents);
const autopilotYear = formatUsdCents(PLAN_PRICES.autopilot.annualUsdCents);

test('price constants are the owner-decided final prices (ADR-0004)', () => {
  assert.deepEqual(
    Object.values(PLAN_PRICES).map(({ plan, displayName, tagline, monthlyUsdCents, annualUsdCents, includes }) => [plan, displayName, tagline, monthlyUsdCents, annualUsdCents, includes]),
    [
      ['chief_of_staff', 'Executive Roundtable', 'plans and coaches you', 2499, 24999, null],
      ['life_os', 'Executive Suite', 'acts when you tap yes', 3999, 39999, 'chief_of_staff'],
      ['autopilot', 'Autopilot', 'handles it inside your rules', 7999, 79999, 'life_os'],
    ],
  );
  // ADR-0006: display names changed, internal keys did not. "Chief of Staff" is a job, never a plan.
  assert.deepEqual(
    Object.fromEntries(Object.entries(productPlanPolicies).map(([key, policy]) => [key, policy.displayName])),
    { beta: 'Executive Roundtable Beta', chief_of_staff: 'Executive Roundtable', life_os: 'Executive Suite', autopilot: 'Autopilot', household: 'Household OS' },
  );
  assert.match(productPlanPolicies.chief_of_staff.promise, /^Your five-person AI executive team, in one app\. .*you do the last step\.$/);
  for (const area of ['relationships', 'appointments and travel', 'bills and subscriptions', 'meals', 'health and life admin', 'the same Today and Radar']) {
    assert.ok(productPlanPolicies.life_os.promise.includes(area), `Executive Suite promise covers ${area}`);
  }
  // Production executes calendar actions only (services/api/wrangler.jsonc; promise audit 27 Nov 2026).
  assert.match(productPlanPolicies.life_os.promise, /acts on your calendar when you tap yes/);
  assert.match(productPlanPolicies.autopilot.promise, /never spends money/, 'the no-spend promise stays (claims safety)');
  for (const policy of Object.values(productPlanPolicies)) {
    assert.doesNotMatch(`${policy.displayName} ${policy.promise}`, /Chief of Staff|Life OS/, `${policy.plan}: no retired plan name`);
  }
  for (const plan of Object.values(PLAN_PRICES)) assert.doesNotMatch(`${plan.displayName} ${plan.tagline}`, /Chief of Staff|Life OS/);
  for (const plan of Object.values(PLAN_PRICES)) {
    assert.deepEqual(Object.keys(plan).sort(), ['annualUsdCents', 'displayName', 'includes', 'monthlyUsdCents', 'plan', 'tagline'], 'no other price fields');
    // ADR-0005 "2 months free": the annual price is ten months, rounded to the .99 price point.
    assert.ok(Math.abs(plan.annualUsdCents - 10 * plan.monthlyUsdCents) < 100, `${plan.plan} annual is ~10 x monthly`);
    assert.equal(plan.annualUsdCents % 100, 99, `${plan.plan} annual ends in .99`);
  }
  assert.deepEqual(CHIEF_OF_STAFF_INTRO_OFFERS, {
    founding100: { subscribers: 100, monthlyUsdCents: 999, lockedWhileContinuouslySubscribed: true },
    introductory: { monthlyUsdCents: 999, months: 3, thenMonthlyUsdCents: 2499 },
  });
  assert.equal(CHIEF_OF_STAFF_INTRO_OFFERS.introductory.thenMonthlyUsdCents, PLAN_PRICES.chief_of_staff.monthlyUsdCents, 'intro rolls onto the standard price');
  assert.deepEqual([...BILLING_CHANNELS], ['app_store', 'google_play', 'web']);
  assert.deepEqual([...STORE_CHANNELS], ['app_store', 'google_play'], 'web is never an in-app store channel');
  assert.equal(formatUsdCents(2499), '$24.99');
  assert.equal(formatUsdCents(999), '$9.99');
  assert.equal(formatUsdCents(0), '$0.00');
  assert.throws(() => formatUsdCents(24.99), /price_cents_invalid/);
});

test('ladder is cumulative: each tier includes the one below and keeps all its capabilities', () => {
  const order = ['chief_of_staff', 'life_os', 'autopilot'];
  for (let i = 1; i < order.length; i += 1) {
    assert.equal(PLAN_PRICES[order[i]].includes, order[i - 1]);
    assert.ok(PLAN_PRICES[order[i]].monthlyUsdCents > PLAN_PRICES[order[i - 1]].monthlyUsdCents);
    for (const cap of productPlanPolicies[order[i - 1]].capabilities) assert.ok(productPlanPolicies[order[i]].capabilities.includes(cap), `${order[i]} keeps ${cap}`);
  }
  for (const plan of order) assert.equal(productPlanPolicies[plan].displayName, PLAN_PRICES[plan].displayName);
});

test('API plan labels are derived from the constants, never typed by hand', () => {
  assert.ok(planPriceLabels.chief_of_staff.startsWith(`${cos}/mo`));
  assert.ok(planPriceLabels.chief_of_staff.includes(`founding 100: ${founding}/mo locked`));
  assert.ok(planPriceLabels.chief_of_staff.includes(`${intro}/mo for the first 3 months`));
  assert.ok(planPriceLabels.chief_of_staff.startsWith(`${cos}/mo or ${cosYear}/yr · `));
  assert.equal(planPriceLabels.life_os, `${lifeOs}/mo or ${lifeOsYear}/yr · includes Executive Roundtable`);
  assert.equal(planPriceLabels.autopilot, `${autopilot}/mo or ${autopilotYear}/yr · includes Executive Suite`);
  for (const label of Object.values(planPriceLabels)) assert.doesNotMatch(label, /Chief of Staff|Life OS/, `retired plan name in API label: ${label}`);
  assert.equal(cosYear, '$249.99');
  assert.equal(lifeOsYear, '$399.99');
  assert.equal(autopilotYear, '$799.99');
  assert.equal(planPriceLabels.household, 'Waitlist only');
  assert.equal(planPriceLabels.beta, 'Free during beta');
  for (const label of Object.values(planPriceLabels)) assert.ok(!/hypothesis|~/.test(label), `no hypothesis wording: ${label}`);
});

test('buying Autopilot never grants autonomy without permission', () => {
  const base = {
    userId: 'u',
    domain: 'calendar',
    requestedLevel: 5,
    entitlement: { domain: 'calendar', maxAvailableLevel: maxAutonomyForPlan('autopilot', 'calendar'), enabled: true },
    globalExecutionEnabled: true,
    domainExecutionEnabled: true,
  };
  assert.equal(base.entitlement.maxAvailableLevel, 5, 'Autopilot entitlement reaches level 5');
  const noPermission = decideAuthority(base);
  assert.equal(noPermission.allowed, false);
  assert.equal(noPermission.reason, 'permission_missing_or_disabled');
});

test('product catalogue: every tier x period on every channel (both stores + web), Founding 100 is CoS monthly only', () => {
  const ids = BILLING_PRODUCTS.map((item) => item.productId);
  assert.equal(new Set(ids).size, ids.length, 'product ids are unique');
  assert.equal(BILLING_PRODUCTS.length, 21);
  for (const store of BILLING_CHANNELS) {
    for (const plan of Object.keys(PLAN_PRICES)) {
      for (const period of ['monthly', 'annual']) {
        const standard = BILLING_PRODUCTS.filter((item) => item.store === store && item.plan === plan && item.period === period && item.offer === 'standard');
        assert.equal(standard.length, 1, `${store} ${plan} ${period}`);
        assert.equal(standard[0].usdCents, period === 'annual' ? PLAN_PRICES[plan].annualUsdCents : PLAN_PRICES[plan].monthlyUsdCents);
      }
    }
    const founding = BILLING_PRODUCTS.filter((item) => item.store === store && item.offer === 'founding');
    assert.equal(founding.length, 1, `${store} has exactly one Founding 100 product`);
    assert.deepEqual([founding[0].plan, founding[0].period, founding[0].usdCents], ['chief_of_staff', 'monthly', CHIEF_OF_STAFF_INTRO_OFFERS.founding100.monthlyUsdCents]);
  }
  for (const item of BILLING_PRODUCTS) {
    if (item.store === 'google_play') assert.match(item.productId, /^apm_[a-z]+:[a-z0-9-]+$/, 'Play ids are <subscription>:<base plan>');
    else if (item.store === 'web') assert.match(item.productId, /^apm_web_(cos|lifeos|autopilot)_(monthly|annual)(_founding)?$/, 'web ids are apm_web_<tier>_<period>[_founding]');
    else { assert.match(item.productId, /^apm_[a-z_]+$/); assert.ok(!item.productId.startsWith('apm_web_'), 'apm_web_ is reserved for the web channel'); }
    assert.equal(billingProductFor(item.productId), item);
  }
  assert.equal(billingProductFor('apm_cos_monthly_FOUNDING'), undefined, 'exact match only');
  assert.notEqual(REVENUECAT_CONFIG.defaultOffering, REVENUECAT_CONFIG.foundingOffering);
  assert.equal(REVENUECAT_CONFIG.webhookPath, '/v1/billing/revenuecat/webhook');
  // The web dashboard step uses exactly the catalogue's web ids, and the web prices are the store prices.
  assert.deepEqual([...WEB_BILLING_CONFIG.productIds], BILLING_PRODUCTS.filter((item) => item.store === 'web').map((item) => item.productId));
  for (const item of BILLING_PRODUCTS.filter((p) => p.store === 'web')) {
    const twin = BILLING_PRODUCTS.find((p) => p.store === 'app_store' && p.plan === item.plan && p.period === item.period && p.offer === item.offer);
    assert.equal(item.usdCents, twin.usdCents, `${item.productId} costs what the App Store twin costs`);
  }
  assert.deepEqual([...WEB_BILLING_CONFIG.webhookStores], ['RC_BILLING', 'STRIPE']);
  assert.equal(WEB_BILLING_CONFIG.returnUrl, 'https://app.aplayermode.com/billing/return');
});

test('the web-billing named stop (RUNBOOK.md) and docs/33 §9 name exactly the web catalogue', () => {
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const runbook = readFileSync(join(root, 'RUNBOOK.md'), 'utf8');
  const doc = readFileSync(join(root, 'docs/33-BILLING-PHASE-D.md'), 'utf8');
  const listed = [...runbook.matchAll(/^\s+- `(apm_web_[a-z_]+)`/gm)].map((m) => m[1]);
  assert.deepEqual(listed, [...WEB_BILLING_CONFIG.productIds], 'the RUNBOOK lists every web product id, in catalogue order, and nothing else');
  for (const id of WEB_BILLING_CONFIG.productIds) assert.ok(doc.includes(`\`${id}\``), `docs/33 §9 names ${id}`);
  for (const text of [runbook, doc]) {
    assert.ok(text.includes(WEB_BILLING_CONFIG.returnUrl), 'the return URL');
    for (const name of [...Object.values(WEB_BILLING_CONFIG.purchaseLinkEnv), WEB_BILLING_CONFIG.sandboxTesterSecret, WEB_BILLING_CONFIG.portalKeySecret]) assert.ok(text.includes(name), name);
  }
  assert.match(runbook, /### Stripe account for A Player Mode \(owner\)/);
  assert.match(runbook, /NOT West Peek/);
  assert.ok(runbook.includes(REVENUECAT_CONFIG.webhookPath));
});

test('Virtual AI Coach prices (her ruling 5 Dec 2026): coach $99.99/mo or $899.99/yr; bundle $149.99/mo or $749.99 every 6 months; no yearly bundle', () => {
  assert.equal(COACH_BUNDLE_PRICE.monthlyUsdCents, 14999);
  assert.deepEqual(COACH_BUNDLE_PRICE.long, { period: 'six_month', usdCents: 74999, months: 6, paidMonths: 5 });
  assert.equal(COACH_BUNDLE_PRICE.subscriptionGroup, 'group_1_os');
  assert.deepEqual([...COACH_BUNDLE_PRICE.includes], ['autopilot', 'virtual_coach']);

  assert.equal(VIRTUAL_COACH_ADDON_PRICE.monthlyUsdCents, 9999);
  assert.deepEqual(VIRTUAL_COACH_ADDON_PRICE.long, { period: 'annual', usdCents: 89999, months: 12, paidMonths: 9 });
  assert.equal(VIRTUAL_COACH_ADDON_PRICE.subscriptionGroup, 'group_2_coach');

  // Bundle saves $30/mo vs. Autopilot ($79.99) + Virtual AI Coach ($99.99) = $179.98.
  const combinedSeparate = PLAN_PRICES.autopilot.monthlyUsdCents + VIRTUAL_COACH_ADDON_PRICE.monthlyUsdCents;
  assert.equal(combinedSeparate - COACH_BUNDLE_PRICE.monthlyUsdCents, 2999);

  // "Pay N months, get M": the longer price is N x monthly, at the .99 price point.
  for (const plan of [COACH_BUNDLE_PRICE, VIRTUAL_COACH_ADDON_PRICE]) {
    assert.ok(Math.abs(plan.long.usdCents - plan.long.paidMonths * plan.monthlyUsdCents) < 100, `${plan.plan} long = paid months x monthly`);
    assert.equal(plan.long.usdCents % 100, 99, `${plan.plan} long ends in .99`);
  }
  assert.equal(coachLongDealLine(VIRTUAL_COACH_ADDON_PRICE), 'Pay 9 months, get 12 (3 months free)');
  assert.equal(coachLongDealLine(COACH_BUNDLE_PRICE), 'Pay 5 months, get 6 (1 month free)');
  assert.equal(`${formatUsdCents(COACH_BUNDLE_PRICE.long.usdCents)}${coachPeriodSuffix('six_month')}`, '$749.99 every 6 months');
  assert.equal(`${formatUsdCents(VIRTUAL_COACH_ADDON_PRICE.long.usdCents)}${coachPeriodSuffix('annual')}`, '$899.99/year');

  // On sale: each app store sells each coach plan monthly and in its ONE longer period, nothing else.
  // The coach is an app feature only: nothing coach is sold on the web (her ruling 18 Dec 2026).
  assert.equal(COACH_BILLING_PRODUCTS.length, 8);
  assert.ok(!COACH_BILLING_PRODUCTS.some((p) => p.store === 'web'), 'no coach product is on sale on the web');
  assert.deepEqual([...COACH_REVENUECAT_CONFIG.webProductIds], []);
  assert.ok(!('purchaseLinkEnv' in COACH_REVENUECAT_CONFIG), 'no web purchase link for the coach');
  const allIds = [...BILLING_PRODUCTS, ...COACH_BILLING_PRODUCTS, ...RETIRED_COACH_BILLING_PRODUCTS].map((p) => p.productId);
  assert.equal(new Set(allIds).size, 36, 'all 36 catalogue product IDs are globally unique');
  for (const store of BILLING_CHANNELS.filter((c) => c !== 'web')) {
    for (const [plan, periods] of [['autopilot_coach', ['monthly', 'six_month']], ['virtual_coach', ['monthly', 'annual']]]) {
      assert.deepEqual(COACH_BILLING_PRODUCTS.filter((p) => p.store === store && p.plan === plan).map((p) => p.period).sort(), [...periods].sort(), `${store} ${plan}`);
      for (const period of periods) {
        const [match] = COACH_BILLING_PRODUCTS.filter((p) => p.store === store && p.plan === plan && p.period === period);
        assert.equal(match.entitlementScope, plan === 'autopilot_coach' ? 'os_tier' : 'coach_addon');
        assert.equal(match.usdCents, period === 'monthly' ? COACH_PLAN_PRICES[plan].monthlyUsdCents : COACH_PLAN_PRICES[plan].long.usdCents);
        assert.equal(coachBillingProductFor(match.productId), match);
      }
    }
  }
  // The store ids made on 5 Dec 2026 (App Store Connect, Play base plan, RevenueCat package).
  assert.ok(coachBillingProductFor('apm_autopilot_coach_six_month'));
  assert.ok(coachBillingProductFor('apm_autopilot_coach:six-month'));
  assert.equal(coachPackageFor('autopilot_coach', 'long'), 'autopilot_coach_six_month');
  assert.equal(coachPackageFor('virtual_coach', 'long'), 'coach_annual');
  // The yearly bundle is never on sale or in a package, but an event for one still maps (whoever holds one keeps it).
  assert.ok(!COACH_BILLING_PRODUCTS.some((p) => p.plan === 'autopilot_coach' && p.period === 'annual'));
  assert.ok(!JSON.stringify(COACH_REVENUECAT_CONFIG).includes('autopilot_coach_annual'));
  // Retired rows still map (whoever holds one keeps it): the yearly bundle and the 4 web coach rows.
  for (const retired of RETIRED_COACH_BILLING_PRODUCTS) assert.equal(coachBillingProductFor(retired.productId), retired);
  assert.equal(RETIRED_COACH_BILLING_PRODUCTS.filter((p) => p.store === 'web').length, 5);
  assert.equal(COACH_REVENUECAT_CONFIG.coachOffering, 'coach_addon');
  assert.equal(COACH_REVENUECAT_CONFIG.entitlements.virtual_coach, 'virtual_coach');
});
