// What stays on the phone for a dead network: the last Today, dated, and words not sent yet. The real
// keptCopy, SavedToday card, LifeGraphProvider and the two delete-account screens run here; only
// React's renderer, the phone's storage and the server are stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile , readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const appDir = fileURLToPath(new URL('../', import.meta.url));
const names = (list) => list.split(' ').map((n) => `export const ${n} = '${n}';`).join('\n');
const fns = (list) => list.split(' ').map((n) => `export const ${n} = (...args) => globalThis.__world.${n}?.(...args);`).join('\n');

const stubs = {
  react: `export const createContext = (value) => { const context = { value }; context.Provider = context; return context; };
    export const useContext = (context) => context.value;
    export const useState = (initial) => globalThis.__react.state(initial);
    export const useRef = (initial) => globalThis.__react.slot(() => ({ current: initial }));
    export const useMemo = (fn) => fn();
    export const useEffect = (fn, deps) => globalThis.__react.effect(fn, deps);`,
  'react/jsx-runtime': `export const jsx = (type, props) => ({ type, props }); export const jsxs = jsx; export const Fragment = 'Fragment';`,
  'react-native': `export const Platform = { OS: 'ios' }; export const Share = {};`,
  'expo-router': `export const router = { replace: () => {}, push: () => {} }; export const Redirect = 'Redirect';`,
  storage: `export const readSync = (k) => globalThis.__kept.get(k);
    export const writeSync = (k, v) => { globalThis.__kept.set(k, v); };
    export const removeSync = (k) => { globalThis.__kept.delete(k); };`,
  ui: names('Body Button Card CardTitle ChoiceRow ErrorState KeyValue Label LinkButton ListRow LoadingState Muted Screen SectionTitle TextField Toast'),
  store: `export const useIntake = () => ({ draft: { answers: {} } });`,
  session: `export const useSession = () => globalThis.__world.session;`,
  lifeGraph: `export const useLifeGraph = () => globalThis.__world.lifeGraph ?? ({ graph: { identity: {} }, refresh: async () => {} });`,
  apmApi: `export const isApmApiConfigured = () => true;
    ${fns('fetchTodayState fetchProductPlan requestDeletion exportMyData completeLifeOsItem createLifeOsItem createLifeRelationship persistActionCompletion installIntake persistOperatingMode updateLifeOsItem updateLifeRelationship')}`,
  partnerRef: `export const forgetPartnerRef = () => {};`,
  theme: `export const useTheme = () => ({ colors: {}, preference: 'system', setPreference: () => {} });`,
  '@apm/policy': `export const CINDY_CHARACTER_NOTICE = ''; export const PLAN_PRICES = {}; export const CRISIS_PAGE_URL = '';`,
  words: `export const planWaitingWords = () => '';`,
  planSummary: `export const planSummary = () => undefined;`,
  errors: `export const plainError = (cause, words) => words;`,
  purchases: `export const UNAVAILABLE_COPY = {}; export const billingAvailability = () => ({ available: false, reason: 'web' }); export const restoreStorePurchases = async () => {};`,
  webCheckout: `export const WEB_CHECKOUT_COPY = {};`,
  external: `export const openExternal = () => {};`, legal: `export const LEGAL_LINKS = [];`,
  TrustLine: `export const TrustLine = 'TrustLine';`,
  exportFile: `export const browserDownload = () => {}; export const exportMessage = () => ''; export const handOverExport = async () => {};`,
};

const stubbed = /^(react|react\/jsx-runtime|react-native|expo-router|@apm\/policy)$|\/(intake\/storage|intake\/store|components\/ui|state\/session|state\/lifeGraph|api\/apmApi|billing\/partnerRef|billing\/planSummary|billing\/purchases|billing\/webCheckout|billing\/TrustLine|links\/external|links\/legal|content\/words|api\/errors|integrations\/exportFile|src\/theme)$|^\.\/(ui|session)$/;

