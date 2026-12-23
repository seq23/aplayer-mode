// The live build of this head (not the preview) in a real browser. The account server is a fake
// address answered here: unreachable, refusing, down, or renewing. Nothing real is called.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const require = createRequire('/tmp/pw/package.json');
const { chromium } = require('playwright');

const base = 'http://127.0.0.1:8788';
const account = 'https://apmproof.supabase.co';
const KEY = 'sb-apmproof-auth-token';
const out = 'proof/shots';
mkdirSync(out, { recursive: true });
const failures = [];
const STILL = 'Still trying to connect';
const browser = await chromium.launch();
const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'member@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const expired = { access_token: 'old', refresh_token: 'old-refresh', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) - 60, user };

function want(label, ok, why) { if (!ok) failures.push(`${label}: ${why}`); }
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

async function visit(width, colorScheme, server, stored) {
  const context = await browser.newContext({ viewport: { width, height: 844 }, colorScheme });
  const net = { server, tokens: 0 };
  if (stored) {
    await context.addInitScript(([key, value]) => {
      if (!sessionStorage.getItem('seeded')) { localStorage.setItem(key, value); sessionStorage.setItem('seeded', '1'); }
    }, [KEY, JSON.stringify(expired)]);
  }
  await context.route((url) => !url.href.startsWith(base), async (route) => {
    const request = route.request();
    if (!request.url().startsWith(account)) return route.abort();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (request.url().includes('/auth/v1/token')) net.tokens += 1;
    if (net.server === 'unreachable') return route.abort('internetdisconnected');
    // A connection that works, slowly: the good answer arrives after 9 seconds.
    if (net.server === 'slow') await new Promise((resolve) => setTimeout(resolve, 9000));
    const reply = (status, body) => route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) });
    if (net.server === 'down') return reply(503, { message: 'unavailable' });
    if (net.server === 'refused') return reply(400, { error: 'invalid_grant', error_description: 'Invalid Refresh Token', code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' });
    return reply(200, { access_token: 'new', refresh_token: 'new-refresh', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(90000);
  const noise = [];
  page.on('pageerror', (error) => noise.push(`pageerror ${error.message.split('\n')[0]}`));
  page.on('console', (message) => { if (message.type() === 'error') noise.push(`console ${message.text().slice(0, 160)}`); });
  return { context, page, net, noise };
}

async function look(page, label) {
  await page.waitForTimeout(1500);
  const at = await page.evaluate(() => location.pathname + location.search);
  const text = await page.evaluate(() => document.body.innerText.replace(/\n+/g, ' | '));
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  const kept = await page.evaluate((key) => localStorage.getItem(key) !== null, KEY);
  await page.screenshot({ path: `${out}/${label.replace(/[^a-z0-9]+/gi, '-')}.png` });
  console.log(`  ${label}: ${at} | overflow ${wide}px | stored sign-in ${kept ? 'kept' : 'none'} | ${text.slice(0, 200)}`);
  want(label, wide <= 0, `overflows by ${wide}px`);
  return { at, text, kept };
}

const seconds = (since) => ((Date.now() - since) / 1000).toFixed(1);
/** Errors the browser logs for a request that failed on purpose are counted apart from the app's own. */
function report(tag, noise) {
  const own = noise.filter((line) => !/Failed to load resource/.test(line));
  console.log(`  ${tag} CONSOLE errors ${noise.length} (${noise.length - own.length} failed requests made to fail, ${own.length} other)${own.length ? `: ${[...new Set(own)].join(' ;; ')}` : ''}`);
}

async function walk(tag, fn) {
  console.log(`\n== ${tag}`);
  try { await fn(); } catch (error) { failures.push(`${tag}: ${String(error.message).split('\n')[0]}`); }
}

for (const width of [320, 390]) for (const colorScheme of ['light', 'dark']) {
  const tag = `${width} ${colorScheme}`;

  await walk(`${tag} offline`, async () => {
    const { context, page, net, noise } = await visit(width, colorScheme, 'unreachable', true);
    const since = Date.now();
    await page.goto(`${base}/`, { waitUntil: 'load' });
    const loaded = Date.now();
    await page.getByText(STILL, { exact: true }).waitFor();
    console.log(`  "${STILL}" after ${seconds(since)} s from the address, ${seconds(loaded)} s from the page load`);
    want(tag, Date.now() - loaded <= 5500, `said nothing for ${seconds(loaded)} s`);
    let seen = await look(page, `${tag} still-trying`);
    want(tag, seen.kept && !seen.text.includes('I already have an account'), 'still trying: sign-in gone or signed-out page');
    await page.getByText("You're offline", { exact: true }).waitFor();
    console.log(`  offline screen after ${seconds(since)} s`);
    seen = await look(page, `${tag} offline`);
    want(tag, seen.kept, 'the stored sign-in was removed');
    want(tag, !seen.text.includes('I already have an account'), 'the signed-out page is there too');

    // Try again, still offline: asks again, stays.
    const before = net.tokens;
    const again = page.getByRole('button', { name: 'Try again' });
    const pressed = Date.now();
    await again.click();
    await page.waitForTimeout(3000);
    await page.screenshot({ path: `${out}/${tag.replace(' ', '-')}-checking.png` });
    await page.waitForTimeout(35000);
    seen = await look(page, `${tag} still-offline-after-try-again`);
    want(tag, net.tokens > before, 'Try again made no call');
    want(tag, seen.text.includes("You're offline") && seen.kept, 'not still offline with the sign-in kept');
    console.log(`  still offline ${seconds(pressed)} s after Try again, ${net.tokens - before} calls`);

    net.server = 'renewing';
    const back = Date.now();
    await again.click();
    await page.getByText("You're offline", { exact: true }).waitFor({ state: 'detached', timeout: 15000 });
    console.log(`  back ${seconds(back)} s after Try again with the network on`);
    seen = await look(page, `${tag} back-online`);
    want(tag, seen.kept && !seen.text.includes('I already have an account'), 'not signed in after reconnecting');
    report(tag, noise);
    await context.close();
  });

  await walk(`${tag} expired`, async () => {
    const { context, page, noise } = await visit(width, colorScheme, 'refused', true);
    await page.goto(`${base}/`, { waitUntil: 'load' });
    await page.getByText('I already have an account', { exact: true }).first().waitFor();
    const seen = await look(page, `${tag} expired-signed-out`);
    want(tag, !seen.text.includes("You're offline"), 'an expired sign-in showed the offline screen');
    want(tag, !seen.kept, 'the dead sign-in was kept');
    report(tag, noise);
    await context.close();
  });

  await walk(`${tag} join`, async () => {
    const { context, page, noise } = await visit(width, colorScheme, 'renewing', false);
    await page.goto(`${base}/join?plan=autopilot`, { waitUntil: 'load' });
    await page.getByRole('button', { name: "I'm 18 or older" }).click();
    await page.getByText('Not sold from this link yet').first().waitFor();
    await look(page, `${tag} join-plan-link`);
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await page.getByText('I already have an account', { exact: true }).first().waitFor();
    const seen = await look(page, `${tag} join-after-back`);
    want(tag, !seen.at.startsWith('/join'), `Back stayed on ${seen.at}`);
    report(tag, noise);
    await context.close();
  });
}

for (const [width, colorScheme] of [[320, 'dark'], [390, 'light']]) {
  const tag = `${width} ${colorScheme}`;

  // Slow but working: told within 5 s, then on by itself, on the page she asked for.
  for (const press of [false, true]) await walk(`${tag} slow${press ? ' with Try again' : ''}`, async () => {
    const { context, page, net, noise } = await visit(width, colorScheme, 'slow', true);
    await page.goto(`${base}/settings`, { waitUntil: 'load' });
    const loaded = Date.now();
    await page.getByText(STILL, { exact: true }).waitFor();
    console.log(`  "${STILL}" ${seconds(loaded)} s from the page load`);
    if (press) await page.getByRole('button', { name: 'Try again' }).click();
    else await look(page, `${tag} slow still-trying`);
    await page.getByText(STILL, { exact: true }).waitFor({ state: 'detached', timeout: 20000 });
    console.log(`  on by itself ${seconds(loaded)} s from the page load, ${net.tokens} sign-in calls`);
    const seen = await look(page, `${tag} slow${press ? ' pressed' : ''} after`);
    want(tag, seen.at === '/settings', `ended on ${seen.at}`);
    want(tag, seen.kept && !seen.text.includes('I already have an account') && !seen.text.includes("You're offline"), 'not signed in on the page she was on');
    want(tag, net.tokens === 1, `${net.tokens} sign-in calls`);
    report(tag, noise);
    await context.close();
  });

  // A stored sign-in and no server: pages that only show words stay readable.
  await walk(`${tag} public pages`, async () => {
    const { context, page, noise } = await visit(width, colorScheme, 'unreachable', true);
    for (const [path, words] of [['/welcome', 'I already have an account'], ['/join?plan=autopilot', 'Not sold from this link yet'], ['/settings/privacy', 'Privacy'], ['/settings/privacy/how-ai-works', 'AI'], ['/privacy', 'Privacy'], ['/terms', 'Terms'], ['/support', 'Support']]) {
      await page.goto(`${base}${path}`, { waitUntil: 'load' });
      await page.waitForTimeout(4000);
      // The two app pages are also read after the library has given up (about 26 s).
      if (path === '/welcome' || path.startsWith('/join')) await page.waitForTimeout(28000);
      const seen = await look(page, `${tag} public ${path}`);
      want(tag, !seen.text.includes(STILL) && !seen.text.includes("You're offline"), `${path} is covered`);
      want(tag, seen.at === path && seen.text.includes(words) && seen.kept, `${path} not readable (at ${seen.at})`);
    }
    // Plain /join opens a checkout, so it waits for the sign-in.
    await page.goto(`${base}/join`, { waitUntil: 'load' });
    await page.getByText(STILL, { exact: true }).waitFor();
    await look(page, `${tag} plain-join waits`);
    report(tag, noise);
    await context.close();
  });
}

await walk('390 light server down (503)', async () => {
  const { context, page, noise } = await visit(390, 'light', 'down', true);
  await page.goto(`${base}/`, { waitUntil: 'load' });
  await page.getByText("You're offline", { exact: true }).waitFor();
  const seen = await look(page, '503 offline');
  want('503', seen.kept, 'the stored sign-in was removed');
  report('503', noise);
  await context.close();
});

await browser.close();
console.log(failures.length ? `\nWALK FAILED (${failures.length})\n${failures.join('\n')}` : '\nWALK OK');
process.exit(failures.length ? 1 : 0);
