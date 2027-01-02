// AI labels are small, said once, and never at the buy button (her order 26 Dec 2026, AI-label panel).
// The real paywall, call screen and coach chat render here with the real words and prices; only React's
// renderer, the phone and the server are stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const appDir = fileURLToPath(new URL('../', import.meta.url));
const AI_WORDS = /\bAI\b|fictional|therapist|persona|advisor|resemblance/i;
const SHORT = 'Cindy is a fictional AI coach, not a therapist or licensed advisor.';
const REMINDER = 'A reminder: you’re talking with an AI, not a person.';

// Phone, server and renderer. Everything real stays real: policy, content, catalog, the reminder.
const STAND_INS = /^(react|react\/jsx-runtime|react-native.*|expo.*|@expo\/.*|@react-native.*|@apm\/planning)$|\/(components\/.*|theme|api\/[^/]+|media\/[^/]+|state\/(session|lifeGraph|useDraft)|(billing\/)?(purchases|webCheckout|distribution|partnerRef|TrustLine)|links\/external|askForRating|ratingPrompt)$/;
// The screens under test are components too: they are never stood in for.
const UNDER_TEST = /(PlanChoice|LiveCallSession)$/;

let outDir; const files = {}; let copies = 0;
test.before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'apm-labels-'));
  await writeFile(join(outDir, 'package.json'), '{"type":"module"}');
  const entries = {
    paywall: `export { PlanChoice } from './src/billing/PlanChoice';`,
    call: `export { LiveCallSession } from './src/components/coach/LiveCallSession';`,
    chat: `export { default } from './app/(tabs)/apm';`,
    reminder: `export { useAiReminders } from './src/state/aiReminder';`,
  };
  for (const [name, contents] of Object.entries(entries)) {
    files[name] = join(outDir, `${name}.mjs`);
    await build({
      stdin: { contents, resolveDir: appDir, loader: 'js' }, outfile: files[name], bundle: true, format: 'esm', platform: 'browser', jsx: 'automatic', logLevel: 'silent', loader: { '.jpg': 'empty', '.png': 'empty', '.mp4': 'empty' },
      plugins: [{
        name: 'stand-ins',
        setup(b) {
          b.onResolve({ filter: STAND_INS }, (a) => (UNDER_TEST.test(a.path) ? undefined : { path: a.path.replace(/^(\.\.?\/)+/, ''), namespace: 'stand-in' }));
          b.onLoad({ filter: /.*/, namespace: 'stand-in' }, (a) => ({ contents: `module.exports = Object.create(new Proxy({}, { get: (_, name) => globalThis.__stand(${JSON.stringify(a.path)}, name) }));`, loader: 'js' }));
        },
      }],
    });
  }
});
test.after(async () => { if (outDir) await rm(outDir, { recursive: true, force: true }); });

const load = (name) => import(`${pathToFileURL(files[name]).href}?copy=${++copies}`);
const settle = async () => { for (let i = 0; i < 10; i += 1) await new Promise((r) => setImmediate(r)); };

/** A value that answers any property or call, for the parts of the phone a screen only passes around. */
const anything = new Proxy(function () {}, {
  get: (_, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : anything),
  apply: () => anything,
});

let current; // the component being rendered
const react = {
  slot(make) { const i = current.index++; return (current.slots[i] ??= make()); },
  useState(initial) {
    const box = react.slot(() => {
      const made = { value: typeof initial === 'function' ? initial() : initial };
      made.set = (next) => { made.value = typeof next === 'function' ? next(made.value) : next; };
      return made;
    });
    return [box.value, box.set];
  },
  useRef: (initial) => react.slot(() => ({ current: initial })),
  useMemo: (fn) => fn(),
  useCallback: (fn) => fn,
  createContext: (value) => ({ Provider: 'Provider', value }),
  useContext: () => anything,
  useEffect(fn, deps) {
    const owner = current;
    const box = react.slot(() => ({}));
    if (!box.deps || !deps || deps.some((d, i) => !Object.is(d, box.deps[i]))) owner.pending.push(() => { box.cleanup?.(); box.cleanup = fn(); box.deps = deps ?? []; });
  },
};
const jsx = (type, props) => ({ type, props });

