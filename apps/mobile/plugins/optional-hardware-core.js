// Pure part of optional-hardware.js (no Expo import, so tests run without node_modules).

const OPTIONAL = [
  'android.hardware.camera',
  'android.hardware.camera.any',
  'android.hardware.camera.autofocus',
  'android.hardware.camera.front',
  'android.hardware.microphone',
];

function makeOptional(manifest) {
  const m = manifest.manifest;
  m['uses-feature'] = m['uses-feature'] || [];
  for (const f of m['uses-feature']) {
    const name = f.$ && f.$['android:name'];
    if (name && (OPTIONAL.includes(name) || name.startsWith('android.hardware.camera'))) f.$['android:required'] = 'false';
  }
  for (const name of OPTIONAL) {
    if (!m['uses-feature'].some((f) => f.$ && f.$['android:name'] === name)) {
      m['uses-feature'].push({ $: { 'android:name': name, 'android:required': 'false' } });
    }
  }
  return manifest;
}

module.exports = { makeOptional, OPTIONAL };
