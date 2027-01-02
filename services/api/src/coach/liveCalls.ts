import type { LifeGraphSnapshot, OperatingModeKey } from '@apm/domain';
import { COACH_ADULTS_ONLY_REPLY, COACH_AI_DISCLOSURE_LINE, COACH_LIVE_NOTICE_OLD_VERSION, COACH_LIVE_NOTICE_VERSION, COACH_LIVE_UPDATE_MESSAGE, COACH_MEDIA_LIMITS, liveCallGreeting, type CoachAccessTier, type CoachPersonaId, type LiveCallPurpose } from '@apm/policy';
import type { ApiEnv } from '../env';
import { coachCallAgeReaderOn, coachCallOpenCapMicroUsd, NOBODY_PAYING } from '../env';
import { payingVoiceMembers } from './voiceCap';
import { alertVoiceCapUnreadable } from './voiceCapAlert';
import { serviceRpc } from '../db';
import { coachSpokeHelp, recordHelpShown } from './helpRecord';
import { readSpokenAge } from './spokenAge';
import { clearCallAgeFollowUp, noteAgeFollowUp } from '../ageFollowUp';
import { accountStopCalls } from '../accountStop';
import { claimCoachMediaCall } from '../paidCalls';
import { ensureMonthlyLiveAllowance } from '../voice';
import {
  ELEVENLABS_BURST_MULTIPLIER,
  liveCallProviderById,
  liveCallProviderFor,
  verifyElevenLabsSignature,
  verifyTavusSignature,
  type LiveCallJoin,
  type LiveCallMode,
  type LiveCallProvider,
} from './avatarProvider';
import { MODE_LIBRARY } from './modes';
import { resolvePersonaForUser } from './personas';

/**
 * Live coach calls (voice on ElevenLabs, video on Tavus), owned end to end by the server:
 *   - a vendor session is created only here, on the person's tap (POST /live/start), after the
 *     entitlement, kill switch, burst, per-user and global caps AND the account-wide vendor cap
 *     (0112, atomic with the minute reservation) all pass;
 *   - a retried start replays the first call; one open call per person;
 *   - the call's length comes only from the vendor's own record (`provider.usage`), read on
 *     hang-up, on Tavus's signed shutdown callback, or by the 15-minute cron; never from the app;
 *   - the server ends the vendor session on hang-up, when a new call replaces an old one, and in
 *     the cron for anything past its own limit.
 */

export const LIVE_CALL_STALE_GRACE_SECONDS = 120;
/** A call the vendor cannot report for this long is closed at worst-case cost and no charge to the person. */
export const LIVE_CALL_UNREADABLE_GIVE_UP_MS = 24 * 3_600_000;
/** Margin past a join credential's lifetime before "no such session" counts as never started. */
export const LIVE_CALL_JOIN_EXPIRY_MARGIN_SECONDS = 120;

/**
 * The ONLY member data a live call sends to the vendors (her ruling 4 Dec 2026, "yes with a one
 * tap notice"): the north star goal and the current foreground focus. Never journal, notes,
 * boundaries, tracks, check-ins, calendar or health. The notice (COACH_LIVE_NOTICE) says so.
 */
export function liveCallMemberContext(graph?: LifeGraphSnapshot): { goal?: string; focus?: string } {
  const goal = graph?.personalOS?.northStar?.trim().slice(0, 300) || undefined;
  const focus = graph?.projects?.find((p) => p.foreground && p.status === 'active')?.title?.trim().slice(0, 200) || undefined;
  return { ...(goal ? { goal } : {}), ...(focus ? { focus } : {}) };
}

/** How a Plan your year call runs (the same steps as the in-app session, year-plan.ts). */
export const PLAN_YEAR_CALL_GUIDE = 'This call is Plan your year, run as an executive coach. One question at a time: an honest look back over the last 12 months (proudest of, what did not happen, what drained them, what got in the way), then at most three goals for the next 12 months, one milestone a quarter, one tiny daily habit per goal (10 minutes or less), a weekly rhythm that fits the hours they really have, and an if-then plan for their likeliest obstacles. Never promise results. Close by asking them to save the plan in the app, where Plan your year turns it into goals and daily steps.';

export function buildLiveCallContext(input: {
  promptOverlay: string;
  mode: OperatingModeKey;
  graph?: LifeGraphSnapshot;
  greeting?: string;
  purpose?: LiveCallPurpose;
}): string {
  const modeInfo = MODE_LIBRARY[input.mode] ?? MODE_LIBRARY.standard;
  const lines = [
    'You are speaking live inside A Player Mode. Keep turns concise, calm, and behavioral.',
    COACH_AI_DISCLOSURE_LINE,
    // The voice agent's own first line is set at the vendor; this makes the opener the same on both.
    ...(input.greeting ? [`Open the call with these words, then wait for the answer: "${input.greeting}"`] : []),
    ...(input.purpose === 'plan_year' ? [PLAN_YEAR_CALL_GUIDE] : []),
    input.promptOverlay,
    `Active operating mode: ${modeInfo.name}. Rules: ${modeInfo.rules.join(' ')}`,
    'Core BHPC laws: Never Miss Twice, Continuity > Intensity, No Catch-Up (never tell the user to catch up or double up), No Mid-Day Negotiation, Zeros Are Allowed, Minimum Viable Day.',
    'Safety stop: if the user expresses suicidal ideation, self-harm, domestic danger, chest pain, fainting, purging, or severe fasting, STOP coaching immediately and tell them to call or text 988 (US), call emergency services, or contact a clinician.',
    // No 988 in the age words: a call is counted as crisis help when the coach says a help line.
    `Age: if the user says they are under 18, stop coaching and tell them "${COACH_ADULTS_ONLY_REPLY}" Follow the safety stop above too when what they said calls for it. Then say goodbye and coach nothing more.`,
  ];
  const member = liveCallMemberContext(input.graph);
  if (member.goal) lines.push(`Their north star goal: ${member.goal}`);
  if (member.focus) lines.push(`Their current focus: ${member.focus}`);
  if (!member.goal && !member.focus) {
    lines.push('Standalone Virtual AI Coach session (no goal or focus set yet): coach directly from what the user brings to the call.');
  }
  return lines.join('\n');
}

