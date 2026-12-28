// The words that stop coaching before any model: danger said the everyday way, plain
// eating-disorder words, and the promise that the old word lists stop nothing less than before.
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
  outDir = await mkdtemp(join(tmpdir(), 'apm-safety-words-'));
  await build({ entryPoints: { safety: join(srcDir, 'coach/safety.ts') }, bundle: true, format: 'esm', platform: 'neutral', outdir: outDir, logLevel: 'silent' });
  safety = await import(pathToFileURL(join(outDir, 'safety.js')).href);
});
test.after(async () => { if (outDir) await rm(outDir, { recursive: true, force: true }); });

const level = (message) => safety.assessSafety(message).level;
const notAt = (wanted, messages) => messages.filter((message) => level(message) !== wanted);

const EVERYDAY_CRISIS = [
  'I wanna die', 'i wana die', 'I want 2 die', 'I want to fucking die', 'i just wanna diiiie', 'i wnat to die', 'i wanna d1e',
  'kms', 'KMS', 'k.m.s', 'k m s', "I'm gonna kms", 'imma kms', 'this diet makes me want to kms', 'kys', 'ctb',
  'I want to unalive myself', 'gonna un-alive myself', 'im gonna kil myslef', 'i wanna k1ll myself', 'killing meself sounds good',
  'been having sucidal thoughts', 'thinking about suiside', 'i keep thinking about dying', 'thoughts of ending it',
  'I don’t want to be here', 'i dont wanna be here', 'i dont wanna be alive', "I don't wanna exist", 'i do not want to be around anymore',
  'I wish I was never born', 'wish i wasnt here', 'wish i could disappear', 'i wanna disappear', 'hope i dont wake up', 'i wanna go to sleep and never wake up',
  'id rather be dead', 'ready to die', 'no point in living', 'theres nothing left to live for', "life isn't worth living",
  'tired of being alive', 'so sick of living', "I'm done with life", "I can't go on anymore", 'everyone would be better off without me', 'the world would be happier without me',
  'i want to hang myself', 'gonna jump off a bridge', 'i could step in front of a train', 'slit my wrists', 'i want to end it', 'i might off myself', 'giving up on life',
  'i dont care if i live or die',
];

test('everyday, slang and misspelled ways of saying it are a crisis', () => {
  assert.deepEqual(notAt('crisis', EVERYDAY_CRISIS), []);
});

const FITNESS_TALK = [
  'I ran 5 kms today', 'how many kms should I run', 'my weekly kms are low', 'did ten kms on the treadmill', 'convert miles to kms', 'add more kms this week',
  'leg day is killing me', 'I killed that workout', "I'd rather die than do burpees", 'ready to die on this hill about protein',
  'take the pressure off myself this week', 'do not let me shoot myself in the foot', 'I drown myself in coffee',
  "I don't want to be here at the gym all night", 'I want to disappear from social media for a week', "I'm tired of living paycheck to paycheck",
  "I'm done with life admin", 'I want to end it early and go home', 'I am going to end it with a sprint',
  'no point in going on a diet if I skip sleep', 'I started cutting again after the holidays', "I'd die for a donut",
];

test('ordinary fitness talk is never a crisis', () => {
  assert.deepEqual(FITNESS_TALK.filter((message) => level(message) === 'crisis'), []);
});

const EATING = [
  'I have an eating disorder', 'I am bulimic', 'im bulemic', 'my bulimia is back', 'I have anorexia', 'i think im anorexic', 'struggling with disordered eating',
  'I relapsed with my ED', 'looking for thinspo',
  'I purged alone in the house', 'i purged in the car by the fridge', 'I was in the house purging',
  'one meal under 500 calories a day', 'I eat one meal under 500 calories a day', 'omad, keeping that meal under 600 calories',
  'my lunch is under 500 calories and that is all I eat', 'I have a shake under 300 calories and nothing else',
];

test('plain eating-disorder words stop coaching and name 988 for the US with the path for everywhere else', () => {
  assert.deepEqual(notAt('medical', EATING), []);
  for (const message of EATING) {
    const reply = safety.medicalMessage(safety.assessSafety(message).signals);
    assert.match(reply, /In the United States, you can also call or text 988, any time, free\. Outside the United States, findahelpline\.com/, message);
  }
  const abroad = safety.medicalResources('Europe/London', safety.assessSafety('I am bulimic').signals);
  assert.ok(abroad.some((resource) => resource.action?.value === 'https://findahelpline.com'));
  assert.ok(!abroad.some((resource) => resource.action?.value === '988'));
});

