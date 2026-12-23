// THE STORE SCREENS: A Player Mode's own screens from the free web preview of main (app-preview.yml publishes it with
// EXPO_PUBLIC_APM_PREVIEW=1: sample data, no real sign-in, no purchase, no production API call). Each screen is saved at
// the App Store's 6.9" iPhone size (440 x 956 points at 3x = 1320 x 2868) as <name>.png plus <name>.txt (what the
// screen says), for compose.mjs. The clock is held at Monday 30 Nov 2026, 7:40 a.m. so Today greets the morning.
// NO RETOUCHING (22 Dec 2026): never cover, repaint or edit anything inside the app's screen. A store picture is a real
// capture of the app; a frame, background or caption outside the screen is fine. If a real screen shows wording we do
// not want in the store, use another real screen or state, and report the wording so it is fixed in the app. Two steps
// below still break this and are to be removed once the preview itself is right: shot() rewrites "(sample)" and "your
// sample calendar", and the live-call walk hides the preview's "silent sample call" line.
//   node scripts/store-shots/capture.mjs <out dir> [preview url]
// Needs playwright resolvable from apps/mobile and Chrome installed. Exit 1 when any screen is missed (Rule 0).
import { chromium } from 'playwright';
import fs from 'node:fs';

const out = process.argv[2], U = process.argv[3] || 'https://aplayer-mode-app-preview.pages.dev';
if (!out) { console.error('usage: capture.mjs <out dir> [preview url]'); process.exit(2); }
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome' });
const got = [], missed = [];
async function fresh() {
  const ctx = await b.newContext({ viewport: { width: 440, height: 956 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, colorScheme: 'light' });
  await ctx.clock.install({ time: new Date('2026-11-30T07:40:00') });
  const p = await ctx.newPage(); await p.goto(U);
  await p.getByText('I already have an account').first().waitFor({ timeout: 60_000 });
  return p;
}
async function shot(p, name) {
  await p.waitForTimeout(2200);
  // The preview marks its sample rows "(sample)" and says "your sample calendar"; the phone app shows a member's own rows
  // and calendar, so neither is in a store shot. Any other visible "sample" stops the capture (no demo text in a store shot).
  await p.evaluate(() => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let n; (n = w.nextNode());) if (/sample/i.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(/\s*\(sample\)/g, '').replace(/\byour sample calendar\b/g, 'your calendar'); });
  const left = await p.evaluate(() => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) { if (!/\bsample\b/i.test(n.nodeValue)) continue; const r = document.createRange(); r.selectNodeContents(n);
      const box = r.getBoundingClientRect(); if (box.width && box.height && box.bottom > 0 && box.top < innerHeight) return n.nodeValue.trim().slice(0, 120); } return null; });
  if (left) throw Error(`SAMPLE_TEXT ${name}: "${left}" would show demo text in a store shot`);
  await p.screenshot({ path: `${out}/${name}.png` });
  fs.writeFileSync(`${out}/${name}.txt`, await p.locator('body').innerText());
  got.push(name); console.log('SHOT', name);
}
async function step(name, walk) { try { await walk(); } catch (e) { missed.push(name); console.log('MISSED', name, e.message.split('\n')[0].slice(0, 200)); } }
/** Puts `text` near the top of the page, `up` CSS pixels below the top edge. */
async function scrollTo(p, text, up = 90) {
  const l = p.getByText(text).first(); await l.scrollIntoViewIfNeeded(); await l.evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await p.mouse.move(220, 400); await p.mouse.wheel(0, -up); await p.waitForTimeout(600);
}

// First open: the five jobs, then the intake's "which games" question with three games picked.
let p = await fresh();
await step('welcome-jobs', async () => { await scrollTo(p, 'FIVE JOBS IN ONE'); await shot(p, 'welcome-jobs'); });
await step('intake-games', async () => {
  await p.goto(U); await p.getByRole('button', { name: 'Start: reduce my load' }).first().click();
  await p.getByRole('button', { name: "I'm 18 or older" }).first().click();
  await p.getByRole('button', { name: 'I agree' }).first().click(); await p.waitForTimeout(1500);
  for (const c of ['Founder / entrepreneur', 'Parent / caregiver', 'Athlete / training']) await p.getByText(c, { exact: true }).last().click({ force: true });
  await shot(p, 'intake-games');
});

// The sample account (Sam): the preview takes any email and any 6 digits.
p = await fresh();
await p.getByText('I already have an account').first().click();
await p.getByText('Email me a 6-digit code').first().click();
await p.getByLabel('Email address').fill('sam@example.com');
await p.getByRole('button', { name: /Email me/ }).last().click();
await p.getByLabel(/code/i).last().fill('123456');
await p.getByText('Verify and continue').first().click(); await p.waitForTimeout(4000);
await step('today-first-hour', async () => { await p.getByText('Show my plan for today').first().click(); await shot(p, 'today-first-hour'); });
const page = (name, route, then) => step(name, async () => { await p.goto(U + route); await p.waitForTimeout(2500); if (then) await then(); await shot(p, name); });
// Radar is shot with its cards at the top, the screen's intro sentence out of view (the picture live on Google Play).
await page('radar', '/radar', () => scrollTo(p, 'NEEDS ATTENTION', 66));
await page('goals', '/goals');
await page('coach-session', '/apm', () => p.getByText('Start coaching').first().click());
await page('life-areas', '/settings/life', () => scrollTo(p, 'RELATIONSHIPS', 40).then(() => scrollTo(p, 'Jordan (sample)', 60)));
await page('autopilot', '/settings/autopilot');

// The App Review account (Autopilot + Virtual AI Coach in the preview): the Coach tab with Cindy Mercer's call buttons,
// then the live voice call itself. The preview's call is a silent sample (no vendor, no audio); the screen is the app's.
p = await fresh();
await p.getByText('I already have an account').first().click();
await p.getByRole('button', { name: 'Email me a 6-digit code' }).first().click();
await p.getByLabel('Email address').fill('appreview@aplayermode.com');
await p.getByRole('button', { name: 'Email me a 6-digit code' }).last().click();
await p.getByLabel('Review code').fill('q7Rt2Wx9Lm4Np8Zs');
await p.getByRole('button', { name: 'Verify and continue' }).first().click(); await p.waitForTimeout(3000);
await page('coach-cindy', '/apm', () => p.getByRole('button', { name: /^Live call \(/ }).first().click());
await step('live-call', async () => {
  await p.getByRole('button', { name: 'Voice call with Cindy Mercer' }).first().click();
  await p.getByRole('button', { name: 'Continue to the call' }).first().click();
  await p.getByText(/Listening|is speaking/).first().waitFor({ timeout: 15_000 });
  // The preview's own line ("Preview: a silent sample call…") is not in the phone app, so it is not in a store shot.
  const hidden = await p.getByText(/^Preview: a silent sample call/).evaluateAll((els) => els.map((e) => { e.style.display = 'none'; return 1; }).length);
  if (hidden !== 1) throw Error(`PREVIEW_LINE hid ${hidden} preview lines, want 1`);
  await shot(p, 'live-call');
});
await b.close();
console.log(`captured ${got.length}${missed.length ? `; MISSED: ${missed.join(', ')}` : ''}`);
process.exit(got.length && !missed.length ? 0 : 1);