let outDir; let files = {}; let copies = 0;
test.before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'apm-kept-'));
  await writeFile(join(outDir, 'package.json'), '{"type":"module"}');
  const entries = {
    kept: `export * from './src/state/keptCopy'; export { SavedToday } from './src/components/SavedToday';
      export { dayIn } from './src/content/savedPlan';`,
    lifeGraph: `export { LifeGraphProvider } from './src/state/lifeGraph.tsx?real';`,
    exportDelete: `export { default } from './app/settings/privacy/export-delete';`,
    settings: `export { default } from './app/settings/index';`,
    home: `export { default } from './app/index';`,
  };
  for (const [name, contents] of Object.entries(entries)) {
    files[name] = join(outDir, `${name}.mjs`);
    await build({
      stdin: { contents, resolveDir: appDir, loader: 'js' }, outfile: files[name], bundle: true, format: 'esm', platform: 'browser', jsx: 'automatic', logLevel: 'silent',
      plugins: [{
        name: 'stand-ins',
        setup(b) {
          b.onResolve({ filter: /\?real$/ }, (a) => ({ path: join(a.resolveDir, a.path.replace(/\?real$/, '')) }));
          b.onResolve({ filter: stubbed }, (a) => ({ path: a.path in stubs ? a.path : a.path.split('/').pop(), namespace: 'stand-in' }));
          b.onLoad({ filter: /.*/, namespace: 'stand-in' }, (a) => ({ contents: stubs[a.path], loader: 'js' }));
        },
      }],
    });
  }
});
test.after(async () => { if (outDir) await rm(outDir, { recursive: true, force: true }); });

const load = (name) => import(`${pathToFileURL(files[name]).href}?copy=${++copies}`);
const tick = async () => { for (let i = 0; i < 10; i += 1) await new Promise((r) => setImmediate(r)); };

/** Enough of React for one component: it re-renders on demand, effects run when their deps change. */
function mount(type, props = {}) {
  const view = { slots: [] };
  let index = 0; let pending = [];
  const react = {
    slot(make) { const i = index++; return (view.slots[i] ??= make()); },
    state(initial) {
      const box = react.slot(() => {
        const made = { value: typeof initial === 'function' ? initial() : initial };
        made.set = (next) => { made.value = typeof next === 'function' ? next(made.value) : next; };
        return made;
      });
      return [box.value, box.set];
    },
    effect(fn, deps) {
      const box = react.slot(() => ({}));
      if (!box.deps || !deps || deps.some((d, i) => !Object.is(d, box.deps[i]))) pending.push(() => { box.cleanup?.(); box.cleanup = fn(); box.deps = deps ?? []; });
    },
  };
  view.render = () => { index = 0; pending = []; globalThis.__react = react; view.out = type(props); for (const run of pending) run(); return view.out; };
  view.unmount = () => { for (const box of view.slots) box?.cleanup?.(); };
  view.render();
  return view;
}

const elements = (node, seen = []) => {
  if (Array.isArray(node)) node.forEach((n) => elements(n, seen));
  else if (node && typeof node === 'object' && node.props) { seen.push(node); Object.values(node.props).forEach((v) => elements(v, seen)); }
  return seen;
};
const said = (tree) => elements(tree).flatMap((n) => [n.props.children].flat()).filter((c) => typeof c === 'string');

const state = (over = {}) => ({
  graph: { personalOS: { id: 'os' }, identity: { timezone: 'America/Chicago' }, goals: [{ title: 'Close the raise', priority: 1 }] },
  plan: { date: '2026-12-01', blocks: [{ id: 'b1', title: 'Deep work 9:00' }], numberOneMove: { title: 'Send the deck' } },
  today: { date: '2026-12-01', agenda: { firstHour: { sequence: [] }, dailyStack: [{ id: '1', title: 'Call the bank', status: 'done' }, { id: '2', title: 'Review numbers', status: 'planned' }] } },
  ...over,
});
const NOON = Date.parse('2026-12-01T18:00:00Z');

