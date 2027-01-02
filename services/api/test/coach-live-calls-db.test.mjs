// Live coach calls (0112) on the REAL migration chain: the account-wide vendor cap holds with
// calls in flight counted at worst case, one open call per person, a retried start replays the
// first call (never a second billed one), settle runs once from server numbers, the window is the
// calendar month (UTC) for ElevenLabs and a rolling 31 days for Tavus (0128), and no client can call any of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { realChain, rejects, U } from './helpers/real-chain.mjs';

let h;
const A = U(11); const B = U(12); const C = U(13);
const call = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test.before(async () => {
  h = await realChain();
  await h.admin(`insert into auth.users (id, email) values ($1, 'a@example.test'), ($2, 'b@example.test'), ($3, 'c@example.test')`, [A, B, C]);
  for (const u of [A, B, C]) await h.service(`select public.apm_service_coach_ensure_monthly_grant($1, to_char(now() at time zone 'UTC', 'YYYY-MM'), 3600)`, [u]);
});

const open = async (callId, user, req, { provider = 'tavus', mode = 'video', max = 600, rate = 5834, min = 30, cap = 6_000_000, windowDays = 31 } = {}) =>
  (await h.service(`select public.apm_service_coach_open_live_call($1, $2, $3, $4, 'cindy_mercer', $5, $6, $7, $8, $9, $10) as r`, [callId, user, provider, mode, req, max, rate, min, cap, windowDays])).rows[0].r;
const settle = async (callId, userSeconds, billed, cost, source = 'test') =>
  (await h.service(`select public.apm_service_coach_settle_live_call($1, $2, $3, $4, $5) as r`, [callId, userSeconds, billed, cost, source])).rows[0].r;
const balance = async (user) => Number((await h.service(`select public.apm_service_coach_minute_balance($1) as v`, [user])).rows[0].v);

test('the vendor cap counts calls in flight at worst case; a second call that would cross it is refused', async () => {
  // 600 s x 5,834 = 3,500,400 reserved. Cap 6,000,000: one fits, two do not.
  const first = await open(call(1), A, 'req-a-0001');
  assert.equal(first.opened, true);
  assert.equal(first.reservedSeconds, 600);
  const second = await open(call(2), B, 'req-b-0001');
  assert.equal(second.opened, false);
  assert.equal(second.reason, 'provider_cap');
  assert.equal(Number(second.inFlightMicroUsd), 3_500_400);
  // The other vendor has its own cap and is not blocked by Tavus spend.
  const voice = await open(call(3), B, 'req-b-0002', { provider: 'elevenlabs', mode: 'voice', rate: 2000, min: 0, cap: 4_000_000 });
  assert.equal(voice.opened, true);
  await settle(call(3), 0, 0, 0);
});

test('one open call per person, and a retried start replays the same call instead of a second one', async () => {
  const again = await open(call(4), A, 'req-a-0001');
  assert.equal(again.replayed, true);
  assert.equal(again.callId, call(1));
  assert.equal(again.reason, 'call_starting');
  await h.service(`select public.apm_service_coach_attach_live_call($1, 'conv_tavus_1', '{"kind":"daily_room","url":"https://tavus.daily.co/x"}'::jsonb)`, [call(1)]);
  const replay = await open(call(4), A, 'req-a-0001');
  assert.equal(replay.providerSessionId, 'conv_tavus_1');
  assert.equal(replay.join.url, 'https://tavus.daily.co/x');
  const other = await open(call(5), A, 'req-a-0002', { cap: 100_000_000 });
  assert.equal(other.opened, false);
  assert.equal(other.reason, 'call_in_progress');
  assert.equal(other.openCallId, call(1));
});

