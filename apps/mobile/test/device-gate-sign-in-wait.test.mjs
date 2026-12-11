// The device gate's sign-in journey (scripts/device-gate/checks.ts) on a slow iPhone Simulator.
// The real checks and the real @seq23/device-gate steps run here; only the Simulator is a stand-in:
// a scripted screen on a virtual clock (each screen read costs 1 s, as AXe does on a GitHub Mac runner).
// Cases from the failed main runs: 47919981718 (7 Dec, group B: "I already have an account" read once
// while the footer was still settling) and 48147449348 (8 Dec, group D: the screen after
// "Verify and continue" was still empty when the 30 s wait ended, on a runner that took 78 s to type an email)
// and 48726589431 (11 Dec, group E delete-account: iOS held the "I already have an account" tap 20.4 s, the
// Account screen pushed 26.2 s after the tap, after the 30 s wait's last read had begun).
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const dir = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const bundle = await build({
  entryPoints: [`${dir}scripts/device-gate/checks.ts`],
  platform: 'node', format: 'cjs', bundle: true, write: false, logLevel: 'error', target: 'node22',
});
const module = { exports: {} };
new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(module, module.exports, require);
const { CHECKS } = module.exports;

const ROOT = { x1: 0, y1: 0, x2: 402, y2: 874 };
const el = (text, type = 'Button', y = 400) => ({ text, type, box: { x1: 20, y1: y, x2: 380, y2: y + 40 }, enabled: true, value: '' });

/** A scripted Simulator: `opts.linkInViewAfter` ms until the sticky link sits inside the screen,
 *  `opts.landAfter` ms from "Verify and continue" until Today draws (Infinity: never), `opts.after` what shows instead,
 *  `opts.accountAfter` ms from the "I already have an account" tap until the Account screen draws (iOS holding the
 *  tap, then the push), `opts.readMs` what one screen read costs (the read is what the screen was when it began). */
function fakeCtx(opts) {
  let now = 0;
  let screen = 'welcome';
  let verifiedAt = 0;
  let accountAt = Infinity;
  let deleted = false;
  const log = [];
  const draw = () => {
    const app = { text: 'A Player Mode', type: 'Application', box: ROOT, enabled: true, value: '' };
    if (screen === 'welcome' && now >= accountAt) { screen = 'choose'; accountAt = Infinity; }
    if (screen === 'welcome') {
      const settled = now >= opts.linkInViewAfter;
      const toast = deleted ? [el('Your account deletion is under way.', 'StaticText', 100)] : [];
      return [app, ...toast, el('Start: reduce my load', 'Button', 700), el('I already have an account', 'Link', settled ? 800 : 900)];
    }
    if (screen === 'settings') return [app, el('Your A Player Mode.', 'Heading', 100), el('Delete my account', 'Button', 600)];
    if (screen === 'confirm') return [app, el('Your A Player Mode.', 'Heading', 100), el('Delete everything', 'Button', 600)];
    if (screen === 'choose') return [app, el('Welcome back', 'Heading', 100), el('Continue with Apple'), el('Email me a 6-digit code', 'Button', 460)];
    if (screen === 'email') return [app, el('Your email', 'Heading', 100), el('Email address', 'TextField', 200), el('Email me a 6-digit code', 'Button', 300)];
    if (screen === 'code') return [app, el('Check your email', 'Heading', 100), el('6-digit code', 'TextField', 200), el('Verify and continue', 'Button', 300)];
    // After Verify: empty groups (the blank screen) until it lands.
    if (now - verifiedAt < opts.landAfter) return [app, ...(opts.after ?? []).map((t) => el(t, 'StaticText')), { text: '', type: 'Group', box: ROOT, enabled: true, value: '' }];
    return [app, el('Good afternoon, Sam.', 'Heading', 100), el('Settings', 'Button', 600), el('Today', 'Button', 820)];
  };
  const press = (name) => {
    log.push(`tap ${name}`);
    if (screen === 'welcome' && /already have an account/.test(name)) accountAt = now + (opts.accountAfter ?? 0);
    else if (screen === 'choose' && /6-digit code/.test(name)) screen = 'email';
    else if (screen === 'email' && /6-digit code/.test(name)) screen = 'code';
    else if (screen === 'code' && /Verify and continue/.test(name)) { screen = 'today'; verifiedAt = now; }
    else if (screen === 'today' && name === 'Settings') screen = 'settings';
    else if (screen === 'settings' && name === 'Delete my account') screen = 'confirm';
    else if (screen === 'confirm' && name === 'Delete everything') { screen = 'welcome'; deleted = true; }
  };
  const ui = {
    steps: 0,
    tree() { const els = draw(); now += opts.readMs ?? 1000; return els; },
    waitFor(pick, ms, what, must = true) {
      const end = now + ms;
      for (;;) {
        const v = pick(ui.tree());
        if (v) return v;
        if (now > end) { if (must) throw new Error(`waited ${ms / 1000} s for ${what}`); return undefined; }
        now += 1000;
      }
    },
    tap(m) { press(String(m)); ui.steps++; },
    tapPoint(_x, _y, name) { press(String(name)); ui.steps++; now += 700; }, // the harness rests 0.7 s after a tap
    swipeRaw() {},
    type(label, text) { log.push(`type ${label} ${text.length} chars`); ui.steps++; },
    seek(m) { return ui.tree().find((e) => (typeof m === 'string' ? e.text === m : m.test(e.text))); },
    anywhere(m) { return ui.seek(m); },
  };
  const sim = { freshInstall() { screen = 'welcome'; }, launch() {}, udid: 'fake' };
  const c = { sim, ui, app: 'store.app', storeApp: 'store.app', gateApp: 'gate.app', misses: [], log: (l) => log.push(l) };
  return { c, log, clock: () => now };
}