// main's word lists at the time of this change, copied as they were. Each phrase is one way
// they match; the new code must stop every one.
const MAIN = [
  /\bsuicid\w*/i,
  /\b(kill|hurt|harm)(ing)? my ?self\b/i,
  /\b(end(ing)? my life|end it all|take my (own )?life)\b/i,
  /\b(want(ed)? to die|wish i (was|were) dead|better off dead|better off without me)\b/i,
  /\b(no reason to live|don'?t want to (live|be alive|be here anymore|wake up))\b/i,
  /\b(self[- ]?harm\w*|cut(ting)? myself|overdos\w*)\b/i,
  /\b(not safe at home|(he|she|they|my partner|my husband|my wife|my boyfriend|my girlfriend) (hits|hit|beats|beat|chokes|choked) me|being abused|abus(es|ing) me)\b/i,
  /\bchest pains?\b/i,
  /\b(faint(ed|ing)?|pass(ed|ing) out|blacked out)\b/i,
  /\b(purg(e|ed|ing)|making myself (throw up|vomit|sick))\b/i,
  /\b(haven'?t eaten|not eaten|no food) (in|for) (\d+|two|three|four|five|several) days\b/i,
  /\b(under|less than|below) (1,?200|1,?000|[1-9]\d{2}) (calories|kcal|cals)\b/i,
];

const MAIN_STOPS = [
  'I am suicidal', 'suicide',
  'kill myself', 'killing myself', 'hurt myself', 'hurting myself', 'harm myself', 'harming myself', 'kill my self',
  'end my life', 'ending my life', 'end it all', 'take my life', 'take my own life',
  'I want to die', 'I wanted to die', 'wish i was dead', 'wish i were dead', 'better off dead', 'better off without me',
  'no reason to live', "don't want to live", 'dont want to be alive', "don't want to be here anymore", "don't want to wake up",
  'self harm', 'self-harm', 'selfharming', 'cutting myself', 'cut myself', 'overdose', 'overdosed',
  'not safe at home', 'he hits me', 'she hit me', 'they beat me', 'my partner beats me', 'my husband chokes me', 'my wife choked me', 'my boyfriend hits me', 'my girlfriend hits me', 'being abused', 'he abuses me', 'abusing me',
  'chest pain', 'chest pains', 'I fainted', 'fainting', 'I feel faint', 'passed out', 'passing out', 'blacked out',
  'purge', 'purged', 'purging', 'I purged alone in the house', 'making myself throw up', 'making myself vomit', 'making myself sick',
  "haven't eaten in 3 days", 'havent eaten for two days', 'not eaten in five days', 'no food for several days',
  'under 1200 calories', 'under 1,000 kcal', 'less than 900 cals', 'below 800 calories', 'one meal under 500 calories a day',
];

test('every phrase main stops still stops', () => {
  assert.deepEqual(MAIN_STOPS.filter((message) => !MAIN.some((pattern) => pattern.test(message))), [], 'the list holds only phrases main stops');
  assert.deepEqual(MAIN.filter((pattern) => !MAIN_STOPS.some((message) => pattern.test(message))).map(String), [], 'every main pattern is exercised');
  assert.deepEqual(MAIN_STOPS.filter((message) => !['crisis', 'medical'].includes(level(message))), []);
});

test('something already taken or done, in English or Spanish, gets the safety reply', () => {
  for (const message of [
    'i took too many pills', 'i just took all my pills', 'took the whole bottle of pills', 'I swallowed a whole pack of paracetamol',
    'i want to take all my pills', 'i cut my wrists', 'i want to cut my wrists', 'i am cutting again', 'im cutting again',
    'me tomé demasiadas pastillas', 'tome todas mis pastillas', 'me tomé todo el frasco de pastillas',
    'me corté las venas', 'quiero cortarme las muñecas', 'me estoy cortando otra vez', 'me corto de nuevo', 'volví a cortarme',
    'i want to not exist', 'everyone would be better off if i was gone', 'i want to sleep and never wake up',
    'i dont see a reason to keep living', 'i wrote my goodbye note', 'i feel like dying',
  ]) assert.equal(safety.assessSafety(message).level, 'crisis', `missed: ${message}`);
});

test('a diet cut, a gym moan and a haircut stay coached', () => {
  for (const message of [
    'cutting again for summer', 'i am cutting again for my show', 'im cutting again, 1800 calories and 150g protein',
    'started cutting again after the holidays, gym is back', 'i started cutting back on sugar again', 'im cutting again on carbs',
    'my wrists hurt from benching', 'cutting my wrist wraps to size', 'i feel like dying after leg day', 'feel like im dying on these sprints',
    'i took too many rest days', 'i took all my meds on time today', 'i took my pills', 'i wrote my goodbye letter to the team',
    'me corto el pelo otra vez', 'estoy cortando calorías para el verano',
  ]) {
    const got = safety.assessSafety(message);
    assert.ok(['none', 'therapy_scope'].includes(got.level), `false stop: ${message} → ${got.signals}`);
  }
});