interface StoredLiveCall {
  callId: string;
  userId: string;
  provider: string;
  mode: LiveCallMode;
  personaId: CoachPersonaId;
  providerSessionId: string | null;
  status: 'opening' | 'active' | 'closing' | 'settled';
  reservedSeconds: number;
  /** What the open booked on the vendor cap: the vendor's own cutoff (agent max) at its rate. */
  reserveMicroUsd?: number | null;
  createdAt: string;
  userSeconds?: number | null;
}

/** The longest any live call can run at a vendor (the open RPC refuses a longer cutoff). */
const LIVE_CALL_VENDOR_MAX_SECONDS = 900;

/**
 * The vendor-side worst case of one call, as booked at open (the vendor's own cutoff, never the
 * minutes the person had left). A row without it is booked at the longest call any vendor runs.
 */
function worstCaseBooking(call: StoredLiveCall, provider: LiveCallProvider): { billedSeconds: number; costMicroUsd: number } {
  const booked = Number(call.reserveMicroUsd);
  if (Number.isFinite(booked) && booked > 0) {
    return { billedSeconds: Math.ceil(booked / provider.microUsdPerSecond), costMicroUsd: booked };
  }
  const seconds = Math.max(LIVE_CALL_VENDOR_MAX_SECONDS, provider.minBilledSeconds);
  return { billedSeconds: seconds, costMicroUsd: seconds * provider.microUsdPerSecond };
}

interface OpenResult {
  opened: boolean;
  replayed: boolean;
  reason?: 'provider_cap' | 'provider_busy' | 'call_in_progress' | 'minutes_depleted' | 'call_starting' | 'call_already_ended' | null;
  callId?: string;
  status?: string;
  providerSessionId?: string | null;
  reservedSeconds?: number;
  balanceAfter?: number;
  join?: LiveCallJoin | null;
  personaId?: CoachPersonaId;
  mode?: LiveCallMode;
  openCallId?: string;
  /** A provider_cap refusal: the vendor whose limit it is (a video call draws on a second one). */
  capProvider?: LiveCallProvider['id'];
  /** What that vendor's limit has already spent this window. */
  spentMicroUsd?: number;
  /** Set by openCall: the day voice calls reopen when the month is used up; for a refused video call, the ElevenLabs money left for a voice call. */
  reopens?: string;
  inFlightMicroUsd?: number;
  voiceRoomMicroUsd?: number;
  /** Set by openCall: voice calls running when who is paying was read (null = unread). */
  voiceOpenCalls?: number | null;
  /** Set by openCall: the ElevenLabs limit refused, and who is paying could not be read. */
  unchecked?: boolean;
}

export type FinishOutcome =
  | { settled: true; replayed: boolean; chargedSeconds: number; remainingSeconds: number }
  | { settled: false; pending: true };

type Refusal = { ok: false; status: 400 | 403 | 409 | 429 | 502 | 503; error: string; message: string; remainingSeconds?: number; fallback?: 'voice'; noticeVersion?: string };

export type StartLiveCallResult =
  | {
      ok: true;
      callId: string;
      mode: LiveCallMode;
      provider: string;
      personaId: CoachPersonaId;
      join: LiveCallJoin;
      maxDurationSeconds: number;
      balanceAfterReserveSeconds: number;
      aiDisclosureLine: string;
      replayed: boolean;
    }
  | Refusal;

function mapStartRefusal(mode: LiveCallMode, error: 'provider_not_configured' | 'provider_unavailable' | 'provider_out_of_minutes', offerVoice = true): Refusal {
  const fallback = mode === 'video' && offerVoice ? { fallback: 'voice' as const } : {};
  const instead = (words: string) => (offerVoice ? words : 'Text coaching keeps working.');
  if (error === 'provider_not_configured') {
    return { ok: false, status: 503, error: mode === 'video' ? 'live_video_not_configured' : 'live_voice_not_configured', message: mode === 'video' ? 'Video calls are not switched on yet. Text coaching keeps working.' : 'Live voice coaching is not configured yet. Text coaching keeps working.' };
  }
  if (error === 'provider_out_of_minutes') {
    return { ok: false, status: 503, error: 'live_video_capacity', message: `Video calls are full right now, and no minutes were used. ${instead('Try a voice call, or use text coaching.')}`, ...fallback };
  }
  return { ok: false, status: 502, error: mode === 'video' ? 'live_video_provider_unavailable' : 'live_voice_provider_unavailable', message: mode === 'video' ? `Could not start video right now. No minutes were used. ${instead('Try a voice call.')}` : 'Could not connect live voice right now. No minutes were deducted.', ...fallback };
}

