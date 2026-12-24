/**
 * Early warning before members' live voice calls run out. All members share ONE limit of the app's
 * own per rolling window on ElevenLabs live calls ($4, or $9 while a member pays for a coach; coach/voiceCap.ts).
 * This emails the owner the facts about the limit in force and nothing else: it never changes it, never
 * advises, never spends.
 *
 *  - calls_full / calls_cindy: at most one more full-length call of that kind fits, so the one
 *    after it would be refused.
 *  - oversold: members were promised more minutes per window than the limit covers.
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
import { coachLiveVoiceEnabled, coachProviderCapMicroUsd, type ApiEnv } from '../env';
import { REMINDER_FROM } from '../renewalReminders';
import { liveCallProviderById } from './avatarProvider';
import { payingCoachMember } from './voiceCap';

/** The owner's developer address (her ruling, 14 Dec 2026: it may be in a repo). */
export const VOICE_CAP_ALERT_TO = 'seq.taylor@gmail.com';

export type VoiceCapLevel = 'calls_full' | 'calls_cindy' | 'oversold';

export interface VoiceCapStatus {
  usedMicroUsd: number;
  promisedSeconds: number;
  members: number;
  sent: string[];
  rearmed: number;
  /** When recorded use leaves the rolling window, oldest first. */
  drops: { at: string; microUsd: number }[];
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

/** Every warning that is true now, told already or not. */
export function voiceCapLevelsTrue(status: VoiceCapStatus, capMicroUsd: number, rate: number): VoiceCapLevel[] {
  // Nobody who can call means nobody can be refused.
  const low: VoiceCapLevel[] = status.members > 0
    ? KINDS.filter((kind) => callsThatFit(status.usedMicroUsd, capMicroUsd, callHold(kind, rate)) <= 1).map((kind) => kind.level)
    : [];
  if (status.promisedSeconds * rate > capMicroUsd) low.push('oversold');
  return low;
}

const dollars = (microUsd: number) => `$${(microUsd / 1_000_000).toFixed(microUsd % 1_000_000 === 0 ? 0 : 2)}`;
const minutes = (seconds: number) => Math.floor(seconds / 60);
const day = (at: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(at));

/** The first date recorded use has dropped off far enough for one such call, or null. */
function reopensAt(status: VoiceCapStatus, capMicroUsd: number, hold: number): string | null {
  let used = status.usedMicroUsd;
  for (const drop of status.drops) {
    used -= drop.microUsd;
    if (used + hold <= capMicroUsd) return drop.at;
  }
  return null;
}

/**
 * Minutes reset by calendar month (0111, UTC) but the limit counts a rolling window, so one coach
 * member's two months can fall inside it together. Said only while the limit can't cover both.
 */
function twoMonthsLine(capMicroUsd: number, rate: number): string[] {
  const month = COACH_MEDIA_LIMITS.liveVoiceSecondsPerMonth.full_coach;
  const both = 2 * month * rate;
  if (both <= capMicroUsd) return [];
  return [`Minutes reset on the 1st of each month (UTC), but this limit counts the last ${COACH_MEDIA_LIMITS.liveCallCapWindowDays} days. One Virtual AI Coach member who uses both months' ${minutes(month)} minutes inside that time needs ${minutes(2 * month)} minutes; the limit covers ${minutes(capMicroUsd / rate)}, so they can be refused while the app still shows them minutes left.`];
}

export function voiceCapEmail(levels: VoiceCapLevel[], status: VoiceCapStatus, capMicroUsd: number, rate: number, checked = true) {
  const window = COACH_MEDIA_LIMITS.liveCallCapWindowDays;
  const calls = KINDS.map((kind) => {
    const hold = callHold(kind, rate);
    const fit = callsThatFit(status.usedMicroUsd, capMicroUsd, hold);
    const name = `Full ${minutes(COACH_MEDIA_LIMITS.liveVoiceMaxCallSeconds[kind.tier])}-minute calls (${kind.plan}) left: ${fit}.`;
    if (fit > 0) return { fit, line: name };
    const reopens = reopensAt(status, capMicroUsd, hold);
    const when = reopens ? `They reopen on ${day(reopens)} (UTC), as old use drops off.`
      : hold > capMicroUsd ? 'The limit is smaller than one such call holds, so none reopen.'
        : "No date on record: use that never drops off by itself (a call that did not close) is holding the limit.";
    return { fit, line: `${name} Refused now. ${when}` };
  });
  const levelsOfCalls = levels.filter((level) => level !== 'oversold');
  const subject = !levelsOfCalls.length
    ? 'A Player Mode: members were promised more voice minutes than the limit covers'
    : calls.some((call) => call.fit === 0) ? "A Player Mode: members' voice calls are being refused" : "A Player Mode: members' voice calls are nearly out";
  const text = [
    `The app's own limit for members' live voice calls (ElevenLabs) is ${dollars(capMicroUsd)} per ${window} days, about ${minutes(capMicroUsd / rate)} minutes in total. ${dollars(status.usedMicroUsd)} is used.`,
    ...(checked ? [] : ["Couldn't check whether anyone is paying for a Virtual AI Coach, so the lower limit is the one in force."]),
    ...calls.map((call) => call.line),
    'Video calls draw on the same limit and are refused sooner.',
    status.drops[0] ? `The oldest use drops off on ${day(status.drops[0].at)} (UTC).` : `No use is on record in the last ${window} days.`,
    `Members who can make live calls: ${status.members}. Minutes promised to them: ${minutes(status.promisedSeconds)}${status.promisedSeconds * rate > capMicroUsd ? ', more than the limit covers' : ''}.`,
    ...twoMonthsLine(capMicroUsd, rate),
    '',
    "Buying ElevenLabs credit does not reopen these calls; this is the app's own limit.",
    'The limit stays as you set it.',
    'Not counted here: coach voice notes, which also use ElevenLabs. The real ElevenLabs balance is not read.',
  ].join('\n');
  return { subject, text };
}

/** Constant on purpose: the same Idempotency-Key with the same body is one email a day. */
export const VOICE_CAP_UNREADABLE_EMAIL = {
  subject: "A Player Mode: couldn't check the voice-call allowance",
  text: "The check on the shared voice-call allowance couldn't read its numbers, so it cannot say whether members' calls are running out. The Worker logs have the reason under NAMED STOP [VOICE_CAP_UNREADABLE].",
};

async function send(env: ApiEnv, key: string, email: { subject: string; text: string }, fetcher: typeof fetch): Promise<boolean> {
  if (!env.RESEND_API_KEY) {
    console.error('NAMED STOP [VOICE_CAP_ALERT_NOT_SENT]', { key, message: 'no_email_key' });
    return false;
  }
  try {
    const response = await fetcher('https://api.resend.com/emails', {
      method: 'POST',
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

async function readStatus(env: ApiEnv): Promise<VoiceCapStatus> {
  const seconds = COACH_MEDIA_LIMITS.liveVoiceSecondsPerMonth;
  const raw = await serviceRpc<Partial<VoiceCapStatus> | null>(env, 'apm_service_coach_voice_cap_status', {
    p_window_days: COACH_MEDIA_LIMITS.liveCallCapWindowDays,
    p_full_seconds: seconds.full_coach,
    p_cindy_seconds: seconds.cindy_only,
  });
  const count = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
  if (!raw || !count(raw.usedMicroUsd) || !count(raw.promisedSeconds) || !count(raw.members)
    || !count(raw.rearmed) || !Array.isArray(raw.sent) || !Array.isArray(raw.drops)
    || !raw.drops.every((drop) => count(drop?.microUsd) && !Number.isNaN(Date.parse(drop?.at)))) {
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
    const sent = await send(env, `apm-voice-cap/unreadable/${today}`, VOICE_CAP_UNREADABLE_EMAIL, fetcher);
    (sent ? result.emailed : result.failed).push('unreadable');
    return result;
  }
  // The limit in force now, the same answer a call opening now would get.
  const { paying, checked } = await payingCoachMember(env);
  const cap = coachProviderCapMicroUsd(env, 'elevenlabs', paying);
  const rate = liveCallProviderById('elevenlabs')!.microUsdPerSecond;
  const low = voiceCapLevelsTrue(status, cap, rate);
  const mark = async (levels: string[], rearm: boolean) => {
    try {
      await serviceRpc(env, 'apm_service_coach_voice_cap_mark', { p_levels: levels, p_rearm: rearm });
    } catch (error) {
      console.error('NAMED STOP [VOICE_CAP_MARK_NOT_SAVED]', { levels, rearm, message: error instanceof Error ? error.message : String(error) });
    }
  };
  // Told before and no longer true: armed again for the next time.
  const fallen = status.sent.filter((level) => !(low as string[]).includes(level));
  if (fallen.length) await mark(fallen, true);

  const due = low.filter((level) => !status.sent.includes(level));
  if (!due.length) return result;
  // Sent first, marked after: a failed send is tried again, never recorded as told.
  if (!(await send(env, `apm-voice-cap/${due.join('+')}/${today}/${status.rearmed}`, voiceCapEmail(low, status, cap, rate, checked), fetcher))) {
    result.failed.push(...due);
    return result;
  }
  result.emailed.push(...due);
  await mark(due, false);
  return result;
}
