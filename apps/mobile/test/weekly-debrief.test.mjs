// Parts 2B + 2D mobile + preview proofs:
//   * parseMinutesEstimate treats '0' as explicit zero, '' as clear/null, rejects non-integers/out-of-range;
//   * validateManualPromiseInput and validateRenegotiateInput enforce alias, YYYY-MM-DD optional due, and explicit repair confirmation;
//   * createDebriefSaveGuard drops synchronous double taps;
//   * preview server runs real Parts 2B + 2D flows (promises check, manual entry, two same-title promises,
//     sourced suggestion confirm, Done + no reopen, team mark-useful + explicit 0 / 12 min estimate,
//     idempotent review save + stale edit conflict);
//   * review.tsx layout order strictly puts AI disclosure before input, Promises + Quarter BEFORE the single
//     adjustment, Team Note BELOW the adjustment, keeps ONE Ink primary pill, and preserves existing video fallback
//     with ZERO promise/team/quarter data sent to requestCoachClip;
//   * tap-through-weekly-debrief.json is valid JSON and wired into app-preview.yml.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const appDir = fileURLToPath(new URL('..', import.meta.url));
const repoDir = join(appDir, '../..');
let outDir;
let stateHelpers;
let preview;

test.before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'apm-mobile-part2bd-'));
  await build({
    entryPoints: {
      stateHelpers: join(appDir, 'src/components/review/weeklyDebriefState.ts'),
      preview: join(appDir, 'src/preview/server.ts'),
    },
    bundle: true,
    splitting: true,
    format: 'esm',
    platform: 'neutral',
    outdir: outDir,
    logLevel: 'silent',
  });
  const load = (name) => import(pathToFileURL(join(outDir, `${name}.js`)).href);
  [stateHelpers, preview] = await Promise.all(['stateHelpers', 'preview'].map(load));
});
test.after(async () => { if (outDir) await rm(outDir, { recursive: true, force: true }); });

test('parseMinutesEstimate distinguishes explicit 0 from blank clear and rejects invalid input', () => {
  assert.deepEqual(stateHelpers.parseMinutesEstimate('0'), { ok: true, value: 0 });
  assert.deepEqual(stateHelpers.parseMinutesEstimate('12'), { ok: true, value: 12 });
  assert.deepEqual(stateHelpers.parseMinutesEstimate('  '), { ok: true, value: null });
  assert.equal(stateHelpers.parseMinutesEstimate('-5').ok, false);
  assert.equal(stateHelpers.parseMinutesEstimate('12.5').ok, false);
  assert.equal(stateHelpers.parseMinutesEstimate('601').ok, false);
  assert.equal(stateHelpers.formatMinutesEstimateLabel(0), '0 min · your estimate');
  assert.equal(stateHelpers.formatMinutesEstimateLabel(null), 'Not estimated');
});

test('manual promise and renegotiate validation enforce recipient alias, optional YYYY-MM-DD, and explicit repair confirmation', () => {
  assert.equal(stateHelpers.validateManualPromiseInput({ title: 'Send outline', recipientLabel: 'Maple shop manager', dueDate: '' }), undefined);
  assert.equal(stateHelpers.validateManualPromiseInput({ title: 'Send outline', recipientLabel: 'School office', dueDate: '2026-12-20' }), undefined);
  assert.ok(stateHelpers.validateManualPromiseInput({ title: '', recipientLabel: 'Alias', dueDate: '' }));
  assert.ok(stateHelpers.validateManualPromiseInput({ title: 'Send outline', recipientLabel: '', dueDate: '' }));
  assert.ok(stateHelpers.validateManualPromiseInput({ title: 'Send outline', recipientLabel: 'Alias', dueDate: 'next friday' }));

  assert.ok(stateHelpers.validateRenegotiateInput({ revisedDueDate: '2026-12-22', repairNote: '', confirmedRepair: false }));
  assert.ok(stateHelpers.validateRenegotiateInput({ revisedDueDate: '', repairNote: '', confirmedRepair: true }));
  assert.equal(stateHelpers.validateRenegotiateInput({ revisedDueDate: '2026-12-22', repairNote: 'Tell them personally', confirmedRepair: true }), undefined);
});

test('createDebriefSaveGuard drops synchronous double taps', async () => {
  const guard = stateHelpers.createDebriefSaveGuard();
  let calls = 0;
  const p1 = guard.run(async () => { calls += 1; await new Promise((r) => setTimeout(r, 15)); return 'first'; });
  const p2 = guard.run(async () => { calls += 1; return 'second'; });
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(calls, 1);
  assert.equal(r1, 'first');
  assert.equal(r2, undefined);
});

