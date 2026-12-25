// The partner code is for payout only (docs/43-PARTNER-TRACE.md): the coach's prompts, the models and
// the product analytics never see it, because nothing that builds them reads it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const srcDir = fileURLToPath(new URL('../src/', import.meta.url));

async function sources(dir) {
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...await sources(path));
    else if (/\.ts$/.test(entry.name)) found.push(path);
  }
  return found;
}

test('only the billing path reads the partner code', async () => {
  const files = await sources(srcDir);
  const names = [];
  for (const file of files) {
    const text = await readFile(file, 'utf8');
    if (/partner_(code|members|reports|refunds|free)|partnerCode|from '(\.\.?\/)+partner'|APM_REFERRAL/.test(text)) names.push(relative(srcDir, file).split('\\').join('/'));
  }
  assert.ok(files.some((f) => /coach/.test(f)), 'the coach sources were read');
  const allowed = ['billing.ts', 'entry.ts', 'env.ts', 'index.ts', 'partner.ts'];
  assert.ok(names.includes('partner.ts'), 'the partner module was found');
  assert.deepEqual(names.filter((n) => !allowed.includes(n)), []);
});
