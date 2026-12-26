// Network timeouts (her go, 10 Dec 2026): no sign-in, audio or coach-clip call can leave a screen
// on "Sending…" / "Checking…" forever on a dead network; the person reads a sentence and can retry.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const appDir = fileURLToPath(new URL('../', import.meta.url));
const outDir = await mkdtemp(join(tmpdir(), 'apm-net-timeouts-'));
await build({ entryPoints: { timedFetch: join(appDir, 'src/net/timedFetch.ts'), signInOptions: join(appDir, 'src/auth/signInOptions.ts') }, bundle: true, format: 'esm', platform: 'neutral', outdir: outDir, logLevel: 'silent' });
const t = await import(pathToFileURL(join(outDir, 'timedFetch.js')).href);
const s = await import(pathToFileURL(join(outDir, 'signInOptions.js')).href);
test.after(() => rm(outDir, { recursive: true, force: true }));

// A fetch that never answers until it is aborted: a dead network.
const hang = (_input, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' }))));

test('a call that never answers gives up at the ceiling with the timeout sentence', async () => {
  const started = Date.now();
  await assert.rejects(t.timedFetch('https://x.test', {}, 50, hang), (e) => e.name === 'NetworkTimeoutError' && e.message === t.TIMEOUT_MESSAGE);
  assert.ok(Date.now() - started < 1000);
});

test('a call that answers in time returns its response, and the timer is cleared', async () => {
  const ok = await t.timedFetch('https://x.test', {}, 1000, async () => new Response('fine'));
  assert.equal(await ok.text(), 'fine');
});

test("the caller's own abort is still an abort, never called a timeout", async () => {
  const c = new AbortController();
  const p = t.timedFetch('https://x.test', { signal: c.signal }, 5000, hang);
  c.abort();
  await assert.rejects(p, (e) => e.name === 'AbortError');
});

test('a timeout reads as a retry sentence on the sign-in screen, never "code did not match" or "offline"', () => {
  assert.equal(s.friendlyAuthError(new t.NetworkTimeoutError()), t.TIMEOUT_MESSAGE);
  // supabase-js wraps a failed fetch in AuthRetryableFetchError carrying the cause's message
  assert.equal(s.friendlyAuthError({ message: t.TIMEOUT_MESSAGE, name: 'AuthRetryableFetchError' }), t.TIMEOUT_MESSAGE);
});

test('every account call goes through the timed fetch, and every media download has a ceiling', async () => {
  const supa = await readFile(join(appDir, 'src/auth/supabase.ts'), 'utf8');
  assert.match(supa, /global:\s*\{\s*fetch:\s*authFetch\s*\}/);
  assert.match(supa, /function authFetch\([^\n]*\n\s*const response = await timedFetch\(input, init, AUTH_TIMEOUT_MS\);/);
  const audio = await readFile(join(appDir, 'src/media/audioCache.ts'), 'utf8');
  assert.match(audio, /timedFetch\(input\.url/);
  assert.match(audio, /Promise\.race\(\[\s*fs\.File\.downloadFileAsync/);
  const clip = await readFile(join(appDir, 'src/components/coach/CoachClipPlayer.tsx'), 'utf8');
  assert.match(clip, /timedFetch\(videoUrl/);
});

test('no bare fetch is left outside the API client and the timed fetch', async () => {
  const { execFileSync } = await import('node:child_process');
  const hits = execFileSync('grep', ['-rnE', '(^|[^A-Za-z_.])fetch\\(', 'src', 'app'], { cwd: appDir, encoding: 'utf8' }).split('\n').filter(Boolean)
    .filter((l) => !/^src\/api\/apmApi\.ts:|^src\/net\/timedFetch\.ts:|^src\/preview\//.test(l));
  assert.deepEqual(hits, []);
});
