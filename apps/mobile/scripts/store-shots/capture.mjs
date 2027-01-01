// THE STORE SCREENS: A Player Mode's own screens from the free web preview of main (app-preview.yml publishes it with
// EXPO_PUBLIC_APM_PREVIEW=1: sample data, no real sign-in, no purchase, no production API call). Each screen is saved at
// the device's size (phone 440 x 956 points at 3x = 1320 x 2868, the App Store's 6.9" iPhone size; 7" tablet 1080 x 1920;
// 10" tablet 576 x 1024 at 2.5x = 1440 x 2560) as <name>.png plus <name>.txt (what the screen says), for compose.mjs. The clock is held at
// Monday 30 Nov 2026, 7:40 a.m. so Today greets the morning, and no date may be in a picture (shot-guard.mjs), except
// the quarter days on the finished year plan, whose clock is held at 1 January.
// NO RETOUCHING (22 Dec 2026): never cover, repaint or edit anything inside the app's screen. A store picture is a real
// capture of the app; a frame, background or caption outside the screen is fine. If a real screen shows wording we do
// not want in the store, use another real screen or state, and report the wording so it is fixed in the app. This script
// asks the preview for its store-shot state (PREVIEW_SHOTS_KEY, src/preview/flag.ts) and edits nothing on a screen.
//   node scripts/store-shots/capture.mjs <out dir> [preview url] [phone|tab7|tab10]
// Needs playwright resolvable from apps/mobile and Chrome installed. Exit 1 when any screen is missed (Rule 0).
import { chromium } from 'playwright';
import fs from 'node:fs';
import { shotProblem } from './shot-guard.mjs';

const out = process.argv[2], U = process.argv[3] || 'https://aplayer-mode-app-preview.pages.dev';
const DEVICES = {
  phone: { viewport: { width: 440, height: 956 }, deviceScaleFactor: 3 },
  tab7: { viewport: { width: 540, height: 960 }, deviceScaleFactor: 2 },
  tab10: { viewport: { width: 576, height: 1024 }, deviceScaleFactor: 2.5 },
};
const device = DEVICES[process.argv[4] || 'phone'];
if (!out || !device) { console.error('usage: capture.mjs <out dir> [preview url] [phone|tab7|tab10]'); process.exit(2); }
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome' });
const got = [], missed = [];
async function fresh(time = '2026-11-30T07:40:00') {
  const ctx = await b.newContext({ ...device, isMobile: true, hasTouch: true, colorScheme: 'light' });
  await ctx.clock.install({ time: new Date(time) });
  await ctx.addInitScript(() => localStorage.setItem('apm.preview.shots.v1', '1'));
  const p = await ctx.newPage(); await p.goto(U);
  await p.getByText('I already have an account').first().waitFor({ timeout: 60_000 });
  return p;
}
async function shot(p, name, guard) {
  await p.waitForTimeout(2200);
  // Demo text, a date or a price visible on the screen stops the capture, a preview without the store-shot state included.
  const visible = await p.evaluate(() => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), seen = [];
    for (let n; (n = w.nextNode());) { const r = document.createRange(); r.selectNodeContents(n); const box = r.getBoundingClientRect();
      if (!box.width || !box.height || box.bottom <= 0 || box.top >= innerHeight) continue;
      // Behind the navigation header or a screen underneath counts as not on the screen.
      const hit = document.elementFromPoint(Math.min(box.left + 2, innerWidth - 1), Math.min(Math.max(box.top + box.height / 2, 0), innerHeight - 1));
      if (hit && (hit === n.parentElement || n.parentElement.contains(hit) || hit.contains(n.parentElement))) seen.push(n.nodeValue); }
    for (const field of document.querySelectorAll('input, textarea')) { const box = field.getBoundingClientRect(); if (box.height && box.bottom > 0 && box.top < innerHeight) seen.push(field.value); }
    return seen; });
  const bad = shotProblem(visible, guard);
  if (bad) throw Error(`${bad.code} ${name}: "${bad.text}" may not be in a store shot`);
  await p.screenshot({ path: `${out}/${name}.png` });
  fs.writeFileSync(`${out}/${name}.txt`, await p.locator('body').innerText());
  got.push(name); console.log('SHOT', name);
}
async function step(name, walk) {
  try { await walk(); } catch (e) {
    missed.push(name); console.log('MISSED', name, e.message.split('\n')[0].slice(0, 200));
    // What the screen showed when it was refused. compose.mjs never reads these.
    await p.screenshot({ path: `${out}/missed-${name}.png` }).catch(() => {});
  }
}
/** Puts `text` near the top of the page, `up` CSS pixels below the top edge. */
async function scrollTo(p, text, up = 90) {
  const l = p.getByText(text).first(); await l.scrollIntoViewIfNeeded(); await l.evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await p.mouse.move(device.viewport.width / 2, 400); await p.mouse.wheel(0, -up); await p.waitForTimeout(600);
}