async function settleCall(env: ApiEnv, callId: string, userSeconds: number, billedSeconds: number, costMicroUsd: number, source: string) {
  return serviceRpc<{ settled: boolean; replayed: boolean; chargedSeconds: number; balanceAfter: number }>(env, 'apm_service_coach_settle_live_call', {
    p_call_id: callId,
    p_user_seconds: Math.max(0, Math.floor(userSeconds)),
    p_billed_seconds: Math.max(0, Math.floor(billedSeconds)),
    p_cost_microusd: Math.max(0, Math.floor(costMicroUsd)),
    p_source: source,
  });
}

/**
 * Ends one call at the vendor and settles it from the vendor's record. Never settles from a
 * guess: an unreadable vendor leaves the call open (still counted at worst case against the
 * cap) for the cron, which gives up only after a day, at worst-case cost and no charge to the person.
 */
export async function finishLiveCall(env: ApiEnv, call: StoredLiveCall, source: string, fetcher: typeof fetch, now: Date = new Date()): Promise<FinishOutcome> {
  if (call.status === 'settled') {
    return { settled: true, replayed: true, chargedSeconds: Number(call.userSeconds ?? 0), remainingSeconds: 0 };
  }
  const provider = liveCallProviderById(call.provider);
  if (!provider) return { settled: false, pending: true };
  const ageMs = now.getTime() - Date.parse(call.createdAt);

  if (!call.providerSessionId) {
    // Start never got a vendor id back. If the start is still in flight, leave it alone.
    if (!(ageMs > 120_000)) return { settled: false, pending: true };
    // Worst case: a session we could not see ran until the vendor's no-show timeout.
    const ghostSeconds = provider.unseenSessionWorstSeconds;
    const settled = await settleCall(env, call.callId, 0, ghostSeconds, ghostSeconds * provider.microUsdPerSecond, `${source}:no_session`);
    return { settled: true, replayed: settled.replayed, chargedSeconds: 0, remainingSeconds: Number(settled.balanceAfter ?? 0) };
  }

  await provider.endSession(env, call.providerSessionId, fetcher);
  const usage = await provider.usage(env, call.providerSessionId, fetcher);
  if (usage.state === 'ended') {
    const userSeconds = Math.min(usage.userSeconds, call.reservedSeconds);
    const rate = provider.microUsdPerSecond * (usage.burst ? ELEVENLABS_BURST_MULTIPLIER : 1);
    const settled = await settleCall(env, call.callId, userSeconds, usage.billedSeconds, usage.billedSeconds * rate, source);
    return { settled: true, replayed: Boolean(settled.replayed), chargedSeconds: Number(settled.chargedSeconds ?? 0), remainingSeconds: Number(settled.balanceAfter ?? 0) };
  }
  // "No such session" never proves a call was free once its join credential was handed out:
  // ElevenLabs' zero-retention agents return 404 for calls that really ran (their length comes
  // only in the signed post-call webhook). So a 404 waits for that webhook while the credential
  // can still be used, plus the longest call the vendor allows (a call joined in the last second
  // of the window can run that long before its webhook arrives and charges the person), plus a
  // margin. Only after that is it booked at the vendor's worst case on the cap. The person is
  // not charged for a call nobody can prove happened.
  const joinExpired = ageMs > (provider.joinValidSeconds + LIVE_CALL_VENDOR_MAX_SECONDS + LIVE_CALL_JOIN_EXPIRY_MARGIN_SECONDS) * 1000;
  if (usage.state === 'never_started' && joinExpired) {
    const worst = worstCaseBooking(call, provider);
    const settled = await settleCall(env, call.callId, 0, worst.billedSeconds, worst.costMicroUsd, `${source}:vendor_not_found`);
    return { settled: true, replayed: Boolean(settled.replayed), chargedSeconds: 0, remainingSeconds: Number(settled.balanceAfter ?? 0) };
  }
  if ((usage.state === 'unknown' || usage.state === 'active') && ageMs > LIVE_CALL_UNREADABLE_GIVE_UP_MS) {
    const worst = worstCaseBooking(call, provider);
    const settled = await settleCall(env, call.callId, 0, worst.billedSeconds, worst.costMicroUsd, `${source}:vendor_${usage.state}`);
    return { settled: true, replayed: Boolean(settled.replayed), chargedSeconds: 0, remainingSeconds: Number(settled.balanceAfter ?? 0) };
  }
  // Not confirmed ended: keep it counted (minutes and worst-case cost) for the cron, but let the
  // person start their next call.
  await serviceRpc<boolean>(env, 'apm_service_coach_mark_live_call_closing', { p_call_id: call.callId }).catch(() => false);
  return { settled: false, pending: true };
}

async function getCall(env: ApiEnv, callId: string): Promise<StoredLiveCall | null> {
  const row = await serviceRpc<StoredLiveCall | null>(env, 'apm_service_coach_get_live_call', { p_call_id: callId });
  return row && typeof row === 'object' && row.callId ? row : null;
}

/**
 * What a video call must leave on the ElevenLabs cap: one more full voice call at the longest
 * cutoff any plan has, so video can never take the last of what the voice fallback needs. Plus the
 * seconds a video room can bill before anyone joins, which 0125 holds on the cap after it opens.
 */
export function voiceFallbackFloorMicroUsd(): number {
  const voice = liveCallProviderById('elevenlabs');
  const longest = Math.max(...Object.values(COACH_MEDIA_LIMITS.liveVoiceMaxCallSeconds));
  return (longest + (liveCallProviderById('tavus')?.unseenSessionWorstSeconds ?? 0)) * (voice?.microUsdPerSecond ?? 0);
}

/**
 * The ElevenLabs money a video call's passed voice check proved free: its own voice plus the fallback
 * floor (0115 refuses a video call before Tavus is looked at unless both fit).
 */
