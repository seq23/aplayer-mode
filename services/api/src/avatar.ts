import {
  COACH_AI_DISCLOSURE_LINE,
  COACH_MEDIA_LIMITS,
  type CoachAccessTier,
  type CoachPersonaId,
} from '@apm/policy';
import { prescribesDietOrMedication } from '@apm/planning';
import type { ApiEnv } from './env';
import { SERVICE_ROLE_TOKEN, supabaseRest } from './db';
import { verifyWebhookAuthorization } from './billing';
import { assessSafety } from './coach/safety';
import { hasCatchUpPhrasing } from './coach/machine';
import { buildPersonaClipManifest, parseElevenLabsAgentMap, resolvePersonaForUser } from './coach/personas';
import { claimCoachMediaCall, recordCoachMediaUsage } from './paidCalls';

/**
 * Layer 3 — Async dynamic talking-photo clips (Weekly Debrief & Milestones, docs/39 §4).
 *
 * Pipeline:
 *   1. Deterministic safety + BHPC No Catch-Up + no-diet/medication guards on the spoken script.
 *   2. Fail-closed `claimCoachMediaCall` (16 clips/mo full_coach, 4 clips/mo cindy_only,
 *      monthly cost ceiling, global daily circuit breaker, independent kill switch).
 *   3. Submit to D-ID `/talks` (primary) with automatic fallback to HeyGen `/v3/videos`.
 *   4. Webhook callback (`POST /v1/webhooks/avatar`, constant-time secret check) downloads
 *      the rendered MP4 into user-scoped R2 (`clips/<userId>/<clipId>.mp4`, 30d TTL) and
 *      marks the clip `ready`.
 *   5. Authenticated playback (`GET /v1/apm/coach/clips/:id/media`) verifies JWT ownership
 *      before streaming from R2.
 */

export type DynamicClipKind = 'weekly_debrief' | 'milestone';
export type DynamicClipProvider = 'd_id' | 'heygen';
export type DynamicClipStatus = 'queued' | 'rendering' | 'ready' | 'failed';

/** Conservative per-clip render cost estimate ($0.28 = 280,000 micro-USD). */
export const DYNAMIC_CLIP_ESTIMATED_MICROUSD = 280_000;
/** Max avatar webhook JSON body size (64 KB, matching RevenueCat webhook guard). */
export const MAX_AVATAR_WEBHOOK_BYTES = 64 * 1024;
/** Max rendered MP4 size accepted from D-ID / HeyGen (25 MB) to bound Worker memory. */
export const MAX_DYNAMIC_CLIP_BYTES = 25 * 1024 * 1024;

const ALLOWED_AVATAR_CDN_SUFFIXES: ReadonlyArray<string> = [
  '.d-id.com',
  '.heygen.com',
  '.heygen.ai',
  '.heygen.io',
  '.cloudfront.net',
  '.s3.amazonaws.com',
  '.s3.us-west-2.amazonaws.com',
  '.s3.us-east-1.amazonaws.com',
];

const ALLOWED_AVATAR_CDN_EXACT: ReadonlySet<string> = new Set([
  'd-id.com',
  'api.d-id.com',
  'heygen.com',
  'heygen.ai',
  'heygen.io',
]);

/**
 * Strict SSRF guard for avatar webhook `result_url`: requires HTTPS, no embedded credentials,
 * default port only, non-IP hostname, and an explicit D-ID / HeyGen CDN domain allowlist.
 */
export function isAllowedAvatarMediaUrl(raw: string): boolean {
  if (!raw || raw.length > 2000) return false;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password || parsed.port) return false;
  const host = parsed.hostname.toLowerCase();
  if (!host || host === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) return false;
  if (ALLOWED_AVATAR_CDN_EXACT.has(host)) return true;
  return ALLOWED_AVATAR_CDN_SUFFIXES.some((suffix) => host.endsWith(suffix) && host.length > suffix.length);
}

export interface CoachDynamicClipRow {
  id: string;
  user_id: string;
  persona_id: CoachPersonaId;
  kind: DynamicClipKind;
  status: DynamicClipStatus;
  provider: DynamicClipProvider;
  provider_job_id: string | null;
  r2_key: string | null;
  script_text: string | null;
  script_chars: number;
  cost_microusd: number;
  error_code: string | null;
  expires_at: string;
  created_at: string;
  updated_at: string;
}

