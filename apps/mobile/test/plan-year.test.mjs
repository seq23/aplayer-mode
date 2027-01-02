// Plan your year, the app side (src/yearPlan/flow.ts, app/plan-year.tsx, the APM tab line).
// Drives the real step logic and the real save with a fake server:
//   * one question per screen, in order; at most 3 goals; the review runs the server's rules;
//   * a lost response is retried once with the SAME requestId (the server then never creates the
//     goals twice); a second loss, a 5xx or an empty answer is never shown as saved;
//   * Strategic Patience (409 patience_gate) becomes the declared-choice step, and only that
//     button sends confirmPivot;
//   * every coaching role's not-a-therapist line comes with Call 988 and Text 988 on the APM tab,
//     before a word is sent (11 Dec disclosure audit);
//   * no year number and no "New Year" in the session's copy: it runs any month.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const appDir = fileURLToPath(new URL('..', import.meta.url));
const repoDir = join(appDir, '../..');
const outDir = await mkdtemp(join(tmpdir(), 'apm-plan-year-'));
await build({
  entryPoints: { flow: join(appDir, 'src/yearPlan/flow.ts'), errors: join(appDir, 'src/api/errors.ts') },
  bundle: true, splitting: true, format: 'esm', platform: 'neutral', outdir: outDir, logLevel: 'silent',
});
const flow = await import(pathToFileURL(join(outDir, 'flow.js')).href);
const { ApiError } = await import(pathToFileURL(join(outDir, 'errors.js')).href);

/** A plan a founder would really finish: one goal, every answer in their words. */
function founderDraft() {
  const d = flow.emptyDraft();
  d.lookBack = { proud: 'Closed our first 3 enterprise customers', missed: 'Hiring a head of sales', drain: 'Custom work for one client', future: 'The company runs without me in every meeting' };
  d.blockers = ['urgent_work', 'overcommitted'];
  d.goals = [{
    title: 'Hire and ramp a head of sales', why: 'I sell every deal myself today',
    milestones: ['Job spec out and 10 candidates met', 'Offer accepted', 'They close their first deal alone', 'Half of new revenue closed without me'],
    habitTitle: 'Write 3 sentences of the sales playbook', habitMinutes: 5, blockDays: [4, 2], blockMinutes: 60,
  }];
  d.hoursPerWeek = 4;
  d.reviewDay = 5;
  return d;
}

test('one question per screen, in order; the look back can be skipped except the last question', () => {
  const d = flow.emptyDraft();
  const kinds = flow.stepsFor(d).map((s) => s.kind + (s.key ? `:${s.key}` : '') + (s.goal !== undefined ? `:${s.goal}` : ''));
  assert.deepEqual(kinds, ['intro', 'lookBack:proud', 'lookBack:missed', 'lookBack:drain', 'lookBack:future', 'blockers', 'goalTitle:0', 'goalMilestones:0', 'goalHabit:0', 'goalBlocks:0', 'moreGoals', 'rhythm', 'ifThens', 'review']);
  assert.equal(flow.stepProblem({ kind: 'lookBack', key: 'proud' }, d), undefined, 'a blank look-back answer may be skipped');
  assert.ok(flow.stepProblem({ kind: 'lookBack', key: 'future' }, d), 'the goals come from "what do you want to be true": it is never skipped');
});

test('three goals at most: the "add another goal?" step disappears at 3', () => {
  const d = founderDraft();
  d.goals = [d.goals[0], { ...flow.emptyGoal(), title: 'Run a half marathon' }, { ...flow.emptyGoal(), title: 'Read 12 books' }];
  const steps = flow.stepsFor(d);
  assert.equal(steps.filter((s) => s.kind === 'goalTitle').length, 3);
  assert.equal(steps.some((s) => s.kind === 'moreGoals'), false);
});

