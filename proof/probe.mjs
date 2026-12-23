// Read-only look at what a signed-out visitor sees on a direct web link. Clicks nothing.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const require = createRequire('/tmp/pw/package.json');
const { chromium } = require('playwright');

const [outDir, ...urls] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch();
let n = 0;
for (const url of urls) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const pay = [];
  await page.route(/pay\.rev\.cat|checkout\.stripe\.com|buy\.stripe\.com/, (route) => { pay.push(route.request().url()); return route.abort(); });
  await page.goto(url, { waitUntil: 'load', timeout: 90000 });
  await page.waitForTimeout(9000);
  const at = await page.evaluate(() => location.pathname + location.search);
  const text = await page.evaluate(() => document.body.innerText.replace(/\n+/g, ' | '));
  const buttons = await page.evaluate(() => [...document.querySelectorAll('[role=button],button')]
    .filter((el) => el.offsetParent !== null)
    .map((el) => `${(el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 40)}${el.getAttribute('aria-disabled') === 'true' || el.disabled ? ' (off)' : ''}`));
  const shot = `${outDir}/${String(++n).padStart(2, '0')}.png`;
  await page.screenshot({ path: shot });
  console.log(`\n== ${url}\n  ended on: ${at}\n  text: ${text.slice(0, 500)}\n  buttons: ${buttons.join('; ').slice(0, 400)}\n  payment requests: ${pay.length}\n  shot: ${shot}`);
  await context.close();
}
await browser.close();
