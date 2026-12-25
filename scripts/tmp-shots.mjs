// Temporary: pictures of the forwarding screens at phone widths, taken on a CI runner. Never merged.
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(`${process.env.RUNNER_TEMP}/pw/package.json`);
const { chromium } = require('@playwright/test');
const base = 'http://127.0.0.1:8788';
const consents = { ageConfirmedAt: '2026-11-27T12:00:00.000Z', healthData: { decision: 'declined', recordedAt: '2026-11-27T12:00:00.000Z', policyVersion: '2026-10-08' } };
const screens = [
  ['radar-held-back', '/radar', 1, 'APM left out 1 item it found'],
  ['forwarding-on', '/settings/privacy/forwarding', 1, 'APM left out 1 item it found'],
  ['forwarding-consent', '/settings/privacy/forwarding', 0, 'left out'],
];
mkdirSync('shots', { recursive: true });
const browser = await chromium.launch();
let bad = 0;
for (const [name, path, forwarding, expected] of screens) {
  for (const width of [320, 390]) {
    for (const colorScheme of ['light', 'dark']) {
      const context = await browser.newContext({ viewport: { width, height: 1500 }, colorScheme });
      await context.addInitScript(([state]) => {
        localStorage.setItem('apm.preview.session.v1', JSON.stringify({ kind: 'account' }));
        localStorage.setItem('apm.preview.state.v1', state);
      }, [JSON.stringify({ consents, ...(forwarding ? { forwarding } : {}) })]);
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(String(error)));
      await page.goto(`${base}${path}`);
      const found = await page.getByText(expected, { exact: false }).first().waitFor({ timeout: 30000 }).then(() => true).catch(() => false);
      await page.waitForTimeout(1500);
      const sideways = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      await page.screenshot({ path: `shots/${name}-${width}-${colorScheme}.png` });
      const ok = found && sideways <= 0 && errors.length === 0;
      if (!ok) bad += 1;
      console.log(`SHOT|${name}|${width}|${colorScheme}|text ${found ? 'seen' : 'MISSING'}|sideways ${sideways}|errors ${errors.join(' ; ') || 'none'}`);
      await context.close();
    }
  }
}
await browser.close();
console.log(`SHOT|done|${bad} problems`);
process.exit(bad ? 1 : 0);