function world(over = {}) {
  globalThis.__stand = (path, name) => {
    if (path === 'react') return react[name];
    if (path === 'react/jsx-runtime') return name === 'Fragment' ? 'Fragment' : jsx;
    if (name in over) return over[name];
    if (name === 'StyleSheet') return { create: (styles) => styles, flatten: (style) => style, hairlineWidth: 1 };
    if (name === 'Platform') return { OS: 'ios', select: (choices) => choices.ios ?? choices.default };
    if (name === 'Animated') return { View: 'AnimatedView', Value: class { interpolate() { return 0; } setValue() {} }, timing: () => anything, loop: () => anything, sequence: () => anything, parallel: () => anything };
    if (name === 'uiStyles') return anything;
    if (path.startsWith('components/') || path.startsWith('billing/TrustLine') || /^[A-Z][a-z]/.test(name)) return name; // a component: its tag
    if (path.startsWith('api/')) return () => new Promise(() => {});
    return anything;
  };
}

function mount(type, props = {}) {
  const view = { slots: [], props };
  view.render = (next = view.props) => {
    view.props = next; view.index = 0; view.pending = []; current = view;
    view.out = type(next);
    for (const run of view.pending) run();
    return view.out;
  };
  view.unmount = () => { for (const box of view.slots) box?.cleanup?.(); };
  view.render();
  return view;
}

/** What a person reads, in screen order: words, button labels and the price rows. Local parts are opened. */
function screen(node, seen = []) {
  if (Array.isArray(node)) node.forEach((n) => screen(n, seen));
  else if (typeof node === 'string') seen.push({ tag: 'text', text: node });
  else if (node && typeof node === 'object' && node.props) {
    const { type, props } = node;
    if (typeof type === 'function') {
      const outer = current;
      current = { slots: [], index: 0, pending: [] };
      screen(type(props), seen);
      current = outer;
      return seen;
    }
    if (type === 'KeyValue') seen.push({ tag: 'KeyValue', text: `${props.label}: ${props.value}` });
    else {
      for (const key of ['title', 'label']) if (typeof props[key] === 'string') seen.push({ tag: type, text: props[key], node });
      screen(props.children, seen);
    }
  }
  return seen;
}
const words = (tree) => screen(tree).map((t) => t.text);

const paywallWorld = (over = {}) => world({
  useSession: () => ({ accessToken: 't', user: { id: 'u' }, isAnonymous: false }),
  appDistribution: () => 'sideload',
  billingAvailability: () => ({ available: true }),
  coachSoldIn: () => true,
  legalUrls: () => ({ privacyUrl: 'p', termsUrl: 't' }),
  webCheckoutFor: () => ({ kind: 'ready' }),
  coachWebCheckoutFor: () => ({ kind: 'ready' }),
  WEB_CHECKOUT_COPY: { button: 'Pay by card', confirming: 'Opening…', account: 'Sign in first' },
  useTryAgain: () => anything,
  ...over,
});

test('paywall: the short line is said once, above the coach prices, with nothing about AI between a price and its button', async () => {
  paywallWorld();
  const { PlanChoice } = await load('paywall');
  const shown = screen(mount(PlanChoice).out);
  const all = shown.map((t) => t.text);
  const at = (text) => all.indexOf(text);
  const section = at('Virtual AI Coach');
  assert.ok(section >= 0, 'the coach section is on the screen');
  assert.equal(all.filter((t) => t === SHORT).length, 1, 'said exactly once');
  assert.ok(at(SHORT) > section, 'in the coach section');
  assert.ok(!all.some((t) => /resemblance|AI coaching persona/i.test(t)), 'the long notices are not at the sale');

  const coachPrices = shown.map((t, i) => [t, i]).filter(([t, i]) => i > section && t.tag === 'KeyValue' && t.text.startsWith('Price: $'));
  assert.equal(coachPrices.length, 2, 'both coach plans show a price');
  assert.ok(at(SHORT) < coachPrices[0][1], 'read before any price');
  for (const [price, i] of coachPrices) {
    const button = shown.findIndex((t, j) => j > i && t.tag === 'Button');
    assert.ok(button > i, `${price.text} is followed by a button`);
    const between = all.slice(i + 1, button).filter((t) => AI_WORDS.test(t));
    assert.deepEqual(between, [], `between ${price.text} and its button`);
  }

  // Autopilot's "includes Cindy (AI persona)" stays, above its price and not at its button.
  const included = all.findIndex((t) => t.startsWith('Autopilot includes Cindy Mercer (AI persona)'));
  const autopilotPrice = shown.findIndex((t, i) => i > included && t.tag === 'KeyValue');
  assert.ok(included >= 0 && autopilotPrice === included + 1, 'the included line comes right before the price row');
});