test('each screen refuses what the server would refuse, where the member can fix it', () => {
  const d = founderDraft();
  assert.equal(flow.stepProblem({ kind: 'goalHabit', goal: 0 }, d), undefined);
  d.goals[0].habitTitle = 'Work on sales';
  assert.ok(flow.stepProblem({ kind: 'goalHabit', goal: 0 }, d), 'a vague habit is refused (the server\'s isExecutableActionTitle)');
  d.goals[0].habitTitle = 'Write 3 sentences of the sales playbook';
  d.goals[0].habitMinutes = 11;
  assert.ok(flow.stepProblem({ kind: 'goalHabit', goal: 0 }, d), 'a habit over 10 minutes is refused');
  d.goals[0].habitMinutes = 10;
  assert.equal(flow.stepProblem({ kind: 'goalHabit', goal: 0 }, d), undefined, 'exactly 10 minutes is allowed (boundary)');
  d.goals[0].milestones[2] = ' ';
  assert.match(flow.stepProblem({ kind: 'goalMilestones', goal: 0 }, d), /3/);
  d.goals[0].milestones[2] = 'They close their first deal alone';
  // 2 blocks x 60 min + 7 x 10 min habit = 190 min; 3 h is too little, 4 h is enough.
  d.hoursPerWeek = 3;
  assert.ok(flow.stepProblem({ kind: 'rhythm' }, d), 'a rhythm bigger than the hours she has is refused');
  d.hoursPerWeek = 4;
  assert.equal(flow.stepProblem({ kind: 'rhythm' }, d), undefined);
  d.goals.push({ ...d.goals[0], title: '  hire and ramp a HEAD of sales ' });
  assert.match(flow.stepProblem({ kind: 'goalTitle', goal: 1 }, d), /goal 1/);
  assert.ok(flow.stepProblem({ kind: 'review' }, d), 'the review runs the full server rule set (a repeated goal)');
});

test('the request: five if-thens led by what she tapped, days sorted, area filed from the words', () => {
  const body = flow.toRequest(founderDraft(), '11111111-1111-4111-8111-111111111111');
  assert.equal(body.ifThens.length, 5);
  assert.deepEqual(body.ifThens.slice(0, 2).map((x) => x.obstacle), ['urgent_work', 'overcommitted']);
  assert.ok(body.ifThens.every((x) => x.then.trim().length > 0));
  assert.deepEqual(body.goals[0].blockDays, [2, 4]);
  assert.equal(typeof body.goals[0].area, 'string');
  assert.equal('confirmPivot' in body, false, 'an ordinary save never declares a pivot');
  assert.equal(flow.toRequest(founderDraft(), 'x', true).confirmPivot, true, 'only the declared-choice button sends confirmPivot');
  const edited = founderDraft();
  edited.ifThens = { urgent_work: 'I move the block to Friday 7am' };
  assert.equal(flow.toRequest(edited, 'x').ifThens[0].then, 'I move the block to Friday 7am', 'her own words win over the library line');
});

const saved = { yearPlan: { id: 'p', startDate: '2026-12-11', plan: {}, goalIds: ['g'], createdAt: 'now', onePage: { title: 'Your next 12 months' } } };

test('a lost response is retried once with the same requestId; a second loss is never "saved"', async () => {
  const body = flow.toRequest(founderDraft(), '22222222-2222-4222-8222-222222222222');
  const seen = [];
  const outcome = await flow.saveYearPlanOnce(body, async (b) => { seen.push(b.requestId); if (seen.length === 1) throw new ApiError(0, { message: 'You seem to be offline. Check your connection and try again.' }); return saved; });
  assert.equal(outcome.kind, 'saved');
  assert.deepEqual(seen, [body.requestId, body.requestId], 'the retry re-sends the same id, so the goals are created once');

  let calls = 0;
  await assert.rejects(flow.saveYearPlanOnce(body, async () => { calls += 1; throw new ApiError(0, { message: 'offline now' }); }), (e) => e.status === 0);
  assert.equal(calls, 2, 'one retry, not a loop');
});

test('outage and refusals end refused or unsure, never saved', async () => {
  const body = flow.toRequest(founderDraft(), 'x');
  let calls = 0;
  const patience = await flow.saveYearPlanOnce(body, async () => { calls += 1; throw new ApiError(409, { error: 'patience_gate', message: 'Strategic Patience is active: your current focus goal is on day 12 of 30. Save this year plan anyway only as a declared choice.' }); });
  assert.equal(patience.kind, 'patience');
  assert.match(patience.message, /day 12 of 30/);
  assert.equal(calls, 1, 'a refusal is never retried');
  const refused = await flow.saveYearPlanOnce(body, async () => { throw new ApiError(400, { error: 'year_plan_invalid', problems: ['Goal 1 needs a quarter 2 milestone.'] }); });
  assert.deepEqual(refused, { kind: 'refused', problems: ['Goal 1 needs a quarter 2 milestone.'] });
  await assert.rejects(flow.saveYearPlanOnce(body, async () => { throw new ApiError(503, { error: 'service_unavailable' }); }));
  await assert.rejects(flow.saveYearPlanOnce(body, async () => ({ yearPlan: null })), 'an empty answer is not a saved plan');
});

test('the server\'s problem lines reach the member; codes never do', () => {
  const e = new ApiError(400, { error: 'year_plan_invalid', problems: ['Goal 1 needs a title.', 'goal_title_missing', 42] });
  assert.deepEqual(e.problems, ['Goal 1 needs a title.']);
});

