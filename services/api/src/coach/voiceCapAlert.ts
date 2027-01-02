/**
 * Early warning before members' live voice calls run out. All members share ONE limit of the app's
 * own per calendar month (UTC) on ElevenLabs live calls; it grows with each paying member (coach/voiceCap.ts).
 * Tavus video calls have their own limit over a rolling window, because that vendor bills on its own date.
 * This emails the owner the facts about the limit in force and nothing else: it never changes it, never
 * advises, never spends.
 *
 *  - calls_full / calls_cindy: at most one more full-length call of that kind fits, so the one
 *    after it would be refused.
 *  - oversold: members were promised more minutes per month than the limit covers.
 *  - coach_near_ceiling: 12 paying coach members, so the $100 ceiling will soon not cover every
 *    coach member's promised minutes. Said before it happens; the decision is the owner's.
 * Coach voice notes (the same vendor) are copied into the same spend record, so they are already in
 * the amount used (migration 0112). This limit refuses calls; a voice note is refused only at the $100
 * ceiling for all voice (0136).
 *  - video_full: at most one more full video call fits (only while video is on). Its own email.
 *  - balance_low: the ElevenLabs balance is smaller than what the limit still allows this month.
 *    A balance that cannot be read is said once a day, never taken as enough.
 *  - overage_on: ElevenLabs usage billing is on, so it can charge past the balance.
 *  - video_plan_full: the minutes paying members were sold reach the video plan's month, which is
 *    the second paying Virtual AI Coach member (the third cannot get video all month).
 *  - unreadable numbers: "couldn't check", at most once a day. Never "fine".
 *
 * A level is told once, and may be told again after it has fallen back.
 *
 * Email: POST https://api.resend.com/emails with an Idempotency-Key, which Resend keeps for 24 h
 * (https://resend.com/docs/dashboard/emails/idempotency-keys), as renewalReminders.ts sends.
 */
import { COACH_MEDIA_LIMITS } from '../../../../packages/policy/src/personas';
import { runtimeEnvironment } from '../auth';
import { serviceRpc } from '../db';
import { coachLiveVideoEnabled, coachLiveVoiceEnabled, coachProviderCapMicroUsd, NOBODY_PAYING, type ApiEnv, type PayingMembers } from '../env';
import { REMINDER_FROM } from '../renewalReminders';
import {
  ELEVENLABS_MICROUSD_PER_CREDIT, liveCallProviderById, TAVUS_MICROUSD_PER_SECOND, TAVUS_STARTER_METERED_MINUTES,
} from './avatarProvider';
import { payingVoiceMembers } from './voiceCap';

/** The owner's developer address (her ruling, 14 Dec 2026: it may be in a repo). */
export const VOICE_CAP_ALERT_TO = 'seq.taylor@gmail.com';

export type VoiceCapLevel = 'calls_full' | 'calls_cindy' | 'oversold' | 'video_full' | 'balance_low' | 'video_plan_full' | 'overage_on' | 'coach_near_ceiling';

export interface VoiceCapStatus {
  usedMicroUsd: number;
  promisedSeconds: number;
  members: number;
  sent: string[];
  rearmed: number;
  /** When recorded voice-call use leaves the limit: one entry, on the 1st of next month (UTC). */
  drops: { at: string; microUsd: number }[];
  /** The coach voice notes inside usedMicroUsd this month. */
  noteMicroUsd: number;
  videoUsedMicroUsd: number;
  /** When recorded video use leaves the rolling window, oldest first. */
  videoDrops: { at: string; microUsd: number }[];
}

export interface VoiceCapAlertResult {
  status: 'skipped' | 'checked' | 'unreadable';
  emailed: (VoiceCapLevel | 'unreadable')[];
  failed: (VoiceCapLevel | 'unreadable')[];
  reason?: string;
}

const KINDS = [
  { level: 'calls_full', tier: 'full_coach', plan: 'Virtual AI Coach' },
  { level: 'calls_cindy', tier: 'cindy_only', plan: 'Autopilot' },
] as const;