export function buildDynamicClipScript(input: {
  kind: DynamicClipKind;
  scriptText?: string;
  summaryText?: string;
  nextAdjustment?: string;
}): { ok: true; script: string } | { ok: false; error: 'empty_script' | 'safety_stop_blocks_media' | 'script_guard_refused' } {
  const parts = input.scriptText?.trim()
    ? [input.scriptText.trim()]
    : [
        input.summaryText?.trim(),
        input.nextAdjustment?.trim() ? `One adjustment for next week: ${input.nextAdjustment.trim()}` : undefined,
      ].filter((part): part is string => Boolean(part));

  const combined = parts.join(' ').replace(/\s+/g, ' ').trim();
  if (!combined) return { ok: false, error: 'empty_script' };

  const maxChars = COACH_MEDIA_LIMITS.dynamicClipMaxScriptChars;
  let script = combined;
  if (script.length > maxChars) {
    const slice = script.slice(0, maxChars);
    const sentenceEnd = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
    if (sentenceEnd >= Math.floor(maxChars * 0.45)) {
      script = slice.slice(0, sentenceEnd + 1).trim();
    } else {
      const space = slice.lastIndexOf(' ');
      script = `${(space >= Math.floor(maxChars * 0.5) ? slice.slice(0, space) : slice.slice(0, maxChars - 1)).trim()}.`;
    }
  }

  const safety = assessSafety(script);
  if (safety.level === 'crisis' || safety.level === 'medical') {
    return { ok: false, error: 'safety_stop_blocks_media' };
  }
  if (hasCatchUpPhrasing(script) || prescribesDietOrMedication(script)) {
    return { ok: false, error: 'script_guard_refused' };
  }

  return { ok: true, script };
}

function avatarWebhookUrl(env: ApiEnv, requestUrl?: string): string | undefined {
  if (requestUrl) {
    try {
      const origin = new URL(requestUrl).origin;
      if (origin.startsWith('https://')) return `${origin}/v1/webhooks/avatar`;
    } catch {
      // fall through
    }
  }
  return undefined;
}

async function submitToDid(input: {
  apiKey: string;
  sourceUrl: string;
  voiceId: string;
  script: string;
  webhookUrl?: string;
  fetcher: typeof fetch;
}): Promise<{ ok: true; jobId: string } | { ok: false; code: string }> {
  try {
    const response = await input.fetcher('https://api.d-id.com/talks', {
      method: 'POST',
      headers: {
        authorization: `Basic ${input.apiKey}`,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        source_url: input.sourceUrl,
        script: {
          type: 'text',
          input: input.script,
          provider: { type: 'elevenlabs', voice_id: input.voiceId },
        },
        config: { fluent: true, pad_audio: 0.2 },
        ...(input.webhookUrl ? { webhook: input.webhookUrl } : {}),
      }),
    });
    if (!response.ok) return { ok: false, code: `d_id_${response.status}` };
    const body = (await response.json()) as { id?: unknown };
    if (typeof body.id !== 'string' || !body.id.trim()) return { ok: false, code: 'd_id_no_id' };
    return { ok: true, jobId: body.id.trim() };
  } catch {
    return { ok: false, code: 'd_id_network' };
  }
}

async function submitToHeyGen(input: {
  apiKey: string;
  sourceUrl: string;
  voiceId: string;
  script: string;
  webhookUrl?: string;
  fetcher: typeof fetch;
}): Promise<{ ok: true; jobId: string } | { ok: false; code: string }> {
  try {
    const response = await input.fetcher('https://api.heygen.com/v3/videos', {
      method: 'POST',
      headers: {
        'x-api-key': input.apiKey,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        source_image_url: input.sourceUrl,
        script: { input_text: input.script, voice_id: input.voiceId, provider: 'elevenlabs' },
        ...(input.webhookUrl ? { callback_url: input.webhookUrl } : {}),
      }),
    });
    if (!response.ok) return { ok: false, code: `heygen_${response.status}` };
    const body = (await response.json()) as { data?: { video_id?: unknown }; video_id?: unknown; id?: unknown };
    const id = body.data?.video_id ?? body.video_id ?? body.id;
    if (typeof id !== 'string' || !id.trim()) return { ok: false, code: 'heygen_no_id' };
    return { ok: true, jobId: id.trim() };
  } catch {
    return { ok: false, code: 'heygen_network' };
  }
}

