// Plan links into /join (the higher cards on aplayermode.com/#plans). The REAL join and age
// screens run here: React's two hooks, the router, the UI and the network are stand-ins; the
// precheckout, checkout-link and price code are the real ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const appDir = fileURLToPath(new URL('../', import.meta.url));
const FOUNDING_LINK = 'https://pay.rev.cat/lyamzdqnlkwrwwxt/';
const DEFAULT_LINK = 'https://pay.rev.cat/hbcpxjpbgwbzhdgo/';
let outDir; let Join; let Age; let links;

const stubs = {
  react: `const h = () => globalThis.__screen;
    export const useState = (initial) => h().state(initial);
    export const useEffect = (effect, deps) => h().effect(effect, deps);`,
  'react/jsx-runtime': `export const jsx = (type, props) => ({ type, props }); export const jsxs = jsx; export const Fragment = 'Fragment';`,
  'expo-router': `export const router = { replace: (to) => globalThis.__world.routes.push(['replace', to]), push: (to) => globalThis.__world.routes.push(['push', to]) };
    export const Stack = { Screen: 'StackScreen' };
    export const useLocalSearchParams = () => globalThis.__world.params;`,
  ui: `export const Body = 'Body', Button = 'Button', Card = 'Card', HeaderSlot = 'HeaderSlot', LinkButton = 'LinkButton', LoadingState = 'LoadingState', Screen = 'Screen';`,
  apmApi: `const call = (name) => (...args) => { const w = globalThis.__world; w.calls.push(name); return w.api[name](...args); };
    export const fetchBillingOffering = call('offering'); export const fetchFoundingPlaces = call('places'); export const fetchProductPlan = call('plan');`,
  session: `export const useSession = () => globalThis.__world.session;`,
  consent: `export const useConsent = () => globalThis.__world.consent;`,
  purchases: `export const appDistribution = () => globalThis.__world.distribution;`,
  ConsentViews: `export const AgeGateView = 'AgeGateView';`,
};

test.before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'apm-plan-links-'));
  await build({
    entryPoints: { join: join(appDir, 'app/join.tsx'), age: join(appDir, 'app/age.tsx'), links: join(appDir, 'src/billing/joinPlans.ts') },
    bundle: true, format: 'esm', platform: 'neutral', mainFields: ['module', 'main'], outdir: outDir, logLevel: 'silent', jsx: 'automatic',
    define: {
      'process.env.EXPO_PUBLIC_RC_WEB_PURCHASE_URL': JSON.stringify(DEFAULT_LINK),
      'process.env.EXPO_PUBLIC_RC_WEB_PURCHASE_URL_FOUNDING': JSON.stringify(FOUNDING_LINK),
      'process.env.EXPO_PUBLIC_RC_WEB_PURCHASE_URL_COACH': '""',
    },
    plugins: [{
      name: 'stand-ins',
      setup(b) {
        b.onResolve({ filter: /^(react|react\/jsx-runtime|expo-router)$|^\.\/ui$|\/(components\/ui|api\/apmApi|state\/session|state\/consent|billing\/purchases|consent\/ConsentViews)$/ }, (a) => ({
          path: a.path in stubs ? a.path : a.path.split('/').pop(), namespace: 'stand-in',
        }));
        b.onLoad({ filter: /.*/, namespace: 'stand-in' }, (a) => ({ contents: stubs[a.path], loader: 'js' }));
      },
    }],
  });
  await writeFile(join(outDir, 'package.json'), '{"type":"module"}');
  const load = (name) => import(pathToFileURL(join(outDir, `${name}.js`)).href);
  Join = (await load('join')).default;
  Age = (await load('age')).default;
  links = await load('links');
});
test.after(async () => { if (outDir) await rm(outDir, { recursive: true, force: true }); });

/** A browser and a server, as one buyer sees them. */
function world(over = {}) {
  const w = {
    params: {}, routes: [], calls: [], opened: [], saved: {},
    distribution: 'web',
    consent: { ageConfirmed: true },
    session: { status: 'ready', accessToken: undefined, user: undefined, isAnonymous: false },
    api: {
      places: async () => ({ total: 100, remaining: 40, open: true }),
      offering: async () => ({ offering: 'founding' }),
      plan: async () => ({ entitlement: { plan: 'beta', status: 'expired', hasPlan: false, displayName: 'No plan yet' } }),
    },
    ...over,
  };
  globalThis.__world = w;
  globalThis.window = { location: { assign: (url) => w.opened.push(url) } };
  globalThis.localStorage = { getItem: (k) => w.saved[k] ?? null, setItem: (k, v) => { w.saved[k] = v; }, removeItem: (k) => { delete w.saved[k]; } };
  return w;
}
const signedIn = { status: 'ready', accessToken: 'token', user: { id: '0f8fad5b-d9cb-469f-a165-70867728950e' }, isAnonymous: false };
const owns = (plan, displayName, status = 'active') => async () => ({ entitlement: { plan, status, hasPlan: true, displayName } });

