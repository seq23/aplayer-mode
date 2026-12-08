// Native 1-tap in-app review prompt (src/ratingPrompt.ts): triggers, 90-day cooldown,
// never on first app open, silent failure paths, and screen wiring.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const appDir = fileURLToPath(new URL('..', import.meta.url));
const outDir = await mkdtemp(join(tmpdir(), 'apm-rating-prompt-'));
await build({
  entryPoints: { ratingPrompt: join(appDir, 'src/ratingPrompt.ts') },
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  outdir: outDir,
  logLevel: 'silent',
});
const {
  askForRating,
  FIRST_DAY_MS,
  isCompletedCindyCall,
  ratingState,
  REVIEW_COOLDOWN_MS,
} = await import(pathToFileURL(join(outDir, 'ratingPrompt.js')).href);
test.after(() => rm(outDir, { recursive: true, force: true }));

function memoryStore(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    get: (key) => data.get(key) ?? null,
    set: (key, value) => { data.set(key, value); },
  };
}

function sheet({ available = true, availableThrows = false, reviewThrows = false } = {}) {
  const calls = [];
  return {
    calls,
    isAvailableAsync: async () => {
      calls.push('isAvailable');
      if (availableThrows) throw new Error('availability check failed');
      return available;
    },
    requestReview: async () => {
      calls.push('requestReview');
      if (reviewThrows) throw new Error('review sheet failed');
    },
  };
}

const day0 = new Date('2026-12-08T12:00:00Z');
const later = (ms) => new Date(day0.getTime() + ms);

test('never on first open / first day, then asks once and enforces 90-day cooldown across restarts', async () => {
  const store = memoryStore();
  let state = ratingState(store);
  await state.firstOpenedAt(day0);
  const s = sheet();

  assert.equal(await askForRating({ state, sheet: s }, later(FIRST_DAY_MS - 1)), 'first-day');
  assert.deepEqual(s.calls, []);

  assert.equal(await askForRating({ state, sheet: s }, later(FIRST_DAY_MS)), 'asked');
  assert.deepEqual(s.calls, ['isAvailable', 'requestReview']);

  // App restart with same persisted store: blocked for 90 days.
  state = ratingState(store);
  assert.equal(
    await askForRating({ state, sheet: s }, later(FIRST_DAY_MS + REVIEW_COOLDOWN_MS - 1)),
    'cooldown',
  );
  assert.deepEqual(s.calls, ['isAvailable', 'requestReview']);

  // Once 90 days have elapsed, eligible again.
  assert.equal(
    await askForRating({ state, sheet: s }, later(FIRST_DAY_MS + REVIEW_COOLDOWN_MS)),
    'asked',
  );
  assert.deepEqual(s.calls, ['isAvailable', 'requestReview', 'isAvailable', 'requestReview']);
});

test('first open timestamp is recorded once; later opens never move it', async () => {
  const state = ratingState(memoryStore());
  assert.equal((await state.firstOpenedAt(day0)).toISOString(), day0.toISOString());
  assert.equal((await state.firstOpenedAt(later(5 * FIRST_DAY_MS))).toISOString(), day0.toISOString());
});

test('first win on a fresh install counts as day one, not as a reason to ask', async () => {
  const state = ratingState(memoryStore());
  const s = sheet();
  assert.equal(await askForRating({ state, sheet: s }, day0), 'first-day');
  assert.deepEqual(s.calls, []);
});

test('when StoreReview.isAvailableAsync() is false, fails silently and does not burn the 90-day cooldown', async () => {
  const store = memoryStore();
  const state = ratingState(store);
  await state.firstOpenedAt(day0);

  assert.equal(await askForRating({ state, sheet: sheet({ available: false }) }, later(2 * FIRST_DAY_MS)), 'unavailable');
  assert.equal(await state.lastAskedAt(), null);

  // Later when native sheet becomes available, it still asks.
  const s = sheet({ available: true });
  assert.equal(await askForRating({ state, sheet: s }, later(3 * FIRST_DAY_MS)), 'asked');
  assert.deepEqual(s.calls, ['isAvailable', 'requestReview']);
});

