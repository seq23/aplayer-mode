import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

// Dates written in numbers (14.01.2027): read when one reading is possible, never guessed when two are.
// Only invented mail.
const bundle = await build({ entryPoints: [new URL('../src/mailForwarding.ts', import.meta.url).pathname], bundle: true, format: 'esm', platform: 'node', write: false, logLevel: 'error' });
const { checkExtraction } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

const ask = (quote, dueAt, over = {}) => ({ type: 'deadline', summary: quote, owner: 'user', dueAt, confidence: 0.9, quote, asksForMoney: false, noticeIndex: -1, ...over });
const read = (line, item) => checkExtraction({ signals: [item], subscriptions: [] }, `Fwd: note\n${line}`);

test('a day-first date with one possible reading is read, not taken for a phone number', () => {
  for (const written of ['14.01.2027', '14-01-2027', '14.01.27', '1.25.2027', '05.05.2027']) {
    const line = `Please send the signed form by ${written}.`;
    const day = written === '1.25.2027' ? '2027-01-25' : written === '05.05.2027' ? '2027-05-05' : '2027-01-14';
    const found = read(line, ask(line, day));
    assert.deepEqual(found.signals.map((s) => [s.summary, s.dueAt]), [[line, `${day}T12:00:00.000Z`]], written);
    assert.equal(found.heldBack, 0, written);
  }
});

test('a date that reads two ways keeps the ask and leaves the date out, whichever way the reader guessed', () => {
  const line = 'Please send the signed form by 03.04.2027.';
  for (const guess of ['2027-04-03', '2027-03-04', '2027-03-04T09:00:00Z']) {
    const found = read(line, ask(line, guess));
    assert.deepEqual(found.signals.map((s) => [s.summary, s.dueAt]), [[line, null]], guess);
  }
});

test('another day in the same email, or the same day also written in full, stays', () => {
  const line = 'Invoice dated 03.04.2027. Please reply by Friday.';
  assert.equal(read(line, ask(line, '2027-03-12')).signals[0].dueAt, '2027-03-12T12:00:00.000Z');
  const both = 'Please reply by 03.04.2027 (2027-04-03).';
  assert.equal(read(both, ask(both, '2027-04-03')).signals[0].dueAt, '2027-04-03T12:00:00.000Z');
});

test('a subscription dated only in a two-way form is left out and counted, never given a guessed date', () => {
  const line = 'StreamBox renews at $17.99 on 03.04.2027.';
  const row = { service: 'StreamBox', amount: 17.99, currency: 'USD', date: '2027-04-03', cadence: 'monthly', finding: 'none', quote: line, confidence: 0.9 };
  const found = checkExtraction({ signals: [], subscriptions: [row] }, `Fwd: note\n${line}`);
  assert.deepEqual([found.subscriptions, found.heldBack], [[], 1]);
  const sure = 'StreamBox renews at $17.99 on 14.01.2027.';
  assert.equal(checkExtraction({ signals: [], subscriptions: [{ ...row, date: '2027-01-14', quote: sure }] }, sure).subscriptions.length, 1);
});

test('phone numbers are still held back', () => {
  for (const phone of ['555-123-4567', '020 7946 0958', '31.13.2027 4455', '+44 20 7946 0958']) {
    const line = `Please call the office on ${phone} today.`;
    assert.deepEqual(read(line, ask(line, null)).signals, [], phone);
  }
});
