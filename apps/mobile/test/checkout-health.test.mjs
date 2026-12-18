// Checkout health of the web app (scripts/checkout-health.mjs): every web-sold OS tier must be able to open a card
// checkout, and the web deploy must run the check. 18 Dec 2026: only Dream Wedding had such a check; a deploy that
// drops a RevenueCat Web Purchase Link shows "Card payments open shortly" and nothing notices.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkoutHealth, loadPolicy, run } from '../../../scripts/checkout-health.mjs';

const repoDir = fileURLToPath(new URL('../../../', import.meta.url));
const DEFAULT = 'https://pay.rev.cat/defaulttoken/';
const FOUNDING = 'https://pay.rev.cat/foundingtoken/';
const policy = await loadPolicy();
const products = policy.BILLING_PRODUCTS.filter((p) => p.store === 'web');
const founding = products.filter((p) => p.offer === 'founding').map((p) => p.productId);
const links = { default: DEFAULT, founding: FOUNDING };
const ok200 = { [DEFAULT]: 200, [FOUNDING]: 200 };
const bundleWith = { text: `x ${DEFAULT} y ${FOUNDING} z` };
const pkg = (id) => ({ products: { items: [{ product: { store_identifier: id } }] } });
const rcWorld = () => ({
  products: products.map((p) => ({ store_identifier: p.productId, state: 'active' })),
  // offering "default" holds the standard tiers; "founding" swaps the intro price product for the founding one.
  offerings: [
    { lookup_key: 'default', state: 'active', packages: { items: products.filter((p) => p.offer !== 'founding').map((p) => pkg(p.productId)) } },
    { lookup_key: 'founding', state: 'active', packages: { items: products.filter((p) => p.productId !== 'apm_web_cos_monthly').map((p) => pkg(p.productId)) } },
  ],
});

test('the check covers the 7 web OS tiers and never the coach', () => {
  assert.equal(products.length, 7);
  assert.ok(products.every((p) => /^apm_web_(cos|lifeos|autopilot)_/.test(p.productId)), products.map((p) => p.productId).join());
  assert.deepEqual(founding, ['apm_web_cos_monthly_founding']);
  assert.ok(!/coach/i.test(JSON.stringify(checkoutHealth({ products, links, linkStatus: ok200 }))));
});

test('OK only when links are configured and answer 200 (no coach link needed)', () => {
  const v = checkoutHealth({ products, links, linkStatus: ok200 });
  assert.deepEqual([v.status, v.checked, v.broken], ['OK', 7, []]);
});

test('a missing link is BROKEN for exactly the products of its offering', () => {
  let v = checkoutHealth({ products, links: { default: '', founding: FOUNDING }, linkStatus: ok200 });
  assert.equal(v.status, 'BROKEN');
  assert.equal(v.broken.length, 6);
  assert.ok(!v.broken.includes('apm_web_cos_monthly_founding'));
  v = checkoutHealth({ products, links: { default: DEFAULT, founding: '' }, linkStatus: ok200 });
  assert.deepEqual(v.broken, ['apm_web_cos_monthly_founding']);
  assert.match(v.reasons.apm_web_cos_monthly_founding[0], /EXPO_PUBLIC_RC_WEB_PURCHASE_URL_FOUNDING is empty/);
});

test('a link that 404s, or was never read, is BROKEN (unsure is never OK)', () => {
  assert.equal(checkoutHealth({ products, links, linkStatus: { ...ok200, [DEFAULT]: 404 } }).broken.length, 6);
  assert.equal(checkoutHealth({ products, links, linkStatus: { [DEFAULT]: 200 } }).status, 'BROKEN');
  assert.equal(checkoutHealth({ products, links, linkStatus: { ...ok200, [FOUNDING]: 'ECONNRESET' } }).status, 'BROKEN');
});

test('the live bundle must contain the link; an unreadable bundle is BROKEN', () => {
  assert.equal(checkoutHealth({ products, links, linkStatus: ok200, bundle: bundleWith }).status, 'OK');
  const v = checkoutHealth({ products, links, linkStatus: ok200, bundle: { text: `only ${FOUNDING}` } });
  assert.equal(v.broken.length, 6);
  assert.match(v.reasons.apm_web_cos_annual[0], /live bundle does not contain/);
  assert.equal(checkoutHealth({ products, links, linkStatus: ok200, bundle: { error: 'answered 500' } }).status, 'BROKEN');
});

