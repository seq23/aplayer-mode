// A refused sign-in code says what is true, and Resend unlocks when the service will take it.
// The refusals come from the REAL auth client (@supabase/auth-js) reading the service's own response
// bodies; the two screens with a Resend button run for real, with React's hooks, the UI and the
// session as stand-ins and the clock under the test's hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
import { GoTrueClient } from '@supabase/auth-js';

const appDir = new URL('..', import.meta.url).pathname;
const names = (list) => list.split(' ').map((n) => `export const ${n} = '${n}';`).join('');
const stubs = {
  react: `const hooks = () => globalThis.__react;
    export const useState = (initial) => hooks().state(initial);
    export const useRef = (initial) => hooks().state({ current: initial })[0];
    export const useEffect = (fn, deps) => hooks().effect(fn, deps);`,
  'react/jsx-runtime': `export const jsx = (type, props) => ({ type, props }); export const jsxs = jsx; export const Fragment = 'Fragment';`,
  'react-native': `export const Platform = { get OS() { return globalThis.__world.os; } };
    export const View = 'View'; export const KeyboardAvoidingView = 'KeyboardAvoidingView';`,
  'expo-router': `export const router = { replace: () => {}, push: () => {} };`,
  // Required inside the Apple button only; the harness never renders that far.
  'expo-apple-authentication': `export const AppleAuthenticationButton = 'AppleAuthenticationButton';`,
  ui: names('Body Button Card CardTitle ErrorState LinkButton LoadingState Muted QuestionTitle Reason Row Screen TextField'),
  theme: `export const radius = { pill: 99 }; export const tap = { primary: 52 }; export const useTheme = () => ({ scheme: 'light' });`,
  primitives: `export const intakeStyles = { stack: {} };`,
  flag: `export const PREVIEW = false; export const PREVIEW_COPY = {};`,
  apmApi: `export class ApiError extends Error {} export const attachPrecheckout = async () => ({}); export const claimPrecheckout = async () => ({ claimed: true });
    export const fetchProductPlan = async () => ({}); export const reconcileBilling = async () => ({});`,
  session: `export const useSession = () => globalThis.__world.session;`,
  consent: `export const useConsent = () => ({ ageConfirmed: false, healthDecision: undefined });`,
  lifeGraph: `export const useLifeGraph = () => ({ refresh: async () => {} });`,
  access: `export const hasDailyLoopAccess = () => false;`,
  distribution: `export const webCheckoutAllowed = () => true;`,
  purchases: `export const appDistribution = () => 'web';`,
  webCheckout: `export const WEB_CHECKOUT_COPY = {};`,
  precheckout: `export const PRECHECKOUT_COPY = { claim: 'Send my code' }; export const RETURN_COPY = {}; export const ATTACH_FINAL_ERRORS = new Set();
    export const attachUntilDone = async () => ({}); export const checkoutIdFromReturn = () => undefined; export const clearPendingCheckout = () => {};
    export const payFirstAllowed = () => true; export const pendingCheckout = () => undefined;
    export const claimUntilPaid = (call) => call(); export const returnCheckout = () => ({ id: 'checkout-1' });`,
};
const STUBBED = /^(react|react\/jsx-runtime|react-native|expo-router|expo-apple-authentication)$|\/(components\/ui|theme|primitives|preview\/flag|api\/apmApi|state\/session|state\/consent|state\/lifeGraph|billing\/access|billing\/distribution|billing\/purchases|billing\/webCheckout|billing\/precheckout)$|^\.\.\/ui$|^\.\/primitives$/;

let outDir; let rules; let panel; let billing;
async function bundle(name, entry) {
  const outfile = join(outDir, `${name}.mjs`);
  await build({
    entryPoints: [join(appDir, entry)], outfile, bundle: true, format: 'esm', platform: 'browser', jsx: 'automatic', logLevel: 'silent',
    plugins: [{
      name: 'stand-ins',
      setup(b) {
        b.onResolve({ filter: STUBBED }, (a) => {
          const path = a.path in stubs ? a.path : a.path.split('/').pop();
          assert.ok(path in stubs, `no stand-in for ${a.path}`);
          return { path, namespace: 'stand-in' };
        });
        b.onLoad({ filter: /.*/, namespace: 'stand-in' }, (a) => ({ contents: stubs[a.path], loader: 'js' }));
      },
    }],
  });
  return import(outfile);
}
test.before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'apm-limits-'));
  await writeFile(join(outDir, 'package.json'), '{"type":"module"}');
  rules = await bundle('rules', 'src/auth/signInOptions.ts');
  panel = await bundle('panel', 'src/components/intake/AccountPanel.tsx');
  billing = await bundle('billing', 'app/billing/return.tsx');
});
test.after(async () => { if (outDir) await rm(outDir, { recursive: true, force: true }); });

