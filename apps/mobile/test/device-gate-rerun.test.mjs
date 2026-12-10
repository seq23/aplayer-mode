import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decide } from '../scripts/device-gate/rerun-unstarted.mjs';

// Job lists as GitHub gave them for real runs (names, conclusions, step counts, annotations), 7-9 Dec 2026.
const NOT_ACQ = ['The job was not acquired by Runner of type hosted even after multiple attempts', 'Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue times.'];
const job = (name, conclusion, steps, annotations = []) => ({ name, conclusion, steps, annotations });

test('aplayer-mode 48425390510: the build was never started, the rest skipped, merge red: re-run once', () => {
  const d = decide([job('gate / plan', 'success', 10), job('gate / build', 'cancelled', 0, NOT_ACQ),
    job('gate / merge', 'failure', 8), job('gate / ${{ matrix.item.kind }} ${{ matrix.item.name }}', 'skipped', 0)]);
  assert.equal(d.rerun, true); assert.match(d.why, /gate \/ build/);
});

test('keepmyproof 47919949161: one group never started, every group that ran green: re-run once', () => {
  const d = decide([job('gate / plan', 'success', 10), job('gate / build', 'success', 22), job('gate / group A', 'success', 14),
    job('gate / group E', 'cancelled', 0, NOT_ACQ), job('gate / merge', 'failure', 8)]);
  assert.equal(d.rerun, true);
});

test('aplayer-mode 47919981718: a group never started AND groups that ran failed: no re-run, the red stands', () => {
  const d = decide([job('gate / build', 'success', 21), job('gate / group A', 'cancelled', 0, NOT_ACQ),
    job('gate / group B', 'failure', 14), job('gate / group C', 'failure', 14), job('gate / merge', 'failure', 8)]);
  assert.equal(d.rerun, false); assert.match(d.why, /group B: failure, gate \/ group C: failure/);
});

test('keepmyproof 48425493271: every job started and a journey failed: no re-run', () => {
  const d = decide([job('gate / build', 'success', 22), job('gate / group A', 'failure', 14), job('gate / merge', 'failure', 8)]);
  assert.equal(d.rerun, false);
});

test('a job cancelled with no steps for any other reason (a newer run, a person) is never re-run', () => {
  const d = decide([job('gate / build', 'success', 22), job('gate / group A', 'cancelled', 0, ['The operation was canceled.']), job('gate / merge', 'failure', 8)]);
  assert.equal(d.rerun, false);
});

test('a job that started and was then cancelled (a timeout) is a red that stands', () => {
  const d = decide([job('gate / group A', 'cancelled', 9, NOT_ACQ), job('gate / group B', 'cancelled', 0, NOT_ACQ), job('gate / merge', 'failure', 8)]);
  assert.equal(d.rerun, false);
});

test('a run that lists no jobs is a named stop, never a quiet pass', () => {
  assert.match(decide([]).why, /^NAMED STOP \[NO_JOBS\]/);
});