test('settle runs once: the person pays the coach-in-call seconds, the cap records the vendor charge', async () => {
  const before = await balance(A);
  const done = await settle(call(1), 95, 125, 125 * 5834, 'vendor');
  assert.equal(done.settled, true);
  assert.equal(done.chargedSeconds, 95);
  assert.equal(await balance(A), before + 600 - 95, 'unused reserved seconds come back');
  const replay = await settle(call(1), 0, 0, 0, 'vendor');
  assert.equal(replay.replayed, true);
  assert.equal(await balance(A), before + 600 - 95, 'a second settle changes nothing');
  const row = (await h.service(`select kind, provider, units, cost_microusd from public.coach_media_usage_events where reference_id = $1`, [`call:${call(1)}`])).rows;
  assert.deepEqual(row.map((r) => ({ ...r, cost_microusd: Number(r.cost_microusd) })), [{ kind: 'live_video', provider: 'tavus', units: 125, cost_microusd: 729_250 }]);
  const stored = (await h.service(`select public.apm_service_coach_get_live_call($1) as r`, [call(1)])).rows[0].r;
  assert.equal(stored.status, 'settled');
  const join = (await h.admin(`select join_payload from private.coach_live_calls where call_id = $1`, [call(1)])).rows[0].join_payload;
  assert.equal(join, null, 'the join token is dropped once the call ends');
  // The settled replay with the same request id says the call ended; it never opens a new one.
  const late = await open(call(6), A, 'req-a-0001');
  assert.equal(late.opened, false);
  assert.equal(late.reason, 'call_already_ended');
});

test('spend counts over a rolling 31 days: 30-day-old spend still blocks, 32-day-old does not', async () => {
  await h.service(`insert into public.coach_media_usage_events (user_id, kind, provider, units, cost_microusd, created_at) values ($1, 'live_video', 'tavus', 900, 5000000, now() - interval '30 days')`, [C]);
  const blocked = await open(call(7), C, 'req-c-0001');
  assert.equal(blocked.reason, 'provider_cap', 'spend from 30 days ago still counts (no month boundary reset)');
  await h.admin(`update public.coach_media_usage_events set created_at = now() - interval '32 days' where user_id = $1`, [C]);
  await h.admin(`update private.coach_provider_spend set created_at = now() - interval '32 days' where provider = 'tavus' and units = 900`);
  const ok = await open(call(7), C, 'req-c-0001', { max: 300 });
  assert.equal(ok.opened, true);
  await settle(call(7), 0, 0, 0);
});

test('a client-written negative cost cannot lower the vendor spend', async () => {
  await h.service(`insert into public.coach_media_usage_events (user_id, kind, provider, units, cost_microusd) values ($1, 'live_video', 'tavus', 900, 5900000)`, [C]);
  await rejects(h.as(C, `insert into public.coach_media_usage_events (user_id, kind, provider, units, cost_microusd) values ($1, 'live_video', 'tavus', 0, 0)`, [C]), /permission denied|row-level security|violates/);
  const r = await open(call(8), C, 'req-c-0002', { max: 60 });
  assert.equal(r.reason, 'provider_cap');
  // Erasing the person's usage rows (account deletion) never lowers the vendor's spend.
  await h.admin(`delete from public.coach_media_usage_events where user_id = $1`, [C]);
  const still = await open(call(8), C, 'req-c-0002', { max: 60 });
  assert.equal(still.reason, 'provider_cap', 'vendor spend is kept with no person attached');
  await h.admin(`delete from private.coach_provider_spend where provider = 'tavus'`);
});

test('the cap holds the vendor cutoff even when the person has few minutes left', async () => {
  const D = U(14);
  await h.admin(`insert into auth.users (id, email) values ($1, 'd@example.test')`, [D]);
  await h.service(`select public.apm_service_coach_ensure_monthly_grant($1, to_char(now() at time zone 'UTC', 'YYYY-MM'), 90)`, [D]);
  const r = await open(call(40), D, 'req-d-0001', { provider: 'elevenlabs', mode: 'voice', max: 900, rate: 2000, min: 0, cap: 4_000_000 });
  assert.equal(r.opened, true);
  assert.equal(r.reservedSeconds, 90, 'the person reserves only what they have');
  const row = (await h.admin(`select reserve_microusd from private.coach_live_calls where call_id = $1`, [call(40)])).rows[0];
  assert.equal(Number(row.reserve_microusd), 900 * 2000, 'the cap reserves the vendor worst case');
  // The settle path reads the booked worst case back (get by id, by vendor session, and the cron list).
  const got = (await h.service(`select public.apm_service_coach_get_live_call($1) as r`, [call(40)])).rows[0].r;
  assert.equal(Number(got.reserveMicroUsd), 900 * 2000, 'get_live_call returns the booked vendor worst case');
  // Hung up but not confirmed ended: closing still counts on the cap and the minutes, but does not block the next call.
  await h.service(`select public.apm_service_coach_attach_live_call($1, 'conv_x1', '{}'::jsonb)`, [call(40)]);
  assert.equal((await h.service(`select public.apm_service_coach_mark_live_call_closing($1) as r`, [call(40)])).rows[0].r, true);
  const blocked = await open(call(41), D, 'req-d-0002', { provider: 'elevenlabs', mode: 'voice', max: 900, rate: 2000, min: 0, cap: 3_000_000 });
  assert.equal(blocked.reason, 'provider_cap', 'a closing call still holds its worst case on the cap');
  assert.equal(Number(blocked.inFlightMicroUsd), 1_800_000);
  const next = await open(call(42), D, 'req-d-0003', { provider: 'elevenlabs', mode: 'voice', max: 900, rate: 2000, min: 0, cap: 4_000_000 });
  assert.equal(next.reason, 'minutes_depleted', 'the closing call still holds the person\'s minutes');
  await settle(call(40), 0, 0, 0);
  assert.equal((await h.service(`select public.apm_service_coach_mark_live_call_closing($1) as r`, [call(40)])).rows[0].r, false, 'a settled call is never reopened');
  const after = await open(call(43), D, 'req-d-0004', { provider: 'elevenlabs', mode: 'voice', max: 900, rate: 2000, min: 0, cap: 4_000_000 });
  assert.equal(after.opened, true, 'a closing call does not block the person\'s next call');
  await settle(call(43), 0, 0, 0);
});

