import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INTAKE_DRAFT_MAX_AGE_MS, confirmedInterview, interviewConfirmation, interviewFieldResolved,
  interviewQuestions, interviewStateKey, interviewValueKey, interviewValueProblem, isBusinessInterview,
  parseDraft, patchDraft, toInstallPayload,
} from '../.test-dist/index.js';

const now = Date.UTC(2026, 11, 13);
const stamp = { startDate: '2026-12-13', timezone: 'America/Chicago', draftVersion: 42 };
const answer = (field, value) => ({
  [interviewValueKey(field)]: value ?? '',
  [interviewStateKey(field)]: value ? 'answered' : 'skipped',
});

test('a founder interview starts with the offer and buyer, handles one follow-up and saves only the read-back', () => {
  const answers = { games: ['founder', 'parent'], mode: 'quick' };
  assert.equal(isBusinessInterview(answers), true);
  assert.deepEqual(interviewQuestions(answers, true).map(({ id }) => id), ['offer', 'buyers', 'outcome', 'constraint', 'time', 'boundary']);
  assert.equal(interviewValueProblem('not sure'), 'unclear');
  assert.equal(interviewValueProblem('client@example.test'), 'private');
  assert.equal(interviewValueProblem('4111 1111 1111 1111'), 'private');
  Object.assign(answers, answer('offer', 'Inventory software'), answer('buyers', 'Independent shop owners'),
    answer('constraint'), answer('time', 'Three hours a week'), answer('boundary', 'Thursday after 5'));
  answers[interviewStateKey('outcome')] = 'follow_up';
  answers[interviewValueKey('outcome')] = 'Two trial starts';
  assert.equal(interviewFieldResolved(answers, 'outcome'), false, 'typing an answer to the follow-up does not advance the draft');
  assert.equal(toInstallPayload(answers, stamp).coachingInterview, undefined);
  Object.assign(answers, answer('outcome', 'Two trial starts'));
  assert.equal(toInstallPayload(answers, stamp).coachingInterview, undefined, 'answering all fields is insufficient');
  answers._ci_confirmed = interviewConfirmation(answers, true);
  assert.deepEqual(toInstallPayload(answers, stamp).coachingInterview, {
    business: true, fields: { offer: 'Inventory software', buyers: 'Independent shop owners', outcome: 'Two trial starts', time: 'Three hours a week', boundary: 'Thursday after 5' },
  });
  Object.assign(answers, answer('time', 'Two hours a week'));
  assert.equal(confirmedInterview(answers), undefined, 'a changed or merged answer requires a new read-back');
});

test('legacy Quick and Full drafts resume their cursor, reuse precise answers and ask no sales questions for operators or parents', () => {
  for (const [mode, game, goal, area] of [['quick', 'parent', 'present_time', 'at home'], ['full', 'operator', 'new_role', 'at work']]) {
    const legacy = {
      bankVersion: 2, version: 8, cursor: 'first_step', updatedAt: now, answeredAt: {},
      answers: { mode, games: game === 'operator' ? ['operator', 'parent'] : ['parent'], goal, target: '90', minutes: 45, protected: ['bedtime'] },
    };
    let draft = parseDraft(legacy, now + 100);
    assert.equal(draft.cursor, 'first_step');
    assert.equal(draft.answers.mode, mode);
    assert.match(interviewQuestions(draft.answers, false)[0].question, new RegExp(area));
    assert.deepEqual(interviewQuestions(draft.answers, false).filter(({ id }) => !interviewFieldResolved(draft.answers, id)).map(({ id }) => id), ['constraint']);
    draft = patchDraft(draft, answer('constraint', 'Rotating shifts'), now + 105);
    draft = parseDraft(JSON.parse(JSON.stringify(draft)), now + 200);
    draft = patchDraft(draft, { _ci_confirmed: interviewConfirmation(draft.answers, false) }, now + 201);
    const context = toInstallPayload(draft.answers, stamp).coachingInterview;
    assert.deepEqual(Object.keys(context.fields), ['outcome', 'constraint', 'time', 'boundary']);
    assert.equal(context.fields.boundary, 'Bedtime');
    assert.equal(context.fields.time, '45 minutes on a normal day');
    assert.equal(draft.cursor, 'first_step');
    assert.equal(parseDraft(draft, draft.updatedAt + INTAKE_DRAFT_MAX_AGE_MS - 1).version, draft.version);
    assert.deepEqual(parseDraft(draft, draft.updatedAt + INTAKE_DRAFT_MAX_AGE_MS).answers, {});
  }
});

test('a new parent interview can confirm a useful boundary and skip the other fields', () => {
  const answers = { games: ['parent'], ...answer('outcome'), ...answer('time'), ...answer('constraint'), ...answer('boundary', 'Bedtime after 7') };
  answers._ci_confirmed = interviewConfirmation(answers, false);
  assert.deepEqual(confirmedInterview(answers), { business: false, fields: { boundary: 'Bedtime after 7' } });
});
