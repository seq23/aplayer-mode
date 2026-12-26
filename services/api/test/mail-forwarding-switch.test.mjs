// The forwarding switch as deployed (docs/42). No dependencies, so it runs anywhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('wrangler.jsonc has forwarding on in production only', async () => {
  const config = await readFile(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  // In file order: local default, staging, production.
  const values = [...config.matchAll(/"MAIL_FORWARDING_INGEST": "([^"]*)"/g)].map((match) => match[1]);
  assert.deepEqual(values, ['false', 'false', 'true']);
  assert.ok(config.indexOf('"MAIL_FORWARDING_INGEST": "true"') > config.indexOf('"production"'), 'the one that is on is production');
  assert.doesNotMatch(config, /"MAIL_FORWARDING_TEST_USERS"\s*:/, 'the account list is a secret, never in this public file');
});