test('no minutes left refuses without a row or a reservation', async () => {
  await h.admin(`insert into private.coach_minute_ledger (user_id, kind, seconds_delta, reference_id) values ($1, 'call_settle', -100000, 'drain-b')`, [B]);
  const r = await open(call(9), B, 'req-b-0003', { cap: 100_000_000 });
  assert.equal(r.reason, 'minutes_depleted');
  const rows = (await h.admin(`select count(*)::int as n from private.coach_live_calls where call_id = $1`, [call(9)])).rows[0].n;
  assert.equal(rows, 0);
});

test('stale calls are listed for the cron; lookups by vendor session work; only the service role may call any of it', async () => {
  await h.admin(`update public.coach_media_usage_events set created_at = now() - interval '40 days'`);
  const r = await open(call(10), C, 'req-c-0003', { max: 60, cap: 100_000_000 });
  assert.equal(r.opened, true);
  await h.service(`select public.apm_service_coach_attach_live_call($1, 'conv_stale', '{}'::jsonb)`, [call(10)]);
  await h.admin(`update private.coach_live_calls set created_at = now() - interval '10 minutes' where call_id = $1`, [call(10)]);
  const stale = (await h.service(`select public.apm_service_coach_stale_live_calls(120) as r`)).rows[0].r;
  assert.deepEqual(stale.map((s) => s.callId), [call(10)]);
  const bySession = (await h.service(`select public.apm_service_coach_get_live_call_by_session('tavus', 'conv_stale') as r`)).rows[0].r;
  assert.equal(bySession.callId, call(10));
  // A second attach (a replayed vendor id) is refused.
  const reattach = (await h.service(`select public.apm_service_coach_attach_live_call($1, 'conv_other', '{}'::jsonb) as r`, [call(10)])).rows[0].r;
  assert.equal(reattach, false);
  for (const sql of [
    [`select public.apm_service_coach_open_live_call($1, $2, 'tavus', 'video', 'cindy_mercer', 'req-c-9999', 60, 0, 0, 999999999, 31)`, [call(11), C]],
    [`select public.apm_service_coach_settle_live_call($1, 0, 0, 0, 'x')`, [call(10)]],
    [`select public.apm_service_coach_stale_live_calls(0)`, []],
    [`select public.apm_service_coach_get_live_call($1)`, [call(10)]],
  ]) {
    await rejects(h.as(C, sql[0], sql[1]), /permission denied/);
    await rejects(h.asRole('anon', null, sql[0], sql[1]), /permission denied/);
  }
  await rejects(h.as(C, `select * from private.coach_live_calls`), /permission denied/);
  await rejects(h.as(C, `select public.apm_service_coach_mark_live_call_closing($1)`, [call(1)]), /permission denied/);
  await rejects(h.as(C, `select * from private.coach_provider_spend`), /permission denied/);
});

