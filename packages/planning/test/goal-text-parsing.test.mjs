// Behaviour tests for the goal-text patterns changed in #151 (bounded, ReDoS-safe forms):
// the minutes read from a user's floor, the weight target read from a goal, and the
// trailing punctuation stripped from a generic goal's label. Each calls the real function.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateGoalPlan, parseWeightTarget } from '../.test-dist/index.js';

const ctx = (extra = {}) => ({ roles: [], startDate: '2026-10-05', timezone: 'America/Chicago', ...extra });
const floorMinutes = (floor) => generateGoalPlan('Pass the CPA exam', ctx({ minimumFloors: { work: floor } })).actions.practice.mvd;

test('floor minutes: the number written next to min/minute is the MVD length', () => {
  assert.equal(floorMinutes('Do 5 flashcards (5 minutes)').durationMinutes, 5);
  assert.equal(floorMinutes('Do a 12-minute flashcard set').durationMinutes, 12);
  assert.equal(floorMinutes('Do flashcards for 9 MIN').durationMinutes, 9);
  assert.equal(floorMinutes('Do flashcards for 7\tmin').durationMinutes, 7);
});

test('floor minutes: no number glued inside a longer one; no number means the 10-minute default', () => {
  // "1000 minutes" is not "000 minutes" (0 → a 1-minute floor); it reads as no stated length.
  const glued = floorMinutes('Do 1000 minutes of flashcards');
  assert.equal(glued.title, 'Do 1000 minutes of flashcards');
  assert.equal(glued.durationMinutes, 10);
  assert.equal(floorMinutes('Do one page of flashcards').durationMinutes, 10);
});

test('weight target: amount and unit read from the goal, bounded and word-aligned', () => {
  assert.deepEqual(parseWeightTarget('lose 30 lbs'), { amount: 30, unit: 'lb' });
  assert.deepEqual(parseWeightTarget('Lose 30lbs by summer'), { amount: 30, unit: 'lb' });
  assert.deepEqual(parseWeightTarget('drop 2.5 KG before June'), { amount: 2.5, unit: 'kg' });
  assert.deepEqual(parseWeightTarget('lose 12 kilos'), { amount: 12, unit: 'kg' });
  assert.deepEqual(parseWeightTarget('lose 20 pounds'), { amount: 20, unit: 'lb' });
  assert.equal(parseWeightTarget('lose 12345 lbs'), undefined, 'a five-digit number is not cut to its last four digits');
  assert.equal(parseWeightTarget('feel lighter'), undefined);
  assert.equal(parseWeightTarget('run 5 km'), undefined);
});

test('generic goal label: trailing . ! ? are stripped, inner punctuation kept, long runs finish', () => {
  const label = (goal) => generateGoalPlan(goal, ctx()).foreground.label;
  assert.equal(label('Organize the garage by spring?!.'), 'Organize the garage by spring');
  assert.equal(label('Organize the garage. Then the attic!'), 'Organize the garage. Then the attic');
  const started = Date.now();
  assert.equal(label(`Organize the garage${'!'.repeat(20_000)}`), 'Organize the garage');
  assert.ok(Date.now() - started < 2_000, 'a long punctuation run must not stall the planner');
});