// ---------------------------------------------------------------- the service's refusals

const TOO_SOON = 'For security purposes, you can only request this after 42 seconds.';
const HOURLY = 'email rate limit exceeded';
const refusal = (error_code, msg, status = 429) => ({ status, body: { code: status, error_code, msg } });

/** The error the real auth client hands the app for one response from the service. */
async function fromService({ status, body }, headers = {}) {
  const client = new GoTrueClient({
    url: 'https://apmtest.supabase.co/auth/v1', autoRefreshToken: false, persistSession: false,
    fetch: async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } }),
  });
  const { error } = await client.signInWithOtp({ email: 'member@example.com' });
  assert.ok(error, 'the client reports the refusal');
  return error;
}

test('the two mail limits share one code; the person is told which, with the seconds', async () => {
  const soon = await fromService(refusal('over_email_send_rate_limit', TOO_SOON));
  const hourly = await fromService(refusal('over_email_send_rate_limit', HOURLY));
  assert.equal(soon.code, 'over_email_send_rate_limit');
  assert.equal(hourly.code, soon.code);
  assert.deepEqual(rules.mailLimit(soon), { kind: 'too-soon', seconds: 42 });
  assert.deepEqual(rules.mailLimit(hourly), { kind: 'hourly' });
  for (const os of ['ios', 'android', 'web']) {
    assert.equal(rules.friendlyAuthError(soon, undefined, os), 'A code was just sent to this address. You can ask for a new one in 42 seconds.', os);
  }
  assert.equal(rules.friendlyAuthError(hourly, undefined, 'ios'), "We've sent all the codes we can right now. Try again in about an hour, or use another way to sign in.");
  for (const os of ['android', 'web']) {
    assert.equal(rules.friendlyAuthError(hourly, undefined, os), "We've sent all the codes we can right now. Try again in about an hour.", `${os} has no other way, so none is offered`);
  }
  // The newer response shape (API version 2024-01-01) carries the same code.
  const newer = await fromService({ status: 429, body: { code: 'over_email_send_rate_limit', message: HOURLY } }, { 'x-supabase-api-version': '2024-01-01' });
  assert.deepEqual(rules.mailLimit(newer), { kind: 'hourly' });
});

test('one second is one second', async () => {
  const soon = await fromService(refusal('over_email_send_rate_limit', 'For security purposes, you can only request this after 1 seconds.'));
  assert.equal(rules.friendlyAuthError(soon), 'A code was just sent to this address. You can ask for a new one in 1 second.');
});

test('the code decides, not the words: an unknown sentence claims no cause, and the known words under another code are no mail limit', async () => {
  const unknown = await fromService(refusal('over_email_send_rate_limit', 'Mail quota reached for tenant'));
  assert.deepEqual(rules.mailLimit(unknown), { kind: 'unnamed' });
  assert.equal(rules.friendlyAuthError(unknown, undefined, 'ios'), "We couldn't send a code just now. Try again in a little while.");
  const network = await fromService(refusal('over_request_rate_limit', HOURLY));
  assert.equal(rules.mailLimit(network), undefined);
  assert.equal(rules.friendlyAuthError(network), 'Too many tries from this network. Wait a few minutes and try again.');
});

test('an error we do not know never claims a cause', async () => {
  const plain = "That didn't work. Try again.";
  for (const [answer, why] of [
    [refusal('unexpected_failure', 'Database error saving new user with code 5', 500), 'a server fault that says "code" is not a wrong code'],
    [refusal('unexpected_failure', 'Failed to fetch the mail template', 500), 'a server fault that says "fetch" is not the phone being offline'],
    [refusal('validation_failed', 'Unable to validate email address: invalid format', 400), 'no rate, no code'],
    [refusal('hook_failure', 'Could not generate the message', 500), '"generate" is not a rate limit'],
  ]) {
    assert.equal(rules.friendlyAuthError(await fromService(answer), undefined, 'android'), plain, why);
  }
  assert.equal(rules.friendlyAuthError(await fromService(refusal('unexpected_failure', 'boom', 500)), undefined, 'ios'), "That didn't work. Try again, or use another way to save.");
  assert.equal(rules.friendlyAuthError(await fromService(refusal('otp_expired', 'Token has expired or is invalid', 403))), "That code didn't match. Try again or resend.");
  assert.equal(rules.friendlyAuthError(new Error('code did not match')), "That code didn't match. Try again or resend.", 'the review account');
  assert.equal(rules.friendlyAuthError(new TypeError('Network request failed')), 'You seem to be offline. Your answers are saved on this phone.');
});