test('APM tab: every role opens on its not-a-therapist line with Call 988 and Text 988, before a word is sent', async () => {
  const apm = await readFile(join(appDir, 'app/(tabs)/apm.tsx'), 'utf8');
  const line = apm.slice(apm.indexOf('function CoachDisclosureLine'), apm.indexOf('function formatWhen'));
  assert.match(line, /<Muted>\{disclosure\.text\}<\/Muted>\s*<CrisisLineButtons \/>/, 'the 988 buttons sit under the line in every role, never behind a flag');
  // First screen: inside the "no chat yet" block, above Start coaching, for the mode on screen.
  const firstScreen = apm.slice(apm.indexOf('{!turns.length ? ('), apm.indexOf("label={coachingBusy ? 'Starting…'"));
  assert.match(firstScreen, /<CoachDisclosureLine disclosure=\{coachSessionDisclosure\(activeMode\)\}/, 'shown before Start coaching');
  // In the chat: the server's line, and until it arrives the same line for the mode, above the first turn.
  assert.match(apm, /if \(result\.disclosure\) setDisclosure\(result\.disclosure\)/);
  assert.match(apm, /<CoachDisclosureLine disclosure=\{disclosure \?\? coachSessionDisclosure\(activeMode\)\} \/>\s*\{turns\.map\(/, 'always above the first turn');
  assert.doesNotMatch(apm, /\.mindset\b/, 'no role is left without the buttons');
  // Safety-stop buttons are real links on the web build too.
  assert.match(apm, /<SafetyResources level=\{safety\.level\} resources=\{safety\.resources\} \/>/);
  const shared = await readFile(join(appDir, 'src/components/coach/SafetyResources.tsx'), 'utf8');
  assert.match(shared, /webHref=\{externalUrl\(button\.target\)\}/, 'on the web build a resource button is a real link');

  const buttons = await readFile(join(appDir, 'src/components/coach/CrisisLineButtons.tsx'), 'utf8');
  assert.match(buttons, /webHref=\{externalUrl\(\{ kind: 'call', number: CRISIS_LINE_NUMBER \}\)\}/, 'on the web build Call 988 is a real tel: link');
  assert.match(buttons, /webHref=\{externalUrl\(\{ kind: 'text', number: CRISIS_LINE_NUMBER \}\)\}/, 'on the web build Text 988 is a real sms: link');
  assert.match(buttons, /openExternal\(\{ kind: 'call', number: CRISIS_LINE_NUMBER \}\)/);
  assert.match(buttons, /openExternal\(\{ kind: 'text', number: CRISIS_LINE_NUMBER \}\)/);
  const call = await readFile(join(appDir, 'src/components/coach/LiveCallSession.tsx'), 'utf8');
  assert.match(call, /<CrisisLineButtons urgent \/>/, 'the live-call safety stop uses the same buttons');
  assert.doesNotMatch(call, /openExternal\(\{ kind: '(call|text)', number: '988' \}\)/, 'no onPress-only 988 button left');

  const personas = await readFile(join(repoDir, 'packages/policy/src/personas.ts'), 'utf8');
  assert.match(personas, /export const CRISIS_LINE_NUMBER = '988';/);
  // Safety text, pinned word for word (her ruling 11 Dec 2026), then the crisis page line (1 Jan 2027 chat laws).
  assert.ok(personas.includes('`I am your behavioral mindset coach, and I am an AI coach, not a therapist or clinician. This is not therapy: I do not diagnose or treat anything. If you are in crisis, call or text 988 (US). ${CRISIS_PAGE_LINE}`;'));
  assert.ok(personas.includes('`I am your AI coach, not a therapist or clinician, and this is not therapy. If you are in crisis, call or text 988 (US). ${CRISIS_PAGE_LINE}`;'));
  const crisis = await readFile(join(repoDir, 'packages/policy/src/crisis.ts'), 'utf8');
  assert.match(crisis, /export const CRISIS_PAGE_LINE = `How we handle a crisis: \$\{CRISIS_PAGE_URL\}`;/);
  assert.match(crisis, /export const CRISIS_PAGE_URL = 'https:\/\/aplayermode\.com\/crisis';/);
});

test('entry points: Plan your year opens from the APM and Goals tabs, and the call opens as plan_year', async () => {
  const apm = await readFile(join(appDir, 'app/(tabs)/apm.tsx'), 'utf8');
  const goals = await readFile(join(appDir, 'app/(tabs)/goals.tsx'), 'utf8');
  const screen = await readFile(join(appDir, 'app/plan-year.tsx'), 'utf8');
  for (const [name, src] of [['APM', apm], ['Goals', goals]]) assert.match(src, /router\.push\('\/plan-year'\)/, `${name} tab opens Plan your year`);
  assert.match(screen, /params: \{ call: 'plan_year' \}/);
  // A failed read is "could not be opened" (unknown), never an empty "no plan"; signed out there is nothing to read, so no error.
  assert.match(screen, /catch \{ setLoaded\('failed'\); \}/);
  assert.match(screen, /if \(!accessToken\) \{ setStored\(null\); setLoaded\('ready'\); return; \}/);
  assert.match(apm, /params\.call === 'plan_year'\) \{ setLivePurpose\('plan_year'\)/);
  assert.match(apm, /purpose=\{livePurpose\}/);
  const session = await readFile(join(appDir, 'src/media/avatarSession.ts'), 'utf8');
  assert.match(session, /this\.deps\.start\(\{ mode: this\.input\.mode, personaId: this\.input\.personaId, \.\.\.\(this\.input\.purpose \? \{ purpose: this\.input\.purpose \} : \{\}\), noticeVersion: COACH_LIVE_NOTICE_VERSION \}/, 'the purpose reaches the server start call');
});

test('the session runs any month: no year number and no "New Year" in its copy', async () => {
  const files = ['app/plan-year.tsx', 'src/yearPlan/flow.ts', '../../packages/planning/src/year-plan.ts'];
  for (const rel of files) {
    const src = await readFile(join(appDir, rel), 'utf8');
    const copy = src.split('\n').filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line)).join('\n');
    assert.doesNotMatch(copy, /\b20[2-9]\d\b|new year/i, `${rel} names a year or New Year`);
  }
});

test('the preview workflow walks Plan your year to the saved page and the mindset line (tap-through-plan-year.json)', async () => {
  const flow = JSON.parse(await readFile(join(repoDir, 'tap-through-plan-year.json'), 'utf8'));
  const workflow = await readFile(join(repoDir, '.github/workflows/app-preview.yml'), 'utf8');
  assert.match(workflow, /flow_file: tap-through-plan-year\.json/, 'the preview workflow runs this flow');
  const steps = flow.journeys.flatMap((j) => j.steps);
  assert.ok(steps.length <= 40, `${steps.length} steps; one review takes 40`);
  const ids = steps.map((s) => s.id).filter(Boolean);
  for (const id of ['plan-year-intro', 'plan-year-saved', 'mindset-disclosure']) assert.ok(ids.includes(id), `the flow reaches ${id}`);
  const saved = steps.findIndex((s) => s.id === 'plan-year-saved');
  assert.ok(steps.slice(0, saved).some((s) => s.tap?.name === 'Save my plan'), 'the saved page is reached by tapping Save, not opened directly');
});

test('the preview workflow walks every coaching role to its line and 988 links (tap-through-disclose.json)', async () => {
  const flow = JSON.parse(await readFile(join(repoDir, 'tap-through-disclose.json'), 'utf8'));
  const workflow = await readFile(join(repoDir, '.github/workflows/app-preview.yml'), 'utf8');
  assert.match(workflow, /flow_file: tap-through-disclose\.json/, 'the preview workflow runs this flow');
  assert.equal((workflow.match(/'tap-through-disclose\.json'/g) ?? []).length, 2, 'a change to the flow file starts the preview on push and on pull request');
  const steps = flow.journeys.flatMap((j) => j.steps);
  assert.ok(steps.length <= 40, `${steps.length} steps; one flow holds 40`);
  const apm = await readFile(join(appDir, 'app/(tabs)/apm.tsx'), 'utf8');
  const modeLabelBlock = apm.match(/const MODE_LABEL[^;]+;/)[0];
  const modeLabels = [...modeLabelBlock.matchAll(/(\w+): '([^']+)'/g)].filter(([, key]) => ['high_pressure', 'executive_review', 'sprint', 'recovery', 'deep_work'].includes(key)).map(([, , label]) => label);
  assert.equal(modeLabels.length, 5, 'every mode but Standard (the start) is switched to');
  for (const label of modeLabels) {
    const at = steps.findIndex((s) => s.tap?.name === label);
    assert.ok(at > 0, `the flow switches to ${label}`);
    const after = steps.slice(at, at + 6);
    assert.ok(after.some((s) => s.see?.role === 'link' && s.see?.name === 'Call 988'), `${label}: Call 988 is a real link`);
    assert.ok(after.some((s) => s.see?.role === 'link' && s.see?.name === 'Text 988'), `${label}: Text 988 is a real link`);
    assert.ok(after.some((s) => typeof s.see === 'string' && /not a therapist or clinician/.test(s.see)), `${label}: the not-a-therapist line`);
  }
  // Standard is checked before any Start coaching tap: the first screen, before a word is sent.
  const firstStart = steps.findIndex((s) => s.tap?.name === 'Start coaching');
  assert.ok(steps.findIndex((s) => s.id === 'standard-988') < firstStart);
});