// First open: a later question of the setup, "what are you carrying", with three things picked. The "which games"
// question before it shows the crisis-line card, which fills a third of a store picture; the app keeps that card
// where it is and the picture is taken further on. The welcome screen is not photographed: its fixed footer states
// the intro offer, and a store picture shows no price or offer.
let p = await fresh();
await step('intake-carry', async () => {
  await p.goto(U); await p.getByRole('button', { name: 'Start: reduce my load' }).first().click();
  await p.getByRole('button', { name: "I'm 18 or older" }).first().click();
  await p.getByRole('button', { name: 'I agree' }).first().click(); await p.waitForTimeout(1500);
  const pick = async (name) => { await p.getByText(name, { exact: true }).last().click({ force: true }); await p.waitForTimeout(700); };
  for (const c of ['Founder / entrepreneur', 'Parent / caregiver', 'Athlete / training']) await pick(c);
  await p.getByRole('button', { name: 'Continue', exact: true }).last().click(); await p.waitForTimeout(1500);
  // The short typed coaching interview, every question skipped.
  const confirm = p.getByRole('button', { name: 'Confirm coaching context' });
  for (let i = 0; i < 12 && !(await confirm.count()); i += 1) await pick('I don’t know yet');
  await confirm.first().click(); await p.waitForTimeout(1500);
  await pick('Founder / entrepreneur');
  await pick('Building');
  await p.getByRole('button', { name: /^(Continue|Skip)$/ }).last().click(); await p.waitForTimeout(1500);
  for (const c of ['Deadlines', 'Messages I owe', 'Bills and renewals']) await pick(c);
  await p.getByText('What are you carrying in your head right now?').first().waitFor({ timeout: 10_000 });
  await p.mouse.move(device.viewport.width / 2, 400); await p.mouse.wheel(0, -5000);
  await shot(p, 'intake-carry', { noCrisisCard: true });
});

// The sample account (Sam): the preview takes any email and any 6 digits.
async function sam(time) {
  const p = await fresh(time);
  await p.getByText('I already have an account').first().click();
  await p.getByText('Email me a 6-digit code').first().click();
  await p.getByLabel('Email address').fill('sam@example.com');
  await p.getByRole('button', { name: /Email me/ }).last().click();
  await p.getByLabel(/code/i).last().fill('123456');
  await p.getByText('Verify and continue').first().click(); await p.waitForTimeout(4000);
  return p;
}
p = await sam();
// Today is shot at "Do this first": the one thing and the next, not the day's heading.
await step('today', async () => { await p.getByText('Show my plan for today').first().click(); await p.waitForTimeout(1500); await scrollTo(p, 'DO THIS FIRST', 16); await shot(p, 'today'); });
const page = (name, route, then) => step(name, async () => { await p.goto(U + route); await p.waitForTimeout(2500); if (then) await then(); await shot(p, name); });
// Radar is shot with its cards at the top, the screen's intro sentence out of view (the picture live on Google Play).
await page('radar', '/radar', () => scrollTo(p, 'NEEDS ATTENTION', 66));
// The coaching session is Sam's own three answers; the coach's questions and its summary are the real engine's.
await page('coach-session', '/apm', async () => {
  await p.getByText('Start coaching').first().click(); await p.waitForTimeout(1500);
  for (const reply of ['Time. Work runs late and my long run slips.', 'Telling my team I leave at five on Tuesdays.', 'That saying no makes me look less committed.']) {
    await p.getByLabel('Your reply to APM').fill(reply);
    await p.getByRole('button', { name: 'Send' }).first().click(); await p.waitForTimeout(1500);
  }
  await p.getByText('Here’s the move').first().waitFor({ timeout: 15_000 });
  await scrollTo(p, 'Time. Work runs late', 120);
});
// The hard talk the day before it: the member's own words, the real engine's questions and its summary.
p = await sam();
await page('hard-talk', '/apm', async () => {
  await p.getByText('Start coaching').first().click(); await p.waitForTimeout(1500);
  for (const reply of ['I have to tell my co-founder the launch is moving.', 'Saying the new date out loud, without ten reasons first.', 'That she will think I stopped caring.']) {
    await p.getByLabel('Your reply to APM').fill(reply);
    await p.getByRole('button', { name: 'Send' }).first().click(); await p.waitForTimeout(1500);
  }
  await p.getByText('Here’s the move').first().waitFor({ timeout: 15_000 });
  await scrollTo(p, 'I have to tell my co-founder', 120);
});
// The weekly debrief from its counted days down; the dated line above it stays out of the picture.
await page('weekly-review', '/review', async () => { await p.getByText('days counted').first().waitFor({ timeout: 15_000 }); await scrollTo(p, 'days counted', 8); });
// Goals and Life areas are not photographed: the app prints calendar dates all over both screens.
// The finished run and its Undo (autopilotRun.json) must be on the screen: an empty "Done today" is no picture.
await page('autopilot', '/settings/autopilot', async () => { await p.getByRole('button', { name: 'Undo', exact: true }).first().waitFor({ timeout: 15_000 }); });