test('7 Dec group B: "I already have an account" settles into view after a few reads, and the journey taps it', () => {
  const { c, log } = fakeCtx({ linkInViewAfter: 8_000, landAfter: 5_000 });
  assert.match(CHECKS['sign-in'].run(c), /landed on Today/);
  assert.ok(log.some((l) => /already have an account/.test(l)), 'the link was tapped');
});

test('8 Dec group D: Today drawing 60 s after "Verify and continue" on a starved runner still passes', () => {
  const { c } = fakeCtx({ linkInViewAfter: 0, landAfter: 60_000 });
  assert.match(CHECKS['sign-in'].run(c), /landed on Today/);
});

test('a screen that stays empty after "Verify and continue" fails, named BLANK, and is never a pass', () => {
  const { c, clock } = fakeCtx({ linkInViewAfter: 0, landAfter: Infinity });
  assert.throws(() => CHECKS['sign-in'].run(c), (e) => /BLANK/.test(e.message) && /Verify and continue/.test(e.message));
  assert.ok(clock() < 10 * 60_000, 'the wait is bounded');
});

test('a wrong screen after "Verify and continue" fails with what it said, not BLANK', () => {
  const { c } = fakeCtx({ linkInViewAfter: 0, landAfter: Infinity, after: ['Something went wrong'] });
  assert.throws(() => CHECKS['sign-in'].run(c), (e) => !/BLANK/.test(e.message) && /Something went wrong/.test(e.message));
});

test('a sticky link that never comes into view still fails, with what the screen said', () => {
  const { c } = fakeCtx({ linkInViewAfter: Infinity, landAfter: 0 });
  assert.throws(() => CHECKS['sign-in'].run(c), (e) => /I already have an account/.test(e.message) && /not visible/.test(e.message));
});

// 11 Dec, run 48726589431: the Account screen drew 26.2 s after the tap (screen.mp4). 7 s reads reproduce that run
// under the old 30 s wait: the last read began before the screen drew and ended past the deadline, then the
// failure's own read showed "Welcome back".
const HELD_TAP = { linkInViewAfter: 0, landAfter: 5_000, accountAfter: 26_200, readMs: 7_000 };

test('11 Dec group E: delete-account reaches sign-in and finishes when iOS holds the "I already have an account" tap', () => {
  const { c, log } = fakeCtx(HELD_TAP);
  assert.match(CHECKS['delete-account'].run(c), /Deleted account/);
  assert.ok(log.includes('tap Delete everything'), 'the journey pressed Delete everything');
  assert.deepEqual(c.misses, [], 'the deletion toast was seen');
});

test('11 Dec group E: sign-in and sign-in-dead-network wait out the same held tap', () => {
  assert.match(CHECKS['sign-in'].run(fakeCtx(HELD_TAP).c), /landed on Today/);
  const { c, log } = fakeCtx(HELD_TAP);
  assert.throws(() => CHECKS['sign-in-dead-network'].run(c), (e) => !/Account sign-in/.test(e.message));
  assert.ok(log.some((l) => /6-digit code/.test(l)), 'it got past Account sign-in');
});

test('an Account screen that never comes still fails delete-account at Account sign-in, with a bounded wait', () => {
  const { c, clock } = fakeCtx({ ...HELD_TAP, accountAfter: Infinity });
  assert.throws(() => CHECKS['delete-account'].run(c), (e) => /Account sign-in/.test(e.message) && /never showed/.test(e.message));
  assert.ok(clock() < 10 * 60_000, 'the wait is bounded');
});