export type CreateDynamicClipResult =
  | {
      ok: true;
      clipId: string;
      status: DynamicClipStatus;
      provider: DynamicClipProvider;
      personaId: CoachPersonaId;
      expiresAt: string;
      aiDisclosureLine: string;
    }
  | { ok: false; status: 400 | 403 | 502 | 503; error: string; message: string };

export async function createDynamicClip(input: {
  env: ApiEnv;
  userId: string;
  accessTier: CoachAccessTier;
  requestedPersonaId?: string | null;
  preferredPersonaId?: string | null;
  kind: DynamicClipKind;
  scriptText?: string;
  summaryText?: string;
  nextAdjustment?: string;
  requestUrl?: string;
  now?: Date;
  fetcher?: typeof fetch;
}): Promise<CreateDynamicClipResult> {
  const fetcher = input.fetcher ?? fetch;
  const now = input.now ?? new Date();

  const resolved = resolvePersonaForUser(input.accessTier, input.requestedPersonaId, input.preferredPersonaId);
  if (!resolved.ok) {
    return {
      ok: false,
      status: resolved.error === 'coach_invalid_persona' ? 400 : 403,
      error: resolved.error,
      message: resolved.error === 'coach_persona_not_entitled'
        ? 'That coach is available on Virtual AI Coach or the Autopilot + Virtual AI Coach bundle.'
        : 'Personalized video clips require Autopilot or Virtual AI Coach.',
    };
  }

  const built = buildDynamicClipScript({
    kind: input.kind,
    scriptText: input.scriptText,
    summaryText: input.summaryText,
    nextAdjustment: input.nextAdjustment,
  });
  if (!built.ok) {
    return {
      ok: false,
      status: built.error === 'empty_script' ? 400 : 403,
      error: built.error,
      message: built.error === 'safety_stop_blocks_media'
        ? 'Video clip generation is disabled during a safety stop.'
        : built.error === 'script_guard_refused'
          ? 'Clip script did not pass BHPC behavioral guardrails.'
          : 'A recap summary or script is required.',
    };
  }

  // Fail-closed Postgres + burst + kill-switch guard before touching D-ID or HeyGen.
  await claimCoachMediaCall(input.env, input.userId, 'dynamic_clip', input.accessTier, now, fetcher);

  const binding = parseElevenLabsAgentMap(input.env)[resolved.persona.id];
  const manifest = buildPersonaClipManifest(input.env, resolved.persona);
  const portraitUrl = binding?.portraitUrl ?? manifest.portraitUrl;
  const voiceId = binding?.voiceId;

  if (!input.env.SUPABASE_SECRET_KEY || !voiceId || !portraitUrl || (!input.env.DID_API_KEY && !input.env.HEYGEN_API_KEY)) {
    return {
      ok: false,
      status: 503,
      error: 'avatar_provider_not_configured',
      message: 'Personalized video clips are not configured yet. Your written debrief is ready.',
    };
  }

  const webhookUrl = avatarWebhookUrl(input.env, input.requestUrl);
  let provider: DynamicClipProvider = 'd_id';
  let jobId: string | undefined;

  if (input.env.DID_API_KEY) {
    const primary = await submitToDid({
      apiKey: input.env.DID_API_KEY,
      sourceUrl: portraitUrl,
      voiceId,
      script: built.script,
      webhookUrl,
      fetcher,
    });
    if (primary.ok) {
      provider = 'd_id';
      jobId = primary.jobId;
    }
  }

  if (!jobId && input.env.HEYGEN_API_KEY) {
    const fallback = await submitToHeyGen({
      apiKey: input.env.HEYGEN_API_KEY,
      sourceUrl: portraitUrl,
      voiceId,
      script: built.script,
      webhookUrl,
      fetcher,
    });
    if (fallback.ok) {
      provider = 'heygen';
      jobId = fallback.jobId;
    }
  }

  if (!jobId) {
    return {
      ok: false,
      status: 502,
      error: 'avatar_render_failed',
      message: 'Could not start video rendering right now. Your written debrief is still available.',
    };
  }

  const clipId = crypto.randomUUID();
  const r2Key = `clips/${input.userId}/${clipId}.mp4`;
  const expiresAt = new Date(now.getTime() + COACH_MEDIA_LIMITS.dynamicClipRetentionDays * 86_400_000).toISOString();

  await supabaseRest(input.env, SERVICE_ROLE_TOKEN, '/rest/v1/coach_dynamic_clips', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify([{
      id: clipId,
      user_id: input.userId,
      persona_id: resolved.persona.id,
      kind: input.kind,
      status: 'rendering',
      provider,
      provider_job_id: jobId,
      r2_key: r2Key,
      script_text: built.script,
      script_chars: built.script.length,
      cost_microusd: DYNAMIC_CLIP_ESTIMATED_MICROUSD,
      expires_at: expiresAt,
      updated_at: now.toISOString(),
    }]),
  });

  await recordCoachMediaUsage(input.env, {
    userId: input.userId,
    kind: 'dynamic_clip',
    provider,
    units: 1,
    costMicroUsd: DYNAMIC_CLIP_ESTIMATED_MICROUSD,
    referenceId: `clip:${clipId}`,
  }).catch(() => undefined);

  return {
    ok: true,
    clipId,
    status: 'rendering',
    provider,
    personaId: resolved.persona.id,
    expiresAt,
    aiDisclosureLine: COACH_AI_DISCLOSURE_LINE,
  };
}