/** A call holds its longest length before it starts, so this is what one more needs. */
const callHold = (kind: (typeof KINDS)[number], rate: number) => COACH_MEDIA_LIMITS.liveVoiceMaxCallSeconds[kind.tier] * rate;
const callsThatFit = (used: number, cap: number, hold: number) => Math.floor(Math.max(0, cap - used) / hold);

/** The longest any video call can hold: the full-coach length, which is also the vendor's own cutoff. */
const VIDEO_HOLD = COACH_MEDIA_LIMITS.liveVoiceMaxCallSeconds.full_coach * TAVUS_MICROUSD_PER_SECOND;

/**
 * What calls may still use. Notes count toward the ceiling only, so the calls limit (cap) is set
 * against call use, and shrinks only once notes and the limit together would pass the ceiling.
 */
function callRoom(status: VoiceCapStatus, capMicroUsd: number) {
  const ceiling = COACH_MEDIA_LIMITS.liveVoiceBudget.ceilingMicroUsd;
  return {
    used: Math.max(0, status.usedMicroUsd - status.noteMicroUsd),
    cap: Math.max(0, Math.min(capMicroUsd, ceiling - status.noteMicroUsd)),
  };
}

interface VendorAccount {
  /** Credits left, in money. */
  microUsd: number;
  /** Usage billing past the balance; null when the answer did not say. */
  overageOn: boolean | null;
}

/** The ElevenLabs account as the vendor has it. null = the balance could not be read. */
async function elevenLabsAccount(env: ApiEnv, fetcher: typeof fetch): Promise<VendorAccount | null> {
  // https://elevenlabs.io/docs/api-reference/user/subscription/get
  try {
    const response = await fetcher('https://api.elevenlabs.io/v1/user/subscription', {
      headers: { 'xi-api-key': env.ELEVENLABS_API_KEY ?? '', accept: 'application/json' },
    });
    if (response.ok) {
      const body = (await response.json()) as {
        character_count?: unknown; character_limit?: unknown; max_credit_limit_extension?: unknown; current_overage?: { amount?: unknown };
      };
      const { character_count: used, character_limit: limit, max_credit_limit_extension: extension } = body;
      if (typeof used === 'number' && typeof limit === 'number' && used >= 0 && limit >= 0) {
        const owed = Number(body.current_overage?.amount ?? 0) > 0;
        const known = extension === 'unlimited' || typeof extension === 'number';
        if (!known) console.warn("coach voice limit: couldn't check whether ElevenLabs usage billing is on");
        const on = owed || extension === 'unlimited' || (typeof extension === 'number' && extension > 0);
        return { microUsd: Math.max(0, limit - used) * ELEVENLABS_MICROUSD_PER_CREDIT, overageOn: on ? true : known ? false : null };
      }
    }
    console.error('NAMED STOP [VOICE_BALANCE_UNREADABLE]', { status: response.status });
  } catch (error) {
    console.error('NAMED STOP [VOICE_BALANCE_UNREADABLE]', { message: error instanceof Error ? error.message : String(error) });
  }
  return null;
}

/** Every warning that is true now, told already or not. videoCapMicroUsd is null while video is off. */
export function voiceCapLevelsTrue(status: VoiceCapStatus, capMicroUsd: number, rate: number, videoCapMicroUsd: number | null = null,
  paying: PayingMembers = NOBODY_PAYING, balanceMicroUsd: number | null = null, overageOn: boolean | null = null): VoiceCapLevel[] {
  const room = callRoom(status, capMicroUsd);
  // Nobody who can call means nobody can be refused.
  const low: VoiceCapLevel[] = status.members > 0
    ? KINDS.filter((kind) => callsThatFit(room.used, room.cap, callHold(kind, rate)) <= 1).map((kind) => kind.level)
    : [];
  if (status.promisedSeconds * rate > room.cap) low.push('oversold');
  if (paying.coach >= COACH_MEDIA_LIMITS.liveVoiceBudget.warnAtPayingCoachMembers) low.push('coach_near_ceiling');
  if (status.members > 0 && videoCapMicroUsd !== null && callsThatFit(status.videoUsedMicroUsd, videoCapMicroUsd, VIDEO_HOLD) <= 1) low.push('video_full');
  if (balanceMicroUsd !== null && balanceMicroUsd < room.cap - room.used) low.push('balance_low');
  if (overageOn === true) low.push('overage_on');
  const soldSeconds = paying.coach * COACH_MEDIA_LIMITS.liveVoiceSecondsPerMonth.full_coach
    + paying.autopilot * COACH_MEDIA_LIMITS.liveVoiceSecondsPerMonth.cindy_only;
  if (videoCapMicroUsd !== null && soldSeconds >= TAVUS_STARTER_METERED_MINUTES * 60) low.push('video_plan_full');
  return low;
}

