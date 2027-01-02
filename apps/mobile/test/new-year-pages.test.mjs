// The New Year custom page (Apple) and custom listing (Google), store/new-year-reset.json. Prepared
// files only: someone pastes them, so they must already fit the stores, use committed pictures, and
// not drift from the main listings they sit on top of.
import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';

const read = async (name) => JSON.parse(await readFile(new URL(`../store/${name}`, import.meta.url), 'utf8'));
const page = await read('new-year-reset.json');
const apple = await read('app-store.json');
const play = await read('google-play.json');
const length = (s) => [...s].length;

test('the Apple New Year page fits Apple, and assigns only approved keywords', () => {
  assert.ok(page.apple.promotionalText && length(page.apple.promotionalText) <= 170, 'promotional text is 1 to 170 characters');
  assert.match(page.apple.promotionalText, /AI coach/, 'the coach is named as AI');
  const approved = apple.keywords.split(',');
  assert.ok(page.apple.keywords.length > 0);
  assert.deepEqual(page.apple.keywords.filter((k) => !approved.includes(k)), []);
});

test('the New Year pictures are committed main-page pictures, year plan first, captions untouched, no Autopilot picture', async () => {
  const main = new Map(apple.screenshots.map((s) => [s.file, s.caption]));
  assert.deepEqual(page.apple.pictures.filter((p) => main.get(p.file) !== p.caption), []);
  assert.equal(page.apple.pictures[0].caption, 'Your next 12 months, on one page.');
  assert.ok(!page.apple.pictures.some((p) => /rules you set/.test(p.caption)), 'the Autopilot picture is left out');
  const sets = Object.values(page.google.pictures);
  assert.equal(sets.length, 3, 'phone, 7 inch and 10 inch');
  for (const set of sets) {
    assert.equal(set.length, page.apple.pictures.length, 'the same pictures in every set');
    assert.ok(!set.some((f) => f.includes('autopilot')));
    assert.match(set[0], /year-plan/);
  }
  for (const file of [...page.apple.pictures.map((p) => p.file), ...sets.flat()]) {
    await access(new URL(`../store/${file}`, import.meta.url));
  }
});

test('the Google New Year listing is its opening on top of the main text, less the live-minute lines', () => {
  const { shortDescription, fullDescription, opening, title, listingUrlParam } = page.google;
  assert.equal(listingUrlParam, 'new-year-reset');
  assert.equal(title, play.title);
  assert.ok(shortDescription && length(shortDescription) <= 80, 'short description is 1 to 80 characters');
  assert.ok(length(fullDescription) <= 4000, `full description is ${length(fullDescription)} characters`);
  const held = (line) => line.startsWith('• Live minutes each month') || line.startsWith('• Text coaching carries on when live minutes');
  assert.equal(fullDescription, `${opening}\n\n${play.fullDescription.split('\n').filter((line) => !held(line)).join('\n')}`);
  assert.doesNotMatch(fullDescription, /Live minutes|live minutes/);
});

test('the Google New Year listing names the main listing\u2019s icon and banner, both committed', async () => {
  const { icon, featureGraphic } = page.google;
  assert.deepEqual([icon, featureGraphic], [play.graphics.icon, play.graphics.featureGraphic]);
  for (const file of [icon, featureGraphic]) await access(new URL(`../store/${file}`, import.meta.url));
});

test('the New Year words carry no price, no rival and no comparison with a human coach', () => {
  for (const words of [page.apple.promotionalText, page.google.shortDescription, page.google.opening]) {
    assert.doesNotMatch(words, /\$|BetterUp|real coach/i);
  }
});
