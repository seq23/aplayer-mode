// The What's New text (store/whats-new.md) is written for the version the next build ships, and fits
// Google Play's 500-character release note. A version bump without new notes goes red here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const notes = await readFile(new URL('../store/whats-new.md', import.meta.url), 'utf8');
const app = JSON.parse(await readFile(new URL('../app.json', import.meta.url), 'utf8')).expo;

export function noteProblems(md, version) {
  const out = [];
  const written = md.match(/^# What's new in (\S+)$/m)?.[1];
  if (written !== version) out.push(`written for ${written ?? 'no version'}, the build ships ${version}`);
  const body = md.match(/^## en-US\n([\s\S]+?)(?=\n## |(?![\s\S]))/m)?.[1].trim() ?? '';
  if (!body) out.push('en-US note is empty');
  if ([...body].length > 500) out.push('en-US note over 500 characters');
  return out;
}

test('What\'s New is written for the shipping version and fits Play', () => {
  assert.deepEqual(noteProblems(notes, app.version), []);
});

test('the check fails on the wrong version, an empty note and a long one', () => {
  assert.deepEqual(noteProblems(notes, '9.9.9'), [`written for ${app.version}, the build ships 9.9.9`]);
  assert.deepEqual(noteProblems(`# What's new in ${app.version}\n\n## en-US\n`, app.version), ['en-US note is empty']);
  assert.deepEqual(noteProblems(`# What's new in ${app.version}\n\n## en-US\n${'a'.repeat(501)}\n`, app.version), ['en-US note over 500 characters']);
});
