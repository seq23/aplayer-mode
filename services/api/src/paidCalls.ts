import type { ApiEnv } from './env';
import {
  coachDynamicClipsEnabled,
  coachLiveVideoEnabled,
  coachLiveVoiceEnabled,
  coachMediaGlobalDailyCapMicroUsd,
  coachVoiceEnabled,
  requireSupabaseConfig,
} from './env';
import { COACH_MEDIA_LIMITS, PAID_AI_DAILY_LIMIT, type CoachAccessTier } from '@apm/policy';
import { SERVICE_ROLE_TOKEN, supabaseRest } from './db';

/** What one character of a coach voice note is held and recorded as costing: ElevenLabs' Flash list
 * price, $0.04 per 1,000 characters (https://elevenlabs.io/pricing/api, read 1 Jan 2027). */
export const VOICE_NOTE_MICROUSD_PER_CHAR = 40;

/**
 * The one guard in front of every billed model call (OpenRouter on the product's key).
 *
 * Three limits, all enforced here and nowhere else:
 *   1. burst, per user: PAID_CALL_LIMITS.perUserPerMinute through the PAID_CALL_LIMITER Workers
 *      rate-limit binding (a per-isolate limiter stands in without it). Paid ROUTES check it
 *      first and answer 429 (`paidRouteAllowed`).
 *   2. daily, per user: PAID_CALL_LIMITS.perUserPerDay attempts, counted from ai_usage_events
 *      (every attempt writes one row, success or not) since 00:00 UTC.
 *   3. daily, global: PAID_CALL_LIMITS.globalPerDay attempts across ALL users, the bill ceiling
 *      that holds even against many throwaway (anonymous) accounts.
 *   4. monthly, per user (not shown to people, a backstop): PAID_CALL_LIMITS.perUserMonthlyMicroUsd
 *      of billed model cost (ai_usage_events.cost_microusd, OpenRouter's own charge) since the 1st
 *      (UTC), so every subscriber nets at least $1 after AI cost (her ruling 21 Nov 2026):
 *        lowest price anyone pays   $9.99/month (Founding Member / introductory Executive Roundtable)
 *        after Apple's 30%          $6.99  (worst store cut until the Small Business Program)
 *        minus the $1 net floor     $5.99  most AI may cost per subscriber per month
 *        backstop                   $5.00  ($1.99 net at worst, leaving room for list-price drift)
 *      The disclosed limit is the daily one (2), in the words of DAILY_AI_LIMIT_LINE (@apm/policy).
 *
 * 2, 3 and 4 run inside runUserInference (aiGateway.ts) before the provider is called, so no
 * caller can skip them. They fail closed: a count that cannot be read refuses the call. Every
 * caller already degrades to its deterministic path when inference throws (coaching keeps the
 * scripted BHPC turn, intake synthesis the deterministic proposal); email sync answers 429.
 */
export const PAID_CALL_LIMITS = {
  perUserPerMinute: 20,
  perUserPerDay: PAID_AI_DAILY_LIMIT,
  globalPerDay: 20_000,
  perUserMonthlyMicroUsd: 5_000_000,
} as const;


export type PaidCallRefusal = 'rate_limited' | 'user_daily_limit' | 'global_daily_limit' | 'user_monthly_backstop' | 'limit_unreadable';

export class PaidCallRefused extends Error {
  constructor(public readonly reason: PaidCallRefusal) {
    super(`paid_call_refused:${reason}`);
    this.name = 'PaidCallRefused';
  }
}

/** What a refused billed call tells the person (HTTP 429 body): true about when it works again. The daily limit is disclosed; the backstop is not named. */
export function paidRefusal(reason: PaidCallRefusal) {
  if (reason === 'user_daily_limit') return { error: 'daily_ai_limit', message: "You've used today's AI requests. They start again tomorrow.", reason };
  if (reason === 'user_monthly_backstop' || reason === 'global_daily_limit') return { error: 'ai_paused', message: 'AI requests are paused for now and start again on their own. Your plan and coaching keep working.', reason };
  return { error: 'rate_limited', message: 'Too many requests. Wait a minute and try again.', reason };
}

const localHits = new Map<string, number[]>();
const WINDOW_MS = 60_000;

