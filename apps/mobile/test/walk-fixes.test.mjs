// What the 1.0.2 customer walk (24 Dec 2026) found broken or confusing, pinned by behaviour:
//   * a locked row never points at an energy question that is not on the screen;
//   * a member's first week counts only the days she has had;
//   * the privacy screens show words, not ISO timestamps or engine ids;
//   * an ended plan never claims APM still acts, and never says "Day 1 is ready" again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const appDir = fileURLToPath(new URL('..', import.meta.url));
const repoDir = join(appDir, '../..');
const screen = (path) => readFile(join(appDir, path), 'utf8');
let words;
let access;
let planning;

test.before(async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'apm-walk-fixes-'));
  await build({
    entryPoints: {
      words: join(appDir, 'src/content/words.ts'),
      access: join(appDir, 'src/billing/access.ts'),
      planning: join(repoDir, 'packages/planning/src/loop-extras.ts'),
    },
    bundle: true,
    splitting: true,
    format: 'esm',
    platform: 'neutral',
    outdir: outDir,
    logLevel: 'silent',
  });
  const load = (name) => import(pathToFileURL(join(outDir, `${name}.js`)).href);
  [words, access, planning] = await Promise.all(['words', 'access', 'planning'].map(load));
});

test('a locked row names what is really on the screen', async () => {
  const noScore = words.lockedLines(false);
  for (const line of [noScore.item, noScore.rest]) {
    assert.doesNotMatch(line, /energy/);
    assert.ok(line.includes(words.TODAY_COPY.checkInButton), line);
  }
  assert.match(words.lockedLines(true).item, /answer the energy question/);
  const today = await screen('app/(tabs)/today.tsx');
  assert.match(today, /lockedLines\(askScore\)/);
  assert.doesNotMatch(today, /you answer the energy question/);
});

test('a member\'s first week counts only the days she has had', () => {
  const plan = { id: 'p1', goalId: 'g1' };
  const base = { completions: [], diary: [], foreground: { planId: 'p1', label: 'Sleep by 11' } };
  const closed = (...days) => days.map((day) => ({ day, verdict: 'full_day', replans: [] }));
  // Day one, nothing closed yet: nothing is missed, never "0 of 7".
  const dayOne = planning.weeklyDebrief({ ...base, today: '2026-10-08', dayRecords: [], goalPlans: [{ ...plan, startDate: '2026-10-08' }] });
  assert.deepEqual([dayOne.executionScore.of, dayOne.executionScore.unclosed, dayOne.executionScore.percent, dayOne.foregroundFocus.of], [0, 0, 0, 0]);
  assert.equal(dayOne.suggestedAdjustment.reason, 'Your first week is just starting.');
  assert.doesNotMatch(dayOne.friction.join(' '), /did not count|of 7|moved on/);
  // Third day, the first two closed: 2 of 3, and only today is open.
  const third = planning.weeklyDebrief({ ...base, today: '2026-10-10', dayRecords: closed('2026-10-08', '2026-10-09'), completions: [{ day: '2026-10-08', planId: 'p1', role: 'foreground' }, { day: '2026-10-09', planId: 'p1', role: 'foreground' }], goalPlans: [{ ...plan, startDate: '2026-10-08' }] });
  assert.deepEqual([third.executionScore.counted, third.executionScore.of, third.executionScore.percent, third.executionScore.unclosed], [2, 3, 67, 1]);
  assert.doesNotMatch(third.friction.join(' '), /moved on|Monday|Tuesday|Wednesday/);
  // A member of long standing is still read over all seven days.
  const old = planning.weeklyDebrief({ ...base, today: '2026-10-11', dayRecords: [], goalPlans: [{ ...plan, startDate: '2026-09-01' }] });
  assert.deepEqual([old.executionScore.of, old.executionScore.unclosed], [7, 7]);
  assert.ok(old.friction.includes('The foreground moved on 0 of 7 days.'));
});

