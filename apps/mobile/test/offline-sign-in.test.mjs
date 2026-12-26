// "Could not reach the server" is not "signed out". The REAL session provider, Supabase client,
// auth-js and offline screen run here; only React's renderer, the phone modules and the network are
// stand-ins. A slow or missing connection is said within 5 seconds and costs nobody their sign-in;
// screens that only show words stay readable. Also: the plan-link screen on /join has a working Back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const appDir = fileURLToPath(new URL('../', import.meta.url));
const STORAGE_KEY = 'sb-apmtest-auth-token';
let outDir; let copies = 0;

const names = (list) => list.split(' ').map((n) => `export const ${n} = '${n}';`).join('\n');
const stubs = {
  react: `export const createContext = (value) => { const context = { value }; context.Provider = context; return context; };
    export const useContext = (context) => context.value;
    export const useState = (initial) => globalThis.__react.state(initial);
    export const useRef = (initial) => globalThis.__react.slot(() => ({ current: initial }));
    export const useMemo = (fn) => fn(); export const useCallback = (fn) => fn;
    export const useEffect = (fn, deps) => globalThis.__react.effect(fn, deps);`,
  'react/jsx-runtime': `export const jsx = (type, props) => ({ type, props }); export const jsxs = jsx; export const Fragment = 'Fragment';`,
  'react-native': `export const Platform = { OS: 'web' }; export const useWindowDimensions = () => ({ width: 390, height: 800, fontScale: 1 }); export const View = 'View'; export const StatusBar = 'StatusBar'; export const StyleSheet = { absoluteFill: {} };
    export const AppState = { addEventListener: () => ({ remove() {} }) };`,
  'expo-secure-store': `export const getItemAsync = async () => null; export const setItemAsync = async () => {}; export const deleteItemAsync = async () => {};`,
  'expo-crypto': `export const randomUUID = () => 'id';`,
  'expo-apple-authentication': `export const AppleAuthenticationScope = {}; export const signInAsync = async () => ({});`,
  'expo-linking': `export const createURL = (path) => path;`,
  'expo-web-browser': `export const openAuthSessionAsync = async () => ({ type: 'cancel' }); export const maybeCompleteAuthSession = () => {};`,
  'react-native-safe-area-context': `export const useSafeAreaInsets = () => ({ bottom: 0 });`,
  'expo-router': `export const Redirect = 'Redirect'; export const Tabs = { Screen: 'TabsScreen' }; export const usePathname = () => globalThis.__world?.path ?? '/'; export const Stack = { Screen: 'StackScreen' };
    export const useGlobalSearchParams = () => globalThis.__world?.params ?? {};
    export const router = { replace: (to) => globalThis.__world.routes.push(['replace', to]), push: () => {},
      back: () => globalThis.__world.routes.push(['back']), canGoBack: () => globalThis.__world.history };
    export const useLocalSearchParams = () => globalThis.__world.params;`,
  purchases: `export const forgetBillingUser = async () => {}; export const identifyBillingUser = async () => {};
    export const appDistribution = () => 'web';`,
  push: `export const disableApmPushForSignOut = async () => {};`,
  apmApi: `export const apiBaseUrl = () => ''; export const mergeAnonymousIntakeDraft = async () => ({}); export const previewSample = () => undefined;
    export const reviewerSignIn = async () => ({}); export const saveDisplayName = async () => {}; export const setAccessTokenRefresher = () => {};
    export const fetchBillingOffering = async () => ({}); export const fetchFoundingPlaces = async () => ({}); export const fetchProductPlan = async () => ({});`,
  authStart: `export const authStartUrl = () => ''; export const openAuthSheet = async () => ({ type: 'cancel' });`,
  storage: `export const readSync = (k) => globalThis.__phone?.get(k); export const writeSync = (k, v) => { globalThis.__phone?.set(k, v); };
    export const removeSync = (k) => { globalThis.__phone?.delete(k); };`,
  flag: `export const PREVIEW = false; export const PREVIEW_DEAD_NETWORK_CODE = '000000';`,
  signInOptions: `export const friendlyAuthError = (message) => message; export const mailLimit = () => undefined;`,
  ui: names('Body Button Card CardTitle ErrorState HeaderSlot Label LinkButton LoadingState Muted Screen TabIcon TabLabel'),
  theme: `export const ThemeProvider = 'ThemeProvider'; export const spacing = { md: 16 }; export const typeScale = { tab: { line: 16, maxScale: 2 } };export const useTheme = () => ({ colors: { bg: 'bg' }, scheme: 'light', type: { cardTitle: {} } });`,
  session: `export const SessionProvider = 'SessionProvider'; export const useSession = () => globalThis.__world.session;`,
  consent: `export const ConsentProvider = 'ConsentProvider'; export const useConsent = () => ({ ageConfirmed: true });`,
  robots: `export const applyRobots = () => {};`, askForRating: `export const noteAppOpened = async () => {};`,
  partnerRef: `export const capturePartnerRef = () => {}; export const forgetPartnerRef = () => {}; export const storedPartnerRef = () => undefined;`,
  tryAgain: `export function TryAgain() {} export const TRY_AGAIN_SHOWN_MS = 400; export const useTryAgain = () => ({ tried: false, trying: false, run: (attempt) => attempt() });`,
  lifeGraph: `export const LifeGraphProvider = 'LifeGraphProvider';`, store: `export const IntakeProvider = 'IntakeProvider';`,
  ConsentViews: `export const ConsentGate = 'ConsentGate';`, AccountMenu: `export const AccountMenu = 'AccountMenu';`,
  OfflineGate: `export const OfflineGate = 'OfflineGate';`,
};