// 0114: the account-wide open-call limit (Tavus Starter runs one conversation at a time).
const D = U(71); const E = U(72); const F = U(73);
const openLimited = async (callId, user, req, maxOpen, { provider = 'tavus', mode = 'video', max = 600, rate = 6112, min = 30, cap = 1_000_000_000 } = {}) =>
  (await h.service(`select public.apm_service_coach_open_live_call_limited($1, $2, $3, $4, 'cindy_mercer', $5, $6, $7, $8, $9, 31, $10) as r`, [callId, user, provider, mode, req, max, rate, min, cap, maxOpen])).rows[0].r;

test('0114: with one Tavus stream, a second member is refused as busy before any reservation; a replay and a settled call do not block', async () => {
  await h.admin(`insert into auth.users (id, email) values ($1, 'd@example.test'), ($2, 'e@example.test'), ($3, 'f@example.test')`, [D, E, F]);
  for (const u of [D, E, F]) await h.service(`select public.apm_service_coach_ensure_monthly_grant($1, to_char(now() at time zone 'UTC', 'YYYY-MM'), 3600)`, [u]);
  // Clear every earlier test's unsettled tavus call so this test owns the count.
  await h.admin(`update private.coach_live_calls set status = 'settled' where provider = 'tavus'`);

  const first = await openLimited(call(140), D, 'req-d-0001', 1);
  assert.equal(first.opened, true);
  const before = await balance(E);
  const busy = await openLimited(call(141), E, 'req-e-0001', 1);
  assert.equal(busy.opened, false);
  assert.equal(busy.reason, 'provider_busy');
  assert.equal(await balance(E), before, 'nothing reserved from the refused member');
  assert.equal((await h.admin(`select count(*)::int as n from private.coach_live_calls where call_id = $1`, [call(141)])).rows[0].n, 0, 'no row for the refused call');

  // The open member's retried start replays its own call, never "busy".
  const replay = await openLimited(call(142), D, 'req-d-0001', 1);
  assert.equal(replay.replayed, true);
  assert.equal(replay.callId, call(140));

  // Voice is a different vendor: not blocked by the video stream.
  const voice = await openLimited(call(143), F, 'req-f-0001', 50, { provider: 'elevenlabs', mode: 'voice' });
  assert.equal(voice.opened, true);

  // A call the vendor has not confirmed ended ('closing') still holds the stream.
  await h.service(`select public.apm_service_coach_mark_live_call_closing($1)`, [call(140)]);
  assert.equal((await openLimited(call(144), E, 'req-e-0002', 1)).reason, 'provider_busy');

  // Settled: the stream is free again.
  await settle(call(140), 60, 60, 60 * 6112, 'vendor');
  const after = await openLimited(call(145), E, 'req-e-0003', 1);
  assert.equal(after.opened, true);

  // A higher limit (a bigger plan) lets a second stream in.
  const second = await openLimited(call(146), D, 'req-d-0002', 2);
  assert.equal(second.opened, true);
});

test('0114: a missing or absurd limit is refused, and only the service role reaches it', async () => {
  for (const bad of [0, 51, null]) await rejects(openLimited(call(150), F, `req-f-bad-${bad}`, bad), /coach_invalid_request/);
  const sql = `select public.apm_service_coach_open_live_call_limited($1, $2, 'tavus', 'video', 'cindy_mercer', 'req-f-9999', 60, 0, 0, 999999999, 31, 1)`;
  await rejects(h.as(F, sql, [call(151), F]), /permission denied/);
  await rejects(h.asRole('anon', null, sql, [call(151), F]), /permission denied/);
  await rejects(h.as(F, `select private.apm_coach_open_live_call_limited($1, $2, 'tavus', 'video', 'cindy_mercer', 'req-f-9998', 60, 0, 0, 999999999, 31, 1)`, [call(152), F]), /permission denied/);
});

// 0115: a video call also spends ElevenLabs credits (Cindy's Tavus face speaks with her
// ElevenLabs voice), so it is held on the ElevenLabs cap too, and must leave one voice call's worth.
const G = U(81); const H2 = U(82);
const DRAW = 1520; const FLOOR = 900 * 2000 + 45 * DRAW; const HOLD = 600 * DRAW; // 912,000
const HELD = HOLD + 45 * DRAW; // 0125: the seconds a video room can bill before anyone joins
const openDrawing = async (callId, user, req, { provider = 'tavus', mode = 'video', max = 600, rate = 3056, min = 30, cap = 1_000_000_000, maxOpen = 1, draw = 'elevenlabs', drawRate = DRAW, drawCap = 4_000_000, floor = FLOOR } = {}) =>
  (await h.service(`select public.apm_service_coach_open_live_call_drawing($1, $2, $3, $4, 'cindy_mercer', $5, $6, $7, $8, $9, 31, $10, $11, $12, $13, $14) as r`,
    [callId, user, provider, mode, req, max, rate, min, cap, maxOpen, draw, draw ? drawRate : null, draw ? drawCap : null, draw ? floor : null])).rows[0].r;
