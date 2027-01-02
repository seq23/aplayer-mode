// The device gate's setup walk (intake-to-today in scripts/device-gate/checks.ts) when iOS holds a Continue tap.
// Case: gate 53288781623 (2 Jan 2027, group B, try 1). Continue stayed pressed on "Any hard deadlines" for 10+ s, the
// walk answered that question again, and the late push left it waiting for "Continue" on a screen that says "Skip".
// The real checks run here; only the Simulator is a stand-in on a virtual clock (one screen read costs 1 s).
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const dir = fileURLToPath(new URL('../', import.meta.url));
const bundle = await build({
  entryPoints: [`${dir}scripts/device-gate/checks.ts`],
  platform: 'node', format: 'cjs', bundle: true, write: false, logLevel: 'error', target: 'node22',
});
const module = { exports: {} };
new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
const { CHECKS } = module.exports;

const ROOT = { x1: 0, y1: 0, x2: 402, y2: 874 };
const el = (text, type = 'Button', y = 400) => ({ text, type, box: { x1: 20, y1: y, x2: 380, y2: y + 40 }, enabled: true, value: '' });
// Each screen: its words, then the button that leaves it.
const SCREENS = [
  ['Welcome', 'Start: reduce my load'],
  ['Age', "I'm 18 or older"],
  ['Health', 'Not now'],
  ['Which games are you playing right now?', 'Continue'],
  ['Any hard deadlines in the next 90 days?', 'Continue'],
  ['What time do you want to wake up?', 'Skip'],
  ['Today', null],
];

function walk(holdMs) {
  let now = 0;
  let at = 0;
  let leaveAt = Infinity;
  const taps = [];
  const press = (name) => {
    taps.push(name);
    const [words, leave] = SCREENS[at];
    // A second tap while iOS holds the first changes nothing: the first one still decides when the screen leaves.
    if (name === leave && leaveAt === Infinity) leaveAt = now + (/deadlines/.test(words) ? holdMs : 0);
  };
  const ui = {
    steps: 0,
    tree() {
      if (now >= leaveAt) { at++; leaveAt = Infinity; }
      const [words, leave] = SCREENS[at];
      now += 1000;
      const app = { text: 'A Player Mode', type: 'Application', box: ROOT, enabled: true, value: '' };
      const link = at ? [] : [el('I already have an account', 'Link', 800)]; // Welcome's second button
      const rest = leave ? [el(leave, 'Button', 700), ...link] : ['Settings', 'Radar', 'Goals', 'Coach'].map((t) => el(t));
      return [app, el(words, 'Heading', 100), ...rest];
    },
    waitFor(pick, ms, what, must = true) {
      const end = now + ms;
      for (;;) {
        const v = pick(ui.tree());
        if (v) return v;
        if (now > end) { if (must) throw new Error(`waited ${ms / 1000} s for ${what}`); return undefined; }
        now += 1000;
      }
    },
    tap(m) { press(String(m)); ui.steps++; now += 700; },
    tapPoint(_x, _y, name) { press(name); ui.steps++; now += 700; },
    swipeRaw() {},
    type() {},
    seek(m) { return ui.tree().find((e) => e.text === m); },
    anywhere(m) { return ui.seek(m); },
  };
  const c = { sim: { freshInstall() {}, launch() {}, udid: 'fake' }, ui, app: 'a', storeApp: 'a', gateApp: 'a', misses: [], log() {} };
  return { run: () => CHECKS['intake-to-today'].run(c), taps };
}

for (const held of [0, 12_000, 26_000]) {
  test(`a Continue tap held ${held / 1000} s is waited for, and the question is answered once`, () => {
    const w = walk(held);
    assert.ok(w.run());
    assert.equal(w.taps.filter((t) => t === 'None').length, 1);
  });
}

test('NEGATIVE: a Continue that never works still fails, and names the question', () => {
  assert.throws(() => walk(Infinity).run(), /The question after "Any hard deadlines in the next 90 days\?"/);
});