async function bundle(name, options, stubbed) {
  const outfile = join(outDir, `${name}.mjs`);
  await build({
    ...options, outfile, bundle: true, format: 'esm', platform: 'browser', jsx: 'automatic', logLevel: 'silent',
    define: {
      'process.env.EXPO_PUBLIC_SUPABASE_URL': '"https://apmtest.supabase.co"',
      'process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY': '"sb_publishable_test"',
      'process.env.EXPO_PUBLIC_RC_WEB_PURCHASE_URL': '""', 'process.env.EXPO_PUBLIC_RC_WEB_PURCHASE_URL_FOUNDING': '""', 'process.env.EXPO_PUBLIC_RC_WEB_PURCHASE_URL_COACH': '""',
    },
    plugins: [{
      name: 'stand-ins',
      setup(b) {
        b.onResolve({ filter: stubbed }, (a) => ({ path: a.path in stubs ? a.path : a.path.split('/').pop(), namespace: 'stand-in' }));
        b.onLoad({ filter: /.*/, namespace: 'stand-in' }, (a) => ({ contents: stubs[a.path], loader: 'js' }));
      },
    }],
  });
  return outfile;
}

let appFile; let joinFile; let layoutFile; let tabsFile;
test.before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'apm-offline-'));
  await writeFile(join(outDir, 'package.json'), '{"type":"module"}');
  appFile = await bundle('app', {
    stdin: {
      contents: `export { SessionProvider, useSession } from './src/state/session';
        export { OfflineGate } from './src/components/OfflineGate';
        export { getSupabaseClient, resetSupabaseClient } from './src/auth/supabase';`,
      resolveDir: appDir, loader: 'js',
    },
  }, /^(react|react\/jsx-runtime|react-native|expo-router|expo-secure-store|expo-apple-authentication|expo-crypto|expo-linking|expo-web-browser)$|\/(billing\/purchases|integrations\/push|integrations\/authStart|api\/apmApi|intake\/storage|preview\/flag|auth\/signInOptions|theme)$|^\.\/ui$/);
  joinFile = await bundle('join', { entryPoints: [join(appDir, 'app/join.tsx')] },
    /^(react|react\/jsx-runtime|react-native|expo-router)$|\/(components\/ui|api\/apmApi|state\/session|state\/consent|billing\/purchases|theme)$|^\.\/ui$/);
  layoutFile = await bundle('layout', { entryPoints: [join(appDir, 'app/_layout.tsx')] }, /^(react|react\/jsx-runtime|react-native|expo-router|expo-web-browser)$|^\.\.\/src\//);
  tabsFile = await bundle('tabs', { entryPoints: [join(appDir, 'app/(tabs)/_layout.tsx')] }, /^(react|react\/jsx-runtime|react-native|expo-router|react-native-safe-area-context)$|^\.\.\/\.\.\/src\//);
});
test.after(async () => { if (outDir) await rm(outDir, { recursive: true, force: true }); });