const voiceOpen = (callId, user, req, cap) => openDrawing(callId, user, req, { provider: 'elevenlabs', mode: 'voice', max: 900, rate: 2000, min: 0, cap, maxOpen: 50, draw: null });

test('0115: video holds its worst case on the ElevenLabs cap, leaves one voice call, and books its draw when it settles', async () => {
  await h.admin(`insert into auth.users (id, email) values ($1, 'g@example.test'), ($2, 'h2@example.test')`, [G, H2]);
  for (const u of [G, H2]) await h.service(`select public.apm_service_coach_ensure_monthly_grant($1, to_char(now() at time zone 'UTC', 'YYYY-MM'), 3600)`, [u]);
  // This test owns both vendors' counts.
  await h.admin(`update private.coach_live_calls set status = 'settled' where status <> 'settled'`);
  await h.admin(`delete from private.coach_provider_spend where provider = 'elevenlabs'`);

  // Video needs its own ElevenLabs hold PLUS one full voice call left over: one micro-dollar short is refused.
  const before = await balance(G);
  const short = await openDrawing(call(160), G, 'req-g-0001', { drawCap: HOLD + FLOOR - 1 });
  assert.equal(short.opened, false);
  assert.equal(short.reason, 'provider_cap');
  assert.equal(short.capProvider, 'elevenlabs');
  assert.equal(await balance(G), before, 'nothing reserved from the refused member');
  assert.equal((await h.admin(`select count(*)::int as n from private.coach_live_calls where call_id = $1`, [call(160)])).rows[0].n, 0, 'no row, so no vendor session');

  const video = await openDrawing(call(161), G, 'req-g-0002', { drawCap: HOLD + FLOOR });
  assert.equal(video.opened, true);
  const held = (await h.admin(`select draw_provider, draw_microusd_per_second, draw_reserve_microusd from private.coach_live_calls where call_id = $1`, [call(161)])).rows[0];
  assert.deepEqual({ ...held, draw_reserve_microusd: Number(held.draw_reserve_microusd) }, { draw_provider: 'elevenlabs', draw_microusd_per_second: DRAW, draw_reserve_microusd: HELD });

  // A voice call sees the ElevenLabs the video call holds: a cap that only fits the voice call alone refuses it.
  const voiceShort = await voiceOpen(call(162), H2, 'req-h2-0001', HOLD + FLOOR - 1);
  assert.equal(voiceShort.opened, false);
  assert.equal(voiceShort.reason, 'provider_cap');
  const voice = await voiceOpen(call(163), H2, 'req-h2-0002', HOLD + FLOOR);
  assert.equal(voice.opened, true, 'the floor video left is exactly one voice call');
  await settle(call(163), 0, 0, 0);

  // A retried video start replays the same call even with no ElevenLabs room left (never a second hold).
  const replay = await openDrawing(call(164), G, 'req-g-0002', { drawCap: 0 });
  assert.equal(replay.replayed, true);
  assert.equal(replay.callId, call(161));

  // Settled: the ElevenLabs draw is booked from the vendor's billed seconds, once, and the hold is gone.
  await settle(call(161), 100, 125, 125 * 3056, 'vendor');
  await settle(call(161), 0, 0, 0, 'vendor');
  const spend = (await h.admin(`select provider, cost_microusd, units from private.coach_provider_spend where reference_id = $1`, [`call:${call(161)}:draw`])).rows;
  assert.deepEqual(spend.map((r) => ({ ...r, cost_microusd: Number(r.cost_microusd) })), [{ provider: 'elevenlabs', cost_microusd: 125 * DRAW, units: 125 }]);
  assert.equal(Number((await h.admin(`select coalesce(sum(draw_reserve_microusd), 0) as v from private.coach_live_calls where status <> 'settled'`)).rows[0].v), 0);

  // That booked draw now counts against the next video call (and the next voice call).
  const next = await openDrawing(call(165), G, 'req-g-0003', { drawCap: HOLD + FLOOR + 125 * DRAW - 1 });
  assert.equal(next.reason, 'provider_cap');
  const nextOk = await openDrawing(call(166), G, 'req-g-0004', { drawCap: HOLD + FLOOR + 125 * DRAW });
  assert.equal(nextOk.opened, true);
  await settle(call(166), 0, 0, 0);
});

