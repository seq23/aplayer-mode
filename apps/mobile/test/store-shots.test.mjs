// The store-screen state of the web preview (src/preview/flag.ts): with it stored, the real sample server
// and the sample phone calendars carry no "(sample)" mark, so the capture script has nothing to edit on a
// screen. Without it (every ordinary preview) the marks stay. And the capture script edits no screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const appDir = fileURLToPath(new URL('../', import.meta.url));

async function load(stored) {
  const bundle = await build({
    stdin: { contents: "export { previewRequest } from './src/preview/server'; export { buildRadarItems } from '../../packages/radar/src/index'; export { debriefLines } from './src/content/words'; export { listPhoneCalendars } from './src/integrations/deviceCalendar'; export { STORE_SHOTS, PREVIEW_SHOTS_KEY } from './src/preview/flag';", resolveDir: appDir, loader: 'ts' },
    platform: 'node', format: 'cjs', bundle: true, write: false, logLevel: 'silent',
    define: { 'process.env.EXPO_PUBLIC_APM_PREVIEW': '"1"', __DEV__: 'false' },
    plugins: [{
      name: 'stand-ins',
      setup(b) {
        b.onResolve({ filter: /(intake\/storage|^react-native$|^expo-)/ }, (a) => ({ path: a.path.endsWith('storage') ? 'storage' : 'native', namespace: 'stand-in' }));
        b.onLoad({ filter: /.*/, namespace: 'stand-in' }, (a) => ({
          loader: 'js',
          contents: a.path === 'storage'
            ? 'const m = new Map(); export const readSync = (k) => m.get(k) ?? null; export const writeSync = (k, v) => { m.set(k, v); }; export const removeSync = (k) => { m.delete(k); };'
            : "export const Platform = { OS: 'web' };",
        }));
      },
    }],
  });
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (key) => stored[key] ?? null } });
  try {
    const module = { exports: {} };
    new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
    return module.exports;
  } finally {
    if (before) Object.defineProperty(globalThis, 'localStorage', before);
    else delete globalThis.localStorage;
  }
}

async function everything(app) {
  await app.previewRequest('/v1/preview/reset', { method: 'POST' });
  await app.previewRequest('/v1/preview/sample-account', { method: 'POST' });
  const today = await app.previewRequest('/v1/me/today');
  return JSON.stringify([today, await app.listPhoneCalendars()]);
}

test('an ordinary preview marks its sample rows', async () => {
  const app = await load({});
  assert.equal(app.STORE_SHOTS, false);
  assert.match(await everything(app), /\(sample\)/);
});

test('with the store-shot state stored, no sample row or calendar is marked', async () => {
  const app = await load({ 'apm.preview.shots.v1': '1' });
  assert.equal(app.PREVIEW_SHOTS_KEY, 'apm.preview.shots.v1');
  assert.equal(app.STORE_SHOTS, true);
  const text = await everything(app);
  assert.match(text, /Dentist check-up/);
  assert.doesNotMatch(text, /sample\)|sample calendar/i);
});

test('a store picture shows no email proposal, because production sends no email', async () => {
  const emails = async (app) => {
    await everything(app);
    return (await app.previewRequest('/v1/me/today')).graph.actions.filter((action) => action.domain === 'email').length;
  };
  assert.ok((await emails(await load({}))) > 0, 'the ordinary preview keeps the cards CI walks');
  assert.equal(await emails(await load({ 'apm.preview.shots.v1': '1' })), 0);
});

