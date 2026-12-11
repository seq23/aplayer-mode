import test from 'node:test';
import assert from 'node:assert/strict';
import { softMax, softMin } from '../../../scripts/lib/soft-limit.mjs';

// no-petty-tests: a size or count of our own text warns, never fails.
function capture(fn) {
  const seen = [];
  const original = console.warn;
  console.warn = (m) => seen.push(String(m));
  try { fn(); } finally { console.warn = original; }
  return seen;
}

test('softMax is quiet under 90% of the limit, warns inside the last 10% and past it, and never throws', () => {
  const seen = capture(() => {
    assert.equal(softMax(89, 100, 't'), false);
    assert.equal(softMax(90, 100, 't'), true);
    assert.equal(softMax(100, 100, 't'), true);
    assert.doesNotThrow(() => softMax(10_000, 100, 't'));
    assert.equal(softMax(10_000, 100, 't'), true);
  });
  assert.equal(seen.length, 4);
  assert.ok(seen.every((m) => /^SOFT LIMIT t:/.test(m)), seen.join(' | '));
});

test('softMin is quiet above 110% of the floor, warns inside the first 10% and below it, and never throws', () => {
  const seen = capture(() => {
    assert.equal(softMin(111, 100, 't'), false);
    assert.equal(softMin(110, 100, 't'), true);
    assert.equal(softMin(0, 100, 't'), true);
    assert.doesNotThrow(() => softMin(-1, 100, 't'));
  });
  assert.equal(seen.length, 3);
});

test('a value that could not be measured warns rather than passing quietly', () => {
  const seen = capture(() => {
    assert.equal(softMax(Number.NaN, 100, 't'), true);
    assert.equal(softMin(undefined, 100, 't'), true);
  });
  assert.equal(seen.length, 2);
  assert.ok(seen.every((m) => /could not be measured/.test(m)));
});
