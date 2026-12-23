// The real routes on this head's own preview export, in a real browser: signed out, then signed in
// through the app's own sign-in (the preview's review account, sample data, nothing real).
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const require = createRequire('/tmp/pw/package.json');
const { chromium } = require('playwright');

const base = 'http://127.0.0.1:8788';
const out = 'proof/shots';
mkdirSync(out, { recursive: true });
const CARDS = 'How much should APM carry?';
const INTAKE_CARDS = 'Decide later, show me Today';
const failures = [];
const browser = await chromium.launch();

async function look(page, label) {
  await page.waitForTimeout(2500);
  const at = await page.evaluate(() => location.pathname + location.search);
  const text = await page.evaluate(() => document.body.innerText.replace(/\n+/g, ' | '));
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await page.screenshot({ path: `${out}/${label.replace(/[^a-z0-9]+/gi, '-')}.png` });
  console.log(`  ${label}: ${at} | overflow ${wide}px | ${text.slice(0, 170)}`);
  return { at, text };
}
function want(label, ok, why) { if (!ok) failures.push(`${label}: ${why}`); }

for (const width of [320, 390]) for (const colorScheme of ['light', 'dark']) {
  const tag = `${width} ${colorScheme}`;
  console.log(`\n== ${tag}`);
  const context = await browser.newContext({ viewport: { width, height: 844 }, colorScheme });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const noise = [];
  page.on('pageerror', (error) => noise.push(`pageerror ${error.message.split('\n')[0]}`));
  page.on('console', (message) => { if (message.type() === 'error') noise.push(`console ${message.text().slice(0, 160)}`); });
  try {
    await page.goto(`${base}/intake?q=plan`, { waitUntil: 'load' });
    let seen = await look(page, `${tag} signed-out intake-plan`);
    want(tag, seen.text.length > 40, 'signed-out intake link showed an empty screen');
    want(tag, !seen.text.includes(INTAKE_CARDS) && !seen.text.includes(CARDS), 'signed-out intake link showed plan cards');

    await page.goto(`${base}/settings/plan`, { waitUntil: 'load' });
    seen = await look(page, `${tag} signed-out settings-plan`);
    want(tag, seen.at === '/welcome?next=plan', `signed-out plan screen ended on ${seen.at}`);
    want(tag, seen.text.includes('I already have an account'), 'welcome did not show');
    want(tag, !seen.text.includes(CARDS), 'signed-out plan screen showed the cards');

    // The way back: the app's own sign-in, from where the guard left her.
    await page.getByText('I already have an account', { exact: true }).click();
    await page.getByRole('button', { name: 'Email me a 6-digit code' }).click();
    await page.getByLabel('Email address').fill('appreview@aplayermode.com');
    await page.getByRole('button', { name: 'Email me a 6-digit code' }).click();
    await page.getByLabel('Review code').fill('q7Rt2Wx9Lm4Np8Zs');
    await page.getByRole('button', { name: 'Verify and continue' }).click();
    await page.waitForTimeout(2000);
    seen = await look(page, `${tag} after-sign-in`);
    want(tag, seen.at.startsWith('/settings/plan'), `after sign-in ended on ${seen.at}`);
    want(tag, seen.text.includes(CARDS), 'after sign-in the plan screen did not show (signed in)');

    await page.goto(`${base}/settings/plan`, { waitUntil: 'load' });
    seen = await look(page, `${tag} signed-in settings-plan-direct`);
    want(tag, seen.at === '/settings/plan' && seen.text.includes(CARDS), 'signed in, the direct link did not show the plan screen');

    await page.goto(`${base}/intake?q=plan`, { waitUntil: 'load' });
    seen = await look(page, `${tag} signed-in intake-plan`);
  } catch (error) {
    failures.push(`${tag}: ${String(error.message).split('\n')[0]}`);
    await look(page, `${tag} stopped`);
  }
  console.log(`  ${tag} CONSOLE errors ${noise.length}${noise.length ? `: ${[...new Set(noise)].join(' ;; ')}` : ''}`);
  await context.close();
}
await browser.close();
console.log(failures.length ? `\nWALK FAILED (${failures.length})\n${failures.join('\n')}` : '\nWALK OK: 4 of 4 (320 and 390, light and dark)');
process.exit(failures.length ? 1 : 0);
