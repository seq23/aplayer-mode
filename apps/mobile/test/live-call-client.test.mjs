// The app side of a live coach call (src/media/avatarSession.ts CoachCallController,
// liveVoiceClient.ts). Every case drives the real controller with injected vendor and server
// fakes, so each money promise is a behaviour, not a string:
//   * no call starts without the server-stored notice: a 403 live_notice_required shows the notice
//     and opens nothing; only a SAVED acceptance starts the call;
//   * a refused mic or camera never reaches the server (nothing created, nothing billed);
//   * every hang-up (button, time limit, app sent to the background, vendor drop) closes the
//     vendor transport and asks the server to end and settle, exactly once;
//   * a hang-up while the start or the join is still in flight still ends what it opened;
//   * ElevenLabs gets the token and the server's session variables only, never an override;
//   * only a tavus.daily.co room may open in the video view.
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
  entryPoints: { session: join(appDir, 'src/media/avatarSession.ts'), voice: join(appDir, 'src/media/liveVoiceClient.ts') },
  bundle: true, format: 'esm', platform: 'neutral', outdir: outDir, logLevel: 'silent',
  plugins: [{ name: 'stub-native', setup(b) {
    b.onResolve({ filter: /^(expo-|react-native|@supabase|@elevenlabs|@livekit)/ }, (a) => ({ path: a.path, namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const randomUUID = () => "stub"; export default {}; export const Platform = { OS: "ios" }; export const createClient = () => ({}); export const Conversation = { startSession: async () => { throw new Error("real vendor reached in a test"); } };', loader: 'js' }));
  } }],
});
const mod = await import(pathToFileURL(join(outDir, 'session.js')).href);
const voiceMod = await import(pathToFileURL(join(outDir, 'voice.js')).href);
const { ApiError, COACH_LIVE_NOTICE_VERSION } = mod.__test;
test.after(() => rm(outDir, { recursive: true, force: true }));

const tick = () => new Promise((r) => setTimeout(r, 0));

/** A fake server and vendor. `noticeStored` is the server's notice row. */
function rig({ noticeStored = true, permissions = true, joinKind = 'elevenlabs_webrtc', url = 'https://tavus.daily.co/room1', maxSeconds = 600, startGate, connectGate, noticeSaveFails = false } = {}) {
  const calls = { start: [], end: [], notice: [], connect: [], closed: 0, perms: [] };
  let stored = noticeStored;
  let handlers;
  const deps = {
    requestPermissions: async (needs) => { calls.perms.push([...needs]); return permissions; },
    start: async (input) => {
      calls.start.push(input);
      if (startGate) await startGate;
      if (!stored) throw new ApiError(403, { error: 'live_notice_required', message: 'Read the short notice about live calls first.' });
      const join = joinKind === 'daily_room' ? { kind: 'daily_room', url, token: 'meet-tok' } : { kind: joinKind, conversationToken: 'conv-token-1234567890', dynamicVariables: { session_context: 'goal + focus' } };
      return { callId: `call-${calls.start.length}`, mode: input.mode, provider: 'p', personaId: 'cindy_mercer', join, maxDurationSeconds: maxSeconds, balanceAfterReserveSeconds: 900, aiDisclosureLine: 'AI coach', replayed: false };
    },
    end: async (callId, input) => { calls.end.push({ callId, ...input }); return { callId, settled: true, remainingSeconds: 800 }; },
    acceptNotice: async (version) => {
      calls.notice.push(version);
      if (noticeSaveFails) throw new TypeError('Network request failed');
      stored = true;
      return { accepted: true };
    },
    connectVoice: async (join, h, opts) => {
      calls.connect.push(join);
      handlers = h;
      if (connectGate) await connectGate;
      const conn = { setMuted: () => undefined, close: async () => { calls.closed += 1; } };
      if (opts.isCancelled()) { await conn.close(); throw new Error('call_cancelled'); }
      h.onOpen?.();
      return conn;
    },
  };
  return { calls, deps, handlers: () => handlers };
}

const made = [];
function controller(r, mode = 'voice', extra = {}) {
  const c = new mod.CoachCallController({ mode, personaId: 'cindy_mercer', accessToken: 'tok', ...extra }, r.deps);
  made.push(c);
  return c;
}
// A case that fails mid-call must not leave a 10-minute limit timer holding the run open.
test.after(() => Promise.all(made.map((c) => c.hangUp('closed'))));

test('ElevenLabs gets the token and the session variables only, never a prompt, voice or first-message override', () => {
  const opts = voiceMod.liveVoiceSessionOptions({ conversationToken: 'conv-token-1234567890', dynamicVariables: { session_context: 'ctx 988' } });
  assert.deepEqual(opts, { conversationToken: 'conv-token-1234567890', connectionType: 'webrtc', dynamicVariables: { session_context: 'ctx 988' } });
  assert.equal(/override|prompt|firstMessage|voiceId/i.test(JSON.stringify(opts)), false);
});

test('a lost start response is retried once with the same request id; a refusal is not retried', async () => {
  const seen = [];
  let n = 0;
  const flaky = async (input) => { seen.push(input.clientRequestId); n += 1; if (n === 1) throw new TypeError('Network request failed'); return { callId: 'c1' }; };
  const ids = ['req-aaaa-1111', 'req-bbbb-2222'];
  const out = await mod.startCoachCall({ mode: 'video' }, 'tok', { start: flaky, newId: () => ids.shift() });
  assert.equal(out.callId, 'c1');
  assert.deepEqual(seen, ['req-aaaa-1111', 'req-aaaa-1111']);
  const refusedCalls = [];
  const refusing = async (input) => { refusedCalls.push(input); throw new ApiError(403, { error: 'coach_access_required' }); };
  await assert.rejects(mod.startCoachCall({ mode: 'video' }, 'tok', { start: refusing, newId: () => 'req-cccc-3333' }));
  assert.equal(refusedCalls.length, 1, 'an HTTP refusal is shown, not retried');
});

test('notice gate: no stored acceptance = the notice, and nothing connects; a SAVED tap starts the call', async () => {
  const r = rig({ noticeStored: false });
  const c = controller(r);
  await c.start();
  assert.equal(c.current.phase, 'notice', 'the server refusal shows the one-tap notice');
  assert.equal(r.calls.connect.length, 0, 'no vendor session without a stored notice');
  assert.equal(r.calls.end.length, 0);
  await c.acceptNotice();
  assert.equal(r.calls.notice.length, 1);
  assert.match(COACH_LIVE_NOTICE_VERSION, /^\d{4}-\d{2}-\d{2}\.\d+$/);
  assert.equal(r.calls.notice[0], COACH_LIVE_NOTICE_VERSION, 'the app accepts the current notice version');
  assert.equal(r.calls.start[0].noticeVersion, COACH_LIVE_NOTICE_VERSION, 'the start says which notice this build carries, so an old acceptance is asked again');
  assert.equal(r.calls.start.length, 2, 'the call starts again only after the server stored the tap');
  assert.equal(c.current.phase, 'live');
  assert.equal(r.calls.connect.length, 1);
  await c.hangUp('button');
});

test('notice gate: an acceptance that did not save starts nothing (accepted locally is not accepted)', async () => {
  const r = rig({ noticeStored: false, noticeSaveFails: true });
  const c = controller(r);
  await c.start();
  await c.acceptNotice();
  assert.equal(c.current.phase, 'notice', 'still on the notice');
  assert.match(c.current.error ?? '', /did not save/);
  assert.equal(r.calls.start.length, 1, 'no second start after a failed save');
  assert.equal(r.calls.connect.length, 0);
  c.declineNotice();
  assert.equal(c.current.phase, 'idle');
});

test('a refused mic (or camera for video) never reaches the server and ends on the permission card, not a spinner', async () => {
  const r = rig({ permissions: false });
  const voice = controller(r);
  await voice.start();
  assert.equal(voice.current.phase, 'permission_denied');
  assert.equal(r.calls.start.length, 0, 'nothing created, nothing billed');
  const video = controller(r, 'video');
  await video.start();
  assert.deepEqual(r.calls.perms.at(-1), ['microphone', 'camera']);
  assert.equal(video.current.phase, 'permission_denied');
  assert.equal(r.calls.start.length, 0);
});

test('hang-up closes the vendor transport and settles on the server exactly once (no seconds sent)', async () => {
  const r = rig();
  const c = controller(r);
  await c.start();
  assert.equal(c.current.phase, 'live');
  await c.hangUp('button');
  await c.hangUp('button');
  r.handlers().onClose?.();
  await tick();
  assert.equal(r.calls.closed, 1, 'the vendor session is ended');
  assert.deepEqual(r.calls.end, [{ callId: 'call-1' }], 'one end request, no call length from the app');
  assert.equal(c.current.phase, 'ended');
  assert.equal(c.isOpen(), false);
});

test('the app going to the background ends the call; inactive (a permission prompt, Control Center) does not', async () => {
  const r = rig();
  const c = controller(r);
  await c.start();
  c.onAppStateChange('inactive');
  await tick();
  assert.equal(r.calls.end.length, 0, 'inactive keeps the call');
  c.onAppStateChange('background');
  await tick();
  assert.deepEqual(r.calls.end, [{ callId: 'call-1' }]);
  assert.equal(r.calls.closed, 1);
  assert.equal(c.current.endedBy, 'background');
});

test('a video call in the background ends too (the call view is not left billing)', async () => {
  const r = rig({ joinKind: 'daily_room' });
  const c = controller(r, 'video');
  await c.start();
  assert.equal(c.current.phase, 'live');
  assert.equal(c.current.videoUrl, 'https://tavus.daily.co/room1?t=meet-tok');
  c.onAppStateChange('background');
  await tick();
  assert.deepEqual(r.calls.end, [{ callId: 'call-1' }]);
  assert.equal(c.current.videoUrl, undefined, 'the room view is closed');
});

test('a call nobody hung up leaves no timer behind once it is ended by the screen closing', async () => {
  const r = rig();
  const c = controller(r);
  await c.start();
  await c.hangUp('closed');
  assert.deepEqual(r.calls.end, [{ callId: 'call-1' }]);
});

test('hang-up while the server is still opening the call ends that call when it arrives', async () => {
  let release;
  const r = rig({ startGate: new Promise((res) => { release = res; }) });
  const c = controller(r);
  const starting = c.start();
  await tick();
  await c.hangUp('closed');
  release();
  await starting;
  assert.deepEqual(r.calls.end, [{ callId: 'call-1' }], 'the call opened after the hang-up is ended');
  assert.equal(r.calls.connect.length, 0, 'and never joined');
});

test('hang-up while the voice join is connecting ends the vendor session when it connects', async () => {
  let release;
  const r = rig({ connectGate: new Promise((res) => { release = res; }) });
  const c = controller(r);
  const starting = c.start();
  await tick(); await tick();
  assert.equal(c.current.phase, 'connecting');
  await c.hangUp('button');
  assert.deepEqual(r.calls.end, [{ callId: 'call-1' }]);
  release();
  await starting;
  assert.equal(r.calls.closed, 1, 'the late session is closed at once');
});

test('the real voice client ends a session that connects after a hang-up', async () => {
  let ended = 0;
  const sdk = async () => ({ setMicMuted: () => undefined, endSession: async () => { ended += 1; } });
  await assert.rejects(voiceMod.connectLiveVoice({ conversationToken: 'conv-token-1234567890', dynamicVariables: {} }, {}, { start: sdk, isCancelled: () => true }), /call_cancelled/);
  assert.equal(ended, 1);
});

test('the call ends itself at its time limit', async () => {
  const r = rig({ maxSeconds: 0.05 });
  const c = controller(r);
  await c.start();
  await new Promise((res) => setTimeout(res, 120));
  assert.deepEqual(r.calls.end, [{ callId: 'call-1' }]);
  assert.equal(c.current.endedBy, 'limit');
});

test('a vendor error ends and settles the call; urgent help settles with the safety flag', async () => {
  const r = rig();
  const c = controller(r);
  await c.start();
  r.handlers().onError();
  await tick();
  assert.deepEqual(r.calls.end, [{ callId: 'call-1' }]);
  assert.equal(c.current.phase, 'ended');
  const r2 = rig();
  const c2 = controller(r2);
  await c2.start();
  await c2.hangUp('safety');
  assert.deepEqual(r2.calls.end, [{ callId: 'call-1', safetyTriggered: true }]);
  assert.equal(c2.current.phase, 'safety_stop');
});

test('only a tavus.daily.co room opens in the video view; anything else is ended, not shown', async () => {
  assert.equal(mod.videoRoomUrl({ url: 'https://tavus.daily.co/abc', token: 't1' }), 'https://tavus.daily.co/abc?t=t1');
  for (const bad of ['https://evil.daily.co/abc', 'http://tavus.daily.co/abc', 'https://tavus.daily.co.evil.com/x', 'javascript:alert(1)', 'not a url']) {
    assert.equal(mod.videoRoomUrl({ url: bad }), undefined, bad);
  }
  const r = rig({ joinKind: 'daily_room', url: 'https://other.daily.co/room' });
  const c = controller(r, 'video');
  await c.start();
  assert.equal(c.current.phase, 'idle');
  assert.equal(c.current.videoUrl, undefined);
  assert.deepEqual(r.calls.end, [{ callId: 'call-1' }], 'the call the server opened is ended at once');
});

test('a join this build cannot handle is ended at once, never left open', async () => {
  const r = rig({ joinKind: 'websocket' });
  const c = controller(r);
  await c.start();
  assert.equal(c.current.phase, 'idle');
  assert.match(c.current.error ?? '', /Update A Player Mode/);
  assert.deepEqual(r.calls.end, [{ callId: 'call-1' }]);
});

test('video refused with a voice fallback (Tavus full, out of minutes, down): the voice call starts at once, with a plain line', async () => {
  for (const [status, code] of [[429, 'live_video_capacity'], [503, 'live_video_capacity'], [502, 'live_video_provider_unavailable']]) {
    const v = rig();
    const realStart = v.deps.start;
    v.deps.start = async (input, tok) => {
      if (input.mode === 'video') { v.calls.start.push(input); throw new ApiError(status, { error: code, message: 'Video calls are full right now.', fallback: 'voice' }); }
      return realStart(input, tok);
    };
    const video = controller(v, 'video');
    const voice = controller(v, 'voice');
    const seen = [];
    const ended = await mod.startVideoOrVoice(video, voice, (c) => seen.push(c));
    assert.equal(ended, 'voice');
    assert.deepEqual(seen, [code]);
    assert.deepEqual(v.calls.start.map((s) => s.mode), ['video', 'voice']);
    assert.equal(voice.current.phase, 'live', 'the member is on a voice call, not an error');
    assert.equal(video.current.error, undefined, 'no error is shown for the video attempt');
    assert.equal(video.current.callId, undefined, 'no video call was opened, so nothing is settled or billed for it');
    assert.equal(v.calls.end.length, 0);
    const line = mod.videoFallbackLine(code, 'Cindy Mercer');
    assert.match(line, /voice call/);
    assert.match(line, /No minutes were used on video/);
    assert.doesNotMatch(line, /error|failed|Tavus/i, 'plain words, no vendor name');
    await voice.hangUp('button');
  }
});

test('a video refusal WITHOUT the voice offer (the member\'s own minutes, the notice, a refused camera) never starts voice', async () => {
  const v = rig();
  v.deps.start = async (input) => { v.calls.start.push(input); throw new ApiError(403, { error: 'live_voice_minutes_depleted', message: "You've used this month's 60 live minutes." }); };
  const video = controller(v, 'video'); const voice = controller(v, 'voice');
  assert.equal(await mod.startVideoOrVoice(video, voice, () => assert.fail('no fallback')), 'video');
  assert.deepEqual(v.calls.start.map((s) => s.mode), ['video']);
  assert.match(video.current.error, /60 live minutes/);

  const n = rig({ noticeStored: false, joinKind: 'daily_room' });
  const nv = controller(n, 'video'); const nvoice = controller(n, 'voice');
  assert.equal(await mod.startVideoOrVoice(nv, nvoice, () => assert.fail('no fallback')), 'video');
  assert.equal(nv.current.phase, 'notice');

  const p = rig({ permissions: false });
  const pv = controller(p, 'video'); const pvoice = controller(p, 'voice');
  assert.equal(await mod.startVideoOrVoice(pv, pvoice, () => assert.fail('no fallback')), 'video');
  assert.equal(p.calls.start.length, 0);
});

test('a full video line never promises that a voice call works: all members share one allowance', () => {
  const { message } = new ApiError(429, { error: 'live_video_capacity' });
  assert.match(message, /no minutes were used/);
  assert.match(message, /Try a voice call, or use text coaching/);
});

test('a voice call is never "fallen back" from: a voice refusal with a stray fallback flag stays an error', async () => {
  const v = rig();
  v.deps.start = async () => { throw new ApiError(429, { error: 'live_voice_capacity', message: 'Live calls are full right now.', fallback: 'voice' }); };
  const voice = controller(v, 'voice');
  assert.deepEqual(await voice.start(), {});
  assert.match(voice.current.error, /full/);
});

// The tap-through robot matches a plain `then`/`see` against a whole text block (Playwright getByText exact), so the
// live-call flow must ask for the fallback line the app really shows, word for word (main red after #136, 5 Dec 2026).
test('the live-call tap-through waits for the exact video-fallback line the app shows', async () => {
  const { readFile } = await import('node:fs/promises');
  const flow = JSON.parse(await readFile(join(appDir, '../../tap-through-live-call.json'), 'utf8'));
  const step = flow.journeys.flatMap((j) => j.steps).find((s) => s.id === 'video-fallback-voice');
  assert.ok(step, 'the live-call flow has its video-fallback step');
  assert.equal(step.then, mod.videoFallbackLine('live_video_capacity', 'Cindy Mercer'));
});
