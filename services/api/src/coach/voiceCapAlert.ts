/**
 * Early warning before members' live voice calls run out. All members share ONE ElevenLabs
 * allowance per rolling window (COACH_PROVIDER_CAPS_MICROUSD), and the owner tops it up as members
 * arrive (her ruling, 4 Dec 2026), so she has to hear in time. Nothing here raises the cap or
 * spends anything: it reads the numbers and emails her, at most once per level per window.
 *
 *  - use_50 / use_80: that share of the allowance is used.
 *  - oversold: the paid coach seconds sold per window are more than the allowance can cover.
 *  - unreadable numbers: "couldn't check", at most once a day. Never "fine".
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

/** The owner's developer address (her ruling, 14 Dec 2026: it may be in a repo). */
export const VOICE_CAP_ALERT_TO = 'seq.taylor@gmail.com';

export type VoiceCapLevel = 'use_50' | 'use_80' | 'oversold';

export interface VoiceCapStatus {
  usedMicroUsd: number;
  paidSeconds: number;
  members: number;
  sent: string[];
}

export interface VoiceCapAlertResult {
  status: 'skipped' | 'checked' | 'unreadable';
  emailed: (VoiceCapLevel | 'unreadable')[];
  failed: (VoiceCapLevel | 'unreadable')[];
  reason?: string;
}

/** Which warnings are due now. 80% covers 50%: a jump past both is one email, not two. */
export function voiceCapLevelsDue(status: VoiceCapStatus, capMicroUsd: number, rate: number): VoiceCapLevel[] {
  const due: VoiceCapLevel[] = [];
  const sent = new Set(status.sent);
  if (capMicroUsd > 0 && status.usedMicroUsd >= capMicroUsd * 0.8) {
    if (!sent.has('use_80')) due.push('use_80');
  } else if (capMicroUsd > 0 && status.usedMicroUsd >= capMicroUsd * 0.5 && !sent.has('use_50')) {
    due.push('use_50');
  }
  if (status.paidSeconds * rate > capMicroUsd && !sent.has('oversold')) due.push('oversold');
  return due;
}

const dollars = (microUsd: number) => `$${(microUsd / 1_000_000).toFixed(microUsd % 1_000_000 === 0 ? 0 : 2)}`;
const minutes = (seconds: number) => Math.floor(seconds / 60);

const SUBJECTS: Record<VoiceCapLevel, string> = {
  use_50: 'A Player Mode: half of the shared voice-call allowance is used',
  use_80: 'A Player Mode: 80% of the shared voice-call allowance is used',
  oversold: 'A Player Mode: more coach minutes are sold than the voice-call allowance covers',
};

/** Whole dollars to add: enough to give back what is used, and to cover every paid minute sold. */
export function voiceCapDollarsToAdd(status: VoiceCapStatus, capMicroUsd: number, rate: number): number {
  const longest = Math.max(...Object.values(COACH_MEDIA_LIMITS.liveVoiceMaxCallSeconds));
  // A call holds its longest length before it starts, so the last paid call needs that much room.
  const needed = status.paidSeconds > 0 ? (status.paidSeconds + longest) * rate : 0;
  return Math.ceil(Math.max(status.usedMicroUsd, needed - capMicroUsd, 0) / 1_000_000);
}