/** Enough of React for one component: state re-renders, effects run when their deps change. */
function mount(type, props) {
  const view = { out: undefined, slots: [], dead: false, queued: false };
  let index = 0; let pending = [];
  const react = {
    slot(make) { const i = index++; return (view.slots[i] ??= make()); },
    state(initial) {
      const box = react.slot(() => {
        const made = { value: typeof initial === 'function' ? initial() : initial };
        made.set = (next) => {
          const value = typeof next === 'function' ? next(made.value) : next;
          if (Object.is(value, made.value)) return;
          made.value = value;
          if (!view.queued && !view.dead) { view.queued = true; queueMicrotask(() => { view.queued = false; if (!view.dead) render(); }); }
        };
        return made;
      });
      return [box.value, box.set];
    },
    effect(fn, deps) {
      const box = react.slot(() => ({}));
      if (!box.deps || !deps || deps.some((d, i) => !Object.is(d, box.deps[i]))) pending.push(() => { box.cleanup?.(); box.cleanup = fn(); box.deps = deps ?? []; });
    },
  };
  function render() {
    index = 0; pending = [];
    globalThis.__react = react;
    view.out = type(props);
    for (const run of pending) run();
  }
  view.unmount = () => { view.dead = true; for (const box of view.slots) box?.cleanup?.(); };
  render();
  return view;
}

const elements = (node, seen = []) => {
  if (Array.isArray(node)) node.forEach((n) => elements(n, seen));
  else if (node && typeof node === 'object' && node.props) { seen.push(node); Object.values(node.props).forEach((v) => elements(v, seen)); }
  return seen;
};

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'member@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const answers = {
  'no network': () => { throw new TypeError('Failed to fetch'); },
  'server down': () => json(503, { message: 'unavailable' }),
  refused: () => json(400, { error: 'invalid_grant', error_description: 'Invalid Refresh Token: Refresh Token Not Found', code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }),
  renewed: () => json(200, { access_token: 'new-access', refresh_token: 'new-refresh', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user }),
  // Answers that are not the server saying no: a rate limit, a hotel network's sign-in page, a proxy.
  'rate limited': () => json(429, { message: 'Too many requests', code: 'over_request_rate_limit' }),
  'hotel wifi': () => new Response('<html>Sign in to the network</html>', { status: 403, headers: { 'content-type': 'text/html' } }),
  'proxy error': () => new Response('<html>Request timeout</html>', { status: 408, headers: { 'content-type': 'text/html' } }),
  // A connection that works, slowly: the answer is good and arrives after 9 seconds.
  slow: () => new Promise((resolve) => setTimeout(() => resolve(answers.renewed()), 9000)),
};