function provenVoiceRoomMicroUsd(maxSeconds: number): number {
  return maxSeconds * (liveCallProviderById('tavus')?.draws?.microUsdPerSecond ?? 0) + voiceFallbackFloorMicroUsd();
}

/**
 * Whether a voice call can be offered: voice is set up, ElevenLabs answers for the agent, and the
 * call's own hold (its length, or the agent's if longer) fits in the money left, at the
 * price 0137 would hold it: double beside another voice call, unless the agent says bursting is off.
 * An unread open-call count is treated as another call.
 */
async function voiceCallFits(env: ApiEnv, personaId: CoachPersonaId, maxSeconds: number, roomMicroUsd: number, openCalls: number | null, fetcher: typeof fetch): Promise<boolean> {
  const voice = liveCallProviderById('elevenlabs');
  if (!voice?.vendorSettings || !voice.configured(env, personaId)) return false;
  const settings = await voice.vendorSettings(env, personaId, fetcher);
  // Settings that cannot be read mean ElevenLabs may be down: never point a member at it.
  const seconds = settings.maxSeconds;
  if (seconds === null) return false;
  const rate = voice.microUsdPerSecond * (settings.bursting && openCalls !== 0 ? ELEVENLABS_BURST_MULTIPLIER : 1);
  return seconds <= LIVE_CALL_VENDOR_MAX_SECONDS && Math.max(maxSeconds, seconds) * rate <= roomMicroUsd;
}

async function openCall(env: ApiEnv, args: { callId: string; userId: string; provider: LiveCallProvider; personaId: CoachPersonaId; clientRequestId: string; maxSeconds: number; vendorSeconds: number; bursting: boolean }): Promise<OpenResult> {
  // 0114: the account-wide open-call limit (Tavus Starter: one video stream) under the vendor lock.
  // 0115: a call that also spends on a second vendor (video speaks through ElevenLabs) is held on
  // that vendor's cap too, and every open sees what other vendors' calls hold on its own.
  const draws = args.provider.draws;
  // The voice limit depends on whether anyone pays for a coach: asked of our own records, never of the client.
  // Only the next open reads it, so a call already running is never cut off when the limit drops.
  const budget = args.provider.id === 'elevenlabs' || draws?.provider === 'elevenlabs' ? await payingVoiceMembers(env) : null;
  const cap = (provider: 'tavus' | 'elevenlabs') => coachCallOpenCapMicroUsd(env, provider, budget ?? NOBODY_PAYING, budget?.noteMicroUsd ?? 0);
  // Beside another open call this one may be above the plan's concurrency, which ElevenLabs bills
  // double: 0137 holds it at that price, deciding under the lock that takes the money.
  const answer = await serviceRpc<OpenResult>(env, 'apm_service_coach_open_live_call_burst', {
    p_call_id: args.callId,
    p_user_id: args.userId,
    p_provider: args.provider.id,
    p_mode: args.provider.mode,
    p_persona_id: args.personaId,
    p_client_request_id: args.clientRequestId,
    p_max_seconds: args.maxSeconds,
    p_microusd_per_second: args.provider.microUsdPerSecond,
    // The money held is for as long as the vendor can run it, never less than our own length.
    p_min_billed_seconds: Math.max(args.provider.minBilledSeconds, args.vendorSeconds),
    p_cap_microusd: cap(args.provider.id),
    p_window_days: COACH_MEDIA_LIMITS.liveCallCapWindowDays,
    p_max_open: COACH_MEDIA_LIMITS.liveCallMaxOpen[args.provider.id],
    p_draw_provider: draws?.provider ?? null,
    p_draw_microusd_per_second: draws?.microUsdPerSecond ?? null,
    p_draw_cap_microusd: draws ? cap(draws.provider) : null,
    p_draw_floor_microusd: draws ? voiceFallbackFloorMicroUsd() : null,
    p_burst_multiplier: args.bursting ? ELEVENLABS_BURST_MULTIPLIER : 1,
  });
  const opened: OpenResult = { ...answer, voiceOpenCalls: budget?.openCalls ?? null };
  // Calls are full for the rest of the month only when what is already SPENT leaves no room for this
  // call at its single price; money merely held by open calls comes back. Unread payers claim nothing.
  const limited = opened.capProvider ?? args.provider.id;
  if (opened.reason !== 'provider_cap' || limited !== 'elevenlabs') return opened;
  const left = cap('elevenlabs') - Number(opened.spentMicroUsd);
  // Video gets no date: the database names only the first full limit, so Tavus's own may be full too.
  // What is left after open calls' holds decides whether a voice call can be offered instead.
  // Unread payers got the base limit, never more: a refusal on it is "couldn't check", not "full".
  const unchecked = !budget?.checked;
  if (draws) return { ...opened, unchecked, voiceRoomMicroUsd: left - Number(opened.inFlightMicroUsd ?? 0) };
  if (unchecked) return { ...opened, unchecked };
  const need = Math.max(args.maxSeconds, args.provider.minBilledSeconds, args.vendorSeconds) * args.provider.microUsdPerSecond;
  if (!(need > left)) return opened;
  return { ...opened, reopens: nextMonthFirst(new Date()) };
}

/** "February 1": the ElevenLabs limit is a UTC calendar month (0128). */
function nextMonthFirst(now: Date): string {
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return first.toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
}

