// The weekly review's safety stop: every crisis resource the server sends is one tap away. The real
// crisisResources list and the real button helper run here; the screen is checked for using it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const appDir = fileURLToPath(new URL('../', import.meta.url));

async function load(entry) {
  const dir = await mkdtemp(join(tmpdir(), 'apm-safety-buttons-'));
  const outfile = join(dir, 'out.mjs');
  await build({ entryPoints: [join(appDir, entry)], outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
  const loaded = await import(pathToFileURL(outfile).href);
  await rm(dir, { recursive: true, force: true });
  return loaded;
}

test('a US crisis stop on the review screen has a button for Crisis Text Line, 911 and the directory, and no second 988', async () => {
  const { resourceButton } = await load('src/links/resourceButton.ts');
  const { crisisResources } = await load('../../services/api/src/coach/safety.ts');
  const buttons = crisisResources('America/Chicago').map((resource) => resource.action && resourceButton(resource.action));
  assert.deepEqual(buttons.map((button) => button?.label), [undefined, 'Text 741741', 'Call 911', 'Open helpline directory']);
  assert.deepEqual(buttons[1].target, { kind: 'text', number: '741741' });
  assert.deepEqual(buttons[2].target, { kind: 'call', number: '911' });
});

test('the review screen draws its resource buttons from that helper', async () => {
  const screen = await readFile(join(appDir, 'app/review.tsx'), 'utf8');
  assert.match(screen, /resourceButton\(res\.action\)/);
  assert.match(screen, /openExternal\(button\.target\)/);
});

test('a stopped live practice call names 988, Crisis Text Line and 911', async () => {
  const call = await readFile(join(appDir, 'src/components/coach/LiveCallSession.tsx'), 'utf8');
  const card = call.slice(call.indexOf("view.phase === 'safety_stop'"), call.indexOf('depleted && !onCall'));
  for (const named of [/Call or text 988/, /text HOME to 741741 \(Crisis Text Line\)/, /call 911/]) assert.match(card, named);
});
