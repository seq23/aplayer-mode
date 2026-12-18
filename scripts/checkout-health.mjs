#!/usr/bin/env node
// Checkout health of the WEB app (app.aplayermode.com): can every web-sold OS tier open a card checkout?
// Read-only: it GETs pages and lists RevenueCat configuration; it never buys, writes or signs in.
// The truth is packages/policy BILLING_PRODUCTS rows with store 'web' (the Virtual AI Coach is an app feature, not
// sold on the web, and is not checked here). A web product can check out only when:
//   1. its offering's Web Purchase Link is configured (apps/mobile/web-billing.json, or the EXPO_PUBLIC_RC_WEB_PURCHASE_URL[_FOUNDING] variable);
//   2. that link is a LIVE RevenueCat link for the right offering with the right return page. A link's own page
//      answers 200 for ANY token (a single-page app, measured 18 Dec 2026: pay.rev.cat/doesnotexist000/ is 200), so the
//      check reads the config the page itself loads, GET https://pay.rev.cat/v1/checkoutportal/config/<token> (public,
//      not in RevenueCat's API docs): a real link answers 200 JSON naming its offering and success redirect; a deleted or
//      mistyped one answers the app shell (not JSON);
//   3. with --bundle <origin>: the LIVE web bundle really contains that link (a deploy that built without it
//      shows "Card payments open shortly" while 1 and 2 stay green);
//   4. with a RevenueCat v2 key in REVENUECAT_V2_SECRET_KEY: the product exists, is active, and sits in a package of its offering.
// Output (stdout, one JSON line): {"status":"OK"|"BROKEN","checked":N,"broken":[product ids],"revenuecat":"checked"|"not checked (...)"}.
// Reasons go to stderr as `NAMED STOP [CHECKOUT_NOT_CONFIGURED] <id>: <reason>` and the exit code is 1. Anything it
// could not read is BROKEN (unsure), never OK; names only, never a key or a value.
// usage: node scripts/checkout-health.mjs [--bundle https://app.aplayermode.com]
//        node scripts/checkout-health.mjs --self-check
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { webBillingEnv } from '../apps/mobile/scripts/web-billing-env.mjs';

const RC_PROJECT = 'proj2c0586cf';
const LINK_ENV = { default: 'EXPO_PUBLIC_RC_WEB_PURCHASE_URL', founding: 'EXPO_PUBLIC_RC_WEB_PURCHASE_URL_FOUNDING' };
/** packages/policy is TypeScript: bundle it to a temp file and import that (the same way scripts/play-billing-check.mjs does). */
export async function loadPolicy() {
  const { build } = await import('esbuild');
  const dir = await mkdtemp(join(tmpdir(), 'apm-checkout-policy-'));
  try {
    await build({ entryPoints: { policy: fileURLToPath(new URL('../packages/policy/src/index.ts', import.meta.url)) }, bundle: true, format: 'esm', platform: 'neutral', outdir: dir, logLevel: 'silent', outExtension: { '.js': '.mjs' } });
    return await import(pathToFileURL(join(dir, 'policy.mjs')).href);
  } finally { await rm(dir, { recursive: true, force: true }); }
}

const offeringOf = (p) => (p.offer === 'founding' ? 'founding' : 'default');