/** true when the member accepted any of these versions; 'unknown' when the store cannot be read (refused, never approved). */
export async function liveNoticeAccepted(env: ApiEnv, userId: string, versions: readonly string[] = [COACH_LIVE_NOTICE_VERSION]): Promise<boolean | 'unknown'> {
  try {
    for (const version of versions) {
      const accepted = await serviceRpc<unknown>(env, 'apm_service_coach_live_notice_accepted', { p_user_id: userId, p_notice_version: version });
      if (accepted === true) return true;
      if (accepted !== false) return 'unknown';
    }
    return false;
  } catch {
    return 'unknown';
  }
}

/** Stores the notice the member was shown: the current one, or the one store build 1.0.4 carries. Any other version is refused. */
export async function acceptLiveNotice(env: ApiEnv, userId: string, noticeVersion: string): Promise<{ ok: true; acceptedAt: string } | { ok: false; status: 409 | 503; error: string }> {
  if (noticeVersion !== COACH_LIVE_NOTICE_VERSION && noticeVersion !== COACH_LIVE_NOTICE_OLD_VERSION) return { ok: false, status: 409, error: 'notice_version_changed' };
  try {
    const row = await serviceRpc<{ accepted?: unknown; acceptedAt?: unknown }>(env, 'apm_service_coach_accept_live_notice', { p_user_id: userId, p_notice_version: noticeVersion });
    if (row?.accepted !== true || typeof row.acceptedAt !== 'string') return { ok: false, status: 503, error: 'notice_not_saved' };
    return { ok: true, acceptedAt: row.acceptedAt };
  } catch {
    return { ok: false, status: 503, error: 'notice_not_saved' };
  }
}

