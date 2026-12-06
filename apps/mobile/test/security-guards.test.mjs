import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const FLOORS = {
  'cross-spawn': ([a, b, c]) => a > 7 || (a === 7 && (b > 1 || (b === 1 && c >= 1))),
  minimatch: ([a, b, c]) => a > 11 || (a === 11 && (b > 0 || (b === 0 && c >= 8))),
  'node-forge': ([a, b, c]) => a > 1 || (a === 1 && (b > 4 || (b === 4 && c >= 4))),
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

test('oauth.ts validates authorizationUrl against allowed https OAuth hosts before redirecting', () => {
  const src = fs.readFileSync(new URL('../src/integrations/oauth.ts', import.meta.url), 'utf8');
  assert.match(src, /ALLOWED_OAUTH_HOSTS\s*=\s*new Set\(\['accounts\.google\.com',\s*'login\.microsoftonline\.com'\]\)/);
  assert.match(src, /safeOAuthAuthorizationUrl\(started\.authorizationUrl\)/);
});

test('workspace lockfile keeps Dependabot security floors patched', () => {
  const lock = JSON.parse(fs.readFileSync(new URL('../../../package-lock.json', import.meta.url), 'utf8'));
  assert.deepEqual(checkLockfile(lock.packages ?? {}), []);
  assert.throws(() => checkLockfile({}), /Rule 0/);
  assert.deepEqual(checkLockfile({ 'node_modules/cross-spawn': { version: '7.0.6' } }), [
    'node_modules/cross-spawn@7.0.6',
  ]);
});