export async function getDynamicClipForUser(input: {
  env: ApiEnv;
  accessToken: string;
  userId: string;
  clipId: string;
}): Promise<CoachDynamicClipRow | null> {
  const rows = await supabaseRest<CoachDynamicClipRow[]>(
    input.env,
    input.accessToken,
    `/rest/v1/coach_dynamic_clips?id=eq.${encodeURIComponent(input.clipId)}&user_id=eq.${encodeURIComponent(input.userId)}&select=*&limit=1`,
  );
  return rows[0] ?? null;
}

export function serializeDynamicClip(row: CoachDynamicClipRow) {
  return {
    clipId: row.id,
    personaId: row.persona_id,
    kind: row.kind,
    status: row.status,
    provider: row.provider,
    transcript: row.script_text ?? '',
    mediaUrl: row.status === 'ready' ? `/v1/apm/coach/clips/${row.id}/media` : null,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    aiDisclosureLine: COACH_AI_DISCLOSURE_LINE,
  };
}

export async function handleAvatarWebhook(
  env: ApiEnv,
  request: Request,
  fetcher: typeof fetch = fetch,
): Promise<{ status: 200 | 400 | 401 | 404 | 413 | 502 | 503; body: Record<string, unknown> }> {
  const secret = env.AVATAR_WEBHOOK_SECRET;
  if (!secret || secret.length < 32 || !env.SUPABASE_SECRET_KEY) {
    return { status: 503, body: { error: 'avatar_webhook_not_configured' } };
  }
  const header = request.headers.get('x-avatar-webhook-secret') ?? request.headers.get('authorization');
  if (!(await verifyWebhookAuthorization(header, secret))) {
    return { status: 401, body: { error: 'unauthorized' } };
  }

  const declaredLength = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declaredLength) && declaredLength > MAX_AVATAR_WEBHOOK_BYTES) {
    return { status: 413, body: { error: 'payload_too_large' } };
  }

  let body: Record<string, unknown>;
  try {
    const rawText = await request.text();
    if (new TextEncoder().encode(rawText).byteLength > MAX_AVATAR_WEBHOOK_BYTES) {
      return { status: 413, body: { error: 'payload_too_large' } };
    }
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { status: 400, body: { error: 'invalid_request' } };
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return { status: 400, body: { error: 'invalid_request' } };
  }

  // Supports both D-ID ({ id, status, result_url }) and HeyGen ({ event_data: { video_id, url }, event_type }).
  const eventData = (body.event_data && typeof body.event_data === 'object' && !Array.isArray(body.event_data))
    ? (body.event_data as Record<string, unknown>)
    : undefined;
  const providerJobId =
    (typeof body.id === 'string' && body.id.trim()) ||
    (typeof eventData?.video_id === 'string' && eventData.video_id.trim()) ||
    (typeof body.video_id === 'string' && body.video_id.trim()) ||
    '';

  if (!providerJobId || providerJobId.length > 200) {
    return { status: 400, body: { error: 'invalid_request' } };
  }

  const rawStatus = String(body.status ?? body.event_type ?? '').toLowerCase();
  const resultUrl =
    (typeof body.result_url === 'string' && body.result_url.trim()) ||
    (typeof eventData?.url === 'string' && eventData.url.trim()) ||
    '';

  const rows = await supabaseRest<CoachDynamicClipRow[]>(
    env,
    SERVICE_ROLE_TOKEN,
    `/rest/v1/coach_dynamic_clips?provider_job_id=eq.${encodeURIComponent(providerJobId)}&select=*&limit=1`,
  );
  const clip = rows[0];
  if (!clip) {
    return { status: 404, body: { error: 'clip_not_found' } };
  }

  // Idempotency: once a clip is ready in R2, never re-fetch or downgrade it on replayed webhooks.
  if (clip.status === 'ready') {
    return { status: 200, body: { ok: true, clipId: clip.id, status: 'ready', replayed: true } };
  }

  const now = new Date().toISOString();
  const isDone = rawStatus === 'done' || rawStatus === 'completed' || rawStatus === 'avatar_video.success';
  const isFailed = rawStatus === 'error' || rawStatus === 'failed' || rawStatus === 'rejected' || rawStatus === 'avatar_video.fail';

  if (isDone) {
    if (!isAllowedAvatarMediaUrl(resultUrl)) {
      return { status: 400, body: { error: 'invalid_result_url' } };
    }
    const r2Key = `clips/${clip.user_id}/${clip.id}.mp4`;
    if (env.COACH_MEDIA_BUCKET) {
      const mediaRes = await fetcher(resultUrl, { redirect: 'error' });
      if (!mediaRes.ok) {
        return { status: 502, body: { error: 'clip_download_failed' } };
      }
      const mediaLength = Number(mediaRes.headers.get('content-length') ?? '0');
      if (Number.isFinite(mediaLength) && mediaLength > MAX_DYNAMIC_CLIP_BYTES) {
        return { status: 413, body: { error: 'clip_too_large' } };
      }
      const bytes = await mediaRes.arrayBuffer();
      if (bytes.byteLength > MAX_DYNAMIC_CLIP_BYTES) {
        return { status: 413, body: { error: 'clip_too_large' } };
      }
      await env.COACH_MEDIA_BUCKET.put(r2Key, bytes, { httpMetadata: { contentType: 'video/mp4' } });
    }
    await supabaseRest(env, SERVICE_ROLE_TOKEN, `/rest/v1/coach_dynamic_clips?id=eq.${encodeURIComponent(clip.id)}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'ready', r2_key: r2Key, error_code: null, updated_at: now }),
    });
    return { status: 200, body: { ok: true, clipId: clip.id, status: 'ready' } };
  }

  if (isFailed) {
    const errorCode = typeof body.error === 'string' ? body.error.slice(0, 120) : 'provider_render_failed';
    await supabaseRest(env, SERVICE_ROLE_TOKEN, `/rest/v1/coach_dynamic_clips?id=eq.${encodeURIComponent(clip.id)}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'failed', error_code: errorCode, updated_at: now }),
    });
    return { status: 200, body: { ok: true, clipId: clip.id, status: 'failed' } };
  }

  return { status: 200, body: { ok: true, clipId: clip.id, status: clip.status } };
}

/** Deletes all R2 dynamic clips under `clips/<userId>/` during right-to-erasure processing. */
export async function deleteUserClipsFromR2(env: ApiEnv, userId: string): Promise<number> {
  const bucket = env.COACH_MEDIA_BUCKET;
  if (!bucket) return 0;
  const prefix = `clips/${userId}/`;
  let cursor: string | undefined;
  let deleted = 0;
  for (let page = 0; page < 50; page += 1) {
    const listed = await bucket.list({ prefix, cursor, limit: 100 });
    const keys = listed.objects.map((o) => o.key).filter((key) => key.startsWith(prefix));
    if (keys.length > 0) {
      await bucket.delete(keys);
      deleted += keys.length;
    }
    if (!listed.truncated || !listed.cursor) break;
    cursor = listed.cursor;
  }
  return deleted;
}