const dollars = (microUsd: number) => `$${(microUsd / 1_000_000).toFixed(microUsd % 1_000_000 === 0 ? 0 : 2)}`;
const minutes = (seconds: number) => Math.floor(seconds / 60);
const day = (at: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(at));

/** The first date recorded use has dropped off far enough for one such call, or null. */
function reopensAt(used: number, drops: VoiceCapStatus['drops'], capMicroUsd: number, hold: number): string | null {
  for (const drop of drops) {
    used -= drop.microUsd;
    if (used + hold <= capMicroUsd) return drop.at;
  }
  return null;
}

export function voiceCapEmail(levels: VoiceCapLevel[], status: VoiceCapStatus, capMicroUsd: number, rate: number, checked = true,
  paying: PayingMembers = NOBODY_PAYING, balanceMicroUsd: number | null = null) {
  const room = callRoom(status, capMicroUsd);
  const ceiling = dollars(COACH_MEDIA_LIMITS.liveVoiceBudget.ceilingMicroUsd);
  const calls = KINDS.map((kind) => {
    const hold = callHold(kind, rate);
    const fit = callsThatFit(room.used, room.cap, hold);
    const name = `Full ${minutes(COACH_MEDIA_LIMITS.liveVoiceMaxCallSeconds[kind.tier])}-minute calls (${kind.plan}) left: ${fit}.`;
    if (fit > 0) return { fit, line: name };
    const reopens = reopensAt(room.used, status.drops, capMicroUsd, hold);
    const when = reopens ? `They reopen on ${day(reopens)} (UTC).`
      : hold > capMicroUsd ? 'The limit is smaller than one such call holds, so none reopen.'
        : "No date on record: use that never drops off by itself (a call that did not close) is holding the limit.";
    return { fit, line: `${name} Refused now. ${when}` };
  });
  const levelsOfCalls = levels.filter((level) => level === 'calls_full' || level === 'calls_cindy');
  const subject = levelsOfCalls.length
    ? (calls.some((call) => call.fit === 0) ? "A Player Mode: members' voice calls are being refused" : "A Player Mode: members' voice calls are nearly out")
    : levels.includes('balance_low') ? 'A Player Mode: the ElevenLabs balance is lower than the voice limit'
      : levels.includes('overage_on') ? 'A Player Mode: ElevenLabs usage billing is on'
      : levels.includes('video_plan_full') ? 'A Player Mode: the video plan is full'
      : levels.includes('coach_near_ceiling') && !levels.includes('oversold')
        ? `A Player Mode: ${paying.coach} paying coach members, close to the ${ceiling} voice ceiling`
        : 'A Player Mode: members were promised more voice minutes than the limit covers';
  // How many coach members' promised minutes the ceiling holds, with nobody else calling.
  const perCoach = COACH_MEDIA_LIMITS.liveVoiceSecondsPerMonth.full_coach;
  const ceilingSeconds = COACH_MEDIA_LIMITS.liveVoiceBudget.ceilingMicroUsd / rate;
  const firstNotCovered = Math.floor(ceilingSeconds / perCoach) + 1;
  const text = [
    `The app's own limit for members' live voice calls (ElevenLabs) is ${dollars(capMicroUsd)} per calendar month (UTC), about ${minutes(capMicroUsd / rate)} minutes in total. Calls have used ${dollars(room.used)}.`,
    ...(checked ? [`Paying members: ${paying.coach} Virtual AI Coach, ${paying.autopilot} Autopilot. The limit grows with them, up to ${dollars(COACH_MEDIA_LIMITS.liveVoiceBudget.ceilingMicroUsd)} a month.`]
      : ["Couldn't check who is paying, so the base limit is the one in force."]),
    ...(levels.includes('coach_near_ceiling')
      ? [`${paying.coach} paying Virtual AI Coach members. Each is promised ${minutes(perCoach)} live voice minutes a month, and the ${ceiling} ceiling for all voice covers about ${minutes(ceilingSeconds)} minutes of calls, so with ${firstNotCovered} paying coach members not every promised minute can be covered (sooner with Autopilot calls or heavy voice-note use). What to change before then is your call; nothing was changed.`]
      : []),
    ...(levels.includes('balance_low') && balanceMicroUsd !== null
      ? [`The ElevenLabs balance is about ${dollars(Math.round(balanceMicroUsd / 10_000) * 10_000)}; the limit still allows ${dollars(Math.max(0, room.cap - room.used))} of calls this month. Nothing was bought: ElevenLabs is not topped up without your yes.`]
      : []),
    ...(levels.includes('overage_on')
      ? [`ElevenLabs usage billing is on for the account, so it can charge past the balance without a top-up. Nothing was changed: turn it off in the ElevenLabs billing settings if you did not mean it.`]
      : []),
    ...(levels.includes('video_plan_full')
      ? [`Paying members were sold ${minutes(paying.coach * COACH_MEDIA_LIMITS.liveVoiceSecondsPerMonth.full_coach + paying.autopilot * COACH_MEDIA_LIMITS.liveVoiceSecondsPerMonth.cindy_only)} live minutes a month and the video plan (Tavus Starter) holds ${TAVUS_STARTER_METERED_MINUTES}. Past that, calls are voice only. The video plan is not changed without your yes.`]
      : []),
    ...calls.map((call) => call.line),
    'Video calls draw on the same limit and are refused sooner.',
    status.drops[0] ? `This month's recorded use drops off on ${day(status.drops[0].at)} (UTC).` : 'No call use is on record this month.',
    `Members who can make live calls: ${status.members}. Minutes promised to them: ${minutes(status.promisedSeconds)}${status.promisedSeconds * rate > room.cap ? ', more than the limit covers' : ''}.`,
    '',
    "Buying ElevenLabs credit does not reopen these calls; this is the app's own limit.",
    status.noteMicroUsd > 0
      ? `Coach voice notes spend the same credit: ${dollars(status.noteMicroUsd)} so far this month. Notes do not count against this limit. Calls and notes together stop at ${ceiling} a month${room.cap < capMicroUsd ? `, which leaves calls ${dollars(Math.max(0, room.cap - room.used))}` : ''}.`
      : 'No coach voice notes are on record this month.',
    balanceMicroUsd === null ? "Couldn't check the ElevenLabs balance." : `ElevenLabs balance: about ${dollars(Math.round(balanceMicroUsd / 10_000) * 10_000)}.`,
  ].join('\n');
  return { subject, text };
}

