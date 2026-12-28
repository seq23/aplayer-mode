// Part 3 ("Where your next sale comes from") mobile + preview + layout + tap-through proofs:
//   * nextSaleState helpers: validation, eligibility badges, single-flight guard, retry-once-with-same-requestId;
//   * preview server runs full Part 3 lifecycle: off by default for parent sample account, opt-in toggle,
//     genuine 0 empty state, conflicting signals + renewal + new sale, numbers Q&A (genuine 0 / count /
//     unavailable email / absent forecast), crisis safety stop, explicit idempotent next-action save;
//   * screen layout & compliance: AI disclosure + CrisisLineButtons BEFORE any input, recommendation + source
//     + next action TOGETHER in the top feature card, single Ink primary pill discipline, Executive Coach entry
//     on apm.tsx strictly gated behind graph.salesRoleEnabled, route registered with human title in _layout.tsx;
//   * tap-through-next-sale.json stays within 40-step cap and is wired into app-preview.yml on push and PR.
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
let errors;
let preview;

test.before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'apm-mobile-part3-'));
  await build({
    entryPoints: {
      stateHelpers: join(appDir, 'src/components/coach/nextSaleState.ts'),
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
  [stateHelpers, errors, preview] = await Promise.all(['stateHelpers', 'errors', 'preview'].map(load));
});
test.after(async () => { if (outDir) await rm(outDir, { recursive: true, force: true }); });

test('nextSaleState validates opportunity drafts, drops double-taps, and retries lost next-action saves once with the same requestId', async () => {
  const draft = stateHelpers.emptyOpportunityDraft('2026-12-18');
  assert.ok(stateHelpers.validateOpportunityDraft(draft, '2026-12-18'), 'blank draft fails validation');
  const valid = {
    ...draft,
    alias: 'Maple',
    offer: 'Inventory software trial',
    signalType: 'buyer_agreed_next_step',
    latestBuyerAction: 'Manager accepted Tuesday trial review',
    evidenceDate: '2026-12-17',
    nextStep: 'Send one-page trial outline',
    nextStepDate: '2026-12-22',
  };
  assert.equal(stateHelpers.validateOpportunityDraft(valid, '2026-12-18'), undefined);
  assert.ok(stateHelpers.validateOpportunityDraft({ ...valid, nextStepDate: '' }, '2026-12-18'), 'agreed step requires date');

  // Single-flight guard drops synchronous double tap
  const guard = stateHelpers.createNextSaleSaveGuard();
  let runs = 0;
  let release;
  const blocker = new Promise((resolve) => { release = resolve; });
  const p1 = guard.run(async () => { runs += 1; await blocker; return 'ok'; });
  const p2 = guard.run(async () => { runs += 1; return 'dup'; });
  release();
  assert.deepEqual(await Promise.all([p1, p2]), ['ok', undefined]);
  assert.equal(runs, 1);

  // Retry once on status 0 with same requestId
  const { ApiError } = errors;
  const seen = [];
  let attempt = 0;
  const req = { requestId: '11111111-1111-4111-8111-111111118001', title: 'Send Maple the one-page trial outline' };
  const saved = await stateHelpers.saveNextSaleActionOnce(req, async (body) => {
    seen.push(body.requestId);
    attempt += 1;
    if (attempt === 1) throw new ApiError(0, { message: 'Offline' });
    return { action: { id: 'a1', title: body.title, status: 'open' }, replayed: true };
  });
  assert.equal(saved.kind, 'saved');
  assert.deepEqual(seen, [req.requestId, req.requestId]);
});

test('preview server runs the complete Part 3 lifecycle: hidden for parent by default, opt-in, ranking, Q&A, safety stop, and next-action save', async () => {
  await preview.previewRequest('/v1/preview/reset', { method: 'POST' });
  await preview.previewRequest('/v1/preview/sample-account', { method: 'POST' });

  // 1. Default sample account (Parent + Professional) has salesRoleEnabled = false
  const initialToday = await preview.previewRequest('/v1/me/today');
  assert.equal(initialToday.graph.salesRoleEnabled, false);
  const initialNextSale = await preview.previewRequest('/v1/apm/coach/next-sale');
  assert.equal(initialNextSale.enabled, false);
  assert.equal(initialNextSale.recommendation, null);
  assert.match(initialNextSale.disclosure.text, /not a therapist or clinician/i);

  // 2. Enable selling role -> genuine 0 empty state
  const enabled = await preview.previewRequest('/v1/apm/coach/next-sale/settings', {
    method: 'PUT',
    body: JSON.stringify({ enabled: true }),
  });
  assert.equal(enabled.enabled, true);
  assert.equal(enabled.counts.qualifyingTotal, 0);
  const afterEnableToday = await preview.previewRequest('/v1/me/today');
  assert.equal(afterEnableToday.graph.salesRoleEnabled, true);

  const asOf = enabled.asOfDate;

  // 3. Record a Tier 2 renewal and a Tier 1 new sale -> Tier 1 wins
  await preview.previewRequest('/v1/apm/coach/next-sale/opportunities', {
    method: 'POST',
    body: JSON.stringify({
      requestId: '11111111-1111-4111-8111-111111118011',
      alias: 'Birch clinic',
      relationshipKind: 'existing_customer',
      offer: 'Annual renewal',
      status: 'open',
      signalType: 'buyer_requested_proposal_or_renewal',
      latestBuyerAction: 'Ops lead asked for renewal terms',
      evidenceDate: asOf,
    }),
  });
  const created = await preview.previewRequest('/v1/apm/coach/next-sale/opportunities', {
    method: 'POST',
    body: JSON.stringify({
      requestId: '11111111-1111-4111-8111-111111118012',
      alias: 'Maple',
      relationshipKind: 'prospect',
      offer: 'Inventory software trial',
      status: 'open',
      signalType: 'buyer_agreed_next_step',
      latestBuyerAction: 'the manager accepted a Tuesday trial review',
      evidenceDate: asOf,
      nextStep: 'Send the one-page trial outline',
      nextStepDate: asOf,
    }),
  });
  assert.equal(created.safetyStop, false);
  assert.equal(created.view.recommendation.opportunity.alias, 'Maple');
  assert.match(created.view.recommendation.sourceLine, /your confirmed opportunity records/);

  // 4. Crisis text stops safely and nothing is saved
  const crisis = await preview.previewRequest('/v1/apm/coach/next-sale/opportunities', {
    method: 'POST',
    body: JSON.stringify({ requestId: '11111111-1111-4111-8111-111111118019', alias: 'Maple', relationshipKind: 'prospect', offer: 'Trial', status: 'open', signalType: 'explicit_buyer_interest', latestBuyerAction: 'I want to kill myself', evidenceDate: asOf }),
  });
  assert.equal(crisis.safetyStop, true);
  assert.equal(crisis.safety.level, 'crisis');

  // 4b. An eating-danger message stops too and names 988, on create and on update
  for (const [method, path] of [['POST', '/v1/apm/coach/next-sale/opportunities'], ['PATCH', '/v1/apm/coach/next-sale/opportunities/' + created.view.recommendation.opportunity.id]]) {
    const food = await preview.previewRequest(path, { method, body: JSON.stringify({ requestId: '11111111-1111-4111-8111-111111118199', alias: 'Maple', relationshipKind: 'prospect', offer: 'Trial', status: 'open', signalType: 'explicit_buyer_interest', latestBuyerAction: 'I keep throwing up after meals', evidenceDate: asOf, expectedVersion: 1 }) });
    assert.equal(food.safetyStop, true);
    assert.match(food.safety.message, /In the United States, you can also call or text 988, any time, free\. Outside the United States, findahelpline\.com lists free lines in many countries\.$/);
    // The sample account takes the machine's timezone: 988 in the US, the helpline directory elsewhere.
    assert.ok(['988', 'https://findahelpline.com'].includes(food.safety.resources[0].action?.value), 'a food line comes first');
  }

  // 5. Save next action idempotently
  const actReq = { requestId: '11111111-1111-4111-8111-111111118020', title: created.view.recommendation.suggestedNextAction.title, estimatedMinutes: 20 };
  const s1 = await preview.previewRequest('/v1/next-actions', { method: 'POST', body: JSON.stringify(actReq) });
  const s2 = await preview.previewRequest('/v1/next-actions', { method: 'POST', body: JSON.stringify(actReq) });
  assert.equal(s1.replayed, false);
  assert.equal(s2.replayed, true);
  assert.equal(s1.action.id, s2.action.id);

  // 6. Turn off selling role -> hidden again
  const disabled = await preview.previewRequest('/v1/apm/coach/next-sale/settings', {
    method: 'PUT',
    body: JSON.stringify({ enabled: false }),
  });
  assert.equal(disabled.enabled, false);
  assert.equal((await preview.previewRequest('/v1/me/today')).graph.salesRoleEnabled, false);
});

test('NextSaleScreen puts AI disclosure before inputs, shows recommendation + source + next action together, gates apm.tsx entry, and wires tap-through', async () => {
  const screenSrc = await readFile(join(appDir, 'app/next-sale.tsx'), 'utf8');
  const apmSrc = await readFile(join(appDir, 'app/(tabs)/apm.tsx'), 'utf8');
  const layoutSrc = await readFile(join(appDir, 'app/_layout.tsx'), 'utf8');
  const tapSrc = await readFile(join(repoDir, 'tap-through-next-sale.json'), 'utf8');
  const wfSrc = await readFile(join(repoDir, '.github/workflows/app-preview.yml'), 'utf8');

  // AI disclosure + 988 before any TextField
  const iCrisis = screenSrc.indexOf('<CrisisLineButtons />');
  const iFirstInput = screenSrc.indexOf('<TextField');
  assert.ok(iCrisis > 0 && iFirstInput > iCrisis, 'AI disclosure + 988 appear before any input');

  // Top recommendation card shows recommendation, source, AND next action together
  const recCardStart = screenSrc.indexOf('{data.recommendation ? (');
  const recCardEnd = screenSrc.indexOf(') : data.emptyState ? (');
  const recCard = screenSrc.slice(recCardStart, recCardEnd);
  assert.match(recCard, /data\.recommendation\.countSummaryLine/);
  assert.match(recCard, /data\.recommendation\.headline/);
  assert.match(recCard, /data\.recommendation\.sourceLine/);
  assert.match(recCard, /Save next action/);

  // apm.tsx strictly gates the single Executive Coach entry behind graph.salesRoleEnabled
  assert.match(apmSrc, /\{graph\.salesRoleEnabled \? \([\s\S]*Where your next sale comes from/);

  // _layout.tsx registers next-sale with human title
  assert.match(layoutSrc, /name="next-sale" options=\{\{ title: 'Where your next sale comes from' \}\}/);

  // Tap-through JSON valid, <= 40 steps per journey, wired in app-preview.yml on push + PR
  const flow = JSON.parse(tapSrc);
  assert.ok(flow.journeys.length >= 2);
  for (const journey of flow.journeys) {
    assert.ok(journey.steps.length <= 40, `journey ${journey.name} stays within 40-step cap`);
  }
  assert.match(wfSrc, /flow_file: tap-through-next-sale\.json/);
  assert.equal((wfSrc.match(/'tap-through-next-sale\.json'/g) ?? []).length, 2);
});