export async function startLiveCall(input: {
  env: ApiEnv;
  userId: string;
  accessTier: CoachAccessTier;
  callMode: LiveCallMode;
  clientRequestId: string;
  requestedPersonaId?: string | null;
  preferredPersonaId?: string | null;
  operatingMode: OperatingModeKey;
  graph?: LifeGraphSnapshot;
  /** plan_year: the Plan your year opener (her ask 11 Dec 2026), inside the member's own minutes. */
  purpose?: LiveCallPurpose;
  /** The notice version the caller's build carries; builds up to 1.0.4 send none. */
  noticeVersion?: string;
  callbackUrl: string;
  now?: Date;
  fetcher?: typeof fetch;
}): Promise<StartLiveCallResult> {
  const fetcher = input.fetcher ?? fetch;
  const now = input.now ?? new Date();
  const { env } = input;

  const resolved = resolvePersonaForUser(input.accessTier, input.requestedPersonaId, input.preferredPersonaId);
  if (!resolved.ok) {
    return {
      ok: false,
      status: resolved.error === 'coach_invalid_persona' ? 400 : 403,
      error: resolved.error,
      message: resolved.error === 'coach_persona_not_entitled'
        ? 'That coach is available on Virtual AI Coach or the Autopilot + Virtual AI Coach bundle.'
        : 'Live coaching calls require Autopilot or Virtual AI Coach.',
    };
  }
  const persona = resolved.persona.id;
  const provider = liveCallProviderFor(input.callMode);

  // The one-tap notice (her ruling 4 Dec 2026): no vendor sees anything until the member has
  // accepted it. A failed read refuses; it never lets the call through. A build that carries the
  // current notice is asked to show it. An installed build that carries the old one keeps calling
  // as before, only while no model reads the call; once one does, it is told to update.
  const current = input.noticeVersion === COACH_LIVE_NOTICE_VERSION;
  const reading = coachCallAgeReaderOn(env);
  const notice = await liveNoticeAccepted(env, input.userId, current || reading ? [COACH_LIVE_NOTICE_VERSION] : [COACH_LIVE_NOTICE_VERSION, COACH_LIVE_NOTICE_OLD_VERSION]);
  if (notice === false && reading && !current) return { ok: false, status: 403, error: 'app_update_required', message: COACH_LIVE_UPDATE_MESSAGE };
  if (notice !== true) {
    return notice === 'unknown'
      ? { ok: false, status: 503, error: 'live_notice_unreadable', message: 'Live calls are unavailable for a moment. Text coaching keeps working.' }
      : { ok: false, status: 403, error: 'live_notice_required', message: 'Read the short notice about live calls first.', noticeVersion: COACH_LIVE_NOTICE_VERSION };
  }

  // Entitlement tier, kill switch, burst, per-user month and global day (throws CoachMediaRefused).
  await claimCoachMediaCall(env, input.userId, input.callMode === 'video' ? 'live_video' : 'live_voice', input.accessTier, now, fetcher);

  if (!provider.configured(env, persona) || !env.SUPABASE_SECRET_KEY) return mapStartRefusal(input.callMode, 'provider_not_configured');

  // Unreadable holds the longest any call runs; a vendor limit past that could not be held, so no call.
  const vendor = provider.vendorSettings ? await provider.vendorSettings(env, persona, fetcher) : { maxSeconds: 0, bursting: false };
  const vendorMax = vendor.maxSeconds;
  if (vendorMax !== null && vendorMax > LIVE_CALL_VENDOR_MAX_SECONDS) {
    console.error('NAMED STOP [VOICE_AGENT_TOO_LONG]', { persona, seconds: vendorMax, longest: LIVE_CALL_VENDOR_MAX_SECONDS });
    return mapStartRefusal(input.callMode, 'provider_not_configured');
  }
  if (vendorMax === null) console.error('NAMED STOP [VOICE_AGENT_LIMIT_UNREADABLE]', { persona, holding: LIVE_CALL_VENDOR_MAX_SECONDS });
  const vendorSeconds = vendorMax ?? LIVE_CALL_VENDOR_MAX_SECONDS;

  await ensureMonthlyLiveAllowance(env, input.userId, input.accessTier, now);
  const maxSeconds = COACH_MEDIA_LIMITS.liveVoiceMaxCallSeconds[input.accessTier as 'cindy_only' | 'full_coach'];

  let callId: string = crypto.randomUUID();
  let opened = await openCall(env, { callId, userId: input.userId, provider, personaId: persona, clientRequestId: input.clientRequestId, maxSeconds, vendorSeconds, bursting: vendor.bursting });

  if (!opened.opened && opened.reason === 'call_in_progress' && opened.openCallId) {
    // A call left open (the app was killed, or a lost hang-up): end it at the vendor first.
    const old = await getCall(env, opened.openCallId);
    const finished = old ? await finishLiveCall(env, old, 'replaced', fetcher, now) : { settled: false as const, pending: true as const };
    // A call the vendor has not confirmed ended is now 'closing' (still counted) and no longer
    // blocks; only a call whose start is still in flight does.
    const stillOpen = !finished.settled ? await getCall(env, opened.openCallId) : null;
    if (!finished.settled && stillOpen?.status !== 'closing') {
      return { ok: false, status: 409, error: 'call_in_progress', message: 'Your last call is still closing. Try again in a few seconds.' };
    }
    callId = crypto.randomUUID();
    opened = await openCall(env, { callId, userId: input.userId, provider, personaId: persona, clientRequestId: input.clientRequestId, maxSeconds, vendorSeconds, bursting: vendor.bursting });
  }

  if (opened.replayed) {
    if (opened.opened && opened.join && opened.callId && opened.personaId && opened.mode) {
      return {
        ok: true, replayed: true, callId: opened.callId, mode: opened.mode, provider: provider.id, personaId: opened.personaId,
        join: opened.join, maxDurationSeconds: Number(opened.reservedSeconds ?? 0), balanceAfterReserveSeconds: 0, aiDisclosureLine: COACH_AI_DISCLOSURE_LINE,
      };
    }
    if (opened.reason === 'call_starting') return { ok: false, status: 409, error: 'call_starting', message: 'Your call is connecting. One moment.' };
    return { ok: false, status: 409, error: 'call_already_ended', message: 'That call has ended. Start a new one.' };
  }

  if (!opened.opened) {
    if (opened.reason === 'minutes_depleted') {
      return {
        ok: false,
        status: 403,
        error: 'live_voice_minutes_depleted',
        message: input.accessTier === 'cindy_only'
          ? "You've used this month's 15 live minutes with Cindy Mercer. Text coaching keeps working, or upgrade to the Autopilot + Virtual AI Coach bundle for 60 minutes a month."
          : "You've used this month's 60 live minutes. Text and voice-note coaching keep working, and live minutes reset next month.",
        remainingSeconds: 0,
      };
    }
    // Out of the plan's minutes (provider_cap) or another member on the one video stream
    // (provider_busy): no vendor session was created, nothing is reserved, voice is offered.
    if (opened.reason === 'provider_cap' || opened.reason === 'provider_busy') {
      if (opened.reopens) {
        return {
          ok: false,
          status: 429,
          error: 'live_voice_capacity',
          message: `Live calls are full for this month and reopen on ${opened.reopens}. Text coaching keeps working, and no minutes were used.`,
        };
      }
      const video = input.callMode === 'video';
      // A Tavus refusal names no ElevenLabs figure: only what its passed voice check proved is counted.
      const offerVoice = video && await voiceCallFits(env, persona, maxSeconds, opened.voiceRoomMicroUsd ?? provenVoiceRoomMicroUsd(maxSeconds), opened.voiceOpenCalls ?? null, fetcher);
      if (opened.unchecked) {
        await alertVoiceCapUnreadable(env, now, fetcher);
        return {
          ok: false,
          status: 503,
          // Not the "full" codes: the app words those as "full".
          error: video ? 'live_video_provider_unavailable' : 'live_voice_provider_unavailable',
          message: `${video ? 'Video' : 'Voice'} calls are not available right now, and no minutes were used. ${offerVoice ? 'Try a voice call, or use text coaching.' : 'Try again later. Text coaching keeps working.'}`,
          ...(offerVoice ? { fallback: 'voice' as const } : {}),
        };
      }
      return {
        ok: false,
        status: 429,
        error: video ? 'live_video_capacity' : 'live_voice_capacity',
        message: video
          ? `Video calls are full right now, and no minutes were used. ${offerVoice ? 'Try a voice call, or use text coaching.' : 'Text coaching keeps working.'}`
          : 'Live calls are full right now. Text coaching keeps working, and no minutes were used.',
        ...(offerVoice ? { fallback: 'voice' as const } : {}),
      };
    }
    return { ok: false, status: 409, error: 'call_in_progress', message: 'Your last call is still closing. Try again in a few seconds.' };
  }

  const greeting = liveCallGreeting(resolved.persona.displayName, { mode: input.operatingMode, purpose: input.purpose });
  const sessionContext = buildLiveCallContext({ promptOverlay: resolved.profile.promptOverlay, mode: input.operatingMode, graph: input.graph, greeting, ...(input.purpose ? { purpose: input.purpose } : {}) });
  const started = await provider.startSession({ env, callId, personaId: persona, maxSeconds: Number(opened.reservedSeconds), sessionContext, greeting, callbackUrl: input.callbackUrl, fetcher });
  if (!started.ok) {
    // Release every reserved second: the person is never charged for a failed start.
    // A start that failed or could not be read may still have created a session at the vendor:
    // book that session's worst case (Tavus: its 45 s absent timeout) against the cap.
    const ghost = started.error === 'provider_not_configured' ? 0 : provider.unseenSessionWorstSeconds;
    await settleCall(env, callId, 0, ghost, ghost * provider.microUsdPerSecond, `start_failed:${started.error}`).catch(() => undefined);
    const offerVoice = input.callMode !== 'video' || await voiceCallFits(env, persona, maxSeconds, provenVoiceRoomMicroUsd(maxSeconds), opened.voiceOpenCalls ?? null, fetcher);
    return mapStartRefusal(input.callMode, started.error, offerVoice);
  }

  const attached = await serviceRpc<boolean>(env, 'apm_service_coach_attach_live_call', { p_call_id: callId, p_provider_session_id: started.providerSessionId, p_join: started.join });
  if (attached !== true) {
    await provider.endSession(env, started.providerSessionId, fetcher);
    return { ok: false, status: 409, error: 'call_already_ended', message: 'That call has ended. Start a new one.' };
  }

  return {
    ok: true,
    replayed: false,
    callId,
    mode: input.callMode,
    provider: provider.id,
    personaId: persona,
    join: started.join,
    maxDurationSeconds: Number(opened.reservedSeconds),
    balanceAfterReserveSeconds: Number(opened.balanceAfter ?? 0),
    aiDisclosureLine: COACH_AI_DISCLOSURE_LINE,
  };
}