/** A Workers rate-limit binding, or a per-isolate sliding window when there is none. A binding that errors refuses, unless the caller passes `local` to drop to the window. */
export async function limiterAllows(
  binding: ApiEnv['PAID_CALL_LIMITER'],
  key: string,
  perMinute: number,
  nowMs: number = Date.now(),
  whenBroken: 'refuse' | 'local' = 'refuse',
): Promise<boolean> {
  if (binding) {
    try { return (await binding.limit({ key })).success; } catch { if (whenBroken === 'refuse') return false; }
  }
  const recent = (localHits.get(key) ?? []).filter((at) => at > nowMs - WINDOW_MS);
  if (recent.length >= perMinute) { localHits.set(key, recent); return false; }
  recent.push(nowMs); localHits.set(key, recent);
  if (localHits.size > 5000) localHits.clear();
  return true;
}

/** Route-level burst check for every endpoint that can reach a billed model. */
export function paidRouteAllowed(env: ApiEnv, userId: string): Promise<boolean> {
  return limiterAllows(env.PAID_CALL_LIMITER, `paid-call:${userId}`, PAID_CALL_LIMITS.perUserPerMinute);
}

export function utcDayStart(now: Date): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
}

export function utcMonthStart(now: Date): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}

/** One user's billed model cost (micro-USD) since `since`, summed in the database (0107). */
export async function costSince(env: ApiEnv, userId: string, since: string): Promise<number> {
  const { url } = requireSupabaseConfig(env);
  const secret = env.SUPABASE_SECRET_KEY;
  if (!secret) throw new Error('no service credential');
  const headers = new Headers({ apikey: secret, 'content-type': 'application/json' });
  if (secret.split('.').length === 3) headers.set('authorization', `Bearer ${secret}`);
  const response = await fetch(`${url}/rest/v1/rpc/apm_ai_cost_microusd_since`, {
    method: 'POST', headers, body: JSON.stringify({ p_user_id: userId, p_since: since }),
  });
  if (!response.ok) throw new Error(`cost sum failed ${response.status}`);
  const total = Number(await response.json());
  if (!Number.isFinite(total) || total < 0) throw new Error('cost unreadable');
  return total;
}

/** Exact row count of ai_usage_events since `since` (optionally one user's), with the service key. */
export async function usageCount(env: ApiEnv, since: string, userId?: string, taskTypes?: readonly string[], exceptTaskType?: string): Promise<number> {
  const { url } = requireSupabaseConfig(env);
  const secret = env.SUPABASE_SECRET_KEY;
  if (!secret) throw new Error('no service credential');
  const headers = new Headers({ apikey: secret, prefer: 'count=exact', range: '0-0', 'range-unit': 'items' });
  if (secret.split('.').length === 3) headers.set('authorization', `Bearer ${secret}`);
  const filter = `created_at=gte.${encodeURIComponent(since)}${userId ? `&user_id=eq.${encodeURIComponent(userId)}` : ''}`
    + (taskTypes?.length ? `&task_type=in.(${taskTypes.map(encodeURIComponent).join(',')})` : '')
    + (exceptTaskType ? `&task_type=neq.${encodeURIComponent(exceptTaskType)}` : '');
  const response = await fetch(`${url}/rest/v1/ai_usage_events?select=id&${filter}`, { method: 'HEAD', headers });
  if (!response.ok && response.status !== 206) throw new Error(`count failed ${response.status}`);
  const total = Number((response.headers.get('content-range') ?? '').split('/')[1]);
  if (!Number.isFinite(total) || total < 0) throw new Error('count unreadable');
  return total;
}

/** The read of a call's words for the caller's age: a child-safety check, never the member's own use. */
export const CALL_AGE_TASK = 'coaching_spoken_age';

/** Throws PaidCallRefused unless this user, and everyone together, are under today's ceilings and this user under the month's backstop. */
export async function claimPaidCall(env: ApiEnv, userId: string, now: Date = new Date(), taskType?: string): Promise<void> {
  const since = utcDayStart(now);
  let mine: number; let all: number; let month: number;
  try {
    [mine, all, month] = await Promise.all([usageCount(env, since, userId, undefined, CALL_AGE_TASK), usageCount(env, since), costSince(env, userId, utcMonthStart(now))]);
  } catch {
    throw new PaidCallRefused('limit_unreadable');
  }
  if (all >= PAID_CALL_LIMITS.globalPerDay) throw new PaidCallRefused('global_daily_limit');
  if (taskType !== CALL_AGE_TASK && mine >= PAID_CALL_LIMITS.perUserPerDay) throw new PaidCallRefused('user_daily_limit');
  if (month >= PAID_CALL_LIMITS.perUserMonthlyMicroUsd) throw new PaidCallRefused('user_monthly_backstop');
}

