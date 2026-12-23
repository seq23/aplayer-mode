// The walk of the web plan page (/join) in the free preview: the switch acts in preview builds only,
// the preview holds no checkout address, every flow file maps /join the same way, and pull requests
// run the walk. The real purchases.ts, webCheckout.ts and check.mjs run here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { build } from 'esbuild';
import { JOIN_BUILD_KEY, JOIN_WALK, flowFiles, repoRoot } from '../scripts/preview/join-walk.mjs';

const appDir = fileURLToPath(new URL('../', import.meta.url));
const LINK = 'https://pay.rev.cat/abcdefghijklmnop/';
const stubs = {
  'react-native': 'export const Platform = { get OS() { return globalThis.__os; } };',
  'expo-constants': 'export default {}; export const ExecutionEnvironment = {};',
  'react-native-purchases': 'export default {};',
  '@apm/policy': 'export const REVENUECAT_CONFIG = {};',
};
let outDir;
const built = {};

/** The two billing modules as one build ships them: preview or real, with card links in its environment. */
async function load(name, preview) {
  const outfile = join(outDir, `${name}-${preview}.mjs`);
  await build({
    entryPoints: [join(appDir, name)], bundle: true, format: 'esm', platform: 'neutral', outfile, logLevel: 'silent',
    define: {
      'process.env.EXPO_PUBLIC_APM_PREVIEW': preview ? '"1"' : 'undefined',
      'process.env.EXPO_PUBLIC_APM_DISTRIBUTION': '"sideload"',
      'process.env.EXPO_PUBLIC_RC_WEB_PURCHASE_URL': JSON.stringify(LINK),
      'process.env.EXPO_PUBLIC_RC_WEB_PURCHASE_URL_FOUNDING': JSON.stringify(LINK),
      'process.env.EXPO_PUBLIC_RC_WEB_PURCHASE_URL_COACH': JSON.stringify(LINK),
    },
    plugins: [{
      name: 'stand-ins',
      setup(b) {
        b.onResolve({ filter: /^(react-native|expo-constants|react-native-purchases|@apm\/policy)$/ }, (a) => ({ path: a.path, namespace: 'stand-in' }));
        b.onLoad({ filter: /.*/, namespace: 'stand-in' }, (a) => ({ contents: stubs[a.path], loader: 'js' }));
      },
    }],
  });
  return import(pathToFileURL(outfile).href);
}

/** What a browser or phone holds under the walk's key. */
function device(os, asked) {
  globalThis.__os = os;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (key) => (key === JOIN_BUILD_KEY ? asked : null) } });
}

test.before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'apm-preview-walk-'));
  for (const preview of [true, false]) {
    built[preview] = { purchases: await load('src/billing/purchases.ts', preview), checkout: await load('src/billing/webCheckout.ts', preview) };
  }
  built.flag = await load('src/preview/flag.ts', true);
});
test.after(async () => { if (outDir) await rm(outDir, { recursive: true, force: true }); });

test('the preview is the phone app unless a walk asks for the website build', () => {
  const { appDistribution } = built[true].purchases;
  for (const [os, asked, expected] of [['web', null, 'store'], ['web', 'web', 'web'], ['web', '1', 'store'], ['web', 'sideload', 'store'], ['ios', 'web', 'store'], ['android', 'web', 'store']]) {
    device(os, asked);
    assert.equal(appDistribution(), expected, `${os} with ${asked}`);
  }
});

test('outside the preview the stored switch changes nothing', () => {
  const { appDistribution } = built[false].purchases;
  for (const [os, expected] of [['web', 'web'], ['ios', 'store'], ['android', 'sideload']]) {
    for (const asked of [null, 'web', 'store']) {
      device(os, asked);
      assert.equal(appDistribution(), expected, `${os} with ${asked}`);
    }
  }
});

test('the preview has no card checkout address, so its website build can leave for none', () => {
  const preview = built[true].checkout;
  assert.deepEqual(Object.values(preview.WEB_PURCHASE_LINKS), [undefined, undefined, undefined]);
  for (const founding of [true, false]) assert.equal(preview.webCheckoutFor('web', founding).kind, 'not_configured');
  // The same build settings outside the preview do sell: the guard is the preview, not an empty test.
  const real = built[false].checkout;
  assert.deepEqual(Object.values(real.WEB_PURCHASE_LINKS), [LINK, LINK, LINK]);
  assert.equal(real.webCheckoutFor('web', true).kind, 'ready');
});

test('the export guard refuses a preview that holds a card checkout link', async () => {
  const screens = async (dir) => (await readdir(dir, { withFileTypes: true, recursive: true }))
    .filter((e) => e.isFile() && e.name.endsWith('.tsx') && e.name !== '_layout.tsx')
    .map((e) => `./${relative(dir, join(e.parentPath, e.name))}`);
  const routes = await screens(join(appDir, 'app'));
  const dist = join(outDir, 'dist');
  await mkdir(dist, { recursive: true });
  await writeFile(join(dist, 'index.html'), '<script src="/entry.js"></script>');
  const check = async (extra) => {
    await writeFile(join(dist, 'entry.js'), `${routes.map((r) => `"${r}"`).join(',')};'preview/sample-account';${extra}`);
    return promisify(execFile)(process.execPath, [join(appDir, 'scripts/preview/check.mjs'), 'export', dist]).then((r) => r.stdout, (e) => e.stderr);
  };
  assert.match(await check(''), /^OUTPUT preview export/);
  assert.match(await check(`fetch('${LINK}')`), /PREVIEW_HOLDS_LIVE_CONFIG.*card checkout/);
});