/** Pure verdict. input: { products, links:{default,founding}, linkInfo:{url:{status,offering?,redirect?}}, returnUrl, bundle:null|{error?,text?}, rc:null|{error?,products,offerings} } */
export function checkoutHealth({ products, links, linkInfo = {}, returnUrl, bundle = null, rc = null }) {
  const reasons = {};
  const bad = (id, why) => { (reasons[id] ??= []).push(why); };
  for (const p of products) {
    const o = offeringOf(p);
    const url = links[o];
    if (!url) { bad(p.productId, `no Web Purchase Link for offering "${o}" (${LINK_ENV[o]} is empty)`); }
    else {
      const info = linkInfo[url];
      if (!info || info.status !== 200) bad(p.productId, `the "${o}" Web Purchase Link answered ${info?.status ?? 'nothing (not read)'}, not 200`);
      else {
        if (info.offering !== o) bad(p.productId, info.offering ? `the "${o}" Web Purchase Link opens offering "${info.offering}"` : `the "${o}" Web Purchase Link is not a live RevenueCat link (no link config behind it)`);
        if (returnUrl && info.redirect !== returnUrl) bad(p.productId, `the "${o}" Web Purchase Link returns the buyer to ${info.redirect ?? 'nowhere'}, not ${returnUrl}`);
      }
      if (bundle) {
        if (bundle.error) bad(p.productId, `the live bundle was not read (${bundle.error})`);
        else if (!bundle.text.includes(url)) bad(p.productId, `the live bundle does not contain the "${o}" Web Purchase Link`);
      }
    }
    if (rc) {
      if (rc.error) { bad(p.productId, `RevenueCat was not read (${rc.error})`); continue; }
      const product = rc.products.find((x) => x.store_identifier === p.productId);
      if (!product) bad(p.productId, 'RevenueCat has no such product');
      else if (product.state && product.state !== 'active') bad(p.productId, `RevenueCat product state is ${product.state}, not active`);
      const offering = rc.offerings.find((x) => x.lookup_key === o);
      if (!offering) bad(p.productId, `RevenueCat has no offering "${o}"`);
      else {
        if (offering.state && offering.state !== 'active') bad(p.productId, `RevenueCat offering "${o}" is ${offering.state}, not active`);
        const inPackage = (offering.packages?.items ?? []).some((pkg) => (pkg.products?.items ?? []).some((x) => x.product?.store_identifier === p.productId));
        if (!inPackage) bad(p.productId, `RevenueCat offering "${o}" has no package holding the product`);
      }
    }
  }
  const broken = Object.keys(reasons);
  const status = products.length > 0 && broken.length === 0 ? 'OK' : 'BROKEN';
  if (!products.length) reasons['(policy)'] = ['packages/policy lists no web products (nothing to check)'];
  return { status, checked: products.length, broken, reasons };
}

/** What RevenueCat's own link page loads for a token: { status, offering, redirect } (offering is undefined for a token that is not a link). */
export async function readLink(url, fetchFn = globalThis.fetch, wait = 4000) {
  const token = new URL(url).pathname.split('/').filter(Boolean)[0];
  const res = await getText(fetchFn, `https://pay.rev.cat/v1/checkoutportal/config/${token}`, 3, wait);
  let config;
  try { config = JSON.parse(res.text)?.config; } catch { /* the app shell, not JSON: not a link */ }
  return { status: res.status, offering: config?.offering_identifier, redirect: config?.redirect?.success_redirect_url };
}

async function getText(fetchFn, url, tries = 3, wait = 4000) {
  let last = 'unreachable';
  for (let i = 0; i < tries; i += 1) {
    try {
      const res = await fetchFn(url, { redirect: 'follow', signal: AbortSignal.timeout(20000) });
      const text = await res.text();
      if (res.status === 200 || i === tries - 1) return { status: res.status, text };
      last = res.status;
    } catch (error) { last = String(error.cause?.code ?? error.name ?? 'error'); if (i === tries - 1) return { status: last, text: '' }; }
    await new Promise((r) => setTimeout(r, wait));
  }
  return { status: last, text: '' };
}

export async function readBundle(origin, fetchFn = globalThis.fetch, wait = 4000) {
  const bust = `?checkout-health=${Date.now()}`;
  const page = await getText(fetchFn, `${origin}/${bust}`, 3, wait);
  if (page.status !== 200) return { error: `${origin}/ answered ${page.status}` };
  const srcs = [...page.text.matchAll(/<script[^>]+src="([^"]*\/_expo\/static\/js\/web\/[^"]+\.js)"/g)].map((m) => m[1]);
  if (!srcs.length) return { error: 'no app script on the page' };
  let text = '';
  for (const src of srcs) {
    const js = await getText(fetchFn, new URL(src, `${origin}/`).href, 3, wait);
    if (js.status !== 200) return { error: `${src} answered ${js.status}` };
    text += js.text;
  }
  return { text };
}