test('RevenueCat: a missing, inactive or unpackaged product, or an unreadable API, is BROKEN', () => {
  assert.equal(checkoutHealth({ products, links, linkStatus: ok200, rc: rcWorld() }).status, 'OK');
  let rc = rcWorld(); rc.products = rc.products.filter((p) => p.store_identifier !== 'apm_web_lifeos_annual');
  assert.deepEqual(checkoutHealth({ products, links, linkStatus: ok200, rc }).broken, ['apm_web_lifeos_annual']);
  rc = rcWorld(); rc.products.find((p) => p.store_identifier === 'apm_web_autopilot_annual').state = 'archived';
  assert.deepEqual(checkoutHealth({ products, links, linkStatus: ok200, rc }).broken, ['apm_web_autopilot_annual']);
  rc = rcWorld(); rc.offerings.find((o) => o.lookup_key === 'founding').packages.items = [];
  assert.deepEqual(checkoutHealth({ products, links, linkStatus: ok200, rc }).broken, ['apm_web_cos_monthly_founding']);
  assert.equal(checkoutHealth({ products, links, linkStatus: ok200, rc: { error: 'answered 401' } }).broken.length, 7);
});

test('nothing to check is BROKEN, never OK', () => {
  assert.equal(checkoutHealth({ products: [], links, linkStatus: ok200 }).status, 'BROKEN');
});

// The real path: run() with the real policy and a fake network.
const config = { EXPO_PUBLIC_RC_WEB_PURCHASE_URL: DEFAULT, EXPO_PUBLIC_RC_WEB_PURCHASE_URL_FOUNDING: FOUNDING };
const page = '<html><script src="/_expo/static/js/web/entry-abc.js" defer></script></html>';
const net = ({ status = {}, js = `${DEFAULT} ${FOUNDING}`, rc = rcWorld(), rcStatus = 200 } = {}) => async (url) => {
  const u = String(url);
  const reply = (code, body) => ({ status: code, ok: code < 400, text: async () => body, json: async () => body });
  if (u in status) return reply(status[u], '');
  if (u === DEFAULT || u === FOUNDING) return reply(200, '');
  if (u.startsWith('https://app.example/_expo')) return reply(200, js);
  if (u.startsWith('https://app.example/')) return reply(200, page);
  if (u.includes('/products')) return reply(rcStatus, { items: rc.products });
  if (u.includes('/offerings')) return reply(rcStatus, { items: rc.offerings });
  throw new Error(`unexpected ${u}`);
};
const go = (over = {}, env = {}) => run({ policy, config, env, wait: 0, bundleOrigin: 'https://app.example', fetchFn: net(over) });

test('run(): green when links answer, the bundle holds them and RevenueCat agrees', async () => {
  const v = await go({}, { REVENUECAT_V2_SECRET_KEY: 'k' });
  assert.deepEqual([v.status, v.checked, v.broken, v.revenuecat], ['OK', 7, [], 'checked']);
  assert.match((await go()).revenuecat, /^not checked/);
});

test('run(): a 404 link, a bundle built without the link, and a failing RevenueCat key are each BROKEN', async () => {
  assert.equal((await go({ status: { [DEFAULT]: 404 } })).broken.length, 6);
  assert.equal((await go({ js: `only ${DEFAULT}` })).broken.length, 1);
  assert.equal((await go({ rcStatus: 401 }, { REVENUECAT_V2_SECRET_KEY: 'k' })).broken.length, 7);
});

test('run(): an EMPTY environment variable overrides the committed link and is BROKEN; a non-RevenueCat link is refused', async () => {
  assert.equal((await go({}, { EXPO_PUBLIC_RC_WEB_PURCHASE_URL: '' })).broken.length, 6);
  const v = await go({}, { EXPO_PUBLIC_RC_WEB_PURCHASE_URL: 'https://evil.example/x' });
  assert.equal(v.status, 'BROKEN');
  assert.ok(v.broken.length >= 6);
});

test('the web deploy runs the check before building and again, against the live bundle, after wrangler deploy', async () => {
  const sh = await readFile(join(repoDir, 'scripts/deploy-web-production.sh'), 'utf8');
  const at = (re) => sh.search(re); // a line that STARTS with the command (a commented-out one does not count)
  const pre = at(/^node \.\.\/\.\.\/scripts\/checkout-health\.mjs \|\|/m);
  const build = at(/^npx expo export/m);
  const deploy = at(/^npx wrangler deploy/m);
  const post = at(/^node \.\.\/\.\.\/scripts\/checkout-health\.mjs --bundle https:\/\/app\.aplayermode\.com \|\|/m);
  assert.ok(pre > 0 && pre < build && build < deploy && deploy < post, [pre, build, deploy, post].join());
  assert.equal((sh.match(/NAMED STOP \[CHECKOUT_NOT_CONFIGURED\]/g) ?? []).length, 2);
});