/** A fresh app on a device that holds an expired sign-in (or none), with the server answering as `server` says. */
async function start(t, { server = 'no network', stored = true, goodForFirstRead = false } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.parse('2026-12-01T12:00:00Z') });
  const kept = new Map();
  if (stored) kept.set(STORAGE_KEY, JSON.stringify({ access_token: 'old-access', refresh_token: 'old-refresh', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) - 60, user }));
  // goodForFirstRead: the client finds a live sign-in as it starts, and a run-out one when asked for it.
  let reads = 0;
  const read = (k) => {
    const value = kept.get(k) ?? null;
    if (!goodForFirstRead || k !== STORAGE_KEY || !value || reads++ > 0) return value;
    return JSON.stringify({ ...JSON.parse(value), expires_at: Math.floor(Date.now() / 1000) + 3600 });
  };
  const localStorage = { getItem: read, setItem: (k, v) => { kept.set(k, String(v)); }, removeItem: (k) => { kept.delete(k); } };
  const net = { server, calls: [] };
  // What the app keeps on the phone for her: a plan and an unsent note.
  const onPhone = new Map([
    ['apm.kept.today.v1', JSON.stringify({ owner: user.id, savedAt: new Date().toISOString(), date: '2026-12-01', steps: [], blocks: [], held: false })],
    ['apm.kept.drafts.v1', JSON.stringify({ owner: user.id, slots: { diary: { value: {}, base: 'null', label: 'Diary entry', words: 'private' } } })],
  ]);
  const set = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  set('__phone', onPhone);
  set('localStorage', localStorage);
  set('window', { localStorage, addEventListener() {}, removeEventListener() {}, location: { href: 'https://app.example.test/' } });
  set('document', { visibilityState: 'visible' });
  set('BroadcastChannel', undefined);
  t.mock.method(globalThis, 'fetch', async (input) => { net.calls.push(String(input)); return answers[net.server](); });
  t.mock.method(console, 'warn', () => {});
  t.mock.method(console, 'error', () => {});

  const app = await import(`${pathToFileURL(appFile).href}?copy=${++copies}`);
  const outer = app.SessionProvider({ children: null });
  const provider = mount(outer.type, outer.props);
  const context = () => provider.out.props.value;
  /**
   * The shared Try again button, drawn as the phone would draw it. A press goes through that button, and
   * `onPress` here hands back the promise of the try it started, so a test can wait for it to end.
   */
  const pressable = (all) => {
    const shared = all.find((n) => typeof n.type === 'function' && n.type.name === 'TryAgain');
    let attempt;
    const button = elements(shared.type({ ...shared.props, onPress: () => (attempt = shared.props.onPress()) })).find((n) => n.type === 'Button').props;
    return { ...button, onPress: () => { button.onPress(); return attempt; } };
  };
  /** What the offline screen draws over the app right now: its words, or nothing. */
  const screen = (path = '/today', params = {}) => {
    provider.out.type.value = context();
    globalThis.__world = { path, params };
    const tree = app.OfflineGate();
    if (!tree) return null;
    const all = elements(tree);
    return {
      title: all.find((n) => n.type === 'Screen').props.title,
      retry: pressable(all),
      saved: all.some((n) => typeof n.type === 'function' && n.type.name === 'SavedToday'),
    };
  };
  t.after(async () => {
    provider.unmount();
    await app.resetSupabaseClient();
    delete globalThis.window; delete globalThis.document;
  });
  /** Let the library retry and back off on the fake clock until `done`. */
  const until = async (done, what, seconds = 240) => {
    for (let i = 0; i < seconds * 4; i += 1) {
      for (let j = 0; j < 5; j += 1) await new Promise((r) => setImmediate(r));
      if (done()) return;
      t.mock.timers.tick(250);
    }
    assert.fail(`never happened: ${what} (status ${context().status}, offline ${context().offline})`);
  };
  return { net, kept, onPhone, context, until, screen, client: app.getSupabaseClient };
}

const tokenCalls = (net) => net.calls.filter((url) => url.includes('/auth/v1/token')).length;

test('within 3 seconds of an offline launch the saved plan is on screen', async (t) => {
  const app = await start(t);
  for (let i = 0; i < 12; i += 1) {
    for (let j = 0; j < 5; j += 1) await new Promise((r) => setImmediate(r));
    t.mock.timers.tick(250);
  }
  const shown = app.screen('/');
  assert.ok(shown, 'the offline screen is up');
  assert.ok(shown.saved, 'and it draws the saved plan');
  assert.equal(app.onPhone.size, 2, 'nothing is thrown away while the server is unreached');
});

for (const server of ['rate limited', 'hotel wifi', 'proxy error']) {
  test(`${server} on a refresh is not a "no": she stays signed in and loses nothing`, async (t) => {
    const app = await start(t, { server });
    await app.until(() => app.context().offline, 'the offline screen');
    assert.equal(app.context().status, 'loading');
    assert.ok(app.kept.has(STORAGE_KEY), 'the sign-in is still on the device');
    assert.equal(app.onPhone.size, 2);
  });
}

test('the server refusing the sign-in removes the saved plan and drafts', async (t) => {
  const app = await start(t, { server: 'refused' });
  await app.until(() => app.context().status === 'signed_out', 'signed out');
  assert.equal(app.onPhone.size, 0);
});

test('signing out leaves no plan and no draft on the phone', async (t) => {
  const app = await start(t, { server: 'renewed' });
  await app.until(() => app.context().status === 'signed_in', 'signed in');
  assert.equal(app.onPhone.size, 2);
  app.context().signOut();
  await app.until(() => app.context().status === 'signed_out', 'signed out');
  assert.equal(app.onPhone.size, 0);
});

for (const server of ['no network', 'server down']) {
  test(`${server} on a refresh: the offline screen, not signed out, and the sign-in is kept`, async (t) => {
    const app = await start(t, { server });
    await app.until(() => app.context().offline, 'the offline screen');
    assert.equal(app.screen().title, "You're offline");
    assert.equal(app.screen().retry.label, 'Try again');
    assert.equal(app.context().status, 'loading', 'every guard waits: not signed_out, not signed_in');
    assert.ok(app.kept.has(STORAGE_KEY), 'the sign-in is still on the device');
  });
}

