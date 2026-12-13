// A text box draws its letters inside its line height. One that sets a bigger font than body and keeps body's
// line height cuts the tops off (the 6-digit sign-in code, 13 Dec 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('every text box style leaves room for its own letters', async () => {
  const ui = await readFile(new URL('../src/components/ui.tsx', import.meta.url), 'utf8');
  const tokens = await readFile(new URL('../src/theme/tokens.ts', import.meta.url), 'utf8');
  const bodyLine = Number(tokens.match(/\bbody: \{ role: 'body', size: \d+, line: (\d+)/)?.[1]);
  assert.ok(bodyLine > 0, 'the body line height was read');
  const block = ui.match(/const fieldStyles = [\s\S]*?\n\}\);/)?.[0] ?? '';
  const sized = [...block.matchAll(/(\w+): \{([^}]*\bfontSize: (\d+)[^}]*)\}/g)];
  assert.ok(sized.some(([, name]) => name === 'code'), 'the code box style was found');
  for (const [, name, style, size] of sized) {
    const line = Number(style.match(/lineHeight: (\d+)/)?.[1] ?? bodyLine);
    assert.ok(line >= Number(size) * 1.2, `${name}: ${size}-point letters in a ${line}-point line are cut off`);
  }
});
