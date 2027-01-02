import type { CoachPersonaId } from '@apm/policy';
import { COACH_PERSONAS } from '@apm/policy';
import type { ApiEnv } from '../env';
import { parseElevenLabsAgentMap } from './personas';
import { VOICE_NOTE_MICROUSD_PER_CHAR } from '../paidCalls';

/**
 * The ONE seam between a live coach call and the vendor that runs it.
 *
 * A live call is: the server starts a vendor session, the app joins it (audio in, and video out
 * for an avatar), the server ends it, and the server reads how long the vendor says it ran.
 * Audio and video travel app <-> vendor directly (a WebRTC room or a WebSocket); the app side of
 * this seam is `apps/mobile/src/media/avatarSession.ts`. Swapping Tavus for Simli or Anam means
 * one new `LiveCallProvider` here and one join kind there; nothing else changes.
 *
 * Every vendor key stays in the Worker. The app receives only a per-call join URL.
 */

export type LiveCallProviderId = 'tavus' | 'elevenlabs';
export type LiveCallMode = 'video' | 'voice';

export type LiveCallJoin =
  | { kind: 'daily_room'; url: string; token?: string }
  | { kind: 'elevenlabs_webrtc'; conversationToken: string; dynamicVariables: Record<string, string> };

export type StartSessionResult =
  | { ok: true; providerSessionId: string; join: LiveCallJoin }
  | { ok: false; error: 'provider_not_configured' | 'provider_unavailable' | 'provider_out_of_minutes' };

/**
 * What the vendor says about one session.
 *   ended: billedSeconds is what the vendor charges (its minimum included); userSeconds is the
 *          time the coach was really in the call (0 when it never joined), which is what the
 *          person's minutes are charged.
 *   never_started: nothing was billed (the app never connected).
 *   active: still running.
 *   unknown: the vendor could not be read. Never treated as ended or free.
 */
export type SessionUsage =
  | { state: 'ended'; billedSeconds: number; userSeconds: number; burst?: boolean }
  | { state: 'never_started' }
  | { state: 'active' }
  | { state: 'unknown' };

export interface StartSessionInput {
  env: ApiEnv;
  callId: string;
  personaId: CoachPersonaId;
  maxSeconds: number;
  /** The whole per-call context, safety stop included, sent as a session variable. */
  sessionContext: string;
  /** What the coach says first (policy liveCallGreeting): AI coach, never a therapist. */
  greeting: string;
  /** Where the vendor posts its signed callbacks (Tavus). */
  callbackUrl: string;
  fetcher: typeof fetch;
}

export interface LiveCallProvider {
  id: LiveCallProviderId;
  mode: LiveCallMode;
  /** Our cost estimate per billed second, micro-USD (used for the account-wide cap). */
  microUsdPerSecond: number;
  /**
   * A second vendor this one spends on during a call (Tavus speaks through our ElevenLabs key),
   * held at its worst case on that vendor's cap too (0115). Absent when the call touches one vendor.
   */
  draws?: { provider: LiveCallProviderId; microUsdPerSecond: number };
  /** The vendor bills at least this many seconds once a session is created. */
  minBilledSeconds: number;
  /**
   * How long the join credential handed to the app stays usable. Until it has expired (plus a
   * margin), "no such session" at the vendor is NOT proof the call never started: the app could
   * still connect with it.
   */
  joinValidSeconds: number;
  /** Worst case a session we created but could not see bills before the vendor ends it on its own. */
  unseenSessionWorstSeconds: number;
  configured(env: ApiEnv, personaId: CoachPersonaId): boolean;
  /**
   * This persona's agent as the vendor has it now: the longest it lets a call run (null when it
   * can't be read) and whether it may take a call at the burst price (unread = it may). Absent
   * for a vendor we give the length to on each call (Tavus).
   */
  vendorSettings?(env: ApiEnv, personaId: CoachPersonaId, fetcher: typeof fetch): Promise<{ maxSeconds: number | null; bursting: boolean }>;
  startSession(input: StartSessionInput): Promise<StartSessionResult>;
  /** Ends the vendor session. True when the vendor confirms it is (now) ended. */
  endSession(env: ApiEnv, providerSessionId: string, fetcher: typeof fetch): Promise<boolean>;
  /** The vendor's own record of how long the session ran: the only source of call length. */
  usage(env: ApiEnv, providerSessionId: string, fetcher: typeof fetch): Promise<SessionUsage>;
}

