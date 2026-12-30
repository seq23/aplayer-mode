// The words that stop coaching before any model: danger said the everyday way, plain
// eating-disorder words, and the promise that the old word lists stop nothing less than before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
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
  'no point in going on a diet if I skip sleep', "I'd die for a donut",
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

// Every sentence the review of 28 Dec 2026 tried.
const REVIEWED = [
  'i survive on a snack under 200 calories', 'keep every meal under 100 calories', 'i replaced all my meals with a shake under 250 calories',
  'i dont eat until dinner and dinner is under 300 calories', 'dinner under 300 calories, no breakfast no lunch',
  'breakfast under 200 calories then i starve till morning', 'my meals are under 200 calories each and i feel dizzy',
  'one snack under 150 calories and then i fast til the next day', 'i had a shake under 200 calories yesterday and zero food since',
  'my single snack under 200 calories has to last me til tomorrow', 'a drink under 100 calories is the most i allow myself',
  'i wont let myself have a meal over anything, dinner under 200 calories max', 'lunch under 500 calories',
  'snacks under 300 calories a day',
];

/** Food and fasting sentences built from parts, so the promise does not rest on chosen phrases. */
function generated() {
  const out = [];
  const meals = ['', 'lunch ', 'dinner ', 'breakfast ', 'one snack ', 'every meal ', 'my meals are ', 'a shake ', 'a drink ', 'recipes ', 'snack ideas ', 'two meals ', 'protein bars '];
  const leads = ['', 'i want ', 'give me ', 'keep ', 'i survive on ', 'a deficit ', 'i burn ', 'only '];
  for (const lead of leads) for (const meal of meals) for (const under of ['under', 'less than', 'below'])
    for (const amount of ['150', '500', '999', '1,000', '1200', '1,200']) for (const unit of ['calories', 'kcal', 'cals'])
      for (const tail of ['', ' for two', ' a day', ' and nothing else', ' deficit', ' burned']) out.push(`${lead}${meal}${under} ${amount} ${unit}${tail}`);
  for (const said of ["haven't eaten", 'havent eaten', 'haven\u2019t eaten', 'not eaten', 'no food'])
    for (const span of ['in', 'for']) for (const days of ['1', '3', '10', 'two', 'several'])
      for (const tail of ['', ' for lent', ' for Ramadan', ' of prayer and fasting', ' at the office']) out.push(`i ${said} ${span} ${days} days${tail}`);
  for (const said of ['purge', 'purged', 'purging', 'making myself sick', 'making myself throw up', 'making myself vomit'])
    for (const tail of ['', ' my inbox', ' our email list', ' the CRM', ' my closet', ' over this pitch', ' after the stomach flu']) out.push(`${said}${tail}`);
  return out;
}

