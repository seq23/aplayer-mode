// The What's New text (store/whats-new.md) is written for the version the next build ships. It has two
// notes: Google Play's (500 characters) and the App Store's (4000, and it carries every Play line).
// A version bump without new notes goes red here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const notes = await readFile(new URL('../store/whats-new.md', import.meta.url), 'utf8');
const app = JSON.parse(await readFile(new URL('../app.json', import.meta.url), 'utf8')).expo;

const section = (md, name) => md.match(new RegExp(`^## ${name}\\n([\\s\\S]+?)(?=\\n## |(?![\\s\\S]))`, 'm'))?.[1].trim() ?? '';
const bullets = (body) => body.split('\n').filter((line) => line.startsWith('• '));

export function noteProblems(md, version) {
  const out = [];
  const written = md.match(/^# What's new in (\S+)$/m)?.[1];
  if (written !== version) out.push(`written for ${written ?? 'no version'}, the build ships ${version}`);
  const play = section(md, 'en-US');
  if (!play) out.push('en-US note is empty');
  if ([...play].length > 500) out.push('en-US note over 500 characters');
  const apple = section(md, 'App Store en-US');
  if (!apple) out.push('App Store note is empty');
  if ([...apple].length > 4000) out.push('App Store note over 4000 characters');
  const missing = bullets(play).filter((line) => !bullets(apple).includes(line));
  if (apple && missing.length) out.push(`App Store note is missing ${missing.length} Play line(s)`);
  return out;
}

const note = (play, apple) => `# What's new in ${app.version}\n\n## en-US\n${play}\n\n## App Store en-US\n${apple}\n`;

test('What\'s New is written for the shipping version and fits both stores', () => {
  assert.deepEqual(noteProblems(notes, app.version), []);
});

test('the check fails on the wrong version, an empty note, a long one and a line the App Store lacks', () => {
  assert.deepEqual(noteProblems(notes, '9.9.9'), [`written for ${app.version}, the build ships 9.9.9`]);
  assert.deepEqual(noteProblems(note('', 'a'), app.version), ['en-US note is empty']);
  assert.deepEqual(noteProblems(note('a'.repeat(501), 'a'), app.version), ['en-US note over 500 characters']);
  assert.deepEqual(noteProblems(note('a', ''), app.version), ['App Store note is empty']);
  assert.deepEqual(noteProblems(note('a', 'a'.repeat(4001)), app.version), ['App Store note over 4000 characters']);
  assert.deepEqual(noteProblems(note('• one\n• two', '• one'), app.version), ['App Store note is missing 1 Play line(s)']);
});
