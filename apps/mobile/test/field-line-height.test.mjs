// A text box draws its letters inside its line height. One that sets a bigger font than body and keeps body's
// line height cuts the tops off (the 6-digit sign-in code, 13 Dec 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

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

// Android's largest text cut the bottom of the "g" in "cognitive load." on the welcome screen (24 Dec 2026).
// Outfit needs 1.26 of its size for one line, and Android scales size and line height on separate curves.
test('enlarged text never squeezes a display line under the font\'s own height; normal text keeps the design line', async () => {
  const outdir = await mkdtemp(join(tmpdir(), 'apm-line-'));
  try {
    await build({ entryPoints: [fileURLToPath(new URL('../src/theme/tokens.ts', import.meta.url))], bundle: true, format: 'esm', platform: 'neutral', outfile: join(outdir, 'tokens.mjs'), logLevel: 'silent' });
    const { typeScale, lineHeightFor } = await import(pathToFileURL(join(outdir, 'tokens.mjs')).href);
    const scaling = Object.entries(typeScale).filter(([, spec]) => spec.role === 'display' && spec.maxScale > 1);
    assert.ok(scaling.some(([name]) => name === 'hero'), 'the welcome headline style was checked');
    for (const [name, spec] of Object.entries(typeScale)) assert.equal(lineHeightFor(spec, 1), spec.line, `${name} changed at normal text size`);
    for (const [name, spec] of scaling) {
      for (const fontScale of [1.15, 1.3, 2]) {
        const line = lineHeightFor(spec, fontScale);
        assert.ok(line === undefined || line >= spec.size * 1.26, `${name} at ${fontScale}: a ${line} line cuts ${spec.size}-point letters`);
      }
    }
  } finally { await rm(outdir, { recursive: true, force: true }); }
  const provider = await readFile(new URL('../src/theme/ThemeProvider.tsx', import.meta.url), 'utf8');
  assert.match(provider, /const \{ fontScale \} = useWindowDimensions\(\);/);
  assert.match(provider, /lineHeight: lineHeightFor\(spec, fontScale\)/);
  assert.match(provider, /type: buildType\(fontsLoaded, fontScale\)/);
});