test('settings plan screen leaves the AI words to the plan cards', async () => {
  const source = await readFile(join(appDir, 'app/settings/plan.tsx'), 'utf8');
  assert.match(source, /<PlanChoice /, 'the cards, with their one line, are on this screen');
  assert.doesNotMatch(source, /COACH_AI_DISCLOSURE_LINE|CINDY_CHARACTER_NOTICE|coachAiShortLine/);
});

// The many-coach grid is not on screen while only Cindy is active, so it is read from the source.
test('coach grid does not open with the long notice', async () => {
  const source = await readFile(join(appDir, 'src/components/coach/CoachRosterGrid.tsx'), 'utf8');
  const grid = source.slice(source.indexOf('const rows = coachRosterRows('));
  assert.ok(grid.includes('Choose your AI coach'), 'the grid was found, and its heading says AI');
  assert.doesNotMatch(grid, /COACH_AI_DISCLOSURE_LINE|aiDisclosureLine/);
});

const CINDY = { id: 'cindy_mercer', displayName: 'Cindy Mercer', tagline: 'Coach', clips: {} };
const callWorld = (view) => world({
  useCoachCall: () => ({ view, elapsedSeconds: 5, start: () => {}, end: () => {}, toggleMute: () => {}, reset: () => {} }),
  useTheme: () => anything,
  useThemedStyles: () => anything,
  useTryAgain: () => anything,
});
const callProps = { tier: 'full_coach', persona: CINDY, accessToken: 't', liveSecondsRemaining: 900, videoOn: false, onBalanceChange: () => {}, onUpgradeToBundle: () => {}, onClose: () => {} };

test('call: the short line is read before the Voice call button, once, and nothing longer is there', async () => {
  callWorld({ phase: 'idle', mode: 'voice' });
  const { LiveCallSession } = await load('call');
  const all = words(mount(LiveCallSession, callProps).out);
  const button = all.findIndex((t) => /voice call/i.test(t) && !t.startsWith('Live'));
  assert.ok(button > 0, `a call can be started: ${all.join(' | ')}`);
  assert.equal(all.filter((t) => t === SHORT).length, 1);
  assert.ok(all.indexOf(SHORT) < button, 'read before the call can start');
  assert.ok(!all.some((t) => /resemblance|AI coaching persona/i.test(t)));
});

test('on the call: one small line says AI coach, with no paragraphs under it', async () => {
  callWorld({ phase: 'live', mode: 'voice', disclosure: 'AI coaching persona — not a human coach, therapist, or licensed advisor.' });
  const { LiveCallSession } = await load('call');
  const all = words(mount(LiveCallSession, callProps).out);
  const header = all.indexOf('Live voice call · AI coach');
  assert.ok(header >= 0, `the call screen is up: ${all.join(' | ')}`);
  assert.ok(!all.slice(header + 1).some((t) => /resemblance|AI coaching persona|fictional/i.test(t)));
});

