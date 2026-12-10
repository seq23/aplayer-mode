// The device gate's sign-in journey (scripts/device-gate/checks.ts) on a slow iPhone Simulator.
// The real checks and the real @seq23/device-gate steps run here; only the Simulator is a stand-in:
// a scripted screen on a virtual clock (each screen read costs 1 s, as AXe does on a GitHub Mac runner).
// Cases from the failed main runs: 47919981718 (7 Dec, group B: "I already have an account" read once
// while the footer was still settling) and 48147449348 (8 Dec, group D: the screen after
// "Verify and continue" was still empty when the 30 s wait ended, on a runner that took 78 s to type an email).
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
 *  `opts.landAfter` ms from "Verify and continue" until Today draws (Infinity: never), `opts.after` what shows instead. */
function fakeCtx(opts) {
  let now = 0;
  let screen = 'welcome';
  let verifiedAt = 0;
  const log = [];
  const draw = () => {
    const app = { text: 'A Player Mode', type: 'Application', box: ROOT, enabled: true, value: '' };
    if (screen === 'welcome') {
      const settled = now >= opts.linkInViewAfter;
      return [app, el('Start: reduce my load', 'Button', 700), el('I already have an account', 'Link', settled ? 800 : 900)];
    }
    if (screen === 'choose') return [app, el('Welcome back', 'Heading', 100), el('Continue with Apple'), el('Email me a 6-digit code', 'Button', 460)];
    if (screen === 'email') return [app, el('Your email', 'Heading', 100), el('Email address', 'TextField', 200), el('Email me a 6-digit code', 'Button', 300)];
    if (screen === 'code') return [app, el('Check your email', 'Heading', 100), el('6-digit code', 'TextField', 200), el('Verify and continue', 'Button', 300)];
    // After Verify: empty groups (the blank screen) until it lands.
    if (now - verifiedAt < opts.landAfter) return [app, ...(opts.after ?? []).map((t) => el(t, 'StaticText')), { text: '', type: 'Group', box: ROOT, enabled: true, value: '' }];
    return [app, el('Good afternoon, Sam.', 'Heading', 100), el('Settings', 'Button', 600), el('Today', 'Button', 820)];
  };
  const press = (name) => {
    log.push(`tap ${name}`);
    if (screen === 'welcome' && /already have an account/.test(name)) screen = 'choose';
    else if (screen === 'choose' && /6-digit code/.test(name)) screen = 'email';
    else if (screen === 'email' && /6-digit code/.test(name)) screen = 'code';
    else if (screen === 'code' && /Verify and continue/.test(name)) { screen = 'today'; verifiedAt = now; }
  };
  const ui = {
    steps: 0,
    tree() { now += 1000; return draw(); },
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
    tapPoint(_x, _y, name) { press(String(name)); ui.steps++; },
    type(label, text) { log.push(`type ${label} ${text.length} chars`); ui.steps++; },
    seek(m) { return ui.tree().find((e) => (typeof m === 'string' ? e.text === m : m.test(e.text))); },
    anywhere(m) { return ui.seek(m); },
  };
  const sim = { freshInstall() { screen = 'welcome'; }, launch() {}, udid: 'fake' };
  return { c: { sim, ui, app: 'store.app', storeApp: 'store.app', gateApp: 'gate.app' }, log, clock: () => now };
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