// ---------------------------------------------------------------------------
// Virtual AI Coach media guardrails (docs/39 §5.2 — fail-closed in Postgres)
// ---------------------------------------------------------------------------

export type CoachMediaKind = 'voice_note' | 'dynamic_clip' | 'live_voice' | 'live_video';
export type CoachMediaProvider = 'elevenlabs' | 'd_id' | 'heygen' | 'tavus';
export type CoachMediaRefusal =
  | 'coach_access_required'
  | 'media_disabled'
  | 'rate_limited'
  | 'voice_note_daily_limit'
  | 'dynamic_clip_monthly_limit'
  | 'user_monthly_media_cap'
  | 'global_daily_media_cap'
  | 'limit_unreadable'
  | 'voice_month_ceiling';

export class CoachMediaRefused extends Error {
  constructor(public readonly reason: CoachMediaRefusal) {
    super(`coach_media_refused:${reason}`);
    this.name = 'CoachMediaRefused';
  }
}

export function coachMediaRefusalResponse(reason: CoachMediaRefusal): { status: 403 | 429 | 503; body: Record<string, unknown> } {
  if (reason === 'coach_access_required') {
    return { status: 403, body: { error: reason, message: 'Voice and video coaching requires Autopilot or Virtual AI Coach.' } };
  }
  if (reason === 'media_disabled') {
    return { status: 503, body: { error: reason, message: 'This coaching media feature is paused right now. Text coaching keeps working.' } };
  }
  if (reason === 'rate_limited') {
    return { status: 429, body: { error: reason, message: 'Too many requests. Wait a minute and try again.' } };
  }
  if (reason === 'voice_note_daily_limit') {
    return { status: 429, body: { error: reason, message: "You've reached today's voice-note allowance. Text coaching keeps working, and voice notes reset tomorrow." } };
  }
  if (reason === 'dynamic_clip_monthly_limit') {
    return { status: 429, body: { error: reason, message: "You've used this month's personalized video recaps. Written debriefs keep working and clips reset next month." } };
  }
  if (reason === 'user_monthly_media_cap' || reason === 'global_daily_media_cap' || reason === 'voice_month_ceiling') {
    return { status: 429, body: { error: 'coach_media_paused', message: 'Voice and video coaching is paused for now and resumes on its own. Text coaching keeps working.', reason } };
  }
  return { status: 503, body: { error: 'limit_unreadable', message: 'Voice and video coaching is temporarily unavailable. Text coaching keeps working.' } };
}

/** Exact row count of coach_media_usage_events for one user and kind since `since` (service key). */
export async function coachMediaUsageCount(
  env: ApiEnv,
  userId: string,
  kind: CoachMediaKind,
  since: string,
  fetcher: typeof fetch = fetch,
): Promise<number> {
  const { url } = requireSupabaseConfig(env);
  const secret = env.SUPABASE_SECRET_KEY;
  if (!secret) throw new Error('no service credential');
  const headers = new Headers({ apikey: secret, prefer: 'count=exact', range: '0-0', 'range-unit': 'items' });
  if (secret.split('.').length === 3) headers.set('authorization', `Bearer ${secret}`);
  const filter = `created_at=gte.${encodeURIComponent(since)}&user_id=eq.${encodeURIComponent(userId)}&kind=eq.${encodeURIComponent(kind)}`;
  const response = await fetcher(`${url}/rest/v1/coach_media_usage_events?select=id&${filter}`, { method: 'HEAD', headers });
  if (!response.ok && response.status !== 206) throw new Error(`coach media count failed ${response.status}`);
  const total = Number((response.headers.get('content-range') ?? '').split('/')[1]);
  if (!Number.isFinite(total) || total < 0) throw new Error('coach media count unreadable');
  return total;
}