/** Press "Start coaching" on the real chat screen and let the reply land. */
async function startChat() {
  const reply = { sessionId: 's', reply: 'What matters most today?', prompt: { kind: 'question', text: '', options: [] }, engine: 'model', phase: 'open' };
  world({
    useSession: () => ({ accessToken: 't' }),
    useLifeGraph: () => ({ graph: { identity: {}, personalOS: {}, goals: [], tracks: [] }, isDurable: true, refresh: async () => {} }),
    useDraft: () => ({ value: '', type: () => {}, show: () => {}, sent: () => {}, update: () => {} }),
    useLocalSearchParams: () => ({}),
    sendCoachMessage: async () => reply,
    interviewQuestions: () => [],
    useTheme: () => anything,
  });
  const { default: Chat } = await load('chat');
  const chat = mount(Chat);
  const start = screen(chat.out).find((t) => t.text === 'Start coaching');
  assert.ok(start, `the chat can be started: ${words(chat.out).join(' | ')}`);
  start.node.props.onPress();
  await settle();
  chat.render();
  return chat;
}

test('chat: after 3 hours one reminder line, again 3 hours later, and no model line under Send', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.parse('2026-12-26T12:00:00Z') });
  const chat = await startChat();
  const said = () => words(chat.render());
  assert.ok(said().includes('What matters most today?'), 'the reply is on screen');
  assert.ok(!said().some((w) => w.includes('privacy-approved AI model')), 'no "worded by" line');
  t.mock.timers.tick(3 * 3_600_000 - 60_000);
  assert.ok(!said().includes(REMINDER), 'not before 3 hours');
  t.mock.timers.tick(60_000);
  assert.equal(said().filter((w) => w === REMINDER).length, 1);
  chat.unmount();
});

test('reminder: exactly 3 hours, then each 3 hours; a clock change or a long sleep never piles them up', async (t) => {
  const start = Date.parse('2026-12-26T12:00:00Z');
  const hours = (n) => n * 3_600_000;
  // The wall clock is its own thing: on a phone, setting it back does not move the timers.
  let clock = start;
  t.mock.method(Date, 'now', () => clock);
  t.mock.timers.enable({ apis: ['setInterval'] });
  const pass = (ms) => { for (let left = ms; left > 0; left -= 30_000) { clock += 30_000; t.mock.timers.tick(30_000); } };
  world();
  const { useAiReminders } = await load('reminder');
  const hook = mount(({ turns, continuing }) => useAiReminders(turns, continuing), { turns: 2, continuing: true });
  const due = (props) => hook.render(props ?? hook.props);

  pass(hours(3) - 30_000);
  assert.deepEqual(due(), [], '2:59:30 is not 3 hours');
  pass(30_000);
  assert.deepEqual(due(), [2], 'at exactly 3 hours');

  due({ turns: 4, continuing: true });
  pass(hours(3) - 30_000);
  assert.deepEqual(due(), [2]);
  pass(30_000);
  assert.deepEqual(due(), [2, 4], 'again after each further 3 hours');

  // Clock set back a day: nothing is added, and the next reminder is not pushed a day away.
  due({ turns: 6, continuing: true });
  pass(hours(1));
  clock -= hours(24);
  pass(hours(2) - 30_000);
  assert.deepEqual(due(), [2, 4]);
  pass(60_000);
  assert.deepEqual(due(), [2, 4, 6], '3 hours of chat, whatever the clock says');

  // The phone slept (or the clock jumped) 10 hours: one reminder on return, not three.
  due({ turns: 8, continuing: true });
  clock += hours(10);
  pass(30_000);
  assert.deepEqual(due(), [2, 4, 6, 8]);
  due({ turns: 9, continuing: true });
  assert.deepEqual(due(), [2, 4, 6, 8], 'and no second one on her next message');
  pass(60_000);
  assert.deepEqual(due(), [2, 4, 6, 8]);

  // A closed chat stops counting; a new chat starts from zero.
  due({ turns: 10, continuing: false });
  pass(hours(9));
  assert.deepEqual(due(), [2, 4, 6, 8]);
  due({ turns: 0, continuing: true });
  assert.deepEqual(due(), []);
  due({ turns: 2, continuing: true });
  pass(hours(2));
  assert.deepEqual(due(), [], 'the hours of the old chat are not carried over');
  hook.unmount();
});