export async function readRevenueCat(key, fetchFn = globalThis.fetch) {
  try {
    const list = async (path) => {
      let url = `https://api.revenuecat.com/v2/projects/${RC_PROJECT}${path}`;
      const items = [];
      for (let page = 0; url && page < 10; page += 1) {
        const res = await fetchFn(url, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20000) });
        if (!res.ok) throw new Error(`${path.split('?')[0]} answered ${res.status}`);
        const body = await res.json();
        items.push(...(body.items ?? []));
        url = body.next_page ? new URL(body.next_page, 'https://api.revenuecat.com').href : null;
      }
      return items;
    };
    return { products: await list('/products?limit=100'), offerings: await list('/offerings?limit=100&expand=items.package.product') };
  } catch (error) { return { error: String(error.message ?? error).slice(0, 120) }; }
}

export async function run({ bundleOrigin, env = process.env, fetchFn = globalThis.fetch, policy, config, wait = 4000 } = {}) {
  policy ??= await loadPolicy();
  config ??= JSON.parse(readFileSync(new URL('../apps/mobile/web-billing.json', import.meta.url), 'utf8'));
  const products = policy.BILLING_PRODUCTS.filter((p) => p.store === 'web');
  let links;
  try {
    const set = webBillingEnv(config, env);
    links = { default: set[LINK_ENV.default], founding: set[LINK_ENV.founding] };
  } catch (error) { links = { default: '', founding: '' }; env = { ...env, _linkError: String(error.message) }; }
  const linkInfo = {};
  for (const url of new Set(Object.values(links).filter(Boolean))) linkInfo[url] = await readLink(url, fetchFn, wait);
  // The new version takes a moment to reach every edge: read the live bundle up to 3 times until it holds every configured link.
  let bundle = null;
  if (bundleOrigin) {
    for (let i = 0; i < 3; i += 1) {
      bundle = await readBundle(bundleOrigin.replace(/\/$/, ''), fetchFn, wait);
      if (!bundle.error && Object.values(links).filter(Boolean).every((u) => bundle.text.includes(u))) break;
      if (i < 2) await new Promise((r) => setTimeout(r, wait));
    }
  }
  const key = env.REVENUECAT_V2_SECRET_KEY;
  const rc = key ? await readRevenueCat(key, fetchFn) : null;
  const verdict = checkoutHealth({ products, links, linkInfo, returnUrl: policy.WEB_BILLING_CONFIG?.returnUrl, bundle, rc });
  if (env._linkError) for (const id of verdict.broken) verdict.reasons[id].push(env._linkError);
  return { ...verdict, revenuecat: key ? 'checked' : 'not checked (no REVENUECAT_V2_SECRET_KEY in this shell)' };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const at = process.argv.indexOf('--bundle');
  let out;
  try { out = await run({ bundleOrigin: at > 0 ? process.argv[at + 1] : undefined }); }
  catch (error) { console.log(JSON.stringify({ status: 'BROKEN', checked: 0, broken: [], revenuecat: 'not checked' })); console.error(`NAMED STOP [CHECKOUT_NOT_CONFIGURED] the check could not run: ${String(error.message ?? error).slice(0, 200)}`); process.exit(1); }
  const { reasons, ...line } = out;
  console.log(JSON.stringify(line));
  for (const [id, why] of Object.entries(reasons)) for (const w of why) console.error(`NAMED STOP [CHECKOUT_NOT_CONFIGURED] ${id}: ${w}`);
  process.exit(line.status === 'OK' ? 0 : 1);
}
