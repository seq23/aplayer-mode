// The store build gate (scripts/store-build-gate.mjs, the eas-build-pre-install hook): a production
// Android build refuses a missing or non-Google RevenueCat key, a production iOS build a non-Apple
// one, and EAS really runs the gate (package.json hook), as a process whose exit code stops the build.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { REVIEW_SIGNIN, reviewSignInGate, storeBuildGate } from '../scripts/store-build-gate.mjs';

const run = promisify(execFile);
const appDir = fileURLToPath(new URL('../', import.meta.url));
const GOOG = 'goog_AbCdEfGhIjKlMnOpQrStUvWxYz1';
const APPL = 'appl_AbCdEfGhIjKlMnOpQrStUvWxYz1';
const android = (key) => ({ EAS_BUILD_PROFILE: 'production', EAS_BUILD_PLATFORM: 'android', ...(key === undefined ? {} : { EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY: key }) });

test('android production: refuses no key, an empty key, an Apple key and a stub; passes a Google key', () => {
  assert.match(storeBuildGate(android()).line, /REVENUECAT_KEY_MISSING/);
  assert.equal(storeBuildGate(android('  ')).ok, false);
  assert.match(storeBuildGate(android(APPL)).line, /REVENUECAT_KEY_WRONG/);
  assert.equal(storeBuildGate(android('goog_')).ok, false);
  const pass = storeBuildGate(android(GOOG));
  assert.equal(pass.ok, true);
  assert.ok(!pass.line.includes(GOOG), 'the key value is never printed');
});

test('ios production: needs an Apple key; the Android key does not count', () => {
  const ios = { EAS_BUILD_PROFILE: 'production', EAS_BUILD_PLATFORM: 'ios', EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY: GOOG };
  assert.equal(storeBuildGate(ios).ok, false);
  assert.equal(storeBuildGate({ ...ios, EXPO_PUBLIC_REVENUECAT_IOS_API_KEY: APPL }).ok, true);
});

test('a production build with no platform never passes; preview and development are not gated', () => {
  assert.match(storeBuildGate({ EAS_BUILD_PROFILE: 'production' }).line, /STORE_BUILD_PLATFORM_UNKNOWN/);
  assert.equal(storeBuildGate({ EAS_BUILD_PROFILE: 'preview', EAS_BUILD_PLATFORM: 'android' }).ok, true);
  assert.equal(storeBuildGate({ EAS_BUILD_PROFILE: 'development', EAS_BUILD_PLATFORM: 'ios' }).ok, true);
});

// The network is stubbed inside the child process, so the real script runs and nothing leaves the machine.
const answering = (status, body) => ['--import', `data:text/javascript,globalThis.fetch = async () => new Response(${encodeURIComponent(JSON.stringify(JSON.stringify(body)))}, { status: ${status} });`];
const UP = answering(200, { review: true });
const DOWN = answering(404, { error: 'not_found' });

test('EAS runs the gate before install, and its exit code stops the build', async () => {
  const pkg = JSON.parse(await readFile(join(appDir, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts['eas-build-pre-install'], 'node scripts/store-build-gate.mjs');
  const script = join(appDir, 'scripts/store-build-gate.mjs');
  const base = { PATH: process.env.PATH, EAS_BUILD_PROFILE: 'production', EAS_BUILD_PLATFORM: 'android' };
  const keyed = { ...base, EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY: GOOG };
  await assert.rejects(run(process.execPath, [...UP, script], { env: base }), (err) => err.code === 1 && /REVENUECAT_KEY_MISSING/.test(err.stderr));
  const { stdout } = await run(process.execPath, [...UP, script], { env: keyed });
  assert.match(stdout, /^OUTPUT store-build-gate: android production build/);
  assert.match(stdout, /reviewer sign-in answers 200/);
  await assert.rejects(run(process.execPath, [...DOWN, script], { env: keyed }), (err) => err.code === 1 && /NAMED STOP \[REVIEW_SIGNIN_OFF\]/.test(err.stderr));
  // The check alone, as run before pressing Submit for review; a preview build never asks.
  assert.equal(pkg.scripts['store:review-signin'], 'node scripts/store-build-gate.mjs --review-signin');
  await assert.rejects(run(process.execPath, [...DOWN, script, '--review-signin'], { env: { PATH: process.env.PATH } }), (err) => err.code === 1 && /REVIEW_SIGNIN_OFF/.test(err.stderr));
  const preview = await run(process.execPath, [...DOWN, script], { env: { ...base, EAS_BUILD_PROFILE: 'preview' } });
  assert.match(preview.stdout, /not a store build/);
});

test('reviewer sign-in: asks with the address alone, and refuses anything but a plain yes', async () => {
  const sent = [];
  const answer = (status, body) => async (url, init) => { sent.push({ url, init }); return new Response(body, { status }); };
  assert.equal((await reviewSignInGate(answer(200, '{"review":true}'))).ok, true);
  assert.equal(sent[0].url, REVIEW_SIGNIN.url);
  assert.equal(sent[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(sent[0].init.body), { email: REVIEW_SIGNIN.email }, 'no code is ever sent: no sign-in, no try taken');
  for (const status of [201, 204, 401, 404, 429, 500, 503]) {
    const result = await reviewSignInGate(answer(status, status === 204 ? null : '{"review":true}'));
    assert.equal(result.ok, false, String(status));
    assert.match(result.line, /REVIEW_SIGNIN_OFF/);
  }
  for (const body of ['', '<html>ok</html>', '{}', '{"review":"true"}', 'null']) {
    const result = await reviewSignInGate(answer(200, body));
    assert.equal(result.ok, false, body);
    assert.match(result.line, /REVIEW_SIGNIN_UNREADABLE/);
  }
  const offline = await reviewSignInGate(async () => { throw new TypeError('fetch failed'); });
  assert.equal(offline.ok, false);
  assert.match(offline.line, /REVIEW_SIGNIN_UNREADABLE/);
  // A real request holds the process open while it waits; this stand-in needs its own timer for that
  // (AbortSignal.timeout's does not, and Node 22 then ends the test before the limit is reached).
  // With no time limit on the request at all it answers yes, so dropping the limit fails here.
  const silent = (url, init) => new Promise((resolve, reject) => {
    if (!init.signal) return resolve(new Response('{"review":true}'));
    const open = setInterval(() => {}, 1000);
    init.signal.addEventListener('abort', () => { clearInterval(open); reject(init.signal.reason); });
  });
  const hung = await reviewSignInGate(silent, 20);
  assert.match(hung.line, /REVIEW_SIGNIN_UNREADABLE/);
});

test('the reviewer sign-in check asks the address and API the store app and the Worker use', async () => {
  const wrangler = await readFile(join(appDir, '../../services/api/wrangler.jsonc'), 'utf8');
  assert.equal(REVIEW_SIGNIN.email, wrangler.match(/"APP_REVIEW_EMAIL": "([^"]+)"/)[1]);
  const eas = JSON.parse(await readFile(join(appDir, 'eas.json'), 'utf8'));
  assert.equal(REVIEW_SIGNIN.url, `${eas.build.production.env.EXPO_PUBLIC_APM_API_URL}/v1/auth/review-login`);
});
