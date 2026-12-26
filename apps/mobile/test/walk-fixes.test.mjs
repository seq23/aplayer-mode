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
  assert.match(idle({}), /Your plan has ended\. Choose a plan below/);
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

test('every saved value the screens show has words of its own', () => {
  const maps = [
    [words.SOURCE_WORDS, ['conversation', 'gmail', 'outlook', 'calendar', 'manual', 'system']],
    [words.KNOWN_WORDS, ['stated', 'observed', 'inferred', 'imported']],
    [words.PROMISE_STATUS_WORDS, ['captured', 'understood', 'prioritized', 'scheduled', 'executed', 'verified', 'closed', 'dismissed', 'corrected', 'deferred']],
    [words.RUN_WORDS, ['claimed', 'verified', 'failed', 'reverted', 'needs_you']],
    [words.RULE_WORDS, ['active', 'paused', 'revoked', 'expired']],
  ];
  for (const [map, values] of maps) {
    for (const value of values) {
      assert.ok(map[value], `${value} has words`);
      assert.notEqual(map[value], value);
      assert.doesNotMatch(map[value], /_/);
    }
  }
  // A check APM has not finished is never called done.
  assert.equal(words.RUN_WORDS.claimed, 'Started');
  assert.equal(words.PROMISE_STATUS_WORDS.executed, 'Done, not yet checked');
});

test('no permission is said as none, never as a level number', () => {
  const labels = { 0: 'Observe', 1: 'Remind', 2: 'Recommend', 3: 'Prepare', 4: 'Approve & execute', 5: 'Autopilot' };
  assert.equal(words.permissionWords(0, labels), 'Not given');
  assert.equal(words.permissionWords(2, labels), 'Recommend');
  assert.equal(words.permissionWords(5, labels), 'Autopilot');
});

test('Autopilot and the permission screen say what things mean for her', async () => {
  const autopilot = await screen('app/settings/autopilot.tsx');
  assert.doesNotMatch(autopilot, /Level \$\{|Level 5 ·|Kill switches|awaiting proof|runtime proof|per-class|action class passes|label="Activation"/);
  assert.doesNotMatch(autopilot, /\{run\.status\}|\{rule\.status\}|: item\.status\}<\/Pill>/);
  assert.match(autopilot, /permissionWords\(permissionLevel, autonomyLabels\)/);
  const autonomy = await screen('app/settings/privacy/autonomy.tsx');
  assert.doesNotMatch(autonomy, /\$\{current\} ·|product ceiling|per-action approval|Live domain permissions/);
  // What the permission screen must say stays said: asked each time at one level, alone and revocable at the top.
  assert.match(autonomy, /still asks you before each action/);
  assert.match(autonomy, /without asking each time, inside the limits you set, until you take that back/);
});