/** Exact row count of dynamic clips requested by one user since `since` (service key). */
export async function coachDynamicClipCount(
  env: ApiEnv,
  userId: string,
  since: string,
  fetcher: typeof fetch = fetch,
): Promise<number> {
  const { url } = requireSupabaseConfig(env);
  const secret = env.SUPABASE_SECRET_KEY;
  if (!secret) throw new Error('no service credential');
  const headers = new Headers({ apikey: secret, prefer: 'count=exact', range: '0-0', 'range-unit': 'items' });
  if (secret.split('.').length === 3) headers.set('authorization', `Bearer ${secret}`);
  const filter = `created_at=gte.${encodeURIComponent(since)}&user_id=eq.${encodeURIComponent(userId)}&status=neq.failed`;
  const response = await fetcher(`${url}/rest/v1/coach_dynamic_clips?select=id&${filter}`, { method: 'HEAD', headers });
  if (!response.ok && response.status !== 206) throw new Error(`coach clip count failed ${response.status}`);
  const total = Number((response.headers.get('content-range') ?? '').split('/')[1]);
  if (!Number.isFinite(total) || total < 0) throw new Error('coach clip count unreadable');
  return total;
}

/** Sums coach media spend (micro-USD) since `since` for one user, or globally when `userId` is null (0111). */
export async function coachMediaCostSince(
  env: ApiEnv,
  userId: string | null,
  since: string,
  fetcher: typeof fetch = fetch,
): Promise<number> {
  const { url } = requireSupabaseConfig(env);
  const secret = env.SUPABASE_SECRET_KEY;
  if (!secret) throw new Error('no service credential');
  const headers = new Headers({ apikey: secret, 'content-type': 'application/json' });
  if (secret.split('.').length === 3) headers.set('authorization', `Bearer ${secret}`);
  const response = await fetcher(`${url}/rest/v1/rpc/apm_coach_media_cost_microusd_since`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ p_user_id: userId, p_since: since }),
  });
  if (!response.ok) throw new Error(`coach media cost failed ${response.status}`);
  const total = Number(await response.json());
  if (!Number.isFinite(total) || total < 0) throw new Error('coach media cost unreadable');
  return total;
}

/** Records a completed/billed coach media event with the server-only key. */
export async function recordCoachMediaUsage(
  env: ApiEnv,
  input: {
    userId: string;
    kind: CoachMediaKind;
    provider: CoachMediaProvider;
    units: number;
    costMicroUsd: number;
    referenceId?: string;
  },
): Promise<void> {
  if (!env.SUPABASE_SECRET_KEY) return;
  await supabaseRest(env, SERVICE_ROLE_TOKEN, '/rest/v1/coach_media_usage_events', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify([{
      user_id: input.userId,
      kind: input.kind,
      provider: input.provider,
      units: Math.max(0, Math.floor(input.units)),
      cost_microusd: Math.max(0, Math.floor(input.costMicroUsd)),
      reference_id: input.referenceId ?? null,
    }]),
  });
}

async function voiceNoteRpc(env: ApiEnv, fn: string, args: Record<string, unknown>, fetcher: typeof fetch): Promise<unknown> {
  const { url } = requireSupabaseConfig(env);
  const secret = env.SUPABASE_SECRET_KEY;
  if (!secret) throw new Error('no service credential');
  const headers = new Headers({ apikey: secret, 'content-type': 'application/json' });
  if (secret.split('.').length === 3) headers.set('authorization', `Bearer ${secret}`);
  const response = await fetcher(`${url}/rest/v1/rpc/${fn}`, { method: 'POST', headers, body: JSON.stringify(args) });
  if (!response.ok) throw new Error(`${fn} failed ${response.status}`);
  return response.status === 204 ? null : response.json();
}

/**
 * Calls are held under the month's voice limit in the database. Voice notes are never refused by
 * that limit, only by its ceiling: the most all voice together may cost in a month. So before
 * ElevenLabs is asked, the largest a note can cost is held in one write that counts every open hold,
 * and two requests at once cannot both take the last of it. Returns the hold's id to settle.
 */
export async function holdVoiceNote(env: ApiEnv, fetcher: typeof fetch = fetch): Promise<string> {
  const holdId = crypto.randomUUID();
  let held: unknown;
  try {
    held = await voiceNoteRpc(env, 'apm_service_coach_hold_voice_note', {
      p_hold_id: holdId,
      p_microusd: COACH_MEDIA_LIMITS.voiceNoteMaxChars * VOICE_NOTE_MICROUSD_PER_CHAR,
      p_ceiling_microusd: COACH_MEDIA_LIMITS.liveVoiceBudget.ceilingMicroUsd,
    }, fetcher);
  } catch {
    throw new CoachMediaRefused('limit_unreadable');
  }
  if (held === false) throw new CoachMediaRefused('voice_month_ceiling');
  if (held !== true) throw new CoachMediaRefused('limit_unreadable');
  return holdId;
}