test('every flow file maps /join with the one shared storage', async () => {
  assert.equal(JOIN_BUILD_KEY, built.flag.PREVIEW_BUILD_KEY);
  const names = flowFiles();
  assert.ok(names.length >= 10, `only ${names.length} flow files read`);
  for (const name of names) {
    const flow = JSON.parse(await readFile(join(repoRoot, name), 'utf8'));
    assert.deepEqual(flow.route_storage_for?.['/join'], JOIN_WALK, `${name}: run node apps/mobile/scripts/preview/join-walk.mjs`);
  }
});

/** The real sample server, started with what a walk stores before it opens /join. */
async function sampleServer(state) {
  const stubs = {
    'intake/storage': `const m = new Map([['apm.preview.state.v1', ${JSON.stringify(JSON.stringify(state))}]]); export const readSync = (k) => m.get(k) ?? null; export const writeSync = (k, v) => { m.set(k, v); }; export const removeSync = (k) => { m.delete(k); };`,
    'react-native': "export const Platform = { OS: 'web' };",
  };
  const bundle = await build({
    stdin: { contents: "export { previewRequest } from './src/preview/server'; export { heldPlanName } from './src/billing/joinPlans';", resolveDir: appDir, loader: 'ts' },
    platform: 'node', format: 'cjs', bundle: true, write: false, logLevel: 'silent',
    plugins: [{
      name: 'stand-ins',
      setup(b) {
        b.onResolve({ filter: /(intake\/storage|^react-native)$/ }, (a) => ({ path: a.path.endsWith('storage') ? 'intake/storage' : a.path, namespace: 'stand-in' }));
        b.onLoad({ filter: /.*/, namespace: 'stand-in' }, (a) => ({ contents: stubs[a.path], loader: 'js' }));
      },
    }],
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

test('the walk opens /join on a state with something to tap: the sample account already holds a plan', async () => {
  const held = async (state) => {
    const { previewRequest, heldPlanName } = await sampleServer(state);
    return heldPlanName((await previewRequest('/v1/product/plan')).entitlement);
  };
  assert.equal(await held(JOIN_WALK['apm.preview.state.v1']), 'Autopilot');
  // Without the walk's mark the sample account holds no plan, as before.
  const { holdsSamplePlan: _, ...unmarked } = JOIN_WALK['apm.preview.state.v1'];
  assert.equal(await held(unmarked), undefined);
});

test('both plan links have a journey that opens the website build', async () => {
  const flow = JSON.parse(await readFile(join(repoRoot, 'tap-through-join-plans.json'), 'utf8'));
  for (const plan of ['suite', 'autopilot']) {
    const journey = flow.journeys.find((j) => j.start === `/join?plan=${plan}`);
    assert.ok(journey, `no journey opens /join?plan=${plan}`);
    assert.equal(journey.storage[JOIN_BUILD_KEY], 'web');
  }
  // Every other screen this flow is made to open (a shared file changed) opens as in the other flows,
  // not as the website build: without its own route_storage the runner takes the first journey's.
  const main = JSON.parse(await readFile(join(repoRoot, 'tap-through.json'), 'utf8'));
  assert.deepEqual(flow.route_storage, main.route_storage);
});

test('every flow file is walked on the pull request and on main, and the pull request walk holds no secret', async () => {
  const workflow = await readFile(join(repoRoot, '.github/workflows/app-preview.yml'), 'utf8');
  const job = (name) => new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  [#a-z]|$)`).exec(workflow)?.[1] ?? '';
  const paths = [...workflow.matchAll(/^    paths: \[(.*)\]$/gm)].map((m) => m[1]);
  assert.equal(paths.length, 2);
  for (const name of flowFiles()) {
    for (const list of paths) assert.ok(list.includes(`'${name}'`), `${name} missing from a paths list`);
    if (name !== 'tap-through.json') assert.ok(workflow.includes(`flow_file: ${name}\n`), `${name} has no job on main`);
  }
  // The pull request walk takes every flow file there is, and tells the runner what changed.
  assert.match(job('export'), /printf .* tap-through\*\.json /);
  assert.match(job('pr-walk'), /if: github\.event_name == 'pull_request'/);
  assert.match(job('pr-walk'), /flow: \$\{\{ fromJSON\(needs\.export\.outputs\.flows\) \}\}/);
  assert.match(job('pr-walk'), /tap-through\.mjs .*--changed .*--files /);
  for (const name of ['export', 'pr-walk']) assert.doesNotMatch(job(name), /secrets\.|environment:/, `${name} runs pull request code`);
});