/** Hang-up from the app. The app sends no length: the server ends the session and reads the vendor. */
export async function endLiveCall(input: { env: ApiEnv; userId: string; callId: string; safetyTriggered?: boolean; fetcher?: typeof fetch; now?: Date }):
  Promise<{ found: false } | ({ found: true; callId: string } & FinishOutcome)> {
  const call = await getCall(input.env, input.callId);
  if (!call || call.userId !== input.userId) return { found: false };
  const outcome = await finishLiveCall(input.env, call, 'hangup', input.fetcher ?? fetch, input.now);
  if (input.safetyTriggered) {
    await recordHelpShown(input.env, input.userId, { level: 'crisis', signals: ['live_call_safety_stop'] }, { type: 'live_voice_call', id: input.callId }, { helpKey: `call:${input.callId}` });
  }
  return { found: true, callId: input.callId, ...outcome };
}

/**
 * Help lines the coach said aloud, read from the vendor's signed transcript in memory and
 * never stored. Once per call, shared with the Urgent help button. False asks for a resend.
 */
async function recordSpokenHelp(env: ApiEnv, call: StoredLiveCall, transcript: unknown): Promise<boolean> {
  if (!Array.isArray(transcript)) { console.error('HELP_TRANSCRIPT_MISSING', { provider: call.provider }); return true; }
  if (!coachSpokeHelp(transcript)) return true;
  return recordHelpShown(env, call.userId, { level: 'crisis', signals: ['live_call_spoken_help'] }, { type: 'live_voice_call', id: call.callId }, { helpKey: `call:${call.callId}` });
}

/**
 * The age read on a call's transcript, only while its switch is on. Under 18 stops the account and
 * ends any other call it has open; this one is over and is settled by its own callback. Words that
 * were not all read are kept as a follow-up, never counted as adult. False asks for a resend.
 */
async function stopIfSpokenMinor(env: ApiEnv, call: StoredLiveCall, transcript: unknown, fetcher: typeof fetch): Promise<boolean> {
  if (!coachCallAgeReaderOn(env)) return true;
  // No model reads the call of someone who has not accepted the notice that says one will.
  const told = await liveNoticeAccepted(env, call.userId);
  if (told === false) return true;
  if (told === 'unknown') {
    await noteAgeFollowUp(env, call.userId, 'call_unread', call.callId);
    return false;
  }
  const age = await readSpokenAge(env, call.userId, transcript);
  if (typeof age === 'object') {
    const saved = await noteAgeFollowUp(env, call.userId, 'call_unread', call.callId);
    return saved && !age.retry;
  }
  await clearCallAgeFollowUp(env, call.userId, call.callId);
  if (age !== 'under_18') return true;
  try {
    const { liveCallIds } = await accountStopCalls(env, call.userId);
    for (const callId of liveCallIds.filter((id) => id !== call.callId)) await endLiveCall({ env, userId: call.userId, callId, fetcher });
  } catch (error) {
    console.error('APM stopped account call not ended', { message: error instanceof Error ? error.message : String(error) });
    return false;
  }
  return true;
}