function phone(t, now = NOON) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now });
  globalThis.__kept = new Map();
  globalThis.__world = {};
}

test('the saved plan: hers only, for 7 days, and it says the day it is for', async (t) => {
  phone(t);
  const app = await load('kept');
  app.keepToday('her', state());
  assert.equal(app.savedPlan('her').goal, 'Close the raise');
  assert.equal(app.savedPlan('someone-else'), undefined, 'another account never reads it');
  const words = () => said(mount(app.SavedToday, { owner: 'her' }).out);
  assert.ok(words().includes('Call the bank') === false && words().includes('Done: Call the bank'), 'a finished step says so');
  assert.ok(words().includes('Review numbers') && words().includes('Send the deck') && words().includes('Deep work 9:00'));
  assert.ok(words().some((w) => /^Saved .*1.*Dec|^Saved .*Dec.*1/.test(w)), 'dated');
  assert.ok(!words().some((w) => w.includes('not today')));
  // Midnight in HER time zone (Chicago), with the card already open: it stops calling the plan today's.
  const open = mount(app.SavedToday, { owner: 'her' });
  t.mock.timers.tick(12 * 3_600_000 + 60_000);
  assert.ok(said(open.render()).some((w) => /This plan is for .*December.*, not today\./.test(w)));
  open.unmount();
  t.mock.timers.setTime(NOON + 7 * 86_400_000 - 1000);
  assert.ok(app.savedPlan('her'), 'day 7 still shows');
  t.mock.timers.setTime(NOON + 7 * 86_400_000 + 1000);
  assert.equal(app.savedPlan('her'), undefined, 'after 7 days it needs a connection');
  assert.equal(said(mount(app.SavedToday, { owner: 'her' }).out).length, 0);
});

test('a day not started keeps no steps; no personal plan keeps nothing', async (t) => {
  phone(t);
  const app = await load('kept');
  app.keepToday('her', state({ today: { ...state().today, dayStart: 'hard', checkedIn: false } }));
  const card = said(mount(app.SavedToday, { owner: 'her' }).out);
  assert.ok(!card.some((w) => /Call the bank|Review numbers|Send the deck|Deep work/.test(w)), 'held back on the live screen, held back here');
  assert.ok(card.some((w) => w.includes("after today's check-in")));
  app.keepToday('her', state({ graph: { ...state().graph, personalOS: undefined } }));
  assert.equal(globalThis.__kept.has(app.KEPT_TODAY_KEY), false);
  globalThis.__kept.set(app.KEPT_TODAY_KEY, '{not json');
  assert.equal(app.savedPlan('her'), undefined, 'an unreadable record is nothing, not a plan');
});

test('drafts: hers only, never over newer server text, gone when dropped or another account signs in', async (t) => {
  phone(t);
  const app = await load('kept');
  app.keepDraft('her', 'diary', { body: 'half a note' }, { label: 'Diary entry', words: 'half a note' });
  app.keepDraft('her', 'review:w1', { adjustment: 'sleep' }, { label: 'Weekly review', words: 'sleep', base: 'old server text' });
  assert.deepEqual(app.readDraft('her', 'diary'), { body: 'half a note' });
  assert.equal(app.readDraft('other', 'diary'), undefined);
  assert.deepEqual(app.readDraft('her', 'review:w1', 'old server text'), { adjustment: 'sleep' });
  assert.equal(app.readDraft('her', 'review:w1', 'newer server text'), undefined, 'a draft never covers newer text');
  assert.ok(said(mount(app.SavedToday, { owner: 'her' }).out).includes('half a note'), 'visible with no signal');
  app.keepDraft('her', 'diary', undefined, { label: 'Diary entry', words: '' });
  assert.equal(app.readDraft('her', 'diary'), undefined);
  app.keepDraft(undefined, 'diary', { body: 'nobody' }, { label: 'Diary entry', words: 'nobody' });
  assert.equal(app.unsentDrafts().some((d) => d.words === 'nobody'), false, 'no account, nothing written');
  app.keepOnlyFor('her');
  assert.equal(app.unsentDrafts('her').length, 1);
  app.keepToday('her', state());
  app.keepOnlyFor('second-person');
  assert.equal(globalThis.__kept.size, 0, 'nothing of hers is left for the next account');
});

