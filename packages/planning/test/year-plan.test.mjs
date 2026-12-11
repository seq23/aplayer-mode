// Plan your year (year-plan.ts): the rules a member's plan must meet, the five likeliest
// obstacles from what they tapped, evergreen quarters from the day it is run, the one-page
// plan built only from their answers, and the daily habit reaching Today through the goal plan.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LOOK_BACK_QUESTIONS,
  YEAR_HABIT_ACTION_KEY,
  agendaItems,
  buildOnePagePlan,
  composeAgenda,
  generateGoalPlan,
  likeliestObstacles,
  onePagePlanText,
  quarterOf,
  quarterWindows,
  supplyDailyActions,
  validateYearPlan,
  validatePlan,
  yearHabitPractice,
} from '../.test-dist/index.js';

const goal = (over = {}) => ({
  title: 'Grow the agency to 10 retainer clients',
  area: 'work',
  why: 'So the business runs without me on every call',
  milestones: ['4 retainer clients', '6 retainer clients', '8 retainer clients', '10 retainer clients'],
  habit: { title: 'Send 1 follow-up email to a lead', minutes: 5 },
  blockDays: [1, 3],
  blockMinutes: 90,
  ...over,
});
const ifThens = likeliestObstacles(['urgent_work']).map((obstacle) => ({ obstacle, then: 'I move the block to the next open slot' }));
const plan = (over = {}) => ({
  lookBack: { proud: 'Landed two anchor clients', missed: 'Never wrote the book proposal', drain: 'Unpaid discovery calls', future: 'A calm business with 10 retainers' },
  blockers: ['urgent_work'],
  goals: [goal()],
  hoursPerWeek: 6,
  reviewDay: 0,
  ifThens,
  ...over,
});

test('a sound plan has no problems; the limits each refuse', () => {
  assert.deepEqual(validateYearPlan(plan()), []);
  const four = [1, 2, 3, 4].map((n) => goal({ title: `Goal number ${n}` }));
  assert.ok(validateYearPlan(plan({ goals: four })).some((p) => /Three goals at most/.test(p)), '4 goals refused');
  assert.deepEqual(validateYearPlan(plan({ goals: [1, 2, 3].map((n) => goal({ title: `Goal number ${n}`, blockDays: [] })), hoursPerWeek: 3 })), [], 'exactly 3 goals is fine');
  assert.ok(validateYearPlan(plan({ goals: [] })).length, 'no goal refused');
  assert.ok(validateYearPlan(plan({ goals: [goal({ habit: { title: 'Send 1 follow-up email', minutes: 11 } })] })).length, 'an 11-minute habit is not tiny');
  assert.deepEqual(validateYearPlan(plan({ goals: [goal({ habit: { title: 'Send 1 follow-up email', minutes: 10 } })] })), [], '10 minutes is the edge and passes');
  assert.ok(validateYearPlan(plan({ goals: [goal({ habit: { title: 'think about my goals', minutes: 5 } })] })).some((p) => /physically do/.test(p)), 'a vague habit is refused, never silently dropped');
  assert.ok(validateYearPlan(plan({ goals: [goal({ milestones: ['a', 'b', '', 'd'] })] })).some((p) => /quarter 3/.test(p)), 'every quarter needs its milestone');
  assert.ok(validateYearPlan(plan({ ifThens: ifThens.slice(0, 4) })).length, 'five if-thens, not four');
  assert.ok(validateYearPlan(plan({ ifThens: [...ifThens.slice(0, 4), ifThens[0]] })).length, 'no repeated obstacle');
  assert.ok(validateYearPlan(plan({ goals: [goal(), goal()] })).some((p) => /repeats/.test(p)), 'the same goal twice is refused');
});

test('the weekly rhythm must fit the real hours the member has', () => {
  // 2 x 90 min blocks + 5 min x 7 days = 215 min = 3 h 35 min.
  assert.deepEqual(validateYearPlan(plan({ hoursPerWeek: 4 })), []);
  const tight = validateYearPlan(plan({ hoursPerWeek: 3 }));
  assert.ok(tight.some((p) => /3 h 35 min/.test(p) && /3 h/.test(p)), `over the hours is refused with both numbers: ${tight}`);
  assert.ok(validateYearPlan(plan({ hoursPerWeek: 0 })).length, 'zero hours refused');
});

test('the five likeliest obstacles put what the member tapped first, always five, never repeated', () => {
  const five = likeliestObstacles(['family_needs', 'travel']);
  assert.equal(five.length, 5);
  assert.deepEqual(five.slice(0, 2).sort(), ['family_needs', 'travel']);
  assert.equal(new Set(five).size, 5);
  assert.equal(likeliestObstacles([]).length, 5, 'tapping nothing still gives five');
  assert.equal(likeliestObstacles(['not_a_key', 'missed_days']).length, 5, 'a forged key is ignored');
  assert.equal(likeliestObstacles(['missed_days', 'urgent_work', 'low_energy', 'overcommitted', 'lost_motivation', 'travel', 'distraction']).length, 5, 'tapping seven still gives five');
});

