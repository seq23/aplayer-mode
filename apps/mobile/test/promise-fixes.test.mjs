// Promise audit fixes, 27 Nov 2026: each line a person reads is true in production.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const appDir = fileURLToPath(new URL('../', import.meta.url));
const root = join(appDir, '../../');
const outDir = await mkdtemp(join(tmpdir(), 'apm-promise-fixes-'));
await build({
  entryPoints: {
    exportFile: join(appDir, 'src/integrations/exportFile.ts'),
    coachEngine: join(appDir, 'src/content/coachEngine.ts'),
    policy: join(root, 'packages/policy/src/index.ts'),
  },
  bundle: true, format: 'esm', platform: 'neutral', outdir: outDir, logLevel: 'silent',
});
const exportFile = await import(pathToFileURL(join(outDir, 'exportFile.js')).href);
const { coachEngineLine } = await import(pathToFileURL(join(outDir, 'coachEngine.js')).href);
const policy = await import(pathToFileURL(join(outDir, 'policy.js')).href);
test.after(() => rm(outDir, { recursive: true, force: true }));
const read = (path) => readFile(join(root, path), 'utf8');

const sample = { generatedAt: '2026-11-27T18:00:00.000Z', lifeGraph: { goals: [{ title: 'Run a 10K' }] }, activity: [{ type: 'calendar.move' }] };

test('export on the web downloads the whole export as a dated JSON file', async () => {
  const saved = [];
  const handoff = await exportFile.handOverExport({ web: true, download: (name, text) => saved.push({ name, text }) }, sample, sample.generatedAt);
  assert.equal(handoff, 'downloaded');
  assert.equal(saved.length, 1);
  assert.equal(saved[0].name, 'a-player-mode-export-2026-11-27.json');
  assert.deepEqual(JSON.parse(saved[0].text), sample, 'the file holds the export itself, not just its timestamp');
  assert.match(exportFile.exportMessage(handoff, sample.generatedAt), /downloaded as a-player-mode-export-2026-11-27\.json/);
});

test('export on a phone opens the share sheet with the export; closing it never reads as saved', async () => {
  const shared = [];
  const ok = await exportFile.handOverExport({ web: false, share: async (name, text) => { shared.push(JSON.parse(text)); return { action: 'sharedAction' }; } }, sample, sample.generatedAt);
  assert.equal(ok, 'shared');
  assert.deepEqual(shared[0], sample);
  const closed = await exportFile.handOverExport({ web: false, share: async () => ({ action: 'dismissedAction' }) }, sample, sample.generatedAt);
  assert.equal(closed, 'dismissed');
  assert.doesNotMatch(exportFile.exportMessage(closed, sample.generatedAt), /downloaded|went where/);
});

test('export with no way to hand it over, or an empty export, fails instead of claiming a copy', async () => {
  await assert.rejects(exportFile.handOverExport({ web: true }, sample, sample.generatedAt), /export_download_unavailable/);
  await assert.rejects(exportFile.handOverExport({ web: false }, sample, sample.generatedAt), /export_share_unavailable/);
  await assert.rejects(exportFile.handOverExport({ web: true, download: () => {} }, {}, sample.generatedAt), /export_empty/);
});