test('when StoreReview.isAvailableAsync() throws, fails silently without burning cooldown', async () => {
  const state = ratingState(memoryStore());
  await state.firstOpenedAt(day0);

  assert.equal(
    await askForRating({ state, sheet: sheet({ availableThrows: true }) }, later(2 * FIRST_DAY_MS)),
    'failed',
  );
  assert.equal(await state.lastAskedAt(), null);
});

test('when requestReview() or storage throws, fails silently and never asks twice in 90 days', async () => {
  const state = ratingState(memoryStore());
  await state.firstOpenedAt(day0);
  const s = sheet({ reviewThrows: true });

  assert.equal(await askForRating({ state, sheet: s }, later(2 * FIRST_DAY_MS)), 'failed');
  assert.equal(await askForRating({ state, sheet: s }, later(3 * FIRST_DAY_MS)), 'cooldown');
  assert.deepEqual(s.calls, ['isAvailable', 'requestReview']);

  const brokenState = {
    firstOpenedAt: async () => { throw new Error('disk full'); },
    lastAskedAt: async () => null,
    markAsked: async () => {},
  };
  assert.equal(await askForRating({ state: brokenState, sheet: sheet() }, later(2 * FIRST_DAY_MS)), 'failed');
});

test('isCompletedCindyCall is true only after a live Cindy Mercer call finishes cleanly', () => {
  for (const endedBy of ['button', 'limit', 'vendor_closed']) {
    assert.equal(
      isCompletedCindyCall({ personaId: 'cindy_mercer', wasLive: true, phase: 'ended', endedBy }),
      true,
      `expected true for endedBy=${endedBy}`,
    );
  }
  // Not Cindy
  assert.equal(isCompletedCindyCall({ personaId: 'marcus_vance', wasLive: true, phase: 'ended', endedBy: 'button' }), false);
  // Never reached live phase
  assert.equal(isCompletedCindyCall({ personaId: 'cindy_mercer', wasLive: false, phase: 'ended', endedBy: 'button' }), false);
  // Error, background, unmount, or safety stop
  for (const endedBy of ['vendor_error', 'background', 'closed', 'safety', undefined]) {
    assert.equal(
      isCompletedCindyCall({ personaId: 'cindy_mercer', wasLive: true, phase: 'ended', endedBy }),
      false,
      `expected false for endedBy=${String(endedBy)}`,
    );
  }
  assert.equal(isCompletedCindyCall({ personaId: 'cindy_mercer', wasLive: true, phase: 'safety_stop', endedBy: 'safety' }), false);
});

test('wired after Cindy live call and morning briefing only, never on first app open, with no review-gating pre-prompt', () => {
  const layout = readFileSync(join(appDir, 'app/_layout.tsx'), 'utf8');
  assert.match(layout, /noteAppOpened\(\)/, 'root layout records first open');
  assert.doesNotMatch(layout, /askForRatingAfterWin/, 'root layout never prompts on app open');

  const liveCall = readFileSync(join(appDir, 'src/components/coach/LiveCallSession.tsx'), 'utf8');
  assert.match(liveCall, /isCompletedCindyCall/, 'live call checks Cindy completion');
  assert.match(liveCall, /askForRatingAfterWin\('cindy_call'\)/, 'live call triggers review after Cindy call');

  const today = readFileSync(join(appDir, 'app/(tabs)/today.tsx'), 'utf8');
  const checkInBlock = today.slice(today.indexOf('const checkIn ='), today.indexOf('const completeItem ='));
  assert.ok(
    checkInBlock.indexOf("askForRatingAfterWin('morning_briefing')") > checkInBlock.indexOf('checkInToday'),
    'morning briefing review ask follows a successful checkInToday',
  );

  const wiredFiles = ['src/ratingPrompt.ts', 'src/askForRating.ts', 'src/components/coach/LiveCallSession.tsx', 'app/(tabs)/today.tsx']
    .map((f) => readFileSync(join(appDir, f), 'utf8'))
    .join('\n');
  assert.doesNotMatch(wiredFiles, /enjoy(ing)? (the )?app|are you happy|rate us 5|5 stars/i);
});
