import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const FLOORS = {
  'cross-spawn': ([a, b, c]) => a > 7 || (a === 7 && (b > 1 || (b === 1 && c >= 1))),
  minimatch: ([a, b, c]) => a > 11 || (a === 11 && (b > 0 || (b === 0 && c >= 8))),
  'node-forge': ([a, b, c]) => a > 1 || (a === 1 && (b > 4 || (b === 4 && c >= 4))),
  plist: ([a, b, c]) => a > 5 || (a === 5 && (b > 0 || (b === 0 && c >= 1))),
  terser: ([a, b, c]) => a > 5 || (a === 5 && (b > 51 || (b === 51 && c >= 3))),
};

function parseSemver(version) {
  const parts = String(version).split('-')[0].split('.').map(Number);
  assert.equal(parts.length, 3, `unexpected semver: ${version}`);
  assert.ok(parts.every(Number.isFinite), `non-numeric semver: ${version}`);
  return parts;
}

function checkLockfile(packages) {
  const entries = Object.entries(packages);
  assert.ok(entries.length > 0, 'Rule 0: lockfile must list installed packages');
  const violations = [];
  let examined = 0;
  for (const [key, pkg] of entries) {
    for (const [name, ok] of Object.entries(FLOORS)) {
      if (key === `node_modules/${name}` || key.endsWith(`/node_modules/${name}`)) {
        examined += 1;
        if (!pkg.version || !ok(parseSemver(pkg.version))) {
          violations.push(`${key}@${pkg.version ?? 'missing'}`);
        }
      }
    }
  }
  assert.ok(examined > 0, 'Rule 0: lockfile security check examined zero target packages');
  return violations;
}

// The real oauth.ts, bundled with only the native modules and the API client stood in.
const stubs = {
  'react-native': 'export const Platform = { get OS() { return globalThis.__oauthTest.platform; } };',
  'expo-web-browser': 'export const maybeCompleteAuthSession = () => {}; export const openAuthSessionAsync = async (url) => { globalThis.__oauthTest.sheets.push(url); return { type: "cancel" }; };',
  'api/apmApi': 'export const apiBaseUrl = () => "https://api.example.test"; export const startOAuthConnection = async () => ({ state: "s1", authorizationUrl: globalThis.__oauthTest.authorizationUrl }); export const fetchOAuthConnectionResult = async () => ({ connectionId: "conn-1" }); export const completeOAuthConnection = async () => ({ connectionId: "conn-1" });',
  'api/errors': 'export class ApiError extends Error {} export const friendlyApiMessage = () => "Connection failed";',
};
const oauthBundle = await build({
  entryPoints: [fileURLToPath(new URL('../src/integrations/oauth.ts', import.meta.url))],
  bundle: true, format: 'esm', platform: 'neutral', write: false, logLevel: 'error',
  plugins: [{
    name: 'native-boundaries',
    setup(plugin) {
      plugin.onResolve({ filter: /.*/ }, ({ path }) => {
        const key = Object.keys(stubs).find((entry) => path === entry || path.endsWith('/' + entry));
        if (key) return { path: key, namespace: 'oauth-stub' };
      });
      plugin.onLoad({ filter: /.*/, namespace: 'oauth-stub' }, ({ path }) => ({ contents: stubs[path] }));
    },
  }],
});
const oauth = await import(`data:text/javascript;base64,${Buffer.from(oauthBundle.outputFiles[0].text).toString('base64')}`);

const GOOGLE = 'https://accounts.google.com/o/oauth2/v2/auth?client_id=x&state=s1';
const MICROSOFT = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize?client_id=x&state=s1';
const FORGED = [
  'http://accounts.google.com/o/oauth2/v2/auth',
  'https://accounts.google.com.evil.example/o/oauth2/v2/auth',
  'https://evil.example/accounts.google.com',
  'https://accounts.google.com@evil.example/',
  'https://login.microsoftonline.com.evil.example/authorize',
  'javascript:alert(1)',
  'not a url',
];

test('OAuth host guard: only https Google and Microsoft sign-in hosts pass, in any letter case', () => {
  assert.equal(oauth.safeOAuthAuthorizationUrl(GOOGLE), GOOGLE);
  assert.equal(oauth.safeOAuthAuthorizationUrl(MICROSOFT), MICROSOFT);
  assert.equal(new URL(oauth.safeOAuthAuthorizationUrl('https://ACCOUNTS.Google.com/o/oauth2/v2/auth')).hostname, 'accounts.google.com');
  for (const url of FORGED) assert.throws(() => oauth.safeOAuthAuthorizationUrl(url), undefined, url);
});

function web(authorizationUrl) {
  const popup = { opener: {}, closed: false, assigned: [], location: { assign: (url) => popup.assigned.push(url) }, close() { popup.closed = true; } };
  globalThis.__oauthTest = { platform: 'web', authorizationUrl, sheets: [] };
  globalThis.window = { open: () => popup };
  return popup;
}
const connect = () => oauth.connectOAuthProvider({ provider: 'google', kind: 'calendar', accessToken: 'token' });

test('OAuth connect (web): a forged host from the API is refused and the popup never goes there', async () => {
  for (const url of FORGED) {
    const popup = web(url);
    await assert.rejects(connect(), undefined, url);
    assert.deepEqual(popup.assigned, [], url);
    assert.equal(popup.closed, true, url);
  }
  const popup = web(GOOGLE);
  assert.deepEqual(await connect(), { connectionId: 'conn-1' });
  assert.deepEqual(popup.assigned, [GOOGLE]);
});

test('OAuth connect (app): a forged host from the API is refused before the sign-in sheet opens', async () => {
  for (const url of FORGED) {
    globalThis.__oauthTest = { platform: 'ios', authorizationUrl: url, sheets: [] };
    await assert.rejects(connect(), undefined, url);
    assert.deepEqual(globalThis.__oauthTest.sheets, [], url);
  }
  globalThis.__oauthTest = { platform: 'ios', authorizationUrl: GOOGLE, sheets: [] };
  await assert.rejects(connect(), /cancelled/);
  assert.equal(globalThis.__oauthTest.sheets.length, 1);
  assert.equal(new URL(globalThis.__oauthTest.sheets[0]).searchParams.get('to'), GOOGLE);
});

test('workspace lockfile keeps Dependabot security floors patched', () => {
  const lock = JSON.parse(fs.readFileSync(new URL('../../../package-lock.json', import.meta.url), 'utf8'));
  assert.deepEqual(checkLockfile(lock.packages ?? {}), []);
  assert.throws(() => checkLockfile({}), /Rule 0/);
  assert.deepEqual(checkLockfile({ 'node_modules/cross-spawn': { version: '7.0.6' } }), [
    'node_modules/cross-spawn@7.0.6',
  ]);
  assert.deepEqual(checkLockfile({ 'node_modules/plist': { version: '3.1.1' } }), [
    'node_modules/plist@3.1.1',
  ]);
});