export function videoCapEmail(status: VoiceCapStatus, capMicroUsd: number) {
  const window = COACH_MEDIA_LIMITS.liveCallCapWindowDays;
  const fit = callsThatFit(status.videoUsedMicroUsd, capMicroUsd, VIDEO_HOLD);
  const reopens = fit > 0 ? null : reopensAt(status.videoUsedMicroUsd, status.videoDrops, capMicroUsd, VIDEO_HOLD);
  const refused = reopens ? ` A video call starts as a voice call until ${day(reopens)} (UTC), as old use drops off.`
    : ' A video call starts as a voice call for now.';
  const subject = fit === 0 ? "A Player Mode: members' video calls are being refused" : "A Player Mode: members' video calls are nearly out";
  const text = [
    `The app's own limit for members' live video calls (Tavus) is ${dollars(capMicroUsd)} per ${window} days, about ${minutes(capMicroUsd / TAVUS_MICROUSD_PER_SECOND)} minutes in total. ${dollars(status.videoUsedMicroUsd)} is used.`,
    `Full ${minutes(COACH_MEDIA_LIMITS.liveVoiceMaxCallSeconds.full_coach)}-minute video calls left: ${fit}.${fit === 0 ? refused : ''}`,
    status.videoDrops[0] ? `The oldest use drops off on ${day(status.videoDrops[0].at)} (UTC).` : `No video use is on record in the last ${window} days.`,
    `Members who can make live calls: ${status.members}.`,
    '',
    'The limit stays as you set it.',
  ].join('\n');
  return { subject, text };
}