// The finished year plan: a real walk through every step of the session, on New Year's Day, then the one page the
// app builds from those answers, shown from the first goal down (its four quarters, the daily habit, the weekly blocks).
p = await sam('2027-01-01T07:40:00');
await step('year-plan', async () => {
  await p.goto(U + '/plan-year'); await p.waitForTimeout(2500);
  const press = async (name) => { await p.getByRole('button', { name, exact: true }).last().click(); await p.waitForTimeout(700); };
  const write = async (answers) => {
    const fields = p.locator('input:visible, textarea:visible');
    for (const [i, answer] of answers.entries()) await fields.nth(i).fill(answer);
    await p.waitForTimeout(400);
  };
  await press('Start the session'); await press('Begin');
  for (const answer of ['We shipped, and I kept my Saturday long run.', 'Evenings slipped into email.', 'Saying yes to every meeting.', 'A team that runs the week without me, and a half marathon.']) { await write([answer]); await press('Next'); }
  for (const label of ['Urgent work crowded out the important work', 'I said yes to too much']) await p.getByText(label, { exact: true }).last().click();
  await press('Next');
  await write(['Hand the weekly operations to my team', 'So I can do the work only I can do']); await press('Next');
  await write(['Write down how the week runs', 'A lead owns the Monday meeting', 'I am out of approvals under a day', 'The team runs a full month without me']); await press('Next');
  await write(['Write down one thing only I know']); await press('Next');
  await press('Next'); await press('No, that is my plan'); await press('Next'); await press('Next');
  await press('Save my plan');
  await p.getByText('Your one page.').first().waitFor({ timeout: 15_000 });
  await scrollTo(p, /^Goal 1 ·/, 16);
  await shot(p, 'year-plan', { planDates: true });
});

// The App Review account (Autopilot + Virtual AI Coach in the preview): the live voice call with Cindy Mercer. The
// preview's call is a silent sample (no vendor, no audio); the screen is the app's.
p = await fresh();
await p.getByText('I already have an account').first().click();
await p.getByRole('button', { name: 'Email me a 6-digit code' }).first().click();
await p.getByLabel('Email address').fill('appreview@aplayermode.com');
await p.getByRole('button', { name: 'Email me a 6-digit code' }).last().click();
await p.getByLabel('Review code').fill('q7Rt2Wx9Lm4Np8Zs');
await p.getByRole('button', { name: 'Verify and continue' }).first().click(); await p.waitForTimeout(3000);
await step('live-call', async () => {
  await p.goto(U + '/apm'); await p.waitForTimeout(2500);
  await p.getByRole('button', { name: /^Live call \(/ }).first().click();
  await p.getByRole('button', { name: 'Voice call with Cindy Mercer' }).first().click();
  await p.getByRole('button', { name: 'Continue to the call' }).first().click();
  await p.getByText(/Listening|is speaking/).first().waitFor({ timeout: 15_000 });
  await shot(p, 'live-call');
});
await b.close();
console.log(`captured ${got.length}${missed.length ? `; MISSED: ${missed.join(', ')}` : ''}`);
process.exit(got.length && !missed.length ? 0 : 1);