test('a store picture of Autopilot shows only what production runs: no email rule, only the enabled classes on', async () => {
  const wrangler = await readFile(new URL('../../../services/api/wrangler.jsonc', import.meta.url), 'utf8');
  const enabled = wrangler.slice(wrangler.indexOf('"production"')).match(/"AUTOPILOT_ENABLED_CLASSES":\s*"([^"]+)"/)[1].split(',').sort();
  const view = async (app) => {
    await everything(app);
    const { supported, autopilot } = await app.previewRequest('/v1/autopilot');
    return {
      email: supported.filter((policy) => policy.connector === 'email').length,
      on: autopilot.classes.filter((c) => c.activationStatus === 'active' && supported.some((policy) => policy.actionClass === c.actionClass)).map((c) => c.actionClass).sort(),
    };
  };
  assert.ok((await view(await load({}))).email > 0, 'the ordinary preview keeps the email rules CI walks');
  assert.deepEqual(await view(await load({ 'apm.preview.shots.v1': '1' })), { email: 0, on: enabled });
});

test('the Radar cards in a picture are what the real radar engine says about the sample graph, not typed text', async () => {
  const app = await load({ 'apm.preview.shots.v1': '1' });
  await everything(app);
  const { graph } = await app.previewRequest('/v1/me/today');
  const card = (item) => [item.id, item.headline, item.summary];
  assert.deepEqual(graph.radarItems.map(card), app.buildRadarItems({ ...graph, radarItems: [] }).map(card));
  // A Radar picture with nothing on it would pass the line above.
  assert.ok(graph.radarItems.length >= 5, `only ${graph.radarItems.length} Radar cards`);
  assert.ok(graph.radarItems.some((item) => item.headline === 'Reconnect with Jordan'), 'the relationship card');
});

test('a store picture of Autopilot shows the sample run with its Undo, and only the store pictures have it', async () => {
  const fixture = JSON.parse(await readFile(new URL('../src/preview/autopilotRun.json', import.meta.url), 'utf8'));
  const seen = async (app) => {
    await everything(app);
    const { items } = await app.previewRequest('/v1/autopilot/done');
    const { autopilot } = await app.previewRequest('/v1/autopilot');
    return { items, rules: autopilot.rules };
  };
  assert.deepEqual(await seen(await load({})), { items: [], rules: [] });
  const { items, rules } = await seen(await load({ 'apm.preview.shots.v1': '1' }));
  // The words are the ones services/api/test/autopilot-store-sample-db.test.mjs gets out of the database.
  assert.deepEqual(items.map(({ executionId, actionId, at, ...item }) => item), fixture.done);
  assert.ok(items[0].canUndo && items[0].executionId, 'the Undo button needs a run it can undo');
  assert.deepEqual(rules.map((rule) => [rule.actionClass, rule.status, rule.constraints]), [[fixture.rule.actionClass, 'active', fixture.rule.constraints]]);
});

test('the capture asks for that state and edits nothing on a screen', async () => {
  const capture = await readFile(new URL('../scripts/store-shots/capture.mjs', import.meta.url), 'utf8');
  assert.match(capture, /localStorage\.setItem\('apm\.preview\.shots\.v1', '1'\)/);
  assert.doesNotMatch(capture, /nodeValue\s*=[^=]|innerHTML\s*=|textContent\s*=|\.style\.|addStyleTag/);
});

test('the weekly review in a picture is a week the real debrief counted, and only the store pictures get that history', async () => {
  const week = async (app) => {
    await everything(app);
    const { debrief } = await app.previewRequest('/v1/reviews/weekly');
    return app.debriefLines(debrief.executionScore, debrief.foregroundFocus.daysWithForegroundDone);
  };
  assert.deepEqual(await week(await load({ 'apm.preview.shots.v1': '1' })), {
    title: '6 of 7 days counted (86%)',
    foreground: 'You did its daily step on 6 of 7 days.',
  });
  assert.equal((await week(await load({}))).title, 'Your first week is just starting');
});