/**
 * Tavus Starter: $22 a month and no overage. Her billing page (maker.tavus.io/dev/billing, read
 * 5 Dec 2026) meters it as 120 CVI minutes a month (the plan card's text still says 60), so a
 * second is booked at $22 / 7,200 s, rounded up: 3,056 micro-USD. The account cap (policy
 * liveCallProviderCapMicroUsdDefault.tavus, $22) stays the binding limit: it books 7,198 s, just
 * under the 120 minutes. If Tavus meters fewer minutes than that, it refuses the call itself (no
 * overage exists) and the member is offered voice; nothing is ever billed past $22.
 */
export const TAVUS_MICROUSD_PER_SECOND = 3_056;
/** The Tavus Starter minutes her billing page shows (read 5 Dec 2026). */
export const TAVUS_STARTER_METERED_MINUTES = 120;
/**
 * What a Tavus video second spends on ElevenLabs: Cindy's Tavus persona speaks with her own
 * ElevenLabs voice through our key (scripts/tavus-cindy-pal.mjs, model eleven_flash_v2_5, which
 * ElevenLabs prices at half a standard model's per-character rate: 0.5 credit a character).
 * Worst case, the coach talks the whole call at 18 characters a second (fast speech): 9 credits a
 * second, which is 720 at today's credit price (ELEVENLABS_MICROUSD_PER_CREDIT below). Booked at
 * 1,520, set when a credit was counted at 168.6 micro-USD, and kept: it only books video high.
 * A test pins the PAL's model so a dearer model cannot silently undercount.
 */
export const TAVUS_ELEVENLABS_DRAW_MICROUSD_PER_SECOND = 1_520;
export const TAVUS_ELEVENLABS_TTS_MODEL = 'eleven_flash_v2_5';
/**
 * One ElevenLabs credit in money: the API charges Flash 0.5 credit a character
 * (https://elevenlabs.io/pricing, FAQ) at the per-character price we book, $0.04 per 1,000
 * (https://elevenlabs.io/pricing/api), both read 1 Jan 2027.
 */
export const ELEVENLABS_MICROUSD_PER_CREDIT = VOICE_NOTE_MICROUSD_PER_CHAR / 0.5;
/**
 * A call above the plan's concurrency costs double when the agent has bursting on
 * (https://elevenlabs.io/docs/eleven-agents/guides/burst-pricing.md); the conversation says so
 * in metadata.charging.is_burst.
 */
export const ELEVENLABS_BURST_MULTIPLIER = 2;
/** Tavus bills each conversation from creation with a 30-second minimum, joined or not. */
export const TAVUS_MIN_BILLED_SECONDS = 30;
/** ElevenLabs Agents, conservative: $0.12 a minute = 2,000 micro-USD a second. */
export const ELEVENLABS_LIVE_MICROUSD_PER_SECOND = 2_000;

const TAVUS_API = 'https://tavusapi.com/v2';
const ID_PATTERN = /^[A-Za-z0-9_-]{4,120}$/;

export interface TavusPalBinding { palId: string; faceId: string }

export function parseTavusPalMap(env: ApiEnv): Partial<Record<CoachPersonaId, TavusPalBinding>> {
  const raw = env.TAVUS_PAL_MAP?.trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Partial<Record<CoachPersonaId, TavusPalBinding>> = {};
    for (const persona of COACH_PERSONAS) {
      const rec = parsed[persona.id] as Record<string, unknown> | undefined;
      if (!rec || typeof rec !== 'object') continue;
      const palId = typeof rec.palId === 'string' && ID_PATTERN.test(rec.palId) ? rec.palId : undefined;
      const faceId = typeof rec.faceId === 'string' && ID_PATTERN.test(rec.faceId) ? rec.faceId : undefined;
      if (palId && faceId) out[persona.id] = { palId, faceId };
    }
    return out;
  } catch {
    return {};
  }
}