test('a truly expired sign-in: signed out, no offline screen, and the dead sign-in is removed', async (t) => {
  const app = await start(t, { server: 'refused' });
  await app.until(() => app.context().status !== 'loading', 'an answer');
  assert.equal(app.context().status, 'signed_out');
  assert.equal(app.context().offline, false);
  assert.equal(app.screen(), null);
  assert.equal(app.kept.has(STORAGE_KEY), false);
});

// The one way the library hands a refusal back to us (at start-up it swallows it and just drops the
// sign-in): the sign-in runs out between the client starting and the app asking for it.
test('the sign-in runs out just after start-up and the server refuses it: signed out, not offline', async (t) => {
  const app = await start(t, { server: 'refused', goodForFirstRead: true });
  await app.until(() => app.context().status !== 'loading' || app.context().offline, 'an answer');
  assert.equal(app.context().offline, false);
  assert.equal(app.context().status, 'signed_out');
  assert.equal(app.screen(), null);
  assert.equal(app.kept.has(STORAGE_KEY), false);
});

test('nobody signed in on the device, no network: signed out as before, no offline screen', async (t) => {
  const app = await start(t, { stored: false });
  await app.until(() => app.context().status !== 'loading', 'an answer');
  assert.equal(app.context().status, 'signed_out');
  assert.equal(app.screen(), null);
});

test('Try again at once, with the network back, asks the server again and signs her in', async (t) => {
  const app = await start(t);
  await app.until(() => app.context().offline, 'the offline screen');
  const before = tokenCalls(app.net);
  app.net.server = 'renewed';
  const first = app.client();
  let disposed = 0;
  const dispose = first.auth.dispose.bind(first.auth);
  first.auth.dispose = async () => { disposed += 1; await dispose(); };
  let pressed = false;
  void app.screen().retry.onPress().then(() => { pressed = true; });
  await app.until(() => app.context().status === 'signed_in', 'signed in', 5);
  assert.ok(tokenCalls(app.net) > before, 'the server was asked again');
  assert.equal(app.screen(), null);
  await app.until(() => pressed, 'the button finishes', 5);
  assert.equal(disposed, 1, 'the old client stops its own timers, so two never refresh the same sign-in');
});

test('Try again while still offline: stays on the offline screen, sign-in kept', async (t) => {
  const app = await start(t);
  await app.until(() => app.context().offline, 'the offline screen');
  const before = tokenCalls(app.net);
  let pressed = false;
  void app.screen().retry.onPress().then(() => { pressed = true; });
  await app.until(() => pressed, 'the button finishes');
  assert.ok(tokenCalls(app.net) > before, 'the server was asked again');
  assert.equal(app.context().offline, true);
  assert.equal(app.context().status, 'loading');
  assert.ok(app.kept.has(STORAGE_KEY));
});

test('Try again when the server now refuses the sign-in: signed out', async (t) => {
  const app = await start(t);
  await app.until(() => app.context().offline, 'the offline screen');
  app.net.server = 'refused';
  void app.screen().retry.onPress();
  await app.until(() => app.context().status === 'signed_out', 'signed out');
  assert.equal(app.screen(), null);
});

test('left alone, the offline screen goes away by itself once the network is back', async (t) => {
  const app = await start(t);
  await app.until(() => app.context().offline, 'the offline screen');
  app.net.server = 'renewed';
  await app.until(() => app.context().status === 'signed_in', 'the library renews on its own', 180);
  assert.equal(app.screen(), null);
});

const STILL = 'Still trying to connect';
const signups = (net) => net.calls.filter((url) => url.includes('/auth/v1/signup')).length;

test('no connection: she is told within 5 seconds, then "You\'re offline"; nothing is decided', async (t) => {
  const app = await start(t);
  const began = Date.now();
  await app.until(() => app.screen(), 'a screen about the connection', 5);
  assert.ok(Date.now() - began <= 5000);
  assert.equal(app.screen().title, STILL);
  assert.equal(app.screen().retry.label, 'Try again');
  assert.equal(app.context().status, 'loading');
  await app.until(() => app.context().offline, 'the library gives up');
  assert.equal(app.screen().title, "You're offline");
  assert.ok(app.kept.has(STORAGE_KEY));
});