test('the export screen hands the export over instead of keeping only its timestamp', async () => {
  const screen = await read('apps/mobile/app/settings/privacy/export-delete.tsx');
  assert.match(screen, /handOverExport\(\{/);
  assert.match(screen, /result\.export, result\.export\.generatedAt\)/);
  assert.doesNotMatch(screen, /Your export is ready \(made/);
});

test('wherever a message may reach the safety reader, the app and the policy say an outside AI model may read it', async () => {
  const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
  for (const path of ['public/privacy/index.html', 'app/settings/privacy/how-ai-works.tsx']) {
    assert.match(await read(path), /AI model run by an outside provider may also read a message you type to the coach for signs of danger/, path);
  }
  assert.match(coachEngineLine({ engine: 'scripted', modelSaw: true }), /run by an outside provider was sent your message, to check it/);
});

test('coaching: a reply only the safety reader saw says it may have been read, and a reader stop says its words are fixed', () => {
  assert.equal(
    coachEngineLine({ engine: 'safety_check', step: 'done', modelSaw: false }),
    'Answered by APM’s built-in coaching steps. An AI model run by an outside provider may have read your message to check for signs of danger; it did not write this reply.',
  );
  assert.equal(
    coachEngineLine({ engine: 'safety_check', step: 'safety_stop', modelSaw: false }),
    'An AI model run by an outside provider read your message to check for signs of danger. The words of this reply are fixed and were not written by AI.',
  );
  assert.equal(coachEngineLine({ engine: 'model', modelSaw: true }), null);
});

test('coaching: the Coach screen shows that line for every reply that has one, not only the scripted type', async () => {
  const screen = await readFile(new URL('../app/(tabs)/apm.tsx', import.meta.url), 'utf8');
  assert.match(screen, /\{last && coachEngineLine\(last\) \? <Muted>\{coachEngineLine\(last\)\}<\/Muted> : null\}/);
  assert.doesNotMatch(screen, /last\?\.engine === 'scripted'/);
});

test('the safety check is described by what it really holds back, never as an absolute', async () => {
  const policyPage = await readFile(new URL('../public/privacy/index.html', import.meta.url), 'utf8');
  const howAiWorks = await readFile(new URL('../app/settings/privacy/how-ai-works.tsx', import.meta.url), 'utf8');
  assert.ok(policyPage.includes('Before a message is sent, we remove some medical words, and card numbers and passwords we recognise. We do not send a message when our check recognises certain money, ID or child health words in it. That check looks for set words, mostly in English, so it does not catch everything: details about your health, your money, your ID, your child or other people can still be sent if you type them, including the name of an illness.'));
  assert.ok(howAiWorks.includes('Some medical words are removed first, and messages with certain money, ID or child health words are not sent. Other personal details you type can be sent.'));
  for (const text of [policyPage, howAiWorks]) {
    assert.ok(text.includes('If it finds them, coaching stops and you see where to get help.'));
    assert.doesNotMatch(text, /money, ID or child details/);
  }
});

test('coaching: a scripted reply says "no AI model saw your words" only when no model was asked', () => {
  assert.match(coachEngineLine({ engine: 'scripted', modelSaw: false }), /no AI model saw your words/);
  for (const reply of [{ engine: 'scripted', modelSaw: true }, { engine: 'scripted' }]) {
    assert.doesNotMatch(coachEngineLine(reply), /no AI model saw/, 'asked, or unknown (an older server), is never the no-AI promise');
  }
  // A reply a model wrote gets no line under it: the screen already says AI coach (AI-label panel A7).
  assert.equal(coachEngineLine({ engine: 'model', modelSaw: true }), null);
});

// The production switches decide what the plan copy may promise (services/api/wrangler.jsonc).
async function productionVars() {
  const text = await read('services/api/wrangler.jsonc');
  const block = text.slice(text.indexOf('"production"'));
  const vars = {};
  for (const [, key, value] of block.matchAll(/"([A-Z_]+)":\s*"([^"]*)"/g)) if (!(key in vars)) vars[key] = value;
  return vars;
}

test('plan copy and store listings promise no inbox action while production leaves email execution off', async () => {
  const vars = await productionVars();
  assert.equal(vars.ACTION_CALENDAR_EXECUTION, 'true', 'read the production switches');
  const store = JSON.parse(await read('apps/mobile/store/app-store.json'));
  const play = JSON.parse(await read('apps/mobile/store/google-play.json'));
  const catalog = await read('apps/mobile/src/billing/catalog.ts');
  const copies = [
    ['Executive Suite plan line', policy.productPlanPolicies.life_os.promise],
    ['Autopilot plan line', policy.productPlanPolicies.autopilot.promise],
    ['App Store description', store.description],
    ['Google Play description', play.fullDescription],
    ['paywall trust lines', catalog.slice(catalog.indexOf('export function trustLines'), catalog.indexOf('export function subscriptionDisclosure'))],
    ['setup carry list', await read('packages/planning/src/intake/engine.ts')],
    ['App Review notes', await read('apps/mobile/store/app-review-notes.md')],
  ];
  if (vars.ACTION_EMAIL_EXECUTION !== 'true') {
    for (const [name, text] of copies) {
      assert.doesNotMatch(text, /every calendar and inbox|calendars and inboxes|cancel a subscription you name|and drafts undo|approve-and-execute|draft the repl|stay drafts|message waits for your tap|a send can't be undone/i, `${name} promises an inbox action that production does not run`);
    }
  }
  assert.match(policy.productPlanPolicies.life_os.promise, /acts on your calendar when you tap yes/);
  assert.ok((vars.AUTOPILOT_ENABLED_CLASSES ?? '').split(',').includes('calendar.create'), 'Autopilot books calendar time in production');
  assert.match(policy.productPlanPolicies.autopilot.promise, /moves and books calendar time on its own/);
});

test('"No surprise messages" holds: a move tells the people invited, and production sends no email', async () => {
  const catalog = await read('apps/mobile/src/billing/catalog.ts');
  const trust = catalog.slice(catalog.indexOf('export function trustLines'), catalog.indexOf('export function subscriptionDisclosure'));
  assert.match(trust, /title: 'No surprise messages', body: 'When APM moves a meeting, your calendar sends its usual update to the people invited\./);
  // Fact 1: both move paths carry the calendar's update to the people invited.
  assert.match(await read('services/api/src/actionEngine.ts'), /fetch\(google \? `\$\{url\}\?sendUpdates=all` : url/, "Autopilot's move asks Google to send the update");
  const suite = await read('services/api/src/suiteCalendar.ts');
  assert.match(suite, /sendUpdates=\$\{notify \? 'all' : 'none'\}/);
  assert.match(suite, /otherAttendees\(live\) > 0 && !notify/, 'a meeting with other people never moves without the update');
  // Fact 2: no email leaves APM. Switching it on rewrites this line in the same change.
  assert.notEqual((await productionVars()).ACTION_EMAIL_EXECUTION, 'true', 'email sending is on: rewrite the "No surprise messages" trust line');
});

test('the Gmail gap is named wherever mail is offered (Outlook Mail only until Gmail ships)', async () => {
  const radar = await read('apps/mobile/app/(tabs)/radar.tsx');
  assert.match(radar, /Connect your calendar and it watches that too/);
  assert.doesNotMatch(radar, /or email|Outlook Mail/, 'mail promises need an AI route production does not have (email_signal_extraction)');
  const store = JSON.parse(await read('apps/mobile/store/app-store.json'));
  assert.doesNotMatch(store.description, /who you owe a reply/, 'reply-owed flags come from mail extraction, which has no approved route');
  const errors = await read('apps/mobile/src/api/errors.ts');
  assert.doesNotMatch(errors, /You can connect an Outlook calendar/, 'a Google failure never offers Outlook, which needs its own production keys');
});

// Members' minutes reset on the 1st (utcPeriodKey, UTC), not on the day a member is billed.
test('no screen, email, page or store text says minutes reset on a billing month', async () => {
  const folders = ['apps/mobile/app', 'apps/mobile/src', 'apps/mobile/store', 'apps/mobile/public', 'services/api/src',
    ...(await readdir(join(root, 'packages'))).map((name) => `packages/${name}/src`)];
  const files = [];
  for (const folder of folders) {
    for (const entry of await readdir(join(root, folder), { recursive: true, withFileTypes: true })) {
      if (entry.isFile() && /\.(tsx?|mjs|json|html|md|txt)$/.test(entry.name)) files.push(join(entry.parentPath, entry.name));
    }
  }
  assert.ok(files.some((file) => file.endsWith('LiveCallSession.tsx')), 'the live call screen was not read');
  const wrong = [];
  for (const file of files) if (/billing[\s-]+month/i.test(await readFile(file, 'utf8'))) wrong.push(file.slice(root.length));
  assert.deepEqual(wrong, []);
});