function toMs(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value > 1e12 ? value : value * 1000;
  if (typeof value === 'string' && value.trim()) {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : undefined;
  }
  return undefined;
}

export const tavusProvider: LiveCallProvider = {
  id: 'tavus',
  mode: 'video',
  microUsdPerSecond: TAVUS_MICROUSD_PER_SECOND,
  draws: { provider: 'elevenlabs', microUsdPerSecond: TAVUS_ELEVENLABS_DRAW_MICROUSD_PER_SECOND },
  minBilledSeconds: TAVUS_MIN_BILLED_SECONDS,
  joinValidSeconds: 0,
  unseenSessionWorstSeconds: 45, // participant_absent_timeout
  configured(env, personaId) {
    return Boolean(env.TAVUS_API_KEY && (env.TAVUS_WEBHOOK_SECRET?.length ?? 0) >= 32 && parseTavusPalMap(env)[personaId]);
  },
  async startSession({ env, callId, personaId, maxSeconds, sessionContext, greeting, callbackUrl, fetcher }) {
    const binding = parseTavusPalMap(env)[personaId];
    if (!env.TAVUS_API_KEY || !binding || (env.TAVUS_WEBHOOK_SECRET?.length ?? 0) < 32) return { ok: false, error: 'provider_not_configured' };
    let response: Response;
    try {
      response = await fetcher(`${TAVUS_API}/conversations`, {
        method: 'POST',
        headers: { 'x-api-key': env.TAVUS_API_KEY, 'content-type': 'application/json' },
        body: JSON.stringify({
          persona_id: binding.palId,
          replica_id: binding.faceId,
          conversation_name: `apm-${callId}`,
          conversational_context: sessionContext,
          // The coach speaks first, as the voice agent does, so joining feels like a call picked up.
          custom_greeting: greeting,
          callback_url: callbackUrl,
          callback_secret: env.TAVUS_WEBHOOK_SECRET,
          require_auth: true,
          max_participants: 2,
          properties: {
            // The vendor ends the call itself at the reserved length, 10 s after the app
            // leaves (an app kill included), and 45 s after creation if the app never joins.
            max_call_duration: maxSeconds,
            participant_left_timeout: 10,
            participant_absent_timeout: 45,
            enable_recording: false,
            enable_closed_captions: true,
          },
        }),
      });
    } catch {
      return { ok: false, error: 'provider_unavailable' };
    }
    const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      const message = String(body.message ?? body.error ?? '');
      // The Free plan's minutes, or a concurrency limit, are a vendor refusal: nothing was created.
      if (/minute|credit|quota|limit|concurrent/i.test(message) && response.status !== 401) return { ok: false, error: 'provider_out_of_minutes' };
      return { ok: false, error: 'provider_unavailable' };
    }
    const id = typeof body.conversation_id === 'string' && ID_PATTERN.test(body.conversation_id) ? body.conversation_id : undefined;
    const url = typeof body.conversation_url === 'string' && /^https:\/\/[a-z0-9.-]+\.daily\.co\/[A-Za-z0-9_-]+$/.test(body.conversation_url) ? body.conversation_url : undefined;
    if (!id || !url) return { ok: false, error: 'provider_unavailable' };
    const token = typeof body.meeting_token === 'string' && body.meeting_token.length < 4000 ? body.meeting_token : undefined;
    return { ok: true, providerSessionId: id, join: { kind: 'daily_room', url, ...(token ? { token } : {}) } };
  },
  async endSession(env, providerSessionId, fetcher) {
    if (!env.TAVUS_API_KEY) return false;
    try {
      const response = await fetcher(`${TAVUS_API}/conversations/${encodeURIComponent(providerSessionId)}/end`, {
        method: 'POST',
        headers: { 'x-api-key': env.TAVUS_API_KEY },
      });
      return response.ok;
    } catch {
      return false;
    }
  },
  async usage(env, providerSessionId, fetcher) {
    if (!env.TAVUS_API_KEY) return { state: 'unknown' };
    try {
      const response = await fetcher(`${TAVUS_API}/conversations/${encodeURIComponent(providerSessionId)}?verbose=true`, {
        headers: { 'x-api-key': env.TAVUS_API_KEY },
      });
      if (!response.ok) return { state: 'unknown' };
      const body = (await response.json()) as Record<string, unknown>;
      if (body.status !== 'ended') return { state: 'active' };
      const created = toMs(body.created_at);
      const events = Array.isArray(body.events) ? (body.events as Array<Record<string, unknown>>) : [];
      const at = (type: string) => toMs(events.find((e) => e?.event_type === type)?.timestamp);
      const shutdown = at('system.shutdown') ?? toMs(body.updated_at);
      const joined = at('system.pal_joined') ?? at('system.replica_joined');
      if (created === undefined || shutdown === undefined || shutdown < created) return { state: 'unknown' };
      const billedSeconds = Math.max(TAVUS_MIN_BILLED_SECONDS, Math.ceil((shutdown - created) / 1000));
      const userSeconds = joined !== undefined && shutdown >= joined ? Math.ceil((shutdown - joined) / 1000) : 0;
      return { state: 'ended', billedSeconds, userSeconds };
    } catch {
      return { state: 'unknown' };
    }
  },
};

