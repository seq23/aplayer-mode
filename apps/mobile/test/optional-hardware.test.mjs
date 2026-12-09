import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);

test('app.json runs the optional-hardware plugin last (listed first)', () => {
  const app = JSON.parse(readFileSync(new URL('../app.json', import.meta.url)));
  assert.equal(app.expo.plugins[0], './plugins/optional-hardware.js');
});

test('camera and microphone features end up not required, even if another plugin required them', () => {
  const { makeOptional, OPTIONAL } = require('../plugins/optional-hardware-core.js');
  const manifest = { manifest: { 'uses-feature': [{ $: { 'android:name': 'android.hardware.camera', 'android:required': 'true' } }] } };
  const out = makeOptional(manifest).manifest['uses-feature'];
  for (const name of OPTIONAL) {
    const f = out.filter((x) => x.$['android:name'] === name);
    assert.equal(f.length, 1, name);
    assert.equal(f[0].$['android:required'], 'false', name);
  }
});