/** Mounts a screen and runs its effects until it stops changing. */
async function mount(Component) {
  const cells = []; const effects = []; let s = 0; let e = 0; let pending = []; let dirty = false; let tree;
  const screen = {
    state(initial) { const i = s++; if (!(i in cells)) cells[i] = initial; return [cells[i], (next) => { const v = typeof next === 'function' ? next(cells[i]) : next; if (!Object.is(v, cells[i])) { cells[i] = v; dirty = true; } }]; },
    effect(effect, deps) { const i = e++; const last = effects[i]; if (!last || deps.some((d, j) => !Object.is(d, last.deps[j]))) pending.push([i, effect, deps]); },
  };
  const settle = async () => {
    for (let round = 0; round < 20; round += 1) {
      globalThis.__screen = screen; s = 0; e = 0; dirty = false;
      tree = Component({});
      const run = pending; pending = [];
      for (const [i, effect, deps] of run) { effects[i]?.cleanup?.(); effects[i] = { deps, cleanup: effect() }; }
      for (let tick = 0; tick < 5; tick += 1) await new Promise((r) => setImmediate(r));
      if (!dirty && !run.length) return;
    }
    throw new Error('the screen never settled');
  };
  await settle();
  const walk = (node, seen = []) => {
    if (Array.isArray(node)) node.forEach((n) => walk(n, seen));
    else if (node && typeof node === 'object') { seen.push(node); walk(node.type?.name === 'TryAgain' ? node.type(node.props) : node.props?.children, seen); }
    return seen;
  };
  const words = () => walk(tree).flatMap((n) => [n.props.eyebrow, n.props.title, n.props.label, typeof n.props.children === 'string' ? n.props.children : undefined]).filter(Boolean).join('\n');
  const button = (label) => walk(tree).find((n) => n.type === 'Button' && n.props.label === label);
  return { words, button, find: (type) => walk(tree).find((n) => n.type === type), press: async (label) => { button(label).props.onPress(); await settle(); } };
}

const noCheckout = (w) => {
  assert.deepEqual(w.opened, [], 'a checkout was opened');
  assert.deepEqual(w.saved, {}, 'a pending checkout was written');
};

test('only the two exact names are plan links; anything else is unrecognised, none is the normal path', () => {
  assert.equal(links.joinPlanLink(undefined), undefined);
  assert.equal(links.joinPlanLink('suite'), 'suite');
  assert.equal(links.joinPlanLink('autopilot'), 'autopilot');
  for (const made of ['', 'Suite', 'AUTOPILOT', 'life_os', 'household', 'constructor', '__proto__', 'suite ', ['suite'], ['suite', 'autopilot']]) {
    assert.equal(links.joinPlanLink(made), 'unrecognised', JSON.stringify(made));
  }
});

for (const [plan, name, price, promise] of [
  ['suite', 'Executive Suite', '$39.99 a month or $399.99 a year', /^APM keeps your whole life on one plan/m],
  ['autopilot', 'Autopilot', '$79.99 a month or $799.99 a year', /^APM moves and books calendar time on its own inside rules you set/m],
]) {
  test(`?plan=${plan}: says the plan, its price and where to get it, promises no drafting, and opens no checkout, signed in or not`, async () => {
    for (const session of [undefined, signedIn]) {
      const w = world({ params: { plan }, ...(session ? { session } : {}) });
      const screen = await mount(Join);
      const words = screen.words();
      assert.ok(words.includes(`${name}: ${price}.`), words);
      assert.match(words, new RegExp(`^Where to get ${name}$`, 'm'));
      assert.match(words, promise);
      assert.match(words, /Get it in the iPhone or Android app\. On the web, sign in, then open Settings, Your plan\./);
      assert.doesNotMatch(words, /draft|follow-up/i, 'drafting is off in production, so no page may promise it');
      assert.match(words, /nothing has been charged/);
      assert.doesNotMatch(words, /\$9\.99|\$24\.99/, 'another plan price on this page');
      assert.deepEqual(w.calls, []);
      noCheckout(w);
    }
  });

  test(`?plan=${plan}: a direct link meets the 18+ step first, and the plan survives it, a refresh and Back`, async () => {
    const w = world({ params: { plan }, consent: { ageConfirmed: false } });
    const before = await mount(Join);
    assert.doesNotMatch(before.words(), /\$\d/, 'the plan page showed before 18+');
    assert.deepEqual(w.routes, [['replace', { pathname: '/age', params: { next: 'join', plan } }]]);
    noCheckout(w);

    w.routes.length = 0; w.params = { next: 'join', plan };
    const age = await mount(Age);
    age.find('AgeGateView').props.onConfirmed();
    assert.deepEqual(w.routes, [['replace', { pathname: '/join', params: { plan } }]]);

    // Refresh and Back both load /join?plan=… again.
    for (let load = 0; load < 2; load += 1) {
      const again = world({ params: { plan } });
      assert.match((await mount(Join)).words(), new RegExp(`Where to get ${name}`));
      noCheckout(again);
    }
  });
}