test('a slow connection that works: she is told, then signed in by itself, nobody signed out or sent elsewhere', async (t) => {
  const app = await start(t, { server: 'slow' });
  const seen = new Set();
  await app.until(() => { seen.add(app.context().status); return app.screen(); }, 'a screen about the connection', 5);
  assert.equal(app.screen().title, STILL);
  await app.until(() => { seen.add(app.context().status); return app.context().status === 'signed_in'; }, 'the late answer', 12);
  assert.equal(app.screen(), null, 'the screen underneath is the one she was on');
  assert.deepEqual([...seen], ['loading', 'signed_in'], 'never signed_out on the way');
  assert.equal(tokenCalls(app.net), 1, 'the one check was left to finish');
  assert.match(app.kept.get(STORAGE_KEY), /new-refresh/);
});

test('Try again while still trying: the check is not cut off, so a renewed sign-in cannot be lost', async (t) => {
  const app = await start(t, { server: 'slow' });
  await app.until(() => app.screen(), 'a screen about the connection', 5);
  const first = app.client();
  let disposed = 0;
  const dispose = first.auth.dispose.bind(first.auth);
  first.auth.dispose = async () => { disposed += 1; await dispose(); };
  let pressed = false;
  void app.screen().retry.onPress().then(() => { pressed = true; });
  await app.until(() => pressed, 'the button finishes', 12);
  assert.equal(app.context().status, 'signed_in');
  assert.equal(disposed, 0);
  assert.equal(tokenCalls(app.net), 1);
});

test('Try again while still trying, no connection: waits for that answer, then asks again', async (t) => {
  const app = await start(t);
  await app.until(() => app.screen(), 'a screen about the connection', 5);
  const first = app.client();
  let disposed = 0;
  const dispose = first.auth.dispose.bind(first.auth);
  first.auth.dispose = async () => { disposed += 1; await dispose(); };
  let pressed = false;
  void app.screen().retry.onPress().then(() => { pressed = true; });
  await app.until(() => pressed, 'the button finishes');
  assert.equal(disposed, 1);
  assert.equal(app.screen().title, "You're offline");
  assert.equal(app.context().status, 'loading');
});

test('screens that only show words stay readable; screens that need the account wait', async (t) => {
  const app = await start(t);
  const check = (title) => {
    for (const [path, params] of [['/welcome'], ['/settings/privacy'], ['/settings/privacy/how-ai-works'], ['/join', { plan: 'autopilot' }], ['/join', { plan: 'nonsense' }]]) {
      assert.equal(app.screen(path, params), null, `${path} is readable`);
    }
    for (const [path, params] of [['/'], ['/today'], ['/join'], ['/account'], ['/age'], ['/intake'], ['/settings'], ['/settings/privacy/data'], ['/settings/privacy/health-data']]) {
      assert.equal(app.screen(path, params)?.title, title, `${path} waits`);
    }
  };
  await app.until(() => app.screen(), 'a screen about the connection', 5);
  check(STILL);
  await app.until(() => app.context().offline, 'the offline screen');
  check("You're offline");
});

test('"Start" on the welcome page while offline never replaces the kept sign-in with a new anonymous one', async (t) => {
  const app = await start(t);
  await app.until(() => app.context().offline, 'the offline screen');
  // The button she pressed was drawn while offline; the server is back by the time it runs.
  const press = app.context().startAnonymous;
  app.net.server = 'renewed';
  let answer;
  void press().then((value) => { answer = value; });
  await app.until(() => answer !== undefined, 'an answer', 5);
  assert.equal(signups(app.net), 0);
  assert.equal(answer, false, 'not checked yet: nothing is created');
  await app.until(() => app.context().status === 'signed_in', 'the library renews on its own', 180);
  answer = undefined;
  void press().then((value) => { answer = value; });
  await app.until(() => answer !== undefined, 'an answer', 5);
  assert.equal(signups(app.net), 0);
  assert.equal(answer, true, 'her own sign-in');
});

test('"Start" for someone with no sign-in on the device still makes the anonymous one', async (t) => {
  const app = await start(t, { server: 'renewed', stored: false });
  await app.until(() => app.context().status === 'signed_out', 'signed out');
  let answer;
  void app.context().startAnonymous().then((value) => { answer = value; });
  await app.until(() => answer !== undefined, 'an answer', 5);
  assert.equal(signups(app.net), 1);
  assert.equal(answer, true);
});