test('quarters run from the day the plan starts, any month, including a leap day', () => {
  const q = quarterWindows('2028-02-29');
  assert.equal(q[0].startDate, '2028-02-29');
  assert.equal(q[0].endDate, '2028-05-28', 'quarter 1 is the 90-day goal plan');
  assert.equal(q[3].endDate, '2029-02-27', '365 days in all');
  assert.equal(quarterOf('2028-02-29', '2028-05-29').index, 2, 'day 91 is quarter 2');
  assert.equal(quarterOf('2028-02-29', '2028-02-28'), null, 'before the start is no quarter');
  assert.equal(quarterOf('2028-02-29', '2029-02-28'), null, 'after the last day is no quarter');
});

test('the session is evergreen: no calendar year or New Year wording in what a member reads', () => {
  const page = onePagePlanText(buildOnePagePlan(plan(), '2027-06-14'));
  const copy = [...LOOK_BACK_QUESTIONS.map((q) => q.text), page.replace(/\d{4}-\d{2}-\d{2}/g, '')].join('\n');
  assert.doesNotMatch(copy, /new year|\b20\d\d\b/i);
  assert.match(LOOK_BACK_QUESTIONS[0].text, /last 12 months/);
});

test('the one-page plan is built only from the member\'s answers', () => {
  const page = buildOnePagePlan(plan(), '2027-01-04');
  assert.equal(page.goals.length, 1);
  assert.equal(page.goals[0].quarters.length, 4);
  assert.equal(page.goals[0].quarters[3].milestone, '10 retainer clients');
  assert.equal(page.ifThens.length, 5);
  assert.equal(page.lookBack.length, 4);
  assert.equal(buildOnePagePlan(plan({ lookBack: {} }), '2027-01-04').lookBack.length, 0, 'unanswered questions are left out, never invented');
  const text = onePagePlanText(page);
  assert.match(text, /Send 1 follow-up email to a lead \(5 min a day\)/);
  assert.match(text, /If something urgent lands during a goal block, then/);
});

test('the daily habit reaches Today as a daily floor of the goal plan, even in a floored area', () => {
  const ctx = { roles: ['founder'], startDate: '2027-01-04', yearHabit: yearHabitPractice(goal()) };
  const gp = generateGoalPlan('Grow the agency to 10 retainer clients', ctx);
  assert.deepEqual(validatePlan(gp), []);
  assert.ok(gp.floors.includes(YEAR_HABIT_ACTION_KEY), 'the habit is a daily floor');
  const supply = supplyDailyActions(gp, { date: '2027-01-06', state: 'normal', completed: [] });
  assert.ok(supply.floors.some((a) => a.actionKey === YEAR_HABIT_ACTION_KEY && a.title === 'Send 1 follow-up email to a lead'), 'it is in the day\'s actions');
  const without = generateGoalPlan('Grow the agency to 10 retainer clients', { roles: ['founder'], startDate: '2027-01-04' });
  assert.ok(!without.floors.includes(YEAR_HABIT_ACTION_KEY));
});

test('a body referral pauses a body-area habit with the rest of body coaching', () => {
  const ctx = { roles: ['athlete'], startDate: '2027-01-04', body: { healthNotes: [], referralActive: true }, yearHabit: yearHabitPractice(goal({ area: 'movement', habit: { title: 'Walk 10 minutes after lunch', minutes: 10 } })) };
  const gp = generateGoalPlan('Lose 20 pounds', ctx);
  assert.ok(gp.safety.referral, 'fixture is a referral');
  assert.ok(!gp.floors.includes(YEAR_HABIT_ACTION_KEY));
});

test('two year goals in the same area both keep their daily habit on Today', () => {
  const mk = (id, title, habitTitle) => {
    const plan = generateGoalPlan(title, { roles: ['founder'], startDate: '2027-01-04', yearHabit: yearHabitPractice(goal({ title, habit: { title: habitTitle, minutes: 5 } })) });
    return { record: { id, goalId: `g-${id}`, status: 'active', gateReviews: {}, startDate: '2027-01-04' }, plan };
  };
  const a = mk('a', 'Grow the agency to 10 retainer clients', 'Send 1 follow-up email to a lead');
  const b = mk('b', 'Launch the online course', 'Write 3 sentences of the course script');
  const goals = [{ id: 'g-a', title: 'A', status: 'active', priority: 1 }, { id: 'g-b', title: 'B', status: 'active', priority: 2 }];
  const agenda = composeAgenda({ date: '2027-01-06', state: 'normal', plans: [a, b], goals, foregroundGoalId: 'g-a', completions: [], morningSequence: [] });
  const titles = agendaItems(agenda).map((item) => item.title);
  assert.ok(titles.includes('Send 1 follow-up email to a lead'), `foreground habit: ${titles}`);
  assert.ok(titles.includes('Write 3 sentences of the course script'), `background habit in the same area: ${titles}`);
});
