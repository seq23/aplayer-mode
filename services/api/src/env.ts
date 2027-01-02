import { COACH_MEDIA_LIMITS } from '@apm/policy';

/** Structural R2 bucket subset used by Virtual AI Coach media (works with tsconfig `"types": []`). */
export interface CoachMediaR2Object {
  body: ReadableStream<Uint8Array> | null;
  httpMetadata?: { contentType?: string };
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface CoachMediaR2ListResult {
  objects: Array<{ key: string }>;
  truncated: boolean;
  cursor?: string;
}

export interface CoachMediaR2Bucket {
  get(key: string): Promise<CoachMediaR2Object | null>;
  put(
    key: string,
    value: ArrayBuffer | ArrayBufferView | ReadableStream<Uint8Array> | string,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
  delete(keys: string | string[]): Promise<void>;
  list(options?: { prefix?: string; cursor?: string; limit?: number }): Promise<CoachMediaR2ListResult>;
}

export interface ApiEnv {
  /** Gmail by forwarding (mailForwarding.ts): 'true' is every member, 'test' only MAIL_FORWARDING_TEST_USERS.
   * Anything else refuses at the door and keeps nothing. */
  MAIL_FORWARDING_INGEST?: string;
  /** Worker secret: comma-separated account ids that may use forwarding while the switch is 'test'. Empty = nobody. */
  MAIL_FORWARDING_TEST_USERS?: string;
  SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
  /** Server-only Supabase secret key: agenda-locking writes (0028) and the scheduled Morning Trigger. Never in the mobile bundle. */
  SUPABASE_SECRET_KEY?: string;
  AUTH_DEV_BYPASS_USER_ID?: string;
  OPENROUTER_API_KEY?: string;
  /** App-wide daily call ceiling for the two Suite mail jobs (aiGateway.ts SUITE_MAIL_ROUTE). Unset = named stop. */
  SUITE_MAIL_DAILY_CEILING?: string;
  ALLOWED_ORIGIN?: string;
  APP_PUBLIC_URL?: string;
  CONNECTOR_CREDENTIAL_KEY?: string;
  GOOGLE_OAUTH_CLIENT_ID?: string;
  GOOGLE_OAUTH_CLIENT_SECRET?: string;
  GOOGLE_OAUTH_REDIRECT_URI?: string;
  MICROSOFT_OAUTH_CLIENT_ID?: string;
  MICROSOFT_OAUTH_CLIENT_SECRET?: string;
  MICROSOFT_OAUTH_REDIRECT_URI?: string;
  MICROSOFT_TENANT?: string;
  EXPO_ACCESS_TOKEN?: string;
  GLOBAL_ACTION_EXECUTION?: string;
  ACTION_CALENDAR_EXECUTION?: string;
  ACTION_EMAIL_EXECUTION?: string;
  ACTION_LIFE_GRAPH_EXECUTION?: string;
  /** Phase C kill switch for standing (level-5) execution. Off unless exactly 'true'. */
  AUTOPILOT_EXECUTION?: string;
  /**
   * Per-class Autopilot switch: comma-separated class keys allowed to run (e.g.
   * `calendar.create,email.draft`). A class not listed never runs, whatever its
   * database activation says. Empty/absent = none.
   */
  AUTOPILOT_ENABLED_CLASSES?: string;
  /**
   * Phase D: the value RevenueCat sends in the webhook Authorization header (docs/33).
   * Server-only Worker secret, at least 32 characters; absent = the webhook answers 503.
   */
  REVENUECAT_WEBHOOK_SECRET?: string;
  /** 'true' on staging only: accept RevenueCat SANDBOX events. Production ignores them. */
  BILLING_ALLOW_SANDBOX?: string;
  /**
   * Production too: comma-separated APM user ids (UUIDs) whose RevenueCat SANDBOX events are
   * honoured (owner test-card purchases on the web channel). Worker secret; every other
   * sandbox event is still ignored. Absent = none.
   */
  BILLING_SANDBOX_TESTER_IDS?: string;
  /** RevenueCat project id for API v2 calls (public, e.g. `proj2c0586cf`). */
  REVENUECAT_PROJECT_ID?: string;
  /**
   * Worker secret: a RevenueCat API v2 secret key with customer-information read access. Used
   * only to fetch a web subscriber's customer-portal link. Absent = the app shows the
   * receipt-email route instead.
   */
  REVENUECAT_API_V2_KEY?: string;
  /** Workers Rate Limiting binding for POST /v1/billing/reconcile (per user); a per-isolate limiter stands in without it. */
  RECONCILE_LIMITER?: { limit(options: { key: string }): Promise<{ success: boolean }> };
  /** Workers Rate Limiting binding: per-user burst limit on every route that can reach a billed model (src/paidCalls.ts). */
  PAID_CALL_LIMITER?: { limit(options: { key: string }): Promise<{ success: boolean }> };
  /** App Review demo account (docs/33 §8): the one address whose fixed code signs in. Off unless set. */
  /** Resend sending key for mail.aplayermode.com (Worker secret): the annual renewal reminder (renewalReminders.ts). */
  RESEND_API_KEY?: string;
  /** Partner trace (partner.ts, docs/43): the partner program's token (Worker secret). Off unless set. */
  APM_REFERRAL_TOKEN?: string;
  /** A stand-in for the partner program outside production. Never set on the production Worker. */
  BOSS_REFERRAL_URL?: string;
  APP_REVIEW_EMAIL?: string;
  /** Its fixed code (Worker secret): 6 digits or 12–24 letters and digits (REVIEW_CODE_PATTERN, @apm/policy). Off unless set together with APP_REVIEW_EMAIL. */
  APP_REVIEW_CODE?: string;
  /** Optional end of the review window (Worker var, ISO date or date-time). Passed or unreadable = review sign-in off. */
  APP_REVIEW_UNTIL?: string;
  /** Optional R2 bucket binding for user-scoped dynamic talking-photo clips (`clips/<userId>/<clipId>.mp4`). */
  COACH_MEDIA_BUCKET?: CoachMediaR2Bucket;
  /** Optional HTTPS CDN origin for pre-rendered Layer 1 roster clips (e.g. `https://media.aplayermode.com`). */
  COACH_MEDIA_BASE_URL?: string;
  /** Server-only Worker secret: ElevenLabs API key (pay-as-you-go; zero retention is NOT claimed). */
  ELEVENLABS_API_KEY?: string;
  /** Server-only Worker secret: JSON map of personaId -> { voiceId, agentId, portraitUrl }. */
  ELEVENLABS_AGENT_MAP?: string;
  /** HMAC secret of the ElevenLabs post-call webhook (workspace webhook "APM coach calls"); settles voice calls. */
  ELEVENLABS_WEBHOOK_SECRET?: string;
  /** Server-only Worker secret: D-ID API key (primary async talking-photo renderer). */
  DID_API_KEY?: string;
  /** Server-only Worker secret: HeyGen API key (fallback async talking-photo renderer). */
  HEYGEN_API_KEY?: string;
  /** Server-only Worker secret: >=32-char shared secret verifying D-ID/HeyGen completion callbacks. */
  AVATAR_WEBHOOK_SECRET?: string;
  /** Global daily coach media spend circuit breaker in micro-USD (default $250 = 250000000). */
  COACH_MEDIA_GLOBAL_DAILY_MICROUSD?: string;
  /** The AI safety reader on typed coach messages and intake free text (coach/safetyReader.ts). Off unless 'true'; the word lists stand alone when off. */
  COACH_SAFETY_READER?: string;
  /**
   * Reads a live call's transcript for the caller's own age (coach/spokenAge.ts). Off unless 'true':
   * no call words reach a model and no age mark comes from a call. On only after the privacy page
   * and the call notice say so (RUNBOOK).
   */
  COACH_CALL_AGE_READER?: string;
  /** Reads a health or money chat message for the writer's age (coach/spokenAge.ts). Off unless 'true'. */
  COACH_CHAT_AGE_READER?: string;
  /** Independent kill switch for Layer 2 ElevenLabs voice notes. Off unless 'true'. */
  COACH_VOICE_ENABLED?: string;
  /** Independent kill switch for Layer 3 async dynamic talking-photo clips. Off unless 'true'. */
  COACH_DYNAMIC_CLIPS_ENABLED?: string;
  /** Independent kill switch for Layer 4 live real-time voice calls. Off unless 'true'. */
  COACH_LIVE_VOICE_ENABLED?: string;
  /** Independent kill switch for live video calls (Tavus). Off unless 'true'. */
  COACH_LIVE_VIDEO_ENABLED?: string;
  /** Server-only Worker secret: Tavus API key (live video avatar). */
  TAVUS_API_KEY?: string;
  /** Server-only Worker secret: JSON map of personaId -> { palId, faceId } (Tavus PAL + stock face). */
  TAVUS_PAL_MAP?: string;
  /** Server-only Worker secret: >=32-char secret Tavus signs each callback with (X-Tavus-Signature). */
  TAVUS_WEBHOOK_SECRET?: string;
  /** JSON {"tavus": microUsd, "elevenlabs": microUsd}: account-wide spend cap per vendor over the rolling window. */
  COACH_PROVIDER_CAPS_MICROUSD?: string;
}

export function requireSupabaseConfig(env: ApiEnv): { url: string; publishableKey: string } {
  const url = env.SUPABASE_URL;
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) throw new Error('Supabase is not configured');
  return { url: url.replace(/\/$/, ''), publishableKey };
}

export function requireOpenRouterKey(env: ApiEnv): string {
  if (!env.OPENROUTER_API_KEY) throw new Error('OpenRouter is not configured');
  return env.OPENROUTER_API_KEY;
}

export function actionsGloballyEnabled(env: ApiEnv): boolean {
  return env.GLOBAL_ACTION_EXECUTION === 'true';
}

export function actionDomainEnabled(env: ApiEnv, domain: string): boolean {
  if (domain === 'calendar') return env.ACTION_CALENDAR_EXECUTION === 'true';
  if (domain === 'life_graph') return env.ACTION_LIFE_GRAPH_EXECUTION === 'true';
  if (domain === 'email') return env.ACTION_EMAIL_EXECUTION === 'true';
  return false;
}

export function autopilotExecutionEnabled(env: ApiEnv): boolean {
  return env.AUTOPILOT_EXECUTION === 'true';
}

export function autopilotClassEnabled(env: ApiEnv, actionClass: string): boolean {
  return (env.AUTOPILOT_ENABLED_CLASSES ?? '').split(',').map((value) => value.trim()).filter(Boolean).includes(actionClass);
}

export function coachVoiceEnabled(env: ApiEnv): boolean {
  return env.COACH_VOICE_ENABLED === 'true';
}

export function coachDynamicClipsEnabled(env: ApiEnv): boolean {
  return env.COACH_DYNAMIC_CLIPS_ENABLED === 'true';
}

export function coachLiveVoiceEnabled(env: ApiEnv): boolean {
  return env.COACH_LIVE_VOICE_ENABLED === 'true';
}

export function coachMediaGlobalDailyCapMicroUsd(env: ApiEnv): number {
  const parsed = Number(env.COACH_MEDIA_GLOBAL_DAILY_MICROUSD ?? '');
  if (Number.isFinite(parsed) && parsed > 0) return Math.floor(parsed);
  return COACH_MEDIA_LIMITS.globalDailyMicroUsdDefault;
}

/**
 * Video is on only while voice is on too: every video refusal (Tavus out of minutes, its one
 * stream taken, Tavus down) falls back to a voice call, so video never runs without that fallback.
 */
export function coachCallAgeReaderOn(env: ApiEnv): boolean {
  return env.COACH_CALL_AGE_READER === 'true';
}

/** Off until her legal yes: a chat whose words kept every route out is then read for age. */
export function coachChatAgeReaderOn(env: ApiEnv): boolean {
  return env.COACH_CHAT_AGE_READER === 'true';
}

export function coachLiveVideoEnabled(env: ApiEnv): boolean {
  return env.COACH_LIVE_VIDEO_ENABLED === 'true' && coachLiveVoiceEnabled(env);
}

/**
 * Account-wide cap for one live-call vendor: the deploy's override when it parses, else the policy default.
 * ElevenLabs grows with each paying member (coach/voiceCap.ts counts them), never past the ceiling;
 * an override can only lower it, so no config takes it past that.
 */
export interface PayingMembers { coach: number; autopilot: number }
export const NOBODY_PAYING: PayingMembers = { coach: 0, autopilot: 0 };

export function coachProviderCapMicroUsd(env: ApiEnv, provider: 'tavus' | 'elevenlabs', paying: PayingMembers = NOBODY_PAYING): number {
  const elevenLabs = provider === 'elevenlabs';
  const base = COACH_MEDIA_LIMITS.liveCallProviderCapMicroUsdDefault[provider];
  const { perPayingCoachMicroUsd, perPayingAutopilotMicroUsd, ceilingMicroUsd } = COACH_MEDIA_LIMITS.liveVoiceBudget;
  const policy = elevenLabs
    ? Math.min(ceilingMicroUsd, base + paying.coach * perPayingCoachMicroUsd + paying.autopilot * perPayingAutopilotMicroUsd)
    : base;
  try {
    const parsed = JSON.parse(env.COACH_PROVIDER_CAPS_MICROUSD ?? '{}') as Record<string, unknown>;
    const value = Number(parsed?.[provider]);
    if (Number.isFinite(value) && value >= 0) return elevenLabs ? Math.min(Math.floor(value), policy) : Math.floor(value);
  } catch {
    // An unreadable override falls back to the policy default, never to "no cap".
  }
  return policy;
}

/**
 * What a call open is checked against. The database adds up all of a vendor's spend, voice notes
 * included; notes count toward the ceiling only, never against the calls limit, so for ElevenLabs
 * the limit is raised by what notes have spent, and never past the ceiling.
 */
export function coachCallOpenCapMicroUsd(env: ApiEnv, provider: 'tavus' | 'elevenlabs', paying: PayingMembers, noteMicroUsd: number): number {
  const calls = coachProviderCapMicroUsd(env, provider, paying);
  return provider === 'elevenlabs' ? Math.min(COACH_MEDIA_LIMITS.liveVoiceBudget.ceilingMicroUsd, calls + noteMicroUsd) : calls;
}