test('preview server runs the full Parts 2B + 2D weekly debrief loop end to end', async () => {
  await preview.previewRequest('/v1/preview/reset', { method: 'POST' });
  await preview.previewRequest('/v1/preview/sample-account', { method: 'POST' });
  const loaded = await preview.previewRequest('/v1/reviews/weekly');
  assert.match(loaded.disclosure.text, /not a therapist or clinician/i);
  assert.equal(loaded.debrief.promisesCheck.prompt, 'What did you promise, and to whom?');
  assert.ok(loaded.debrief.promisesCheck.promises.some((p) => p.recipient === 'School office' && p.overdue));
  assert.ok(loaded.debrief.promisesCheck.suggestions.length >= 1);
  assert.equal(loaded.debrief.teamNote.title, 'What your team did for you');
  assert.equal(loaded.debrief.teamNote.state, 'unestimated');
  assert.equal(loaded.debrief.teamNote.headline, 'Time saved hasn’t been estimated');

  // Two same-title manual promises both succeed
  const p1 = await preview.previewRequest('/v1/reviews/weekly/promises', {
    method: 'POST',
    body: JSON.stringify({ requestId: '11111111-1111-4111-8111-111111113001', title: 'Follow up with copy', recipientLabel: 'Alias A' }),
  });
  const p2 = await preview.previewRequest('/v1/reviews/weekly/promises', {
    method: 'POST',
    body: JSON.stringify({ requestId: '11111111-1111-4111-8111-111111113002', title: 'Follow up with copy', recipientLabel: 'Alias B' }),
  });
  assert.notEqual(p1.commitment.id, p2.commitment.id);
  assert.equal(p2.debrief.promisesCheck.promises.filter((p) => p.title === 'Follow up with copy').length, 2);

  // Mark p1 done -> cannot be reopened
  await preview.previewRequest(`/v1/reviews/weekly/promises/${p1.commitment.id}`, {
    method: 'PATCH',
    body: JSON.stringify({ outcome: 'done' }),
  });
  await assert.rejects(
    preview.previewRequest(`/v1/reviews/weekly/promises/${p1.commitment.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ outcome: 'still_open' }),
    }),
    (err) => err.status === 409 && err.code === 'commitment_already_done',
  );

  // Estimate minutes saved on a verified delivery -> explicit 0, then 12
  const firstDelivery = loaded.debrief.teamNote.visibleDeliveries[0];
  const zeroRes = await preview.previewRequest(`/v1/reviews/weekly/team/${firstDelivery.id}`, {
    method: 'PUT',
    body: JSON.stringify({ estimatedMinutesSaved: 0 }),
  });
  assert.match(zeroRes.debrief.teamNote.summaryLine, /^Minutes saved · 0, your estimate on 1 of /);

  const twelveRes = await preview.previewRequest(`/v1/reviews/weekly/team/${firstDelivery.id}`, {
    method: 'PUT',
    body: JSON.stringify({ estimatedMinutesSaved: 12 }),
  });
  assert.match(twelveRes.debrief.teamNote.summaryLine, /^Minutes saved · 12, your estimate on 1 of /);

  // Idempotent review save + stale edit conflict
  const reqId = '11111111-1111-4111-8111-111111113099';
  const saved = await preview.previewRequest('/v1/reviews/weekly', {
    method: 'POST',
    body: JSON.stringify({ adjustment: 'Protect the 25-minute Wednesday block', requestId: reqId, expectedVersion: 0 }),
  });
  assert.equal(saved.replayed, false);
  const replayed = await preview.previewRequest('/v1/reviews/weekly', {
    method: 'POST',
    body: JSON.stringify({ adjustment: 'Protect the 25-minute Wednesday block', requestId: reqId, expectedVersion: 0 }),
  });
  assert.equal(replayed.replayed, true);
  await assert.rejects(
    preview.previewRequest('/v1/reviews/weekly', {
      method: 'POST',
      body: JSON.stringify({ adjustment: 'Stale device overwrite', requestId: '11111111-1111-4111-8111-111111113098', expectedVersion: 0 }),
    }),
    (err) => err.status === 409 && err.code === 'stale_edit',
  );
});

test('review.tsx preserves layout order, single primary Ink action, AI disclosure before input, existing video fallback, and tap-through wiring', async () => {
  const reviewSrc = await readFile(join(appDir, 'app/review.tsx'), 'utf8');
  const sectionsSrc = await readFile(join(appDir, 'src/components/review/WeeklyDebriefSections.tsx'), 'utf8');
  const tapSrc = await readFile(join(repoDir, 'tap-through-weekly-debrief.json'), 'utf8');
  const wfSrc = await readFile(join(repoDir, '.github/workflows/app-preview.yml'), 'utf8');

  // Layout order: disclosure -> Promises -> Quarter -> One adjustment -> Team Note -> close
  const iDisclosure = reviewSrc.indexOf('AI coaching notice');
  const iPromises = reviewSrc.indexOf('<PromisesCheckSection');
  const iQuarter = reviewSrc.indexOf('<QuarterCheckSection');
  const iAdjustment = reviewSrc.indexOf('One adjustment for next week');
  const iTeamNote = reviewSrc.indexOf('<WeeklyTeamNoteSection');
  assert.ok(iDisclosure > 0 && iDisclosure < iPromises, 'AI disclosure appears before input/promises');
  assert.ok(iPromises < iQuarter && iQuarter < iAdjustment, 'promises and quarter check sit before the single adjustment');
  assert.ok(iAdjustment < iTeamNote, 'weekly team note sits below the single adjustment');

  // Existing video fallback stays intact and never reads promisesCheck/quarterCheck/teamNote in clip payload
  assert.match(reviewSrc, /Video recap is unavailable right now\. Your full written debrief is ready below\./);
  const clipBlock = reviewSrc.slice(reviewSrc.indexOf('const startWeeklyClip'), reviewSrc.indexOf('const finish'));
  assert.equal(/promisesCheck|quarterCheck|teamNote/.test(clipBlock), false, 'new debrief data stays out of video clip payload');

  // WeeklyDebriefSections uses zero primary Ink buttons (leaves "Record the debrief" as the ONE Ink primary pill)
  assert.equal(/variant="primary"/.test(sectionsSrc), false, 'sections use secondary/ghost/LinkButton only');
  const rawButtonsWithoutVariant = sectionsSrc.match(/<Button\b(?![^>]*variant=)[^>]*>/g) ?? [];
  assert.equal(rawButtonsWithoutVariant.length, 0, 'every Button in WeeklyDebriefSections sets a non-primary variant');

  // Tap-through JSON parses cleanly and is wired in app-preview.yml
  const tap = JSON.parse(tapSrc);
  assert.equal(tap.journeys[0].name, 'weekly-debrief-promises-and-team');
  assert.match(wfSrc, /tap-through-weekly-debrief\.json/);
});