/** Constant on purpose: the same Idempotency-Key with the same body is one email a day. */
export const VOICE_CAP_UNREADABLE_EMAIL = {
  subject: "A Player Mode: couldn't check the voice-call allowance",
  text: "The check on the shared voice-call allowance couldn't read its numbers, so it cannot say whether members' calls are running out. The Worker logs have the reason under NAMED STOP [VOICE_CAP_UNREADABLE].",
};

/** Constant too: one email a day while the vendor's balance cannot be read. */
export const VOICE_BALANCE_UNREADABLE_EMAIL = {
  subject: "A Player Mode: couldn't check the ElevenLabs balance",
  text: "The check on the ElevenLabs balance couldn't read it, so it cannot say whether the balance covers what the voice limit allows. The Worker logs have the reason under NAMED STOP [VOICE_BALANCE_UNREADABLE].",
};

export async function sendOwnerAlert(env: ApiEnv, key: string, email: { subject: string; text: string }, fetcher: typeof fetch): Promise<boolean> {
  if (!env.RESEND_API_KEY) {
    console.error('NAMED STOP [VOICE_CAP_ALERT_NOT_SENT]', { key, message: 'no_email_key' });
    return false;
  }
  try {
    const response = await fetcher('https://api.resend.com/emails', {
      method: 'POST',
      // A member's refused call waits on this send.
      signal: AbortSignal.timeout(5_000),
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json', 'idempotency-key': key },
      body: JSON.stringify({ from: REMINDER_FROM, to: [VOICE_CAP_ALERT_TO], ...email }),
    });
    if (response.ok) return true;
    console.error('NAMED STOP [VOICE_CAP_ALERT_NOT_SENT]', { key, status: response.status });
  } catch (error) {
    console.error('NAMED STOP [VOICE_CAP_ALERT_NOT_SENT]', { key, message: error instanceof Error ? error.message : String(error) });
  }
  return false;
}

/**
 * A call was refused on a limit that could not be checked. The same email, key and day as the cron's,
 * so it is one a day however many members meet it. Never throws; production only emails.
 */
export async function alertVoiceCapUnreadable(env: ApiEnv, now: Date, fetcher: typeof fetch = fetch): Promise<void> {
  console.error('NAMED STOP [VOICE_CAP_UNREADABLE]', { message: 'paying_members_unread_at_call_start' });
  if (runtimeEnvironment() !== 'production') return;
  await sendOwnerAlert(env, `apm-voice-cap/unreadable/${now.toISOString().slice(0, 10)}`, VOICE_CAP_UNREADABLE_EMAIL, fetcher);
}

async function readStatus(env: ApiEnv): Promise<VoiceCapStatus> {
  const seconds = COACH_MEDIA_LIMITS.liveVoiceSecondsPerMonth;
  const raw = await serviceRpc<Partial<VoiceCapStatus> | null>(env, 'apm_service_coach_voice_cap_status', {
    p_window_days: COACH_MEDIA_LIMITS.liveCallCapWindowDays,
    p_full_seconds: seconds.full_coach,
    p_cindy_seconds: seconds.cindy_only,
  });
  const count = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
  const dated = (value: unknown) => Array.isArray(value) && value.every((drop) => count(drop?.microUsd) && !Number.isNaN(Date.parse(drop?.at)));
  if (!raw || !count(raw.usedMicroUsd) || !count(raw.promisedSeconds) || !count(raw.members) || !count(raw.rearmed)
    || !count(raw.noteMicroUsd) || !count(raw.videoUsedMicroUsd) || !Array.isArray(raw.sent) || !dated(raw.drops) || !dated(raw.videoDrops)) {
    throw new Error('voice_cap_status_malformed');
  }
  return raw as VoiceCapStatus;
}

