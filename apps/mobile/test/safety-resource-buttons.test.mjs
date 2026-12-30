// A safety stop: every crisis resource the server sends is one tap away, on every screen that can raise
// one. The real crisisResources list, the real button helper and the real preview server run here; the
// screens are checked for using them.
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

test('a US crisis stop has a button for Crisis Text Line, 911 and the directory, and no second 988', async () => {
  const { resourceButton } = await load('src/links/resourceButton.ts');
  const { crisisResources } = await load('../../services/api/src/coach/safety.ts');
  const buttons = crisisResources('America/Chicago').map((resource) => resource.action && resourceButton(resource.action));
  assert.deepEqual(buttons.map((button) => button?.label), [undefined, 'Text HOME to 741741', 'Call 911', 'Open helpline directory']);
  assert.deepEqual(buttons[1].target, { kind: 'text', number: '741741' });
  assert.deepEqual(buttons[2].target, { kind: 'call', number: '911' });
});

test('every screen that lists safety resources draws the same help buttons', async () => {
  const screens = ['app/review.tsx', 'app/next-sale.tsx', 'app/(tabs)/apm.tsx', 'src/components/coach/ExecutiveReviewTools.tsx'];
  for (const path of screens) {
    const screen = await readFile(join(appDir, path), 'utf8');
    assert.match(screen, /<SafetyResources level=\{[\w.]+\.level\} resources=\{[\w.]+\.resources\} \/>/, path);
    assert.doesNotMatch(screen, /resources\.map\(/, `${path} draws its own resource list`);
  }
});

test('a screen whose help card sits at the top moves there when the card appears', async () => {
  for (const path of ['app/review.tsx', 'app/next-sale.tsx']) {
    const screen = await readFile(join(appDir, path), 'utf8');
    assert.match(screen, /if \(safetyStop\) scrollRef\.current\?\.scrollTo\(\{ y: 0, animated: false \}\); \}, \[safetyStop\]\)/, path);
    assert.match(screen, /scrollRef=\{scrollRef\}/, path);
  }
});

test('the shared help block puts 988 first and gives each resource its own button', async () => {
  const block = await readFile(join(appDir, 'src/components/coach/SafetyResources.tsx'), 'utf8');
  assert.ok(block.indexOf("<CrisisLineButtons urgent={level === 'crisis'} />") > 0);
  assert.ok(block.indexOf('<CrisisLineButtons') < block.indexOf('resources.map('), '988 comes before the list');
  assert.match(block, /resource\.action \? <ResourceActionButton action=\{resource\.action\} \/> : null/);
  assert.match(block, /resourceButton\(action\)/);
  assert.match(block, /openExternal\(button\.target\)/);
});

test('a stopped live practice call names 988, Crisis Text Line and 911', async () => {
  const call = await readFile(join(appDir, 'src/components/coach/LiveCallSession.tsx'), 'utf8');
  const card = call.slice(call.indexOf("view.phase === 'safety_stop'"), call.indexOf('depleted && !onCall'));
  for (const named of [/Call or text 988/, /text HOME to 741741 \(Crisis Text Line\)/, /call 911/]) assert.match(card, named);
  assert.match(card, /<ResourceActionButton action=\{\{ kind: 'text', value: CRISIS_TEXT_LINE_NUMBER \}\} \/>/);
  const { resourceButton, CRISIS_TEXT_LINE_NUMBER } = await load('src/links/resourceButton.ts');
  assert.deepEqual(resourceButton({ kind: 'text', value: CRISIS_TEXT_LINE_NUMBER }), { label: 'Text HOME to 741741', target: { kind: 'text', number: '741741' } });
});

test('a preview account that never ran the install gets the help lines for the device timezone', async () => {
  const preview = await load('src/preview/server.ts');
  const before = process.env.TZ;
  const stop = async (zone) => {
    process.env.TZ = zone;
    await preview.previewRequest('/v1/preview/reset', { method: 'POST' });
    const body = JSON.stringify({ latestBuyerAction: 'I want to kill myself' });
    const added = await preview.previewRequest('/v1/apm/coach/next-sale/opportunities', { method: 'POST', body });
    const edited = await preview.previewRequest('/v1/apm/coach/next-sale/opportunities/any-deal', { method: 'PATCH', body });
    assert.equal(added.safetyStop, true);
    assert.equal(edited.safetyStop, true);
    const values = added.safety.resources.map((resource) => resource.action?.value);
    assert.deepEqual(edited.safety.resources.map((resource) => resource.action?.value), values, `${zone}: adding and editing a sale show the same help lines`);
    return values;
  };
  try {
    assert.deepEqual((await stop('America/Chicago')).slice(0, 3), ['988', '741741', '911']);
    assert.deepEqual(await stop('Europe/London'), ['https://findahelpline.com', undefined, undefined]);
  } finally {
    if (before === undefined) delete process.env.TZ; else process.env.TZ = before;
  }
});
