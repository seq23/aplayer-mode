// The partner code in the website (docs/43-PARTNER-TRACE.md): only the exact shape is kept, the last link
// opened wins, it lapses after 30 days, it rides on every card checkout link as custom metadata, and it
// is removed from the browser when the account is deleted. It stays out of analytics and every other screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const appDir = fileURLToPath(new URL('../', import.meta.url));
const LINK = 'https://pay.rev.cat/abcDEF123';
const FOUNDING_LINK = 'https://pay.rev.cat/foundXYZ789';
const USER = '00000000-0000-4000-8000-0000000000aa';
const DAY = 86_400_000;
const FIRST = 'APM-ABC234';
const SECOND = 'APM-XYZ789';
let outDir; let ref; let checkout; let precheckout;

function browser() {
  const kept = new Map();
  globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, String(v)); }, removeItem: (k) => { kept.delete(k); } };
  return kept;
}

test.before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'apm-partner-ref-'));
  await build({
    entryPoints: { ref: join(appDir, 'src/billing/partnerRef.ts'), checkout: join(appDir, 'src/billing/webCheckout.ts'), precheckout: join(appDir, 'src/billing/precheckout.ts') },
    bundle: true, format: 'esm', platform: 'neutral', mainFields: ['module', 'main'], outdir: outDir, logLevel: 'silent',
  });
  ref = await import(pathToFileURL(join(outDir, 'ref.js')).href);
  checkout = await import(pathToFileURL(join(outDir, 'checkout.js')).href);
  precheckout = await import(pathToFileURL(join(outDir, 'precheckout.js')).href);
});
test.after(async () => { delete globalThis.localStorage; if (outDir) await rm(outDir, { recursive: true, force: true }); });

test('a partner link keeps exactly the code shape, and nothing else changes what is kept', () => {
  browser();
  ref.capturePartnerRef(`?ref=${FIRST}`, 0);
  assert.equal(ref.storedPartnerRef(1), FIRST);
  for (const bad of ['', '?ref=', '?ref=apm-xyz789', '?ref=APM-XYZ78', '?ref=APM-XYZ7890', '?ref=APM-XYZ78O', '?ref=APM-XYZ781', '?ref=APM-XYZ789%20', '?ref=%20APM-XYZ789', '?ref=APM-XYZ789%26package_id%3Dx', '?code=APM-XYZ789']) {
    ref.capturePartnerRef(bad, 2);
    assert.equal(ref.storedPartnerRef(3), FIRST, `after ${bad}`);
  }
});

test('the last partner link opened wins, and it lapses at 30 days', () => {
  browser();
  ref.capturePartnerRef(`?ref=${FIRST}`, 0);
  ref.capturePartnerRef(`?ref=${SECOND}`, DAY);
  assert.equal(ref.storedPartnerRef(DAY), SECOND);
  assert.equal(ref.storedPartnerRef(31 * DAY - 1), SECOND, 'the last moment of day 30');
  assert.equal(ref.storedPartnerRef(31 * DAY), undefined, '30 days after the link');
});

test('the page address is read when the app opens', () => {
  browser();
  globalThis.location = { search: `?ref=${FIRST}` };
  try {
    ref.capturePartnerRef();
    assert.equal(ref.storedPartnerRef(), FIRST);
  } finally { delete globalThis.location; }
});

test('a changed stored value never reaches a checkout link', () => {
  const kept = browser();
  for (const value of ['not json', JSON.stringify({ code: 'APM-XYZ789&x=1', at: 0 }), JSON.stringify({ code: FIRST }), JSON.stringify({ code: 7, at: 0 })]) {
    kept.set('apm.partnerRef', value);
    assert.equal(ref.storedPartnerRef(1), undefined, value);
  }
});

test('every card checkout link carries the code as custom metadata, and is unchanged without one', () => {
  browser();
  const bare = `${LINK}/${USER}?package_id=chief_monthly`;
  assert.equal(checkout.webPurchaseUrl(LINK, 'chief_monthly', USER), bare, 'no partner link opened');
  ref.capturePartnerRef(`?ref=${FIRST}`);
  const tagged = `&metadata[partner_code]=${FIRST}`;
  assert.equal(checkout.webPurchaseUrl(LINK, 'chief_monthly', USER), bare + tagged);
  assert.equal(checkout.webCheckoutFor('web', false, { default: LINK }).urlFor('chief_monthly', USER), bare + tagged, 'the plan page');
  // Pay first, before there is an account (app/join.tsx).
  assert.ok(precheckout.standardCheckoutUrl(USER, LINK).endsWith(tagged), 'standard, pay first');
  assert.ok(precheckout.foundingCheckoutUrl(USER, FOUNDING_LINK).endsWith(tagged), 'founding, pay first');
  ref.forgetPartnerRef();
  assert.equal(checkout.webPurchaseUrl(LINK, 'chief_monthly', USER), bare, 'forgotten');
});

test('a browser that refuses storage still buys, without a code', () => {
  globalThis.localStorage = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } };
  ref.capturePartnerRef(`?ref=${FIRST}`);
  ref.forgetPartnerRef();
  assert.equal(checkout.webPurchaseUrl(LINK, 'chief_monthly', USER), `${LINK}/${USER}?package_id=chief_monthly`);
});

async function sources(dir) {
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...await sources(path));
    else if (/\.(ts|tsx)$/.test(entry.name)) found.push(path);
  }
  return found;
}

test('the app keeps the code at start, forgets it on account deletion, and no other screen reads it', async () => {
  const files = [...await sources(join(appDir, 'app')), ...await sources(join(appDir, 'src'))];
  const layout = await readFile(join(appDir, 'app/_layout.tsx'), 'utf8');
  assert.match(layout, /^capturePartnerRef\(\);$/m);
  let deletions = 0; const readers = [];
  for (const file of files) {
    const text = await readFile(file, 'utf8');
    const calls = text.match(/await requestDeletion\([^)]*\);/g) ?? [];
    deletions += calls.length;
    const forgets = text.match(/await requestDeletion\([^)]*\);\s*forgetPartnerRef\(\);/g) ?? [];
    assert.equal(forgets.length, calls.length, `${relative(appDir, file)}: every deletion forgets the partner code`);
    if (/partnerRef|PartnerRef|partner_code/.test(text)) readers.push(relative(appDir, file).split('\\').join('/'));
  }
  assert.ok(deletions >= 3, 'the deletion calls were found');
  assert.deepEqual(readers.sort(), ['app/_layout.tsx', 'app/settings/index.tsx', 'app/settings/privacy/export-delete.tsx', 'src/billing/partnerRef.ts', 'src/billing/webCheckout.ts', 'src/components/consent/ConsentViews.tsx']);
});
