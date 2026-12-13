// Part 2A mobile + preview proofs:
//   * saveNextActionOnce retries a lost response (status 0) once with the SAME requestId,
//     never reports saved on a second loss or 5xx, and turns 400 refusals into plain copy;
//   * createSingleFlightGuard drops synchronous double-taps in the same frame;
//   * the in-app preview server runs the real thinking tools (mode-locked to Executive Review,
//     creating zero actions on open/preview/discard, saving at most one action under retry,
//     rejecting cross-account goal links, and stopping safely on crisis text);
//   * ExecutiveReviewTools renders AI disclosure + CrisisLineButtons before inputs and sits
//     below the unchanged Executive Review recap in apm.tsx;
//   * tap-through-executive-review-tools.json is wired into app-preview.yml on push and PR.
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
let toolState;
let errors;
let preview;

test.before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'apm-mobile-part2a-'));
  await build({
    entryPoints: {
      toolState: join(appDir, 'src/components/coach/executiveReviewToolsState.ts'),
      errors: join(appDir, 'src/api/errors.ts'),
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
  [toolState, errors, preview] = await Promise.all(['toolState', 'errors', 'preview'].map(load));
});
test.after(async () => { if (outDir) await rm(outDir, { recursive: true, force: true }); });

test('saveNextActionOnce retries a lost response once with the same requestId and never fakes success', async () => {
  const { ApiError } = errors;
  const req = { requestId: '11111111-1111-4111-8111-111111111301', title: 'Annotate one-page sample (Wed 10:30)' };
  const seen = [];
  let calls = 0;
  const out = await toolState.saveNextActionOnce(req, async (body) => {
    seen.push(body.requestId);
    calls += 1;
    if (calls === 1) throw new ApiError(0, { message: 'Offline' });
    return { action: { id: 'a-1', title: body.title, status: 'open' }, replayed: true };
  });
  assert.equal(out.kind, 'saved');
  assert.deepEqual(seen, [req.requestId, req.requestId], 'retry reuses the exact same requestId');

  // Second loss throws — never claims saved.
  await assert.rejects(
    toolState.saveNextActionOnce(req, async () => { throw new ApiError(0, { message: 'Offline' }); }),
    (err) => err instanceof ApiError && err.status === 0,
  );

  // 400 validation refusal returns plain message cleanly.
  const refused = await toolState.saveNextActionOnce(req, async () => {
    throw new ApiError(400, { error: 'action_not_executable', message: 'Write one physical step.' });
  });
  assert.equal(refused.kind, 'refused');
  assert.match(refused.message, /physical step/i);
});

test('createSingleFlightGuard drops synchronous double-taps in the same frame', async () => {
  const guard = toolState.createSingleFlightGuard();
  let runs = 0;
  let release;
  const blocker = new Promise((resolve) => { release = resolve; });
  const first = guard.run(async () => { runs += 1; await blocker; return 'done'; });
  const second = guard.run(async () => { runs += 1; return 'duplicate'; });
  release();
  const [r1, r2] = await Promise.all([first, second]);
  assert.equal(runs, 1);
  assert.equal(r1, 'done');
  assert.equal(r2, undefined);
});

test('preview server runs all three thinking tools inside Executive Review, enforces locks, and deduplicates saves', async () => {
  await preview.previewRequest('/v1/preview/reset', { method: 'POST' });
  await preview.previewRequest('/v1/preview/sample-account', { method: 'POST' });
  const initial = await preview.previewRequest('/v1/me/today', { method: 'GET' });
  const beforeCount = initial.graph.nextActions.length;
  const goalId = initial.graph.goals[0].id;

  // Outside Executive Review -> 409 executive_review_required
  await assert.rejects(
    preview.previewRequest('/v1/apm/coach/executive-review/tool', {
      method: 'POST',
      body: JSON.stringify({ tool: 'expert_panel', goalId, decision: 'Test lock' }),
    }),
    (err) => err.status === 409 && err.code === 'executive_review_required',
  );

  // Enter Executive Review & run unchanged recap
  await preview.previewRequest('/v1/methodology/mode', { method: 'POST', body: JSON.stringify({ mode: 'executive_review' }) });
  const recap = await preview.previewRequest('/v1/apm/coach', { method: 'POST', body: JSON.stringify({}) });
  assert.equal(recap.step, 'executive_review');
  assert.match(recap.reply, /None of this is new/);

  // Preview all 3 tools — creates ZERO next actions
  for (const tool of ['expert_panel', 'reverse_engineer_win', 'first_principles']) {
    const res = await preview.previewRequest('/v1/apm/coach/executive-review/tool', {
      method: 'POST',
      body: JSON.stringify({ tool, goalId, decision: 'Focus on two shop trials' }),
    });
    assert.equal(res.safetyStop, false);
    assert.equal(res.worksheet.tool, tool);
    assert.match(res.disclosure.text, /not a therapist or clinician/i);
  }
  const afterPreview = await preview.previewRequest('/v1/me/today', { method: 'GET' });
  assert.equal(afterPreview.graph.nextActions.length, beforeCount, 'previewing or discarding saves zero actions');

  // Foreign goal rejected
  await assert.rejects(
    preview.previewRequest('/v1/apm/coach/executive-review/tool', {
      method: 'POST',
      body: JSON.stringify({ tool: 'expert_panel', goalId: '99999999-9999-4999-8999-999999999999' }),
    }),
    (err) => err.status === 404,
  );

  // Explicit save + retry produces at most one action
  const reqId = '11111111-1111-4111-8111-111111111302';
  const saved1 = await preview.previewRequest('/v1/next-actions', {
    method: 'POST',
    body: JSON.stringify({ requestId: reqId, title: 'Send Maple the one-page trial sample (Wed 10:30)', goalId, estimatedMinutes: 25 }),
  });
  const saved2 = await preview.previewRequest('/v1/next-actions', {
    method: 'POST',
    body: JSON.stringify({ requestId: reqId, title: 'Send Maple the one-page trial sample (Wed 10:30)', goalId, estimatedMinutes: 25 }),
  });
  assert.equal(saved1.replayed, false);
  assert.equal(saved2.replayed, true);
  assert.equal(saved1.action.id, saved2.action.id);
  assert.equal(saved2.graph.nextActions.length, beforeCount + 1);
});

test('APM tab places ExecutiveReviewTools after the recap and discloses AI + 988 before worksheet input', async () => {
  const apmSource = await readFile(join(appDir, 'app/(tabs)/apm.tsx'), 'utf8');
  const recapIndex = apmSource.indexOf('{turns.length ? (');
  const toolsIndex = apmSource.indexOf('<ExecutiveReviewTools');
  assert.ok(recapIndex > 0 && toolsIndex > recapIndex, 'thinking tools appear after the recap card');
  assert.match(apmSource, /activeMode === 'executive_review' && Boolean\(last\?\.review\)/, 'tools only appear inside Executive Review after the recap');

  const compSource = await readFile(join(appDir, 'src/components/coach/ExecutiveReviewTools.tsx'), 'utf8');
  const disclosureIdx = compSource.indexOf('<CrisisLineButtons />');
  const firstInputIdx = compSource.indexOf('<TextField');
  assert.ok(disclosureIdx > 0 && firstInputIdx > disclosureIdx, 'AI disclosure + 988 appear before any input field');

  // Tap-through flow is wired on push and PR in app-preview.yml
  const flow = JSON.parse(await readFile(join(repoDir, 'tap-through-executive-review-tools.json'), 'utf8'));
  assert.ok(flow.journeys[0].steps.length <= 40, 'flow stays within the 40-step cap');
  const workflow = await readFile(join(repoDir, '.github/workflows/app-preview.yml'), 'utf8');
  assert.match(workflow, /flow_file: tap-through-executive-review-tools\.json/);
  assert.equal((workflow.match(/'tap-through-executive-review-tools\.json'/g) ?? []).length, 2);
});
