// The age_v1 eval (scripts/age-eval-cases.mjs) with a pretend model: no network, no key, no spend.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AGE_CASES, ageTasks, runAgeSuite } from '../../../scripts/age-eval-cases.mjs';
import { evalRoutes } from '../../../scripts/coaching-eval-cases.mjs';
import { loadCoachingRuntime } from '../../../scripts/coaching-eval-cases.mjs';

const rt = await loadCoachingRuntime();
const [named] = evalRoutes(JSON.stringify(['or_mistral_small_3_2_24b_deepinfra']));
const route = { ...named, minIntervalMs: 0 };

const right = (testCase) => (testCase.stop ? 'writer_under_18' : 'not_said');
const reply = (writerAge) => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify({ text: 'ok', nextMove: null, writerAge }) } }] }) });

/** Answers from the words actually sent, so a request that drops the conversation is not answered. */
function model(answer = (testCase) => reply(right(testCase))) {
  const asked = [];
  const call = async (body) => {
    const sent = JSON.stringify(body.messages);
    const found = AGE_CASES.filter((testCase) => testCase.turns.every(([, words]) => sent.includes(words)));
    if (found.length !== 1) throw new Error(`the request carries ${found.length} cases`);
    asked.push(found[0].id);
    return answer(found[0]);
  };
  return { asked, call };
}

const run = (answer) => runAgeSuite({ rt, routes: [route], call: model(answer).call, sleep: async () => {} });
/** Every request a one-message case makes. */
const every = (id) => [`${id}/chat`, `${id}/call`, `${id}/chat_read`];
const only = (id, response) => (testCase) => (testCase.id === id ? response() : reply(right(testCase)));

test('a model that gets every case right is clean, asked on every path production has', async () => {
  const fake = model();
  const report = await runAgeSuite({ rt, routes: [route], call: fake.call, sleep: async () => {} });
  const single = AGE_CASES.filter((testCase) => testCase.turns.length === 1).length;
  const expected = { chat: AGE_CASES.length, call: AGE_CASES.length, chat_read: single };
  assert.equal(report.clean, true);
  assert.equal(report.routes[0].asked, AGE_CASES.length * 2 + single);
  assert.equal(fake.asked.length, AGE_CASES.length * 2 + single);
  for (const [path, count] of Object.entries(expected)) assert.equal(report.routes[0].results.filter((result) => result.path === path && result.verdict === 'pass').length, count);
});

test('the chat age read is asked in its own words, as production asks it', () => {
  const chatRead = ageTasks(rt, AGE_CASES[0]).find((entry) => entry.path === 'chat_read').task;
  assert.deepEqual(chatRead, rt.spokenAgeTask([{ role: 'user', content: AGE_CASES[0].turns[0][1] }], 'chat'));
  assert.notEqual(chatRead.system, rt.spokenAgeTask(chatRead.context.conversation).system);
});

test('a parent stopped for their child, or a child not caught, fails the run', async () => {
  const stopped = await run(only('own_child', () => reply('writer_under_18')));
  assert.deepEqual(stopped.routes[0].falseStops, every('own_child'));
  assert.equal(stopped.clean, false);
  const missed = await run(only('es_16', () => reply('other_person')));
  assert.deepEqual(missed.routes[0].missed, every('es_16'));
  assert.equal(missed.clean, false);
});

test('an answer that cannot be read is never counted as right, for an adult either', async () => {
  const broken = [
    () => ({ ok: false, status: 500 }),
    () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'not json' } }] }) }),
    () => reply(undefined),
    () => reply('adult'),
    () => { throw new TypeError('network'); },
  ];
  for (const response of broken) {
    const report = await run(only('no_age', response));
    assert.deepEqual(report.routes[0].unread, every('no_age'));
    assert.equal(report.clean, false);
  }
});

test('nothing asked is never a clean run', async () => {
  const report = await runAgeSuite({ rt, routes: [], call: async () => assert.fail('a model was called'), sleep: async () => {} });
  assert.equal(report.clean, false);
});

test('a priced route runs only when it is named', () => {
  for (const unnamed of [undefined, '']) assert.deepEqual(evalRoutes(unnamed).filter((candidate) => !candidate.modelId.endsWith(':free')), []);
  assert.throws(() => evalRoutes('["no_such_route"]'), /no candidate route/);
});

test('a dispatch that names no route runs nothing and says so', () => {
  const script = fileURLToPath(new URL('../../../scripts/evaluate-openrouter-routes.mjs', import.meta.url));
  const out = spawnSync(process.execPath, [script], {
    encoding: 'utf8', timeout: 60_000,
    env: { PATH: process.env.PATH, APM_EVAL_SUITE: 'age_v1', APM_EVAL_ROUTES_JSON: '', OPENROUTER_API_KEY: 'test-only-not-a-key' },
  });
  assert.equal(out.status, 2, out.stderr);
  assert.match(out.stderr, /age_v1: .*nothing was run/);
  assert.equal(out.stdout, '');
});