/** Drops a hold once the real cost is recorded, or nothing was billed. A failure leaves it counted. */
export async function settleVoiceNoteHold(env: ApiEnv, holdId: string, fetcher: typeof fetch = fetch): Promise<void> {
  await voiceNoteRpc(env, 'apm_service_coach_settle_voice_note_hold', { p_hold_id: holdId }, fetcher)
    .catch(() => console.warn('coach voice note: the hold was not settled; it stays counted this month'));
}

/**
 * Fail-closed gate before EVERY billed ElevenLabs, Tavus, D-ID, or HeyGen call:
 *   1. Entitlement tier check (Tier 1/2 refused).
 *   2. Independent feature kill switch check.
 *   3. Per-user burst rate limiter.
 *   4. Global daily spend circuit breaker ($250/day default).
 *   5. Per-user monthly media ceiling ($20.00 full_coach / $5.50 cindy_only).
 *   6. Kind-specific quota (25 or 10 voice notes/day; 16 or 4 dynamic clips/month).
 * Any unreadable Postgres count or cost refuses fail-closed (`limit_unreadable`).
 */
export async function claimCoachMediaCall(
  env: ApiEnv,
  userId: string,
  kind: CoachMediaKind,
  accessTier: CoachAccessTier,
  now: Date = new Date(),
  fetcher: typeof fetch = fetch,
): Promise<{
  userMonthCostMicroUsd: number;
  globalDayCostMicroUsd: number;
  voiceNotesUsedToday?: number;
  dynamicClipsUsedThisMonth?: number;
}> {
  if (accessTier === 'none') throw new CoachMediaRefused('coach_access_required');

  if (kind === 'voice_note' && !coachVoiceEnabled(env)) throw new CoachMediaRefused('media_disabled');
  if (kind === 'dynamic_clip' && !coachDynamicClipsEnabled(env)) throw new CoachMediaRefused('media_disabled');
  if (kind === 'live_voice' && !coachLiveVoiceEnabled(env)) throw new CoachMediaRefused('media_disabled');
  if (kind === 'live_video' && !coachLiveVideoEnabled(env)) throw new CoachMediaRefused('media_disabled');

  const burstLimit = COACH_MEDIA_LIMITS.burstPerUserPerMinute[accessTier];
  if (!(await limiterAllows(env.PAID_CALL_LIMITER, `coach-media:${userId}`, burstLimit, now.getTime()))) {
    throw new CoachMediaRefused('rate_limited');
  }

  const dayStart = utcDayStart(now);
  const monthStart = utcMonthStart(now);
  let userMonthCost: number;
  let globalDayCost: number;
  let kindCount = 0;

  try {
    [userMonthCost, globalDayCost, kindCount] = await Promise.all([
      coachMediaCostSince(env, userId, monthStart, fetcher),
      coachMediaCostSince(env, null, dayStart, fetcher),
      kind === 'voice_note'
        ? coachMediaUsageCount(env, userId, 'voice_note', dayStart, fetcher)
        : kind === 'dynamic_clip'
          ? coachDynamicClipCount(env, userId, monthStart, fetcher)
          : Promise.resolve(0),
    ]);
  } catch {
    throw new CoachMediaRefused('limit_unreadable');
  }

  if (globalDayCost >= coachMediaGlobalDailyCapMicroUsd(env)) {
    throw new CoachMediaRefused('global_daily_media_cap');
  }
  if (userMonthCost >= COACH_MEDIA_LIMITS.perUserMonthlyMicroUsd[accessTier]) {
    throw new CoachMediaRefused('user_monthly_media_cap');
  }
  if (kind === 'voice_note' && kindCount >= COACH_MEDIA_LIMITS.voiceNotesPerDay[accessTier]) {
    throw new CoachMediaRefused('voice_note_daily_limit');
  }
  if (kind === 'dynamic_clip' && kindCount >= COACH_MEDIA_LIMITS.dynamicClipsPerMonth[accessTier]) {
    throw new CoachMediaRefused('dynamic_clip_monthly_limit');
  }

  return {
    userMonthCostMicroUsd: userMonthCost,
    globalDayCostMicroUsd: globalDayCost,
    ...(kind === 'voice_note' ? { voiceNotesUsedToday: kindCount } : {}),
    ...(kind === 'dynamic_clip' ? { dynamicClipsUsedThisMonth: kindCount } : {}),
  };
}