test('the weekly review says the member\'s own day count', async () => {
  assert.deepEqual(words.debriefLines({ counted: 2, of: 3, percent: 67 }, 1), { title: '2 of 3 days counted (67%)', foreground: 'You did its daily step on 1 of 3 days.' });
  assert.equal(words.debriefLines({ counted: 1, of: 1, percent: 100 }, 1).title, '1 of 1 day counted (100%)');
  assert.equal(words.debriefLines({ counted: 0, of: 0, percent: 0 }, 0).title, 'Your first week is just starting');
  const review = await screen('app/review.tsx');
  assert.match(review, /debriefLines\(debrief\.executionScore/);
  assert.match(review, /recapGoalLine\(debrief\.foregroundFocus\.label, debrief\.executionScore/);
  assert.equal(words.recapGoalLine('Sleep by 11', { of: 0 }, 0), undefined);
  assert.equal(words.recapGoalLine('Sleep by 11', { of: 1 }, 1), 'Main goal: Sleep by 11, completed on 1 of 1 day.');
  assert.equal(words.recapGoalLine('Sleep by 11', { of: 7 }, 4), 'Main goal: Sleep by 11, completed on 4 of 7 days.');
  assert.equal(words.recapGoalLine(undefined, { of: 7 }, 4), undefined);
  assert.doesNotMatch(review, /of 7 days/);
});

test('privacy screens show words, never ISO timestamps or engine ids', async () => {
  assert.doesNotMatch(words.dayWords('2026-12-23T09:26:30.480Z'), /T\d\d:|Z$|\d{4}-\d{2}/);
  assert.match(words.dayWords('2026-12-23T09:26:30.480Z'), /2026/);
  assert.match(words.dayWords('2016-03-01'), /1.*2016|2016.*1/);
  assert.equal(words.dayWords(undefined), '');
  // A birthday with no year is a day and a month, never a year Date invented (2001).
  assert.equal(words.dayWords('03-14', 'en-US'), 'Mar 14');
  assert.equal(words.dayWords('--03-14', 'en-US'), 'Mar 14');
  assert.equal(words.dayWords('02-29', 'en-US'), 'Feb 29');
  assert.equal(words.dayWords('2016-03-01', 'en-US'), 'Mar 1, 2016');
  assert.equal(words.dayWords('March 14', 'en-US'), 'March 14');
  assert.equal(words.idWords(['voice_note_tts', 'live_voice_coaching']), 'voice note tts, live voice coaching');
  assert.equal(words.idWords(undefined), '');
  assert.equal(words.ownerWords('user'), 'You');
  assert.equal(words.ownerWords('Sam'), 'Sam');
  const data = await screen('app/settings/privacy/data.tsx');
  assert.doesNotMatch(data, /value=\{(commitment\.(owner\}|dueAt)|relationship\.(birthday|nextContactAt)|item\.dueAt)/);
  const providers = await screen('app/settings/privacy/providers.tsx');
  assert.doesNotMatch(providers, /(purposes|data_classes_allowed|capabilities) \?\? \[\]\)\.join/);
});

test('an ended or missing plan never claims APM still acts', async () => {
  const idle = (extra) => words.idlePlanLine({ hasPlan: true, status: 'expired', capabilities: [], ...extra });
  assert.match(idle({}), /Your plan has ended\. Nothing runs on its own\./);
  assert.match(idle({ status: 'cancelled' }), /ended/);
  assert.match(idle({ hasPlan: false }), /Choose a plan below/);
  assert.doesNotMatch(idle({ hasPlan: false }), /ended/);
  assert.equal(idle({ status: 'past_due' }), '');
  assert.equal(idle({ status: 'active', capabilities: ['daily_loop'] }), undefined);
  // Sign-up's placeholder row (migration 0044), even from a server that still says hasPlan true.
  assert.match(idle({ plan: 'beta', provider: null, currentPeriodEnd: null }), /Choose a plan below to turn your daily plan on\./);
  assert.match(idle({ plan: 'beta', currentPeriodEnd: '2026-11-01T00:00:00Z' }), /has ended/);
  for (const status of ['active', 'trialing']) assert.doesNotMatch(idle({ status }), /ended/, status);
  const plan = await screen('app/settings/plan.tsx');
  assert.match(plan, /idlePlanLine\(entitlement\) === undefined \? \(/);
});

test('Today says Day 1 only to a new member, and "ended" only when a plan ended', async () => {
  // What sign-up writes for every member who is not allowlisted (migration 0044).
  const signedUp = { userId: 'u', plan: 'beta', status: 'expired', provider: null, currentPeriodEnd: null };
  const lapsedBeta = { ...signedUp, currentPeriodEnd: '2026-11-01T00:00:00Z' };
  const paid = (status) => ({ userId: 'u', plan: 'life_os', status, provider: 'app_store' });
  for (const canBuy of [true, false]) {
    for (const never of [undefined, signedUp]) assert.equal(access.noPlanCopy(canBuy, never).label, 'Day 1 is ready');
    for (const ended of [lapsedBeta, paid('expired'), paid('cancelled')]) assert.equal(access.noPlanCopy(canBuy, ended).label, 'Your plan ended');
    for (const running of [paid('active'), paid('trialing'), { ...lapsedBeta, status: 'active' }]) {
      const copy = access.noPlanCopy(canBuy, running);
      assert.doesNotMatch(`${copy.label} ${copy.title} ${copy.body}`, /Day 1|ended/, `${running.status} ${canBuy}`);
    }
  }
  assert.match(access.noPlanCopy(true, paid('past_due')).title, /payment did not go through/);
  const today = await screen('app/(tabs)/today.tsx');
  assert.match(today, /noPlanCopy\([^;]*, graph\.entitlement\);/);
  assert.doesNotMatch(today, />Day 1 is ready</);
});

test('an unset time never wraps between the clock and AM or PM', async () => {
  const question = await screen('src/components/intake/QuestionView.tsx');
  assert.match(question, /Not set \(\$\{show\(spec\.def\)\.replaceAll\(' ', '\\u00a0'\)\}\?\)/);
});

test('one day is a day, not days', () => {
  const first = planning.weeklyDebrief({ today: '2026-10-08', completions: [], diary: [], foreground: { planId: 'p1', label: 'Sleep by 11' }, dayRecords: [{ day: '2026-10-08', verdict: 'full_day', replans: [] }], goalPlans: [{ id: 'p1', goalId: 'g1', startDate: '2026-10-08' }] });
  assert.equal(first.suggestedAdjustment.reason, 'Your main goal moved on 0 of 1 day.');
  assert.ok(first.friction.includes('The foreground moved on 0 of 1 day.'));
});

// The line under Today's greeting, one test per state an account can be in. Each state is the row the
// server really holds; whether the plan is on comes from the app's own access rule.
const greet = (entitlement, extra = {}) => words.todaySubtitle('Thu', {
  read: true, planOpen: access.hasDailyLoopAccess(entitlement, new Date('2026-12-24T12:00:00Z')), hasGoal: true, recovery: false, entitlement, ...extra,
});
const PROMISES = /plan for today|keeps track|writes your plan/;
const row = (extra) => ({ userId: 'u', plan: 'life_os', provider: 'app_store', ...extra });
const signUpRow = { userId: 'u', plan: 'beta', status: 'expired', provider: null, currentPeriodEnd: null };

test('greeting, no plan yet: one warm line and nothing promised', () => {
  for (const entitlement of [undefined, signUpRow]) {
    for (const hasGoal of [true, false]) {
      assert.equal(greet(entitlement, { hasGoal }), 'Thu · It is good to have you here.');
    }
    assert.doesNotMatch(greet(entitlement, { recovery: true }), PROMISES);
  }
});

test('greeting, trial: the plan is on, so today is ready', () => {
  const trial = { ...signUpRow, status: 'trialing', currentPeriodEnd: '2027-01-07T00:00:00Z' };
  assert.equal(greet(trial), `Thu · ${words.TODAY_COPY.subtitle}`);
  assert.equal(greet(trial, { hasGoal: false }), `Thu · ${words.TODAY_COPY.subtitleNoOs}`);
  assert.equal(greet(trial, { recovery: true }), `Thu · ${words.TODAY_COPY.subtitleRecovery}`);
});

test('greeting, active plan: today is ready', () => {
  assert.equal(greet(row({ status: 'active' })), `Thu · ${words.TODAY_COPY.subtitle}`);
});

test('greeting, payment failed: welcomed back, nothing promised', () => {
  assert.equal(greet(row({ status: 'past_due' })), 'Thu · Welcome back.');
  assert.doesNotMatch(greet(row({ status: 'past_due' }), { recovery: true }), PROMISES);
});

test('greeting, ended plan: welcomed back, nothing promised', () => {
  const ended = [row({ status: 'expired' }), row({ status: 'cancelled' }), { ...signUpRow, currentPeriodEnd: '2026-11-01T00:00:00Z' }, { ...signUpRow, status: 'active', currentPeriodEnd: '2026-11-01T00:00:00Z' }];
  for (const entitlement of ended) assert.equal(greet(entitlement), 'Thu · Welcome back.', entitlement.status);
});

test('greeting, plan state not read: the date alone, never "no plan"', async () => {
  for (const planOpen of [true, false]) {
    for (const hasGoal of [true, false]) assert.equal(greet(undefined, { read: false, planOpen, hasGoal }), 'Thu');
  }
  // Still loading, a failed load or signed out all count as not read on the screen itself.
  const today = await screen('app/(tabs)/today.tsx');
  assert.match(today, /subtitle=\{todaySubtitle\(todayLine\(now, graph\.identity\.timezone\), \{ read: isDurable && \(Boolean\(todayLoop\) \|\| syncStatus === 'ready'\), planOpen: loopOpen,/);
});

test('a locked row after a failed payment says to fix the payment, not to pick a plan', async () => {
  assert.match(words.TODAY_COPY.afterPayment, /^Fix the payment to unlock\./);
  const today = await screen('app/(tabs)/today.tsx');
  assert.match(today, /graph\.entitlement\?\.status === 'past_due' \? TODAY_COPY\.afterPayment : TODAY_COPY\.afterPlan/);
});
