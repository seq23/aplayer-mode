// The plan screen has the tabs' signed-out guard, and the way back survives sign-in. The REAL
// plan, welcome and account screens run here: React's hooks, the router, the UI, the session and
// the network are stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const appDir = fileURLToPath(new URL('../', import.meta.url));
let outDir; let Plan; let Welcome; let Account; let Intake;

const names = (list) => list.split(' ').map((n) => `export const ${n} = '${n}';`).join('\n');
const stubs = {
  // useRef keeps its box from one render of the same screen to the next, as React does.
  react: `export const useState = (initial) => [typeof initial === 'function' ? initial() : initial, () => {}];
    export const useEffect = () => {}; export const useCallback = (fn) => fn; export const useMemo = (fn) => fn();
    export const useRef = (initial) => { const w = globalThis.__world; return (w.refs[w.hook++] ??= { current: initial }); };`,
  'react/jsx-runtime': `export const jsx = (type, props) => ({ type, props }); export const jsxs = jsx; export const Fragment = 'Fragment';`,
  'expo-router': `export const Redirect = 'Redirect';
    export const router = { replace: (to) => globalThis.__world.routes.push(['replace', to]), push: (to) => globalThis.__world.routes.push(['push', to]), back: () => {}, canGoBack: () => false };
    export const useLocalSearchParams = () => globalThis.__world.params;`,
  ui: names('Body Button Card CardTitle ChoiceRow Disclosure Eyebrow Fill Flow Heading Hero Icon KeyValue Label LinkButton ListItem Logo Muted Pill PlateLine ProgressBar QuestionTitle Reason Row Screen Stack Toast'),
  apmApi: `export const fetchWebBillingPortal = async () => ({}); export const fetchFoundingPlaces = async () => ({});`,
  session: `export const useSession = () => globalThis.__world.session;`,
  consent: `export const useConsent = () => ({ ageConfirmed: false, healthDecision: undefined });`,
  store: `export const useIntake = () => ({ track: () => {}, draft: globalThis.__world.draft, setCursor: () => {} });`,
  purchases: `export const appDistribution = () => 'web'; export const billingAvailability = () => ({ available: false }); export const managementUrl = async () => undefined;`,
  external: `export const openExternal = async () => true;`,
  PlanChoice: `export const PlanChoice = 'PlanChoice';`,
  CoachAvatar: `export const CoachFaceRow = 'CoachFaceRow';`,
  Testimonials: `export const Testimonials = 'Testimonials';`,
  AccountPanel: `export const AccountPanel = 'AccountPanel';`,
  'react-native': `export const Platform = { OS: 'web' }; export const View = 'View';
    export const AccessibilityInfo = {}; export const Alert = {}; export const BackHandler = {};`,
  CoachingInterview: `export const CoachingInterview = 'CoachingInterview'; export const InterviewDisclosure = 'InterviewDisclosure';`,
  QuestionView: `export const QuestionView = 'QuestionView';`,
  Interstitials: `export const Interstitial = 'Interstitial';`,
  Reveal: `export const BuildingScreen = 'BuildingScreen'; export const DetailScreen = 'DetailScreen'; export const SummaryScreen = 'SummaryScreen';`,
  primitives: `export const OptionButton = 'OptionButton'; export const intakeStyles = {};`,
  errors: `export const plainError = (error, fallback) => fallback; export const errorDiagnostic = () => ({});`,
  push: `export class PushBlockedError extends Error {} export const PUSH_BLOCKED_COPY = {};
    export const enableApmPush = async () => {}; export const openPhoneSettings = async () => {};`,
};

test.before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'apm-signed-out-'));
  await build({
    entryPoints: { intake: join(appDir, 'app/intake.tsx'), plan: join(appDir, 'app/settings/plan.tsx'), welcome: join(appDir, 'app/welcome.tsx'), account: join(appDir, 'app/account.tsx') },
    bundle: true, format: 'esm', platform: 'neutral', mainFields: ['module', 'main'], outdir: outDir, logLevel: 'silent', jsx: 'automatic',
    define: { 'process.env.EXPO_PUBLIC_RC_WEB_PURCHASE_URL': '""', 'process.env.EXPO_PUBLIC_RC_WEB_PURCHASE_URL_FOUNDING': '""', 'process.env.EXPO_PUBLIC_RC_WEB_PURCHASE_URL_COACH': '""' },
    plugins: [{
      name: 'stand-ins',
      setup(b) {
        b.onResolve({ filter: /^(react|react\/jsx-runtime|expo-router)$|^\.\/ui$|\/(components\/ui|api\/apmApi|state\/session|state\/consent|intake\/store|billing\/purchases|links\/external|billing\/PlanChoice|coach\/CoachAvatar|components\/Testimonials|intake\/(AccountPanel|CoachingInterview|QuestionView|Interstitials|Reveal|primitives)|api\/errors|integrations\/push)$|^react-native$/ }, (a) => ({
          path: a.path in stubs ? a.path : a.path.split('/').pop(), namespace: 'stand-in',
        }));
        b.onLoad({ filter: /.*/, namespace: 'stand-in' }, (a) => ({ contents: stubs[a.path], loader: 'js' }));
      },
    }],
  });
  await writeFile(join(outDir, 'package.json'), '{"type":"module"}');
  const load = (name) => import(pathToFileURL(join(outDir, `${name}.js`)).href);
  Plan = (await load('plan')).default;
  Welcome = (await load('welcome')).default;
  Account = (await load('account')).default;
  Intake = (await load('intake')).default;
});
test.after(async () => { if (outDir) await rm(outDir, { recursive: true, force: true }); });

