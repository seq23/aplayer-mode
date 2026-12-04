// The app side of a live coach call (src/media/avatarSession.ts, liveVoiceClient.ts):
//   * the first frame to ElevenLabs carries session variables only, never a prompt override
//     (the coach agents refuse overrides, so one would end every call at the first frame);
//   * a lost start response is retried with the SAME request id (the server replays the first
//     call instead of billing a second); a refusal is never retried;
//   * hang-up sends no call length;
//   * a video join this build cannot render falls back instead of showing a blank video.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const appDir = fileURLToPath(new URL('..', import.meta.url));
const outDir = await mkdtemp(join(tmpdir(), 'apm-live-client-'));
await build({
  entryPoints: { session: join(appDir, 'src/media/avatarSession.ts') },
  bundle: true, format: 'esm', platform: 'neutral', outdir: outDir, logLevel: 'silent',
  external: ['expo-crypto', 'expo-constants', 'expo-secure-store', 'react-native', '@supabase/supabase-js', 'expo-*'],
  plugins: [{ name: 'stub-native', setup(b) { b.onResolve({ filter: /^(expo-|react-native|@supabase)/ }, (a) => ({ path: a.path, namespace: 'stub' })); b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const randomUUID = () => "stub"; export default {}; export const Platform = { OS: "ios" }; export const createClient = () => ({});', loader: 'js' })); } }],
});
const mod = await import(pathToFileURL(join(outDir, 'session.js')).href);
test.after(() => rm(outDir, { recursive: true, force: true }));

test('the ElevenLabs first frame sends session variables, never a prompt override', async () => {
  const frame = mod.liveVoiceInitiationFrame({ session_context: 'ctx 988' });
  assert.deepEqual(frame, { type: 'conversation_initiation_client_data', dynamic_variables: { session_context: 'ctx 988' } });
  assert.equal(JSON.stringify(frame).includes('conversation_config_override'), false);
});

test('a lost start response is retried once with the same request id; a refusal is not retried', async () => {
  const seen = [];
  let n = 0;
  const flaky = async (input) => { seen.push(input.clientRequestId); n += 1; if (n === 1) throw new TypeError('Network request failed'); return { callId: 'c1' }; };
  const ids = ['req-aaaa-1111', 'req-bbbb-2222'];
  const out = await mod.startCoachCall({ mode: 'video' }, 'tok', { start: flaky, newId: () => ids.shift() });
  assert.equal(out.callId, 'c1');
  assert.deepEqual(seen, ['req-aaaa-1111', 'req-aaaa-1111']);

  const { ApiError } = mod.__test;
  const refusedCalls = [];
  const refusing = async (input) => { refusedCalls.push(input); throw new ApiError(403, { error: 'coach_access_required' }); };
  await assert.rejects(mod.startCoachCall({ mode: 'video' }, 'tok', { start: refusing, newId: () => 'req-cccc-3333' }));
  assert.equal(refusedCalls.length, 1, 'an HTTP refusal is shown, not retried');
});

test('a video room this build cannot render is refused so the screen falls back to voice', () => {
  assert.deepEqual(mod.joinCoachCall({ kind: 'daily_room', url: 'https://tavus.daily.co/x' }, {}), { ok: false, reason: 'unsupported_transport' });
});