export function voiceCapEmail(level: VoiceCapLevel, status: VoiceCapStatus, capMicroUsd: number, rate: number) {
  const left = Math.max(0, capMicroUsd - status.usedMicroUsd);
  const add = voiceCapDollarsToAdd(status, capMicroUsd, rate);
  const { full_coach: full, cindy_only: cindy } = COACH_MEDIA_LIMITS.liveVoiceMaxCallSeconds;
  const answer = (seconds: number) => (left >= seconds * rate ? 'still accepted' : 'REFUSED now');
  const percent = capMicroUsd > 0 ? Math.round((status.usedMicroUsd / capMicroUsd) * 100) : 100;
  const text = [
    `All members share one allowance for live voice calls with ElevenLabs: ${dollars(capMicroUsd)} per ${COACH_MEDIA_LIMITS.liveCallCapWindowDays} days, about ${minutes(capMicroUsd / rate)} minutes of calls in total. Video calls draw on it too.`,
    '',
    `Used in the last ${COACH_MEDIA_LIMITS.liveCallCapWindowDays} days: ${dollars(status.usedMicroUsd)} (${percent}%).`,
    `Minutes left: about ${minutes(left / rate)}.`,
    `Each call holds its longest length before it starts, so new ${minutes(full)}-minute calls (Virtual AI Coach) are ${answer(full)} and new ${minutes(cindy)}-minute calls (Autopilot) are ${answer(cindy)}. Video calls are refused sooner.`,
    `Members who can make live calls: ${status.members}.`,
    `Paid coach minutes sold per ${COACH_MEDIA_LIMITS.liveCallCapWindowDays} days: ${minutes(status.paidSeconds)}.`,
    '',
    `What to add: $${add}. It takes both steps:`,
    `1. Buy $${add} of ElevenLabs credit.`,
    `2. Raise the cap from ${dollars(capMicroUsd)} to ${dollars(capMicroUsd + add * 1_000_000)}: COACH_PROVIDER_CAPS_MICROUSD ("elevenlabs") in services/api/wrangler.jsonc, then deploy the API. Buying credit alone does not raise the cap.`,
  ].join('\n');
  return { subject: SUBJECTS[level], text };
}

/** Constant on purpose: the same Idempotency-Key with the same body is one email a day. */
export const VOICE_CAP_UNREADABLE_EMAIL = {
  subject: "A Player Mode: couldn't check the voice-call allowance",
  text: "The check on the shared voice-call allowance couldn't read its numbers, so it cannot say whether members' calls are running out. Look at the credit left in ElevenLabs, and in the Worker logs for NAMED STOP [VOICE_CAP_UNREADABLE].",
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
  if (!raw || !count(raw.usedMicroUsd) || !count(raw.paidSeconds) || !count(raw.members) || !Array.isArray(raw.sent)) {
    throw new Error('voice_cap_status_malformed');
  }
  return raw as VoiceCapStatus;
}

/** Cron (every 15 minutes, src/entry.ts). Production only: staging must not email about real money. */
export async function runVoiceCapAlert(env: ApiEnv, now: Date, fetcher: typeof fetch = fetch): Promise<VoiceCapAlertResult> {
  const result: VoiceCapAlertResult = { status: 'checked', emailed: [], failed: [] };
  if (runtimeEnvironment() !== 'production') return { ...result, status: 'skipped', reason: 'not_production' };
  if (!coachLiveVoiceEnabled(env)) return { ...result, status: 'skipped', reason: 'live_voice_off' };
  const day = now.toISOString().slice(0, 10);
  let status: VoiceCapStatus;
  try {
    status = await readStatus(env);
  } catch (error) {
    console.error('NAMED STOP [VOICE_CAP_UNREADABLE]', { message: error instanceof Error ? error.message : String(error) });
    result.status = 'unreadable';
    const sent = await send(env, `apm-voice-cap/unreadable/${day}`, VOICE_CAP_UNREADABLE_EMAIL, fetcher);
    (sent ? result.emailed : result.failed).push('unreadable');
    return result;
  }
  const cap = coachProviderCapMicroUsd(env, 'elevenlabs');
  const rate = liveCallProviderById('elevenlabs')!.microUsdPerSecond;
  for (const level of voiceCapLevelsDue(status, cap, rate)) {
    // Sent first, marked after: a failed send is tried again, never recorded as told.
    if (!(await send(env, `apm-voice-cap/${level}/${day}`, voiceCapEmail(level, status, cap, rate), fetcher))) {
      result.failed.push(level);
      continue;
    }
    result.emailed.push(level);
    try {
      await serviceRpc(env, 'apm_service_coach_voice_cap_mark', { p_levels: level === 'use_80' ? ['use_50', 'use_80'] : [level] });
    } catch (error) {
      console.error('NAMED STOP [VOICE_CAP_MARK_NOT_SAVED]', { level, message: error instanceof Error ? error.message : String(error) });
    }
  }
  return result;
}