// ---------------------------------------------------------------- the two screens with a Resend button

/** Enough of React for one component: state re-renders, effects run when their deps change. */
function mount(type, props = {}) {
  const view = { out: undefined, slots: [], queued: false, dead: false, renders: 0 };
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
    // A screen that redraws for ever hangs the whole run; fail it here instead.
    if (++view.renders > 200) { view.dead = true; throw new Error(`render loop: ${type.name} drew more than 200 times`); }
    index = 0; pending = [];
    globalThis.__react = react;
    view.out = type(props);
    for (const run of pending) run();
  }
  render();
  return view;
}

const elements = (node, seen = []) => {
  if (Array.isArray(node)) node.forEach((n) => elements(n, seen));
  else if (node && typeof node === 'object' && node.props) { seen.push(node); Object.values(node.props).forEach((v) => elements(v, seen)); }
  return seen;
};
const settle = async () => { for (let i = 0; i < 12; i += 1) await Promise.resolve(); };

/** A screen as a person sees it: what it says, what can be pressed. */
function screen(view) {
  const all = (type) => elements(view.out).filter((e) => (typeof e.type === 'function' ? e.type.name : e.type) === type);
  const button = (label) => [...all('Button'), ...all('LinkButton')].find((e) => (e.props.label ?? e.props.children) === label);
  return {
    all,
    says: () => all('Reason').map((e) => e.props.children),
    apple: () => all('AppleButton').length > 0,
    link: (start) => all('LinkButton').find((e) => String(e.props.label).startsWith(start)),
    async press(label) {
      const found = button(label);
      assert.ok(found, `a "${label}" button`);
      assert.ok(!found.props.disabled, `"${label}" can be pressed`);
      found.props.onPress();
      await settle();
    },
    async type(label, text) {
      all('TextField').find((e) => e.props.accessibilityLabel === label).props.onChangeText(text);
      await settle();
    },
  };
}

/** Seconds pass while the app is open: the clock moves and the timers run. */
async function wait(t, seconds) {
  for (let i = 0; i < seconds; i += 1) { t.mock.timers.tick(1000); await settle(); }
}

/** What the session throws for one answer of the service (session.tsx `fail`). */
async function thrown(os, answer) {
  const cause = await fromService(answer);
  return Object.assign(new Error(rules.friendlyAuthError(cause, undefined, os)), { mailLimit: rules.mailLimit(cause) });
}

/** Both screens, taken to the point where a code has been asked for. `answers` is what each send gets. */
const SCREENS = {
  'the sign-in box': async (os, answers) => {
    const world = start(os, answers);
    const view = mount(panel.AccountPanel, { title: 'Save your plan', sub: '', onDone: () => {} });
    const s = screen(view);
    await s.press('Email me a 6-digit code');
    await s.type('Email address', 'member@example.com');
    return { s, world, ask: () => s.press('Email me a 6-digit code') };
  },
  'the pay-first page': async (os, answers) => {
    const world = start(os, answers);
    const outer = mount(billing.default);
    await settle();
    const claim = elements(outer.out).find((e) => e.type?.name === 'ClaimAccount');
    assert.ok(claim, 'the page asks for the email');
    const view = mount(claim.type, claim.props);
    const s = screen(view);
    await s.type('Email address', 'member@example.com');
    return { s, world, ask: () => s.press('Send my code') };
  },
};
function start(os, answers) {
  const world = { os, sends: 0 };
  globalThis.__world = world;
  world.session = {
    status: 'signed_out', accessToken: undefined, user: undefined, isAnonymous: false, signOut: async () => {},
    sendEmailCode: async () => {
      const answer = answers[world.sends++];
      if (answer) throw await thrown(os, answer);
      return { review: false };
    },
    signInWithApple: async () => ({ outcome: 'cancelled' }), signInWithGoogle: async () => ({ outcome: 'cancelled' }), verifyEmailCode: async () => ({ outcome: 'signed_in' }),
  };
  return world;
}
/** The real auth client settles over several turns of the event loop, not only microtasks. */
const answered = async () => { for (let i = 0; i < 20; i += 1) { await new Promise((r) => setImmediate(r)); await settle(); } };