test('a plan that arrives after sign-out is not written back to the phone', async (t) => {
  phone(t);
  const kept = await load('kept');
  const app = await load('lifeGraph');
  let answer = () => Promise.resolve(state());
  globalThis.__world = {
    fetchTodayState: () => answer(), fetchProductPlan: async () => ({}),
    session: { status: 'signed_in', user: { id: 'her' }, accessToken: 'token' },
  };
  const provider = mount(app.LifeGraphProvider, { children: null });
  await tick();
  assert.equal(kept.savedPlan('her').goal, 'Close the raise', 'a loaded plan is kept');
  let arrive;
  answer = () => new Promise((resolve) => { arrive = resolve; });
  const slow = provider.render().props.value.refresh();
  globalThis.__world.session = { status: 'signed_out', user: null, accessToken: undefined };
  provider.render();
  kept.clearKept();
  arrive(state());
  await slow;
  assert.equal(globalThis.__kept.size, 0, 'sign-out leaves no plan on disk');
});

for (const [screen, label] of [['exportDelete', 'export and delete'], ['settings', 'settings']]) {
  test(`delete account from ${label}: the plan and drafts are removed even when sign-out fails`, async (t) => {
    phone(t);
    const kept = await load('kept');
    const app = await load(screen);
    kept.keepToday('her', state());
    kept.keepDraft('her', 'diary', { body: 'private' }, { label: 'Diary entry', words: 'private' });
    let asked = 0;
    globalThis.__world = {
      requestDeletion: async () => { asked += 1; },
      fetchProductPlan: async () => ({}),
      session: { status: 'signed_in', user: { id: 'her' }, accessToken: 'token', signOut: async () => { throw new TypeError('offline'); } },
    };
    const view = mount(app.default);
    const press = (name) => elements(view.out).find((n) => n.type === 'Button' && n.props.label === name).props.onPress();
    press('Delete my account');
    view.render();
    press('Delete everything');
    await tick();
    assert.equal(asked, 1);
    assert.equal(globalThis.__kept.size, 0);
  });
}

/** The screen's Try again button, mounted the way a phone would hold it. */
function tryAgainOn(t, screen) {
  const element = () => elements(screen.render()).find((n) => typeof n.type === 'function' && n.type.name === 'TryAgain');
  const props = { ...element().props };
  const button = mount(element().type, props);
  const look = () => { Object.assign(props, element()?.props); return button.render(); };
  return {
    words: () => said(look()).join(' '),
    busy: () => elements(look()).find((n) => n.type === 'Button').props.busy,
    press: () => elements(look()).find((n) => n.type === 'Button').props.onPress(),
    wait: async (ms) => { await tick(); t.mock.timers.tick(ms); await tick(); },
  };
}
const STILL = /We tried again and still couldn't reach it\./;

test('Try again that fails at once still answers the tap, the second time too', async (t) => {
  phone(t);
  let tries = 0;
  const world = { graph: { identity: {} }, syncStatus: 'error', refresh: async () => { tries += 1; throw new Error('offline'); } };
  globalThis.__world = { session: { status: 'signed_in', user: { id: 'u1' } }, lifeGraph: world };
  const { default: Home } = await load('home');
  const button = tryAgainOn(t, mount(Home));
  assert.doesNotMatch(button.words(), STILL);
  for (const round of [1, 2]) {
    button.press();
    await tick();
    assert.equal(tries, round);
    assert.equal(button.busy(), true, `tap ${round}: the button shows it is working`);
    assert.doesNotMatch(button.words(), STILL, `tap ${round}: nothing is claimed while it shows working`);
    await button.wait(400);
    assert.equal(button.busy(), false);
    assert.match(button.words(), STILL);
  }
});