/** Cron (every 15 minutes, src/entry.ts). Production only: staging must not email about real money. */
export async function runVoiceCapAlert(env: ApiEnv, now: Date, fetcher: typeof fetch = fetch): Promise<VoiceCapAlertResult> {
  const result: VoiceCapAlertResult = { status: 'checked', emailed: [], failed: [] };
  if (runtimeEnvironment() !== 'production') return { ...result, status: 'skipped', reason: 'not_production' };
  if (!coachLiveVoiceEnabled(env)) return { ...result, status: 'skipped', reason: 'live_voice_off' };
  const today = now.toISOString().slice(0, 10);
  let status: VoiceCapStatus;
  try {
    status = await readStatus(env);
  } catch (error) {
    console.error('NAMED STOP [VOICE_CAP_UNREADABLE]', { message: error instanceof Error ? error.message : String(error) });
    result.status = 'unreadable';
    const sent = await sendOwnerAlert(env, `apm-voice-cap/unreadable/${today}`, VOICE_CAP_UNREADABLE_EMAIL, fetcher);
    (sent ? result.emailed : result.failed).push('unreadable');
    return result;
  }
  // The limit in force now, the same answer a call opening now would get.
  const paying = await payingVoiceMembers(env, fetcher);
  const cap = coachProviderCapMicroUsd(env, 'elevenlabs', paying);
  const account = await elevenLabsAccount(env, fetcher);
  const balance = account?.microUsd ?? null;
  const overageOn = account?.overageOn ?? null;
  if (balance === null) {
    const sent = await sendOwnerAlert(env, `apm-voice-cap/balance-unreadable/${today}`, VOICE_BALANCE_UNREADABLE_EMAIL, fetcher);
    (sent ? result.emailed : result.failed).push('unreadable');
  }
  const rate = liveCallProviderById('elevenlabs')!.microUsdPerSecond;
  const videoCap = coachLiveVideoEnabled(env) ? coachProviderCapMicroUsd(env, 'tavus') : null;
  const low = voiceCapLevelsTrue(status, cap, rate, videoCap, paying, balance, overageOn);
  const mark = async (levels: string[], rearm: boolean) => {
    try {
      await serviceRpc(env, 'apm_service_coach_voice_cap_mark', { p_levels: levels, p_rearm: rearm });
    } catch (error) {
      console.error('NAMED STOP [VOICE_CAP_MARK_NOT_SAVED]', { levels, rearm, message: error instanceof Error ? error.message : String(error) });
    }
  };
  // Told before and no longer true: armed again for the next time.
  // A warning whose numbers could not be read is neither true nor over.
  const unknown = [...(balance === null ? ['balance_low'] : []), ...(paying.checked ? [] : ['video_plan_full', 'coach_near_ceiling']), ...(overageOn === null ? ['overage_on'] : [])];
  const fallen = status.sent.filter((level) => !(low as string[]).includes(level) && !unknown.includes(level));
  if (fallen.length) await mark(fallen, true);

  const due = low.filter((level) => !status.sent.includes(level));
  // Sent first, marked after: a failed send is tried again, never recorded as told.
  const tell = async (levels: VoiceCapLevel[], email: { subject: string; text: string }) => {
    if (!(await sendOwnerAlert(env, `apm-voice-cap/${levels.join('+')}/${today}/${status.rearmed}`, email, fetcher))) {
      result.failed.push(...levels);
      return;
    }
    result.emailed.push(...levels);
    await mark(levels, false);
  };
  const voiceDue = due.filter((level) => level !== 'video_full');
  if (voiceDue.length) await tell(voiceDue, voiceCapEmail(low, status, cap, rate, paying.checked, paying, balance));
  if (videoCap !== null && due.includes('video_full')) await tell(['video_full'], videoCapEmail(status, videoCap));
  return result;
}