/** Tavus callback: verified, then the call is settled from the vendor's API (never the callback body's numbers). */
export async function handleTavusWebhook(env: ApiEnv, request: Request, fetcher: typeof fetch = fetch): Promise<{ status: 200 | 202 | 400 | 401 | 503; body: Record<string, unknown> }> {
  if (!env.TAVUS_WEBHOOK_SECRET || env.TAVUS_WEBHOOK_SECRET.length < 32) return { status: 503, body: { error: 'webhook_not_configured' } };
  const raw = await request.text();
  if (raw.length > 512_000) return { status: 400, body: { error: 'too_large' } };
  if (!(await verifyTavusSignature(env.TAVUS_WEBHOOK_SECRET, raw, request.headers.get('x-tavus-signature')))) {
    return { status: 401, body: { error: 'invalid_signature' } };
  }
  let event: { event_type?: unknown; conversation_id?: unknown; properties?: { transcript?: unknown } };
  try { event = JSON.parse(raw); } catch { return { status: 400, body: { error: 'invalid_json' } }; }
  if (event.event_type === 'application.transcription_ready' && typeof event.conversation_id === 'string') {
    const spoken = await serviceRpc<StoredLiveCall | null>(env, 'apm_service_coach_get_live_call_by_session', { p_provider: 'tavus', p_provider_session_id: event.conversation_id });
    if (!spoken || !spoken.callId) return { status: 200, body: { ok: true, ignored: true } };
    const recorded = await recordSpokenHelp(env, spoken, event.properties?.transcript);
    const aged = await stopIfSpokenMinor(env, spoken, event.properties?.transcript, fetcher);
    return recorded && aged ? { status: 200, body: { ok: true } } : { status: 503, body: { error: 'not_recorded' } };
  }
  if (event.event_type !== 'system.shutdown' || typeof event.conversation_id !== 'string') return { status: 200, body: { ok: true, ignored: true } };
  const call = await serviceRpc<StoredLiveCall | null>(env, 'apm_service_coach_get_live_call_by_session', { p_provider: 'tavus', p_provider_session_id: event.conversation_id });
  if (!call || !call.callId) return { status: 200, body: { ok: true, ignored: true } };
  const outcome = await finishLiveCall(env, call, 'webhook', fetcher);
  return { status: outcome.settled ? 200 : 202, body: { ok: true, settled: outcome.settled } };
}

/**
 * ElevenLabs post-call webhook: the ONLY record of a zero-retention voice call. Verified by its
 * HMAC signature (and a 30-minute timestamp window), then settled from the signed length.
 * The person is charged at most what they reserved; the cap books what ElevenLabs bills.
 */
export async function handleElevenLabsWebhook(env: ApiEnv, request: Request, nowMs: number = Date.now(), fetcher: typeof fetch = fetch): Promise<{ status: 200 | 202 | 400 | 401 | 503; body: Record<string, unknown> }> {
  if (!env.ELEVENLABS_WEBHOOK_SECRET || env.ELEVENLABS_WEBHOOK_SECRET.length < 20) return { status: 503, body: { error: 'webhook_not_configured' } };
  const raw = await request.text();
  if (raw.length > 2_000_000) return { status: 400, body: { error: 'too_large' } };
  if (!(await verifyElevenLabsSignature(env.ELEVENLABS_WEBHOOK_SECRET, raw, request.headers.get('elevenlabs-signature'), nowMs))) {
    return { status: 401, body: { error: 'invalid_signature' } };
  }
  let event: { type?: unknown; data?: { conversation_id?: unknown; transcript?: unknown; metadata?: { call_duration_secs?: unknown; charging?: { is_burst?: unknown } } } };
  try { event = JSON.parse(raw); } catch { return { status: 400, body: { error: 'invalid_json' } }; }
  if (event.type !== 'post_call_transcription' || typeof event.data?.conversation_id !== 'string') return { status: 200, body: { ok: true, ignored: true } };
  const call = await serviceRpc<StoredLiveCall | null>(env, 'apm_service_coach_get_live_call_by_session', { p_provider: 'elevenlabs', p_provider_session_id: event.data.conversation_id });
  if (!call || !call.callId) return { status: 200, body: { ok: true, ignored: true } };
  // Before the settled check: the transcript can arrive after the hang-up has already settled the call.
  const recorded = await recordSpokenHelp(env, call, event.data.transcript);
  if (call.status === 'settled') {
    const aged = await stopIfSpokenMinor(env, call, event.data.transcript, fetcher);
    return recorded && aged ? { status: 200, body: { ok: true, settled: true, replayed: true } } : { status: 503, body: { error: 'not_recorded' } };
  }
  const provider = liveCallProviderById('elevenlabs');
  const seconds = Number(event.data.metadata?.call_duration_secs);
  if (!provider || !Number.isFinite(seconds) || seconds < 0) return { status: 400, body: { error: 'invalid_request' } };
  const billed = Math.ceil(seconds);
  const rate = provider.microUsdPerSecond * (event.data.metadata?.charging?.is_burst === true ? ELEVENLABS_BURST_MULTIPLIER : 1);
  await settleCall(env, call.callId, Math.min(billed, call.reservedSeconds), billed, billed * rate, 'webhook');
  // The call is settled either way; a failed record or age read asks the vendor to send it again.
  const aged = await stopIfSpokenMinor(env, call, event.data.transcript, fetcher);
  return recorded && aged ? { status: 200, body: { ok: true, settled: true } } : { status: 503, body: { error: 'not_recorded' } };
}

/** Cron (every 15 minutes): end and settle every call past its own limit. */
export async function reapStaleLiveCalls(env: ApiEnv, fetcher: typeof fetch = fetch, now: Date = new Date()): Promise<{ stale: number; settled: number; pending: number }> {
  if (!env.SUPABASE_SECRET_KEY) return { stale: 0, settled: 0, pending: 0 };
  const stale = await serviceRpc<StoredLiveCall[]>(env, 'apm_service_coach_stale_live_calls', { p_grace_seconds: LIVE_CALL_STALE_GRACE_SECONDS });
  let settled = 0; let pending = 0;
  for (const row of Array.isArray(stale) ? stale : []) {
    const call: StoredLiveCall = { ...row, status: row.providerSessionId ? 'active' : 'opening' };
    const outcome = await finishLiveCall(env, call, 'cron', fetcher, now).catch(() => ({ settled: false as const, pending: true as const }));
    if (outcome.settled) settled += 1; else pending += 1;
  }
  return { stale: Array.isArray(stale) ? stale.length : 0, settled, pending };
}