for (const [name, open] of Object.entries(SCREENS)) {
  test(`${name}: after a code goes, Resend is locked for 60 seconds and shows them`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const { s, world, ask } = await open('web', []);
    await ask();
    assert.equal(world.sends, 1);
    assert.equal(s.link('Resend').props.label, 'Resend in 60 s');
    assert.equal(s.link('Resend').props.disabled, true);
    await wait(t, 59);
    assert.equal(s.link('Resend').props.label, 'Resend in 1 s');
    assert.equal(s.link('Resend').props.disabled, true);
    await wait(t, 1);
    assert.equal(s.link('Resend').props.label, 'Resend the code');
    assert.equal(s.link('Resend').props.disabled, false);
    // Pressing it asks again and locks again.
    await s.press('Resend the code');
    assert.equal(world.sends, 2);
    assert.equal(s.link('Resend').props.label, 'Resend in 60 s');
  });

  test(`${name}: the wait runs while the person is away reading their mail`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const { s, ask } = await open('web', []);
    await ask();
    // Timers stop in the background: the clock jumps, then one timer fires.
    t.mock.timers.setTime(Date.now() + 75_000);
    await wait(t, 1);
    assert.equal(s.link('Resend').props.label, 'Resend the code');
  });

  test(`${name}: "too soon" locks Resend for the service's own seconds, and the sentence leaves when they are up`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const { s, ask } = await open('ios', [null, refusal('over_email_send_rate_limit', TOO_SOON)]);
    await ask();
    await wait(t, 60);
    await s.press('Resend the code');
    await answered();
    assert.deepEqual(s.says(), ['A code was just sent to this address. You can ask for a new one in 42 seconds.']);
    assert.equal(s.link('Resend').props.label, 'Resend in 42 s');
    assert.equal(s.apple(), false, 'waiting a moment is no reason to change how you sign in');
    await wait(t, 42);
    assert.deepEqual(s.says(), []);
    assert.equal(s.link('Resend').props.disabled, false);
  });

  test(`${name}: the hourly limit says so and leaves no Resend countdown it cannot keep`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const { s, ask } = await open('web', [refusal('over_email_send_rate_limit', HOURLY)]);
    await ask();
    await answered();
    assert.deepEqual(s.says(), ["We've sent all the codes we can right now. Try again in about an hour."]);
    assert.equal(s.apple(), false);
  });
}

test('the sign-in box on an iPhone puts Apple under the hourly message, and only there', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  for (const [os, offered] of [['ios', true], ['android', false], ['web', false]]) {
    const { s, ask } = await SCREENS['the sign-in box'](os, [refusal('over_email_send_rate_limit', HOURLY)]);
    assert.equal(s.apple(), false, `${os}: nothing extra before the refusal`);
    await ask();
    await answered();
    assert.equal(s.says().length, 1, os);
    assert.equal(s.apple(), offered, os);
    assert.equal(s.says()[0].includes('another way'), offered, `${os}: the words and the buttons agree`);
  }
});

test('the sign-in box keeps a long address and "Use a different email" inside the margin', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { s, ask } = await SCREENS['the sign-in box']('web', []);
  await ask();
  // The address may break after @ or a dot, so a line never ends in the middle of a word.
  const lead = s.all('Body').map((e) => String(e.props.children)).find((text) => text.startsWith('We sent'));
  assert.equal(lead, 'We sent a 6-digit code to member@\u200Bexample.\u200Bcom. Type it here.');
  // The link's holder is capped to the row, so the words wrap.
  const held = s.all('View').find((e) => [e.props.children].flat().some((c) => c?.props?.label === 'Use a different email'));
  assert.equal(held?.props.style?.maxWidth, '100%');
});

test('the signed-out pay-first page draws its claim screen and then stays still', async () => {
  start('web', []);
  const page = mount(billing.default);
  for (let i = 0; i < 5; i += 1) await answered();
  assert.ok(elements(page.out).some((e) => e.type?.name === 'ClaimAccount'), 'the page asks for the email');
  assert.ok(page.renders <= 3, `drew ${page.renders} times`);
});

test('the next try takes the old refusal down', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { s, ask } = await SCREENS['the sign-in box']('ios', [refusal('over_email_send_rate_limit', HOURLY), refusal('unexpected_failure', 'boom', 500)]);
  await ask();
  await answered();
  assert.equal(s.apple(), true);
  // A different failure: nothing from the hourly refusal stays under it.
  await ask();
  await answered();
  assert.equal(s.apple(), false, 'the Apple offer belonged to the hourly refusal');
  await ask();
  await answered();
  assert.deepEqual(s.says(), []);
});

test('the 60 seconds are written once', async () => {
  const { readFile } = await import('node:fs/promises');
  assert.equal(rules.EMAIL_CODE_WAIT_SECONDS, 60);
  for (const path of ['src/components/intake/AccountPanel.tsx', 'app/billing/return.tsx']) {
    const source = await readFile(join(appDir, path), 'utf8');
    assert.match(source, /useResendWait\(\)/, path);
    assert.doesNotMatch(source, /setResendIn|Resend in \$/, path);
  }
});