export const elevenLabsVoiceProvider: LiveCallProvider = {
  id: 'elevenlabs',
  mode: 'voice',
  microUsdPerSecond: ELEVENLABS_LIVE_MICROUSD_PER_SECOND,
  minBilledSeconds: 0,
  joinValidSeconds: 900, // signed conversation URL / token lifetime
  unseenSessionWorstSeconds: 0, // no conversation exists until the app connects
  configured(env, personaId) {
    // No webhook secret, no voice call: zero-retention calls settle only from the signed webhook.
    return Boolean(env.ELEVENLABS_API_KEY && (env.ELEVENLABS_WEBHOOK_SECRET?.length ?? 0) >= 20 && parseElevenLabsAgentMap(env)[personaId]?.agentId);
  },
  async vendorSettings(env, personaId, fetcher) {
    // The agent's own cutoff is what ElevenLabs enforces: our app's timer can be ignored, and the
    // token request below takes no length, so what a call can cost is read from the agent.
    const agentId = parseElevenLabsAgentMap(env)[personaId]?.agentId;
    const unread = { maxSeconds: null, bursting: true };
    if (!env.ELEVENLABS_API_KEY || !agentId) return unread;
    try {
      const response = await fetcher(`https://api.elevenlabs.io/v1/convai/agents/${encodeURIComponent(agentId)}`, {
        headers: { 'xi-api-key': env.ELEVENLABS_API_KEY, accept: 'application/json' },
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) return unread;
      // https://elevenlabs.io/docs/api-reference/agents/get
      const body = (await response.json()) as {
        conversation_config?: { conversation?: { max_duration_seconds?: unknown } };
        platform_settings?: { call_limits?: { bursting_enabled?: unknown } };
      };
      const seconds = body.conversation_config?.conversation?.max_duration_seconds;
      return {
        maxSeconds: typeof seconds === 'number' && Number.isInteger(seconds) && seconds > 0 ? seconds : null,
        bursting: body.platform_settings?.call_limits?.bursting_enabled !== false,
      };
    } catch {
      return unread;
    }
  },
  async startSession({ env, personaId, sessionContext, greeting, fetcher }) {
    const agentId = parseElevenLabsAgentMap(env)[personaId]?.agentId;
    if (!env.ELEVENLABS_API_KEY || !agentId || (env.ELEVENLABS_WEBHOOK_SECRET?.length ?? 0) < 20) return { ok: false, error: 'provider_not_configured' };
    try {
      // The WebRTC conversation token (the vendor's own real-time audio path, with echo
      // cancellation on the phone) is issued for ONE conversation, whose id comes back with it,
      // so the server knows exactly which conversation to read and settle.
      const response = await fetcher(
        `https://api.elevenlabs.io/v1/convai/conversation/token?agent_id=${encodeURIComponent(agentId)}`,
        { headers: { 'xi-api-key': env.ELEVENLABS_API_KEY, accept: 'application/json' } },
      );
      if (!response.ok) return { ok: false, error: 'provider_unavailable' };
      const payload = (await response.json()) as { token?: unknown; conversation_id?: unknown };
      if (typeof payload.token !== 'string' || payload.token.length < 20 || payload.token.length > 4096) return { ok: false, error: 'provider_unavailable' };
      const conversationId = typeof payload.conversation_id === 'string' ? payload.conversation_id : '';
      if (!ID_PATTERN.test(conversationId)) return { ok: false, error: 'provider_unavailable' };
      return {
        ok: true,
        providerSessionId: conversationId,
        join: { kind: 'elevenlabs_webrtc', conversationToken: payload.token, dynamicVariables: { session_context: sessionContext, opening_line: greeting } },
      };
    } catch {
      return { ok: false, error: 'provider_unavailable' };
    }
  },
  async endSession() {
    // ElevenLabs has no "end" call for a live agent conversation: it ends when the app's socket
    // closes (an app kill included) or at the agent's own max duration (600 s / 900 s), set on
    // each agent. The caller reads `usage` next, which says whether it has ended.
    return false;
  },
  async usage(env, providerSessionId, fetcher) {
    if (!env.ELEVENLABS_API_KEY) return { state: 'unknown' };
    try {
      const response = await fetcher(`https://api.elevenlabs.io/v1/convai/conversations/${encodeURIComponent(providerSessionId)}`, {
        headers: { 'xi-api-key': env.ELEVENLABS_API_KEY, accept: 'application/json' },
      });
      if (response.status === 404) return { state: 'never_started' };
      if (!response.ok) return { state: 'unknown' };
      const body = (await response.json()) as { status?: unknown; metadata?: { call_duration_secs?: unknown; charging?: { is_burst?: unknown } } };
      const seconds = Number(body.metadata?.call_duration_secs);
      if (body.status === 'initiated' || body.status === 'in-progress') return { state: 'active' };
      if ((body.status === 'done' || body.status === 'processing' || body.status === 'failed') && Number.isFinite(seconds) && seconds >= 0) {
        const s = Math.ceil(seconds);
        return { state: 'ended', billedSeconds: s, userSeconds: s, burst: body.metadata?.charging?.is_burst === true };
      }
      return { state: 'unknown' };
    } catch {
      return { state: 'unknown' };
    }
  },
};

export function liveCallProviderFor(mode: LiveCallMode): LiveCallProvider {
  return mode === 'video' ? tavusProvider : elevenLabsVoiceProvider;
}

export function liveCallProviderById(id: string): LiveCallProvider | undefined {
  return id === 'tavus' ? tavusProvider : id === 'elevenlabs' ? elevenLabsVoiceProvider : undefined;
}

/** Constant-time check of Tavus's X-Tavus-Signature: lowercase hex HMAC-SHA256 of the raw body. */
export async function verifyTavusSignature(secret: string | undefined, rawBody: string, signature: string | null): Promise<boolean> {
  if (!secret || secret.length < 32 || !signature || !/^[0-9a-f]{64}$/i.test(signature.trim())) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody)));
  const expected = [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
  const given = signature.trim().toLowerCase();
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

/** ElevenLabs signs post-call webhooks as `t=<unix seconds>,v0=<hex HMAC-SHA256 of "<t>.<raw body>">`. */
export const ELEVENLABS_WEBHOOK_TOLERANCE_SECONDS = 30 * 60;

/**
 * Constant-time check of the ElevenLabs-Signature header. A stale timestamp (outside 30 min) is
 * refused so a captured webhook cannot be replayed later.
 */
export async function verifyElevenLabsSignature(secret: string | undefined, rawBody: string, header: string | null, nowMs: number = Date.now()): Promise<boolean> {
  if (!secret || secret.length < 20 || !header) return false;
  const parts = new Map<string, string>();
  for (const piece of header.split(',')) {
    const at = piece.indexOf('=');
    if (at > 0) parts.set(piece.slice(0, at).trim(), piece.slice(at + 1).trim());
  }
  const t = parts.get('t') ?? '';
  const given = (parts.get('v0') ?? '').toLowerCase();
  if (!/^\d{9,11}$/.test(t) || !/^[0-9a-f]{64}$/.test(given)) return false;
  if (Math.abs(nowMs / 1000 - Number(t)) > ELEVENLABS_WEBHOOK_TOLERANCE_SECONDS) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${rawBody}`)));
  const expected = [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}