test('a picture with a date, a price or a demo mark on the screen is refused, and ordinary screen words are not', async () => {
  const { shotProblem } = await import('../scripts/store-shots/shot-guard.mjs');
  const code = (text) => shotProblem(['Do this first', text])?.code ?? null;
  for (const text of ['Monday, November 30', 'NOV 23 TO DEC 21', '30 Nov', 'Born 1990-03-14', 'Due 12/1/2026', 'How the week went · Nov 24 to Nov 30']) assert.equal(code(text), 'DATE', text);
  assert.equal(code('$9.99 a month'), 'PRICE');
  assert.equal(code('Dentist (sample)'), 'DEMO_TEXT');
  for (const text of ["Build your plan before you pay. 3-month intro offer; your price appears after intake.", '3-month intro offer', 'Start your free trial']) assert.equal(code(text), 'OFFER', text);
  for (const text of ['Run a 10K in 12 weeks', '6 of 7 days counted (86%)', 'You may 1 day skip', 'Call or text 988', '7:40 AM', 'Dec 3:00', 'Carpool swap is due tomorrow', 'march 5 miles']) assert.equal(code(text), null, text);
});

test('only the finished year plan may show its quarter days, and it still may not show a price or a demo mark', async () => {
  const { shotProblem } = await import('../scripts/store-shots/shot-guard.mjs');
  const plan = ['Goal 1 · Career', 'Quarter 1 · to Apr 1'];
  assert.equal(shotProblem(plan)?.code, 'DATE');
  assert.equal(shotProblem(plan, { planDates: true }), null);
  assert.equal(shotProblem([...plan, '$40k a month'], { planDates: true })?.code, 'PRICE');
  assert.equal(shotProblem([...plan, 'Dentist (sample)'], { planDates: true })?.code, 'DEMO_TEXT');
  const script = await readFile(new URL('../scripts/store-shots/capture.mjs', import.meta.url), 'utf8');
  assert.deepEqual([...script.matchAll(/shot\(p, '([a-z-]+)', \{ planDates: true \}\)/g)].map((m) => m[1]), ['year-plan']);
});

test('the easy-start picture is refused while the crisis card is on the screen, and it is taken on a later question', async () => {
  const { shotProblem } = await import('../scripts/store-shots/shot-guard.mjs');
  assert.equal(shotProblem(['Easy taps', 'Call 988'], { noCrisisCard: true })?.code, 'CRISIS_CARD');
  assert.equal(shotProblem(['Easy taps', 'Text 988'], { noCrisisCard: true })?.code, 'CRISIS_CARD');
  assert.equal(shotProblem(['Call or text 988']), null);
  const script = await readFile(new URL('../scripts/store-shots/capture.mjs', import.meta.url), 'utf8');
  assert.match(script, /shot\(p, 'intake-carry', \{ noCrisisCard: true \}\)/);
  assert.match(script, /const bad = shotProblem\(visible, guard\);/);
  const storyboard = await readFile(new URL('../scripts/store-shots/storyboard.json', import.meta.url), 'utf8');
  assert.ok(storyboard.includes('"intake-carry"'));
  assert.ok(!storyboard.includes('"intake-games"'));
});

test('the store-shot state has no card that prints a day, and the ordinary preview keeps them', async () => {
  const dated = async (app) => {
    await everything(app);
    const { graph } = await app.previewRequest('/v1/me/today');
    return graph.actions.filter((a) => a.domain === 'calendar' || a.actionType === 'life_admin.defer').length;
  };
  assert.ok((await dated(await load({}))) > 0, 'the ordinary preview keeps the cards CI walks');
  assert.equal(await dated(await load({ 'apm.preview.shots.v1': '1' })), 0);
});

test('only a successful picture job can upload the finished store sets', async () => {
  const workflow = await readFile(new URL('../../../.github/workflows/store-shots.yml', import.meta.url), 'utf8');
  const uploads = workflow.split(/^      - /m).filter((step) => step.startsWith('uses: actions/upload-artifact@'));
  const finished = uploads.find((step) => /^          name: store-pictures$/m.test(step));
  const failed = uploads.find((step) => /^          name: store-pictures-failed$/m.test(step));
  assert.match(finished ?? '', /^        if: success\(\)$/m);
  assert.match(failed ?? '', /^        if: failure\(\)$/m);
  assert.match(failed, /^          path: \$\{\{ runner\.temp \}\}\/screens$/m);
});
