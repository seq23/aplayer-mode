// Pictures of the two sign-in refusals, from a web export of this commit. Every call to the sign-in
// service is answered here (nothing leaves the runner). Web rendering: large text is each size
// multiplied by the app's own cap for it, the way the phone does at the largest setting.
import { chromium } from 'playwright';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';

const DIST = process.env.DIST;
const OUT = process.env.OUT;
mkdirSync(OUT, { recursive: true });

const APP = 'http://app.test';
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const ANSWERS = {
  sent: { status: 200, body: {} },
  soon: { status: 429, body: { code: 429, error_code: 'over_email_send_rate_limit', msg: 'For security purposes, you can only request this after 42 seconds.' } },
  hourly: { status: 429, body: { code: 429, error_code: 'over_email_send_rate_limit', msg: 'email rate limit exceeded' } },
};
// font size in the app -> [largest multiplier, keeps its line height] (src/theme/tokens.ts typeScale)
const CAPS = { 40: [1.4, false], 32: [1.5, false], 28: [1.6, false], 22: [1.8, false], 18: [2, false], 17: [1.8, false], 16: [2.2, true], 15: [2, true], 14: [2.2, true], 12: [2, true], 11: [1.4, true] };

const enlarge = (page) => page.evaluate((caps) => {
  const plan = [];
  for (const el of document.querySelectorAll('body *')) {
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) || el.tagName === 'INPUT';
    if (!own) continue;
    const s = getComputedStyle(el);
    const cap = caps[Math.round(parseFloat(s.fontSize))];
    if (cap) plan.push([el, parseFloat(s.fontSize) * cap[0], cap[1] ? parseFloat(s.lineHeight) * cap[0] : null]);
  }
  for (const [el, size, line] of plan) {
    el.style.fontSize = `${size}px`;
    el.style.lineHeight = line ? `${line}px` : 'normal';
  }
  return plan.length;
}, CAPS);

const browser = await chromium.launch();
let shots = 0;

async function run(name, { scheme, large }, steps) {
  const context = await browser.newContext({ viewport: { width: 320, height: large ? 1500 : 720 }, deviceScaleFactor: 2, colorScheme: scheme, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const queue = [];
  let asked = 0;
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === 'auth.test') {
      if (!url.pathname.endsWith('/auth/v1/otp')) return route.fulfill({ status: 401, contentType: 'application/json', body: '{}' });
      asked += 1;
      const answer = ANSWERS[queue.shift() ?? 'sent'];
      return route.fulfill({ status: answer.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(answer.body) });
    }
    if (url.origin !== APP) return route.abort();
    let file = join(DIST, decodeURIComponent(url.pathname));
    if (!existsSync(file) || !statSync(file).isFile()) file = join(DIST, 'index.html');
    return route.fulfill({ status: 200, contentType: TYPES[extname(file)] ?? 'application/octet-stream', body: readFileSync(file) });
  });
  await page.clock.install();
  await page.goto(`${APP}/account`);
  const press = (label) => page.getByRole('button', { name: label, exact: true }).click();
  const shot = async (state) => {
    await page.waitForTimeout(400);
    if (large) console.log(`enlarged ${await enlarge(page)} texts`);
    const wide = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > 321 && e.textContent.trim()).length);
    const words = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
    const file = `${name}-${state}-320-${scheme}${large ? '-largest' : ''}.png`;
    await page.screenshot({ path: join(OUT, file), fullPage: true });
    shots += 1;
    console.log(`${file} | sends ${asked} | past 320px: ${wide} | ${words.slice(0, 400)}`);
  };
  await press('Email me a 6-digit code');
  await page.getByLabel('Email address').fill('member@example.com');
  await steps({ page, queue, press, shot });
  await context.close();
}

for (const scheme of ['light', 'dark']) {
  for (const large of [false, true]) {
    const look = { scheme, large };
    await run('hourly', look, async ({ page, queue, press, shot }) => {
      queue.push('hourly');
      await press('Email me a 6-digit code');
      await page.getByText("We've sent all the codes").waitFor();
      await shot('refused');
    });
    await run('too-soon', look, async ({ page, queue, press, shot }) => {
      await press('Email me a 6-digit code');
      await page.getByText(/^Resend in \d+ s$/).waitFor();
      if (!large) await shot('counting');
      await page.clock.fastForward(61_000);
      await page.getByText('Resend the code', { exact: true }).waitFor();
      queue.push('soon');
      await page.getByText('Resend the code', { exact: true }).click();
      await page.getByText('A code was just sent to this address').waitFor();
      await shot('refused');
    });
  }
}
await browser.close();
console.log(`${shots} pictures`);
if (shots !== 10) process.exit(1);