/** /join?plan=autopilot, run for real with stand-in router and UI. */
async function joinScreen(history, session = { status: 'signed_out' }) {
  globalThis.__world = { history, routes: [], params: { plan: 'autopilot' }, session };
  globalThis.__react = { state: (initial) => [initial, () => {}], effect: () => {}, slot: (make) => make() };
  const Join = (await import(pathToFileURL(joinFile).href)).default;
  return { world: globalThis.__world, tree: Join({}) };
}

for (const [history, went] of [[true, ['back']], [false, ['replace', '/']]]) {
  test(`/join plan link: a header with Back, ${history ? 'back a screen' : 'to the start when the link was opened directly'}`, async () => {
    const { world, tree } = await joinScreen(history);
    const screen = elements(tree).find((n) => n.type === 'Screen');
    assert.equal(screen.props.fullBleed, undefined, 'the normal screen, not the full-bleed one');
    const header = elements(tree).find((n) => n.type === 'StackScreen').props.options;
    assert.equal(header.headerShown, true);
    const corner = header.headerLeft();
    assert.equal(corner.type, 'HeaderSlot', 'Back sits in the header slot');
    const ui = await readFile(join(appDir, 'src/components/ui.tsx'), 'utf8');
    assert.match(ui, /headerSlot: \{ paddingHorizontal: spacing\.md \}/, 'the slot holds Back off the screen edge');
    assert.match(ui, /function HeaderSlot[^\n]*<View style=\{uiStyles\.headerSlot\}>\{children\}<\/View>/);
    const back = corner.props.children;
    assert.equal(back.props.label, 'Back');
    back.props.onPress();
    assert.deepEqual(world.routes, [went]);
  });
}

test('the plan page shows its words while the sign-in cannot be checked, and waits while it is being checked', async () => {
  const shows = async (session) => elements((await joinScreen(false, session)).tree).some((n) => n.type === 'LoadingState');
  assert.equal(await shows({ status: 'loading' }), true, 'still the first seconds of the check');
  assert.equal(await shows({ status: 'loading', stillTrying: true }), false);
  assert.equal(await shows({ status: 'loading', offline: true }), false);
});

test('the offline screen is mounted at the root of the app, over every screen', async () => {
  globalThis.__react = { state: (initial) => [initial, () => {}], effect: () => {}, slot: (make) => make() };
  const RootLayout = (await import(pathToFileURL(layoutFile).href)).default;
  const drawn = elements(RootLayout()).map((n) => (typeof n.type === 'function' ? n.type.name : n.type));
  assert.equal(drawn.filter((type) => type === 'OfflineGate').length, 1);
  assert.ok(drawn.indexOf('OfflineGate') > drawn.indexOf('ThemedStack'), 'after the navigator, account menu and consent screens, so it is drawn on top');
});

test('a screen that throws shows an error with Try again, and Try again retries it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  globalThis.__react = { state: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}], effect: () => {}, slot: (make) => make() };
  const settle = () => new Promise((done) => setImmediate(done));
  const { ErrorBoundary } = await import(pathToFileURL(layoutFile).href);
  let retried = 0;
  const crash = () => elements(ErrorBoundary({ retry: async () => { retried += 1; } })).find((n) => n.type === 'ErrorState');
  const error = crash();
  assert.ok(error, 'the error state is drawn, never a blank page');
  assert.match(error.props.message, /Try again/);
  const button = error.props.action.props;
  assert.equal(button.retry.tried, false);
  button.retry.run(button.onPress);
  await settle();
  assert.equal(retried, 0, 'the button is seen working before the screen is redrawn');
  t.mock.timers.tick(400);
  await settle();
  assert.equal(retried, 1);
  assert.equal(crash().props.action.props.retry.tried, true, 'thrown again: the fresh screen says it tried');
});

test('a link straight to a tab while the sign-in is being read shows the loading screen, never a blank page', async () => {
  const TabsLayout = (await import(pathToFileURL(tabsFile).href)).default;
  globalThis.__world = { session: { status: 'loading' } };
  const drawn = elements(TabsLayout()).map((n) => n.type);
  assert.ok(drawn.includes('LoadingState'), 'something is on screen while she waits');
});