test('the Radar explanation and your data show no engine ids', async () => {
  const why = await screen('app/radar/why.tsx');
  assert.doesNotMatch(why, /Reason rules|Signal confidence|label=\{source\.sourceType\}/);
  assert.match(why, /label="How sure APM is"/);
  const data = await screen('app/settings/privacy/data.tsx');
  assert.doesNotMatch(data, /value=\{[a-zA-Z]+\.provenance\.sourceType\}|\{[a-zA-Z]+\.provenance\.(kind|sourceType)\}<\/Pill>|value=\{commitment\.status\}|label="Pillar"|goal\.health\.replace/);
  const debrief = await screen('src/components/review/WeeklyDebriefSections.tsx');
  assert.match(debrief, /Source: \$\{wordFor\(SOURCE_WORDS, item\.sourceType\)\}/);
  const plan = await screen('app/settings/plan.tsx');
  assert.doesNotMatch(plan, /turns`/);
});

test('Life areas writes saved dates as words', async () => {
  const life = await screen('app/settings/life.tsx');
  assert.match(life, /label="Birthday" value=\{dayWords\(relationship\.birthday\) \|\| 'Not set'\}/);
  for (const field of ['relationship.nextContactAt', 'item.startsAt', 'item.dueAt']) {
    assert.ok(life.includes(`value={dayWords(formatDate(${field}, timezone)) || 'Not set'}`), field);
  }
});

test('a plan that could not be read says so, offers to try again, and is never guessed', async () => {
  assert.equal(words.planWaitingWords(false), 'Loading your plan…');
  assert.equal(words.planWaitingWords(true), 'Your plan could not be read');
  const plan = await screen('app/settings/plan.tsx');
  assert.match(plan, /entitlement\?\.displayName \?\? planWaitingWords\(Boolean\(planError\)\)/);
  assert.match(plan, /!entitlement && planError \?/);
  assert.match(plan, /label="Try again"[^\n]*setPlanError\(undefined\); setAttempt\(\(n\) => n \+ 1\)/);
  assert.match(plan, /<PlanChoice key=\{attempt\} onProduct=\{onProduct\} onLoadFailed=\{setPlanError\} \/>/);
  const choice = await screen('src/billing/PlanChoice.tsx');
  // Told to the screen above only while nothing was read; otherwise this card still says it.
  assert.match(choice, /if \(!read && onLoadFailed\) onLoadFailed\(message\);\s*else setError\(message\);/);
  assert.match(choice, /read = true;\s*setProduct\(plan\)/);
  for (const path of ['app/settings/index.tsx', 'src/components/AccountMenu.tsx']) {
    const source = await screen(path);
    assert.match(source, /catch\(\(\) => \{ if \(active\) setPlanUnread\(true\); \}\)/, path);
    assert.match(source, /planWaitingWords\(planUnread\)/, path);
  }
  // The menu asks again where it stands; the settings row sends her to the screen that does.
  const menu = await screen('src/components/AccountMenu.tsx');
  assert.match(menu, /!product && planUnread \? <LinkButton label="Try again" onPress=\{\(\) => setAttempt\(\(n\) => n \+ 1\)\}/);
  assert.match(menu, /\}, \[open, accessToken, attempt\]\);/);
  assert.match(await screen('app/settings/index.tsx'), /!product && planUnread \? 'Open it to try again\.'/);
  // Autopilot's rules that could not be read stop saying they are loading.
  assert.match(await screen('app/settings/autopilot.tsx'), /subtitle=\{error \? 'Your rules could not be read\.' : 'Loading your rules…'\}/);
  const gate = await screen('scripts/device-gate/checks.ts');
  assert.match(gate, /\/Loading your plan\|could not be read\/i/);
});

test("Autopilot's boxes keep their name on screen, and no level number is shown", async () => {
  const source = await screen('app/settings/autopilot.tsx');
  const boxes = source.split('\n').filter((line) => line.includes('<TextField'));
  assert.ok(boxes.length >= 20, `boxes found: ${boxes.length}`);
  for (const box of boxes) assert.match(box, / label="[^"]{6,}"/);
  assert.doesNotMatch(source, /to level \d/);
  assert.match(source, /raises your permission to \{autonomyLabels\[5\]\}/);
});

test('a long choice wraps inside a narrow phone instead of running off it', async () => {
  const ui = await screen('src/components/ui.tsx');
  assert.match(ui, /^  chip: \{[^\n]*maxWidth: '100%'/m);
});

test('a repeat reads as a sentence, never "Every 1 yearly"', () => {
  assert.equal(words.repeatWords({}), 'No');
  assert.equal(words.repeatWords({ frequency: 'yearly', interval: 1 }), 'Every year');
  assert.equal(words.repeatWords({ frequency: 'daily' }), 'Every day');
  assert.equal(words.repeatWords({ frequency: 'weekly', interval: 2 }), 'Every 2 weeks');
});

test('Life areas and the data screen say kinds and states in words, not engine values', async () => {
  for (const path of ['app/settings/life.tsx', 'app/settings/privacy/data.tsx']) {
    const source = await screen(path);
    assert.doesNotMatch(source, /item\.kind\.replaceAll|[>=]\{item\.status\}|User stated|canonical|life-area state|Correction requirement/, path);
    assert.match(source, /\{wordFor\(LIFE_KIND_WORDS, item\.kind\)\}/, path);
    assert.match(source, /wordFor\(LIFE_STATUS_WORDS, item\.status\)/, path);
  }
  assert.match(await screen('app/settings/life.tsx'), /value=\{repeatWords\(item\.recurrence\)\}/);
  for (const word of [...Object.values(words.LIFE_KIND_WORDS), ...Object.values(words.LIFE_STATUS_WORDS)]) assert.match(word, /^[A-Z][a-z ]+$/);
});

test("Life areas' boxes keep their name on screen", async () => {
  const boxes = (await screen('app/settings/life.tsx')).split('\n').filter((line) => line.includes('<TextField'));
  assert.equal(boxes.length, 10);
  for (const box of boxes) assert.match(box, / label="[^"]{6,}"/);
});

const LABELS = { 0: 'Observe', 1: 'Remind', 2: 'Recommend', 3: 'Prepare', 4: 'Approve & execute', 5: 'Autopilot' };

test('a value this build does not know is written as its own words', () => {
  assert.equal(words.wordFor(words.SOURCE_WORDS, 'apple_health'), 'Apple health');
  assert.equal(words.wordFor(words.RUN_WORDS, 'constructor'), 'Constructor');
  assert.equal(words.wordFor(words.RUN_WORDS, 'needs_you'), 'Needs you');
});

test('a missing or empty value reads Not known, never blank or "undefined"', () => {
  for (const value of [undefined, null, '', '_']) assert.equal(words.wordFor(words.KNOWN_WORDS, value), 'Not known');
  assert.equal(words.permissionWords(6, LABELS), 'Not known');
});

test('a repeat frequency this build does not know is written as words', () => {
  assert.equal(words.repeatWords({ frequency: 'every_quarter', interval: 2 }), 'Every quarter');
});

test('no screen reads a word map by itself without a fallback', async () => {
  const files = [
    'app/(tabs)/today.tsx', 'app/diary.tsx', 'app/radar/why.tsx', 'app/settings/autopilot.tsx', 'app/settings/life.tsx',
    'app/settings/privacy/data.tsx', 'src/components/review/WeeklyDebriefSections.tsx', 'src/content/words.ts',
  ];
  for (const file of files) {
    const bare = [...(await screen(file)).matchAll(/[A-Z_]+_WORDS\[[^\]]*\](?!\s*\?\?)/g)].map((match) => match[0]);
    // The diary's mode list is this build's own ids, not a server value.
    assert.deepEqual(bare.filter((read) => read !== 'DIARY_KIND_WORDS[id]'), [], file);
  }
});