test('a screen that swaps to loading during the try brings the button back still working', async (t) => {
  phone(t);
  const world = { graph: { identity: {} }, syncStatus: 'error', refresh: async () => { throw new Error('offline'); } };
  globalThis.__world = { session: { status: 'signed_in', user: { id: 'u1' } }, lifeGraph: world };
  const { default: Home } = await load('home');
  const view = mount(Home);
  tryAgainOn(t, view).press();
  await tick();
  const back = tryAgainOn(t, view); // a new button, as after the loading screen
  assert.equal(back.busy(), true, 'the new button still shows the try');
  assert.doesNotMatch(back.words(), STILL);
  await back.wait(400);
  assert.equal(back.busy(), false);
  assert.match(back.words(), STILL);
});

test('Try again says nothing while a slow try is still going', async (t) => {
  phone(t);
  let fail;
  const world = { graph: { identity: {} }, syncStatus: 'error', refresh: () => new Promise((_, reject) => { fail = reject; }) };
  globalThis.__world = { session: { status: 'signed_in', user: { id: 'u1' } }, lifeGraph: world };
  const { default: Home } = await load('home');
  const button = tryAgainOn(t, mount(Home));
  button.press();
  await button.wait(20_000);
  assert.equal(button.busy(), true);
  assert.doesNotMatch(button.words(), STILL);
  fail(new Error('offline'));
  await tick();
  assert.equal(button.busy(), false);
  assert.match(button.words(), STILL);
});

test('an error cleared as the try starts does not count as having loaded', async (t) => {
  phone(t);
  const world = { graph: { identity: {} }, syncStatus: 'error', refresh: async () => {} };
  globalThis.__world = { session: { status: 'signed_in', user: { id: 'u1' } }, lifeGraph: world };
  const { default: Home } = await load('home');
  const view = mount(Home);
  const button = tryAgainOn(t, view);
  button.press();
  world.syncStatus = 'ready';
  view.render();
  world.syncStatus = 'error';
  await button.wait(400);
  assert.match(button.words(), STILL);
});

test('once it has loaded, a later failure does not claim a try that never happened', async (t) => {
  phone(t);
  const world = { graph: { identity: {} }, syncStatus: 'error', refresh: async () => {} };
  globalThis.__world = { session: { status: 'signed_in', user: { id: 'u1' } }, lifeGraph: world };
  const { default: Home } = await load('home');
  const view = mount(Home);
  const button = tryAgainOn(t, view);
  button.press();
  await button.wait(400);
  assert.match(button.words(), STILL);
  world.syncStatus = 'ready';
  view.render();
  world.syncStatus = 'error';
  view.render();
  assert.doesNotMatch(button.words(), STILL);
});

// The screens have no stand-in here, so this reads them: a retry added or put back by hand is named.
test('every Try again on every screen is the shared one', async () => {
  const bare = [];
  const shared = [];
  for (const dir of ['app', 'src']) {
    for (const file of await readdir(join(appDir, dir), { recursive: true })) {
      if (!file.endsWith('.tsx') || file.endsWith('tryAgain.tsx')) continue;
      const source = await readFile(join(appDir, dir, file), 'utf8');
      if (/<(Button|LinkButton)\b[^>]*label=(\{JOIN_COPY\.tryAgain\}|"Try again")|onRetry=\{(?!staleConflict|onRetry)/.test(source.replace(/=>/g, ''))) bare.push(`${dir}/${file}`);
      if (source.includes('<TryAgain')) shared.push(`${dir}/${file}`);
    }
  }
  assert.deepEqual(bare, []);
  assert.ok(shared.includes('app/review.tsx') && shared.includes('app/(tabs)/today.tsx'), shared.join(', '));
});