const signedOut = { status: 'signed_out', accessToken: undefined, isAnonymous: false };
const world = ({ session = signedOut, params = {} } = {}) => {
  globalThis.__world = { session, params, routes: [], refs: [], hook: 0, draft: { answers: {}, cursor: '' } };
  return globalThis.__world;
};
/** Every element a screen returned, including the ones it passes as props (footers). */
const elements = (node, seen = []) => {
  if (Array.isArray(node)) node.forEach((n) => elements(n, seen));
  else if (node && typeof node === 'object') {
    if (node.props) { seen.push(node); Object.values(node.props).forEach((v) => elements(v, seen)); }
  }
  return seen;
};
const only = (tree, type) => elements(tree).find((n) => n.type === type);

test('signed out: the plan screen sends her to the welcome page, asking to come back, and shows no plan', () => {
  world();
  const tree = Plan({});
  assert.equal(tree.type, 'Redirect');
  assert.deepEqual(tree.props.href, { pathname: '/welcome', params: { next: 'plan' } });
  assert.equal(only(tree, 'PlanChoice'), undefined);
  assert.equal(only(tree, 'Screen'), undefined);
});

test('session still loading: nothing is drawn and nobody is sent away', () => {
  world({ session: { status: 'loading', accessToken: undefined } });
  assert.equal(Plan({}), null);
});

test('signed in, with an account or the anonymous Start session: the plan screen as before', () => {
  for (const isAnonymous of [false, true]) {
    world({ session: { status: 'signed_in', accessToken: 'token', isAnonymous } });
    const tree = Plan({});
    assert.equal(tree.type, 'Screen');
    assert.ok(only(tree, 'PlanChoice'), 'the plan choice is on the screen');
    assert.equal(only(tree, 'Redirect'), undefined);
  }
});

const haveAccount = (params) => {
  const w = world({ params });
  only(Welcome(), 'LinkButton').props.onPress();
  return w.routes;
};
const signedInFrom = (params) => {
  const w = world({ params });
  only(Account(), 'AccountPanel').props.onDone({ outcome: 'signed_in' });
  return w.routes;
};

test('plan screen → welcome → "I already have an account" → sign in → back on the plan screen', () => {
  world();
  const asked = Plan({}).props.href.params;
  const [[, account]] = haveAccount(asked);
  assert.deepEqual(account, { pathname: '/account', params: { next: 'plan' } });
  assert.deepEqual(signedInFrom(account.params), [['replace', '/settings/plan']]);
});

test('without the marker, welcome and account go where they always went', () => {
  assert.deepEqual(haveAccount({}), [['push', '/account']]);
  assert.deepEqual(signedInFrom({}), [['replace', '/']]);
});

test('a link cannot choose where sign-in lands: only the one word is honoured', () => {
  for (const next of ['', 'Plan', 'join', '/settings/plan', 'https://example.com', ['plan'], ['plan', 'join']]) {
    assert.deepEqual(haveAccount({ next }), [['push', '/account']], JSON.stringify(next));
    assert.deepEqual(signedInFrom({ next }), [['replace', '/']], JSON.stringify(next));
  }
});

// The intake's last step is the same plan cards, and ?q=plan opens it from a plain web link.
const intake = (w, session) => {
  if (session) w.session = session;
  w.hook = 0;
  const tree = Intake();
  return { cards: Boolean(only(tree, 'PlanChoice')), summary: Boolean(only(tree, 'SummaryScreen')), question: only(tree, 'QuestionView')?.props };
};
const signedIn = { status: 'signed_in', accessToken: 'token', isAnonymous: false, firstName: 'T' };

test('intake, signed out: ?q=plan shows no plan cards and starts where setup starts', () => {
  const seen = intake(world({ params: { q: 'plan' } }));
  assert.equal(seen.cards, false);
  const plain = intake(world());
  assert.ok(seen.question?.question.id, 'the first setup question is on screen');
  assert.equal(seen.question.question.id, plain.question?.question.id);
  assert.equal(seen.summary, false);
});

test('intake, signed out with setup already at the plan step: the summary, where it is saved to an account', () => {
  const w = world();
  w.draft = { answers: {}, cursor: 'plan', installedVersion: 1 };
  const seen = intake(w);
  assert.equal(seen.cards, false);
  assert.equal(seen.summary, true);
});

test('intake: a plan link refused signed out does not jump ahead once she signs in', () => {
  const w = world({ params: { q: 'plan' } });
  w.draft = { answers: {}, cursor: 'summary' };
  assert.equal(intake(w).summary, true);
  const after = intake(w, signedIn);
  assert.equal(after.cards, false, 'setup is not started yet: the summary and "Start my plan" come first');
  assert.equal(after.summary, true);
});

test('intake, signed in: ?q=plan and a saved plan step show the plan cards as before', () => {
  for (const isAnonymous of [false, true]) {
    const session = { ...signedIn, isAnonymous };
    assert.equal(intake(world({ session, params: { q: 'plan' } })).cards, true);
    const w = world({ session });
    w.draft = { answers: {}, cursor: 'plan', installedVersion: 1 };
    assert.equal(intake(w).cards, true);
  }
});