test('0137: a voice call beside an open one is held at the burst price, decided under the lock; alone, or with no burst, at the single price', async () => {
  const [J, K] = [U(83), U(84)];
  await h.admin(`insert into auth.users (id, email) values ($1, 'j@example.test'), ($2, 'k@example.test')`, [J, K]);
  for (const u of [J, K]) await h.service(`select public.apm_service_coach_ensure_monthly_grant($1, to_char(now() at time zone 'UTC', 'YYYY-MM'), 3600)`, [u]);
  await h.admin(`update private.coach_live_calls set status = 'settled' where status <> 'settled'`);
  await h.admin(`delete from private.coach_provider_spend where provider = 'elevenlabs'`);
  const sql = `select public.apm_service_coach_open_live_call_burst($1, $2, 'elevenlabs', 'voice', 'cindy_mercer', $3, 900, 2000, 0, 100000000, 31, 50, null, null, null, null, $4) as r`;
  const held = async (id) => Number((await h.admin('select reserve_microusd from private.coach_live_calls where call_id = $1', [call(id)])).rows[0].reserve_microusd);
  const openBurst = async (id, user, multiplier) => (await h.service(sql, [call(id), user, `req-burst-${id}`, multiplier])).rows[0].r;

  assert.equal((await openBurst(180, J, 2)).opened, true);
  assert.equal(await held(180), 900 * 2000, 'alone');
  assert.equal((await openBurst(181, K, 2)).opened, true);
  assert.equal(await held(181), 900 * 4000, 'beside the first call');
  await h.admin(`update private.coach_live_calls set status = 'settled' where call_id = $1`, [call(181)]);
  assert.equal((await openBurst(182, K, 1)).opened, true);
  assert.equal(await held(182), 900 * 2000, 'bursting off');
  // A call the member has ended no longer counts as open.
  await h.admin(`update private.coach_live_calls set status = 'closing' where status <> 'settled'`);
  assert.equal((await openBurst(186, J, 2)).opened, true);
  assert.equal(await held(186), 900 * 2000, 'beside a closing call only');

  // The lock is taken before the open calls are counted: that order is what closes the same-instant gap.
  const source = (await h.admin(`select prosrc from pg_proc where proname = 'apm_coach_open_live_call_burst' and pronamespace = 'private'::regnamespace`)).rows[0].prosrc;
  assert.ok(source.indexOf('pg_advisory_xact_lock') > 0 && source.indexOf('pg_advisory_xact_lock') < source.indexOf('status in'));

  await rejects(openBurst(183, J, 0), /coach_invalid_request/);
  await rejects(h.as(J, sql, [call(184), J, 'req-burst-184', 2]), /permission denied/);
  await rejects(h.asRole('anon', null, sql, [call(185), J, 'req-burst-185', 2]), /permission denied/);
  await h.admin(`update private.coach_live_calls set status = 'settled' where status <> 'settled'`);
});

test('0115: a bad draw is refused, and only the service role reaches it', async () => {
  await rejects(openDrawing(call(170), G, 'req-g-bad-1', { draw: 'tavus' }), /coach_invalid_request/);
  await rejects(openDrawing(call(171), G, 'req-g-bad-2', { drawRate: 0 }), /coach_invalid_request/);
  await rejects(openDrawing(call(172), G, 'req-g-bad-3', { floor: -1 }), /coach_invalid_request/);
  const args = `$1, $2, 'tavus', 'video', 'cindy_mercer', 'req-g-9999', 60, 0, 0, 999999999, 31, 1, 'elevenlabs', 1520, 999999999, 0`;
  await rejects(h.as(G, `select public.apm_service_coach_open_live_call_drawing(${args})`, [call(173), G]), /permission denied/);
  await rejects(h.asRole('anon', null, `select public.apm_service_coach_open_live_call_drawing(${args})`, [call(173), G]), /permission denied/);
  await rejects(h.as(G, `select private.apm_coach_open_live_call_drawing(${args})`, [call(174), G]), /permission denied/);
});