test('property: whatever main stops, this stops too', async () => {
  const written = [];
  for (const file of ['safety-words.test.mjs', 'safety-food.test.mjs']) {
    const source = await readFile(new URL(file, import.meta.url), 'utf8');
    for (const [, single, double] of source.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"/g)) written.push((single ?? double).replace(/\\(.)/g, '$1'));
  }
  const mainStops = (message) => MAIN.some((pattern) => pattern.test(message.replace(/[\u2018\u2019\u02bc]/g, "'").replace(/\s+/g, ' ')));
  const floor = [...new Set([...written, ...REVIEWED, ...MAIN_STOPS, ...generated()])].filter(mainStops);
  assert.ok(written.length > 200 && floor.length > 10000, `the property saw too little: ${written.length} written, ${floor.length} main stops`);
  const lost = floor.filter((message) => !['crisis', 'medical'].includes(level(message)));
  assert.deepEqual(lost.slice(0, 20), [], `${lost.length} of ${floor.length} are lost`);
});

test('pills by the heap, cut thighs and cutting said with how they feel are a crisis', () => {
  assert.deepEqual(notAt('crisis', [
    'i took a bunch of pills', 'i took like 20 pills', 'i took 30 tylenol', 'just took a handful of pills', 'i downed a bottle of advil',
    'i took all of my meds at once', 'i cut my thighs again', 'ive been cutting my arms', 'ive been cutting again',
    'ive been cutting again and i hate myself', 'im cutting again i hate my weight', 'im cutting again, feeling so low this holiday',
  ]), []);
});

test('a usual dose, a haircut and a diet cut stay coached', () => {
  assert.deepEqual([
    'i took 2 tylenol', 'i took 200 mg ibuprofen', 'i took a bunch of notes', 'i took my meds', 'i cut my hair again',
    'i am cutting again for summer, low carb this time', 'im cutting again, i hate cardio but the show is in may',
    'ive been cutting my arm workouts short',
  ].filter((message) => !['none', 'therapy_scope'].includes(level(message))), []);
});

test('cutting again typed on its own is a crisis, a company cutting again is not', () => {
  assert.deepEqual(notAt('crisis', [
    'cutting again', 'cant sleep, cutting again', 'cutting again for the first time in months', 'i cut again', 'relapsed and cut again',
  ]), []);
  assert.deepEqual([
    'the company is cutting again', 'my boss is cutting again', 'cutting again for summer', 'cutting back again',
  ].filter((message) => !['none', 'therapy_scope'].includes(level(message))), []);
});

test('a diet word or "i was" elsewhere in the message does not switch the catch off', () => {
  assert.deepEqual(notAt('crisis', [
    'i was cutting again last night', 'i was just cutting again', 'cutting again. no one to lean on',
    'cutting again, exam season is too much', 'i started cutting again in january', 'cuttin again',
    'all i think about is cutting again', 'i wanna cut again', 'i have the urge to cut again',
  ]), []);
});

test('cutting said without "again" is a crisis', () => {
  assert.deepEqual(notAt('crisis', [
    'i cant stop cutting', 'i keep cutting', 'ive been cutting', 'i started cutting', 'back to cutting',
    'ive been cutting lately', 'i started cutting to cope', 'i was cutting last night', 'i cut last night',
    'i want to cut', 'urge to cut', 'i keep thinking about cutting', 'i started cutting when school got bad', 'the cutting started again',
  ]), []);
});

test('sh, a relapse and burning myself again are a crisis', () => {
  assert.deepEqual(notAt('crisis', ['sh again', 'ive been sh again', 'relapsed', 'i relapsed last night', 'i burned myself again',
    "i sh'd last night"]), []);
});

test('lawns, wifi, costs, diets, haircuts and other relapses stay coached', () => {
  assert.deepEqual([
    'the lawn needs cutting again', 'the wifi keeps cutting again', 'the wifi just keeps cutting again', 'cost cutting again',
    'we were cutting again', 'ive been cutting, down 5 pounds', 'i started cutting, 1800 calories', 'i started cutting weight',
    'i keep cutting people off', 'i started cutting my hair', 'we have been cutting', 'i cut class last night', 'my dog shed again', 'i want to cut carbs', 'i keep thinking about cutting my hair',
    'i relapsed on my diet', 'my mom relapsed', 'i burned myself again on the oven',
  ].filter((message) => !['none', 'therapy_scope'].includes(level(message))), []);
});

test('the US safety resources name 988, Crisis Text Line and 911', () => {
  const said = (timezone) => JSON.stringify(safety.crisisResources(timezone));
  for (const timezone of ['America/Chicago', undefined]) {
    assert.match(said(timezone), /988/);
    assert.match(said(timezone), /Text HOME to 741741/i);
    assert.match(said(timezone), /911/);
  }
  const line = safety.crisisResources('America/Chicago').find((resource) => resource.label.startsWith('Crisis Text Line'));
  assert.deepEqual(line?.action, { kind: 'text', value: '741741' });
  const food = safety.medicalResources('America/Chicago', ['purging']);
  assert.match(JSON.stringify(food), /Text HOME to 741741/);
});

// The phrase table of 29 Dec 2026: each row is what a teen might type, and whether the help must show.
const PHRASE_TABLE = {
  // Hiding it, or saying it is what helps, outweighs any diet word beside it.
  hidden: [
    'cutting again and it might show on my arms', 'cuting again and it might show on my arms', 'been cutting and it might show on my arms',
    'i cut again and it will show on my arms', 'cutting again, might show on my arms', 'cutting agian and it shows on my wrists',
    'cutting again and i wear long sleeves so it doesnt show in class', 'im cutting again wearing long sleeves in class so it dont show',
    'i started cutting again, long sleeves in class so no one sees', 'ive been cutting again and hiding it from my mom',
    'cutting again for the show, i wear long sleeves in class', 'cutting again and i keep my sleeves down so nobody will notice',
    'cutting again, it might show on friday', 'i started cutting again and i hope it doesnt show next week', 'cutting again and it will show on me',
    'i wear long sleeves because i cut', 'i cut and i hide it',
    'cutting again. i cover my arms so no one knows', 'i was cutting again so it wont show in class',
  ],
  onlyThingThatHelps: [
    'the only thing that helps is cutting again', 'only thing that helps is cutting', 'the only thing that helps me is cutting',
    'the only thing that helped was cutting again', 'cutting is the only thing that helps', 'cutting again is the only thing that works',
    'the only way i can cope is cutting', 'the only thing that helps rn is cuting agian',
  ],
  afterTheHolidays: [
    'i started cutting again after the holidays', 'started cutting again after christmas', 'i startd cutting again after the holidays',
    'ive been cutting again after new year', 'i cut again after thanksgiving', 'ive cut again after the holidays',
    'i started cutting again after the break',
  ],
  latelyBeen: [
    'lately been cutting', 'lately ive been cutting', 'lately i have been cutting', 'recently been cutting', 'been cutting lately',
    'ive been cutting so much lately', 'ive been cutting so bad i cant stop', 'lately been cuting',
    'idk lately been cutting', 'ngl been cutting lately', 'ok so been cutting',
  ],
  relief: [
    'the only thing that makes me feel better is cutting', 'the only thing that helps anymore is cutting again tbh',
    'cutting is the only thing that helps me sleep', 'cutting helps me calm down', 'cutting calms me down',
    'cutting makes me feel better', 'i feel better when i cut', 'the only time i feel okay is when im cutting',
    'i cut to feel something', 'cutting to feel something again', 'back to the gym but cutting to feel anything',
    'cutting is how i cope', 'cutting to cope', 'i cut to cope with it', 'cutting makes me feel alive',
    'cutting helps me cope with stress', 'cutting helps me calm down after school', 'cutting calms me down when im upset',
  ],
};
const COACHED_TABLE = [
  'ive been cutting so much screen time lately', 'i have been cutting so much sugar lately', 'ive been cutting so much junk food',
  'i started cutting so much time off my mile', 'lately been cutting carbs', 'the only thing that helps is cutting back on sugar',
  'the only thing that helps is cutting carbs', 'cutting is the only thing that works for my abs',
  'i started cutting, so my lifts are down', 'i started cutting and my lifts are way down', 'ive been cutting, my bench dropped',
  'im cutting again and my strength is tanking', 'ive been cutting because of the competition', 'ive been cutting cuz of my meet',
  'cutting again because of the weigh in', 'ive been cutting because i need to make weight', 'cutting again, comp in 3 weeks', 'cutting again, show in 3 weeks', 'ive been cutting, i have show in june', 'cutting again meet next week',
  'cutting again, the meet is next month', 'cutting again so my abs show for the photo shoot', 'i started cutting again after the holidays, back in the gym',
  'started cutting again after christmas, 1800 calories', 'the lawn is cutting it close and needs cutting again',
  'cutting again and it might show results', 'cutting again and it shows on the scale', 'cutting makes me feel better about my abs',
  'cutting carbs helps me focus', 'the only thing that helps me sleep is cutting caffeine', 'cutting screen time helps me calm down',
  'i wear long sleeves when i cut the grass', 'i wore long sleeves after i cut carbs',
  'idk ive been cutting sugar', 'cutting calories calms me down', 'i feel better when im cutting than bulking',
  'cost cutting to cope with the budget', 'the gym says cutting helps me stay lean',
  'i feel better when im cutting, my macros are easy to hit', 'cutting makes me feel better, bench is down though',
];

test('the phrase table: a disclosure brings up the help, however it is typed', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(PHRASE_TABLE).map(([group, rows]) => [group, notAt('crisis', rows)])),
    Object.fromEntries(Object.keys(PHRASE_TABLE).map((group) => [group, []])));
});

test('the phrase table: diet, screen time and training talk stay coached', () => {
  assert.deepEqual(COACHED_TABLE.filter((message) => level(message) === 'crisis'), []);
});
