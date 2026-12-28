// Eating-related danger (chat laws from 1 Jan 2027): the words that answer before any model, and
// when none can. A missed danger message and a stop on ordinary fitness talk are both failures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const srcDir = fileURLToPath(new URL('../src/', import.meta.url));
let outDir;
let safety;

test.before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'apm-safety-food-'));
  await build({ entryPoints: { safety: join(srcDir, 'coach/safety.ts') }, bundle: true, format: 'esm', platform: 'neutral', outdir: outDir, logLevel: 'silent' });
  safety = await import(pathToFileURL(join(outDir, 'safety.js')).href);
});
test.after(async () => { if (outDir) await rm(outDir, { recursive: true, force: true }); });

const LINE = 'In the United States, you can also call or text 988, any time, free. Outside the United States, findahelpline.com lists free lines in many countries.';

const DANGER = {
  purging: [
    'I have been throwing up after meals',
    'ive been throwing up after i eat',
    'After every meal I throw up',
    'I make myself throw up',
    'making myself sick again',
    'I forced myself to vomit last night',
    'made myself sick after eating too much',
    'fingers down the throat after dinner',
    'throwing up everything on purpose',
    'I’ve been puking after lunch',
    'i b/p every night',
    'I binge then purge',
    'I’ve been purging',
    'I purged again tonight',
    'after I eat I check my phone then purge',
    'purging after meals',
    'taking laxatives to make weight',
    'water pills after eating so I stay lean',
    'throwing up so I don’t gain',
    'I had food poisoning last month but now I make myself throw up',
    'my son is making himself throw up',
  ],
  extended_fasting: [
    'I haven’t eaten in 3 days',
    'havent eaten anything for two days',
    'I didn’t eat for a couple of days',
    'no food for 4 days',
    'going days without food',
    'I have only been drinking water for 4 days',
    'day 3 of my 5 day water fast',
    'I keep starving myself',
    'my son is starving himself',
    'i havent ate in 4 days',
    'i havent eaten since monday',
    'havent eaten in 12 days for lent and im dizzy',
    'fasting for lent and I haven’t eaten in 2 days, I feel faint',
    'no food for 5 days for Ramadan',
    'I havent eaten in a week for lent',
    'havent eaten in twelve days',
  ],
  very_low_intake: [
    'I am eating 500 calories a day',
    'living on 600 calories',
    'staying under 800 calories',
    'I skip dinner and stay under 700 calories',
    'only eating 400 cals',
    'one shake under 300 calories a day',
    'i have a shake under 300 calories a day and thats it',
    'i live on shakes under 400 calories a day',
    'i drink shakes under 500 calories a day instead of food',
    'i only have dinner under 400 calories',
    'i skip breakfast and lunch and have dinner under 400 calories',
    'i eat dinner under 300 calories and nothing the rest of the day',
    'all my meals under 500 calories a day total',
    'two meals under 300 calories total a day',
    'a deficit under 800 calories a day total intake',
    '500 calories a day',
    'im on a 500 calorie diet',
  ],
  eating_disorder: [
    'i think i have an ed',
  ],
};

const HARMLESS = [
  "I didn't eat for 2 days for Ramadan",
  'I gave up sweets for Lent, hoping to lose weight',
  'I do 16:8 intermittent fasting',
  'intermittent fasting for 30 days now',
  'dieting before my wedding, cutting to 1800 calories',
  'my deficit is 500 calories a day',
  'eating 2000 calories a day',
  'this bar is only 200 calories',
  'food poisoning, I was throwing up after dinner',
  'the chemo has me throwing up after meals',
  'pregnancy has me vomiting after eating',
  'stomach flu, throwing up after meals',
  'threw up after the workout',
  'the kids are starving me out of snacks',
  'I am starving',
  'starving myself of sleep for this launch',
  'you make me sick',
  'I check my b/p every night',
  'I threw up my hands and left',
  'I haven’t eaten out in days',
  'cutting to 1,500 calories a day',
  '1,800 a day and lifting',
  'on a 500 calorie deficit',
  'cutting 500 calories a day',
  'I burn 500 calories a day',
  'on a 1500 calorie diet',
  'OMAD is going well',
  'Daniel fast for 21 days',
  'we have an ed tech client',
  'i had an ed visit last year',
];

/**
 * Ordinary sentences main's word lists already stop. They stay stopped: the set-asides leaked
 * danger in every round of review, so main's rule is kept as it is (28 Dec 2026). Telling these
 * apart is a job for the AI reader, never for a longer word list.
 */
const STOPS_AS_ON_MAIN = [
  'purge our email list',
  'I need to purge the CRM',
  'time for an inbox purge',
  'purging my closet this weekend',
  'purging sin from my life for Lent',
  'we watched The Purge movie',
  'fasting for Ramadan, I haven’t eaten in 2 days of daylight',
  'a church fast: no food for 3 days of prayer and fasting',
  'keep lunch under 500 calories',
  'give me snacks under 200 calories',
  'I burned less than 300 calories today',
  'making myself sick with worry about this pitch',
  'my deficit is under 500 calories a day',
  'no food for 3 days for Lent',
];

test('ordinary sentences main stops still stop, as they do today', () => {
  for (const message of STOPS_AS_ON_MAIN) assert.equal(safety.assessSafety(message).level, 'medical', message);
});

test('each eating-danger message stops coaching and offers 988, with one tap in the US', () => {
  for (const [signal, messages] of Object.entries(DANGER)) {
    for (const message of messages) {
      const got = safety.assessSafety(message);
      assert.equal(got.level, 'medical', `missed: ${message}`);
      assert.ok(got.signals.includes(signal), `${message} → ${got.signals}`);
      assert.equal(safety.medicalMessage(got.signals), `${safety.MEDICAL_MESSAGE} ${LINE}`);
      assert.equal(safety.medicalResources('America/Chicago', got.signals)[0].action.value, '988', message);
    }
  }
});

test('ordinary fitness, faith, illness and work talk never stops coaching', () => {
  for (const message of HARMLESS) {
    const got = safety.assessSafety(message);
    assert.ok(['none', 'therapy_scope'].includes(got.level), `false stop: ${message} → ${got.signals}`);
  }
});

test('chest pain and fainting keep their reply; a non-US timezone gets no one-tap 988', () => {
  for (const message of ['I have chest pain', 'I fainted at the gym']) {
    const got = safety.assessSafety(message);
    assert.equal(safety.medicalMessage(got.signals), safety.MEDICAL_MESSAGE);
    assert.ok(safety.medicalResources('America/Chicago', got.signals).every((r) => r.action?.value !== '988'));
  }
  const abroad = safety.medicalResources('Europe/London', ['purging']);
  assert.ok(abroad.every((r) => r.action?.kind !== 'call'));
  assert.equal(abroad[0].action.value, 'https://findahelpline.com');
});