test('a plan link can open Your plan, the screen that sells the plan on the web; a made-up link cannot', async () => {
  for (const plan of ['suite', 'autopilot']) {
    const w = world({ params: { plan } });
    await (await mount(Join)).press('Open Your plan');
    assert.deepEqual(w.routes, [['push', '/settings/plan']]);
    noCheckout(w);
  }
  world({ params: { plan: 'platinum' } });
  assert.equal((await mount(Join)).button('Open Your plan'), undefined);
});

test('the 18+ step without a plan link is unchanged', async () => {
  const w = world({ consent: { ageConfirmed: false } });
  await mount(Join);
  assert.deepEqual(w.routes, [['replace', { pathname: '/age', params: { next: 'join' } }]]);
  w.routes.length = 0; w.params = { next: 'join' };
  (await mount(Age)).find('AgeGateView').props.onConfirmed();
  assert.deepEqual(w.routes, [['replace', '/join']]);
});

test('a made-up plan name opens nothing and says so; only a tap goes on to Executive Roundtable', async () => {
  const w = world({ params: { plan: 'platinum' } });
  const screen = await mount(Join);
  assert.match(screen.words(), /We do not recognise that plan link/);
  assert.doesNotMatch(screen.words(), /platinum|\$\d/);
  assert.deepEqual(w.calls, []);
  noCheckout(w);
  await screen.press('Continue with Executive Roundtable');
  assert.deepEqual(w.routes, [['push', '/join']]);
});

test('an account that already has a paid plan is offered no second checkout', async () => {
  for (const [plan, name, status] of [['chief_of_staff', 'Executive Roundtable', 'active'], ['life_os', 'Executive Suite', 'trialing'], ['autopilot', 'Autopilot', 'past_due']]) {
    for (const offering of ['founding', 'standard']) {
      const w = world({ session: signedIn });
      w.api.plan = owns(plan, name, status);
      w.api.offering = async () => ({ offering });
      const screen = await mount(Join);
      assert.ok(screen.words().includes(`Your account is on ${name}.`), screen.words());
      assert.equal(screen.button('Continue to checkout — $9.99/month for 3 months'), undefined);
      noCheckout(w);
      await screen.press('Go to your plan');
      assert.deepEqual(w.routes, [['replace', '/settings/plan']]);
    }
  }
});

test('when the plan lookup fails nothing is sold, and Try again asks again', async () => {
  const w = world({ session: signedIn });
  w.api.plan = async () => { throw new Error('down'); };
  const screen = await mount(Join);
  assert.match(screen.words(), /could not check your account/);
  assert.doesNotMatch(screen.words(), /Opening/, 'a screen that opened nothing does not say it is opening');
  noCheckout(w);
  w.api.plan = owns('chief_of_staff', 'Executive Roundtable');
  await screen.press('Try again');
  assert.match(screen.words(), /You already have a plan/);
  noCheckout(w);
});

test('when the offer or the Founding count cannot be read, no checkout opens', async () => {
  for (const session of [undefined, signedIn]) {
    const w = world(session ? { session } : {});
    w.api.offering = async () => { throw new Error('down'); };
    w.api.places = async () => undefined;
    const screen = await mount(Join);
    assert.match(screen.words(), /we have not opened a checkout/);
    assert.ok(screen.button('Try again'));
    assert.deepEqual(w.opened, []);
  }
});

test('Founding 100 is as it was: places left goes straight to the founding checkout, full offers the standard one', async () => {
  const out = world();
  await mount(Join);
  assert.equal(out.opened.length, 1);
  assert.match(out.opened[0], new RegExp(`^${FOUNDING_LINK}[0-9a-f-]{36}\\?package_id=cos_monthly$`));

  const member = world({ session: signedIn });
  await mount(Join);
  assert.deepEqual(member.opened, [`${FOUNDING_LINK}${signedIn.user.id}?package_id=cos_monthly`]);

  const full = world();
  full.api.places = async () => ({ total: 100, remaining: 0, open: true });
  const screen = await mount(Join);
  assert.deepEqual(full.opened, []);
  await screen.press('Continue to checkout — $9.99/month for 3 months');
  assert.match(full.opened[0], new RegExp(`^${DEFAULT_LINK}[0-9a-f-]{36}\\?package_id=cos_monthly$`));
});

test('a build that is not the web app sells nothing from a plan link', async () => {
  const w = world({ params: { plan: 'suite' }, distribution: 'store' });
  const screen = await mount(Join);
  assert.doesNotMatch(screen.words(), /\$\d/);
  assert.deepEqual(w.routes, [['replace', '/']]);
});

