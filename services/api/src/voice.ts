import type { LifeGraphSnapshot, OperatingModeKey } from '@apm/domain';
import {
  COACH_AI_DISCLOSURE_LINE,
  COACH_MEDIA_LIMITS,
  type CoachAccessTier,
  type CoachPersonaId,
} from '@apm/policy';
import type { ApiEnv } from './env';
import { serviceRpc } from './db';
import { recordAudit } from './audit';
import { assessSafety } from './coach/safety';
import { MODE_LIBRARY } from './coach/modes';
import { trackRulesForCoaching } from './coach/tracks';
import { parseElevenLabsAgentMap, resolvePersonaForUser } from './coach/personas';
import { claimCoachMediaCall, recordCoachMediaUsage } from './paidCalls';

/**
 * Layer 2 (ElevenLabs Flash v2.5 voice notes) & Layer 4 (ElevenLabs Conversational AI
 * capped live voice calls) — docs/39 §4, §5.
 *
 * Security & safety invariants:
 *   - Every synthesis and live-call start passes `claimCoachMediaCall` (fail-closed)
 *     and server-side persona gating (`resolvePersonaForUser`).
 *   - `assessSafety()` runs deterministically on spoken text before ElevenLabs is called;
 *     crisis or medical text immediately refuses media synthesis.
 *   - ElevenLabs API key never leaves the Worker. Requests set `enable_logging=false`
 *     for zero-retention posture.
 *   - Live voice reserves minutes atomically in Postgres (`apm_service_coach_reserve_call`),
 *     enforces hard per-call timeout (900s full_coach / 600s cindy_only), and settles exact
 *     seconds on call end (or releases 100% if ElevenLabs fails to issue a signed URL).
 */

export const ELEVENLABS_FLASH_MODEL = 'eleven_flash_v2_5';
/** Conservative Flash v2.5 cost estimate: $0.015 per 1,000 chars = 15 micro-USD/char. */
export const VOICE_NOTE_MICROUSD_PER_CHAR = 15;
/** Conservative Conversational AI live voice cost estimate: $0.12/min = 2,000 micro-USD/sec. */
export const LIVE_VOICE_MICROUSD_PER_SECOND = 2_000;

export function utcPeriodKey(now: Date = new Date()): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

/**
 * Truncates text cleanly to <= maxChars (default 600) at a sentence boundary when possible
 * so spoken voice notes stay crisp and within the hard character cap.
 */
export function truncateForVoiceNote(
  raw: string,
  maxChars: number = COACH_MEDIA_LIMITS.voiceNoteMaxChars,
): { spokenText: string; truncated: boolean } {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return { spokenText: clean, truncated: false };

  const slice = clean.slice(0, maxChars);
  const lastSentenceEnd = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
  if (lastSentenceEnd >= Math.floor(maxChars * 0.45)) {
    return { spokenText: slice.slice(0, lastSentenceEnd + 1).trim(), truncated: true };
  }
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace >= Math.floor(maxChars * 0.5) ? slice.slice(0, lastSpace).trim() : slice.slice(0, maxChars - 1).trim();
  const normalized = /[.!?]$/.test(cut) ? cut : `${cut}.`;
  return { spokenText: normalized.slice(0, maxChars), truncated: true };
}

export type VoiceNoteResult =
  | { ok: true; audio: ArrayBuffer; contentType: string; spokenChars: number; truncated: boolean; personaId: CoachPersonaId }
  | { ok: false; status: 400 | 403 | 502 | 503; error: string; message: string };

export async function synthesizeVoiceNote(input: {
  env: ApiEnv;
  userId: string;
  accessTier: CoachAccessTier;
  requestedPersonaId?: string | null;
  preferredPersonaId?: string | null;
  text: string;
  turnId?: string;
  now?: Date;
  fetcher?: typeof fetch;
}): Promise<VoiceNoteResult> {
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
        : 'Voice notes require Autopilot or Virtual AI Coach.',
    };
  }

  const safety = assessSafety(input.text);
  if (safety.level === 'crisis' || safety.level === 'medical') {
    return {
      ok: false,
      status: 403,
      error: 'safety_stop_blocks_media',
      message: 'Voice synthesis is disabled during a safety stop.',
    };
  }

  const { spokenText, truncated } = truncateForVoiceNote(input.text, COACH_MEDIA_LIMITS.voiceNoteMaxChars);
  if (!spokenText) {
    return { ok: false, status: 400, error: 'empty_text', message: 'Nothing to synthesize.' };
  }

  // Fail-closed Postgres + burst + kill-switch guard before touching ElevenLabs.
  await claimCoachMediaCall(input.env, input.userId, 'voice_note', input.accessTier, now, fetcher);

  const apiKey = input.env.ELEVENLABS_API_KEY;
  const binding = parseElevenLabsAgentMap(input.env)[resolved.persona.id];
  if (!apiKey || !binding?.voiceId) {
    return {
      ok: false,
      status: 503,
      error: 'voice_provider_not_configured',
      message: 'Voice notes are not configured yet. Text coaching keeps working.',
    };
  }

  const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(binding.voiceId)}?output_format=mp3_44100_128&enable_logging=false`;
  const response = await fetcher(url, {
    method: 'POST',
    headers: {
      'xi-api-key': apiKey,
      'content-type': 'application/json',
      accept: 'audio/mpeg',
    },
    body: JSON.stringify({
      text: spokenText,
      model_id: ELEVENLABS_FLASH_MODEL,
      voice_settings: { stability: 0.55, similarity_boost: 0.78 },
    }),
  });

  if (!response.ok) {
    return {
      ok: false,
      status: 502,
      error: 'voice_synthesis_failed',
      message: 'Could not generate voice note right now. Text coaching keeps working.',
    };
  }

  const audio = await response.arrayBuffer();
  const costMicroUsd = Math.max(100, spokenText.length * VOICE_NOTE_MICROUSD_PER_CHAR);
  await recordCoachMediaUsage(input.env, {
    userId: input.userId,
    kind: 'voice_note',
    provider: 'elevenlabs',
    units: spokenText.length,
    costMicroUsd,
    referenceId: input.turnId ? `turn:${input.turnId}` : undefined,
  }).catch(() => undefined);

  return {
    ok: true,
    audio,
    contentType: response.headers.get('content-type') || 'audio/mpeg',
    spokenChars: spokenText.length,
    truncated,
    personaId: resolved.persona.id,
  };
}

/** Ensures the user's monthly live-voice grant exists in Postgres and returns current balance (seconds). */
export async function ensureMonthlyLiveAllowance(
  env: ApiEnv,
  userId: string,
  accessTier: CoachAccessTier,
  now: Date = new Date(),
): Promise<number> {
  if (accessTier === 'none' || !env.SUPABASE_SECRET_KEY) return 0;
  const seconds = COACH_MEDIA_LIMITS.liveVoiceSecondsPerMonth[accessTier];
  const result = await serviceRpc<{ granted: boolean; balanceSeconds: number }>(
    env,
    'apm_service_coach_ensure_monthly_grant',
    { p_user_id: userId, p_period_key: utcPeriodKey(now), p_seconds: seconds },
  );
  return Math.max(0, Number(result?.balanceSeconds ?? 0));
}

export function buildLiveVoiceSystemPrompt(input: {
  personaId: CoachPersonaId;
  promptOverlay: string;
  mode: OperatingModeKey;
  graph?: LifeGraphSnapshot;
}): string {
  const modeInfo = MODE_LIBRARY[input.mode] ?? MODE_LIBRARY.standard;
  const lines = [
    'You are speaking live inside A Player Mode. Keep turns concise, calm, and behavioral.',
    COACH_AI_DISCLOSURE_LINE,
    input.promptOverlay,
    `Active operating mode: ${modeInfo.name}. Rules: ${modeInfo.rules.join(' ')}`,
    'Core BHPC laws: Never Miss Twice, Continuity > Intensity, No Catch-Up (never tell the user to catch up or double up), No Mid-Day Negotiation, Zeros Are Allowed, Minimum Viable Day.',
    'Safety stop: if the user expresses suicidal ideation, self-harm, domestic danger, chest pain, fainting, purging, or severe fasting, STOP coaching immediately and tell them to call or text 988 (US), call emergency services, or contact a clinician.',
  ];
  if (input.graph?.personalOS) {
    const os = input.graph.personalOS;
    if (os.northStar) lines.push(`North star: ${os.northStar}`);
    if (os.hardBoundaries.length) lines.push(`Hard boundaries: ${os.hardBoundaries.join('; ')}`);
    const foreground = input.graph.projects.find((p) => p.foreground && p.status === 'active')?.title;
    if (foreground) lines.push(`Foreground focus: ${foreground}`);
    const tracks = trackRulesForCoaching(input.graph.tracks);
    if (tracks.length) lines.push(`Active tracks: ${tracks.map((t) => t.name).join(', ')}`);
  } else {
    lines.push('Standalone Virtual AI Coach session (no Executive OS Life Graph configured): coach directly from what the user brings to the call.');
  }
  return lines.join('\n');
}

export type StartLiveVoiceResult =
  | {
      ok: true;
      callId: string;
      signedUrl: string;
      personaId: CoachPersonaId;
      maxDurationSeconds: number;
      balanceAfterReserveSeconds: number;
      aiDisclosureLine: string;
      systemPrompt: string;
    }
  | { ok: false; status: 400 | 403 | 502 | 503; error: string; message: string; remainingSeconds?: number };

export async function startLiveVoiceSession(input: {
  env: ApiEnv;
  userId: string;
  accessTier: CoachAccessTier;
  requestedPersonaId?: string | null;
  preferredPersonaId?: string | null;
  mode: OperatingModeKey;
  graph?: LifeGraphSnapshot;
  now?: Date;
  fetcher?: typeof fetch;
}): Promise<StartLiveVoiceResult> {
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
        : 'Live voice coaching requires Autopilot or Virtual AI Coach.',
    };
  }

  // Fail-closed burst, kill-switch, user monthly cap, and global daily circuit breaker.
  await claimCoachMediaCall(input.env, input.userId, 'live_voice', input.accessTier, now, fetcher);

  const apiKey = input.env.ELEVENLABS_API_KEY;
  const binding = parseElevenLabsAgentMap(input.env)[resolved.persona.id];
  if (!apiKey || !binding?.agentId || !input.env.SUPABASE_SECRET_KEY) {
    return {
      ok: false,
      status: 503,
      error: 'live_voice_not_configured',
      message: 'Live voice coaching is not configured yet. Text coaching keeps working.',
    };
  }

  // Ensure this month's grant is credited, then reserve up to single-call max duration atomically.
  await ensureMonthlyLiveAllowance(input.env, input.userId, input.accessTier, now);
  const callId = crypto.randomUUID();
  const maxCallSeconds = COACH_MEDIA_LIMITS.liveVoiceMaxCallSeconds[input.accessTier as 'cindy_only' | 'full_coach'];

  const reservation = await serviceRpc<{
    reserved: boolean;
    replayed: boolean;
    reservedSeconds: number;
    balanceAfter: number;
  }>(input.env, 'apm_service_coach_reserve_call', {
    p_user_id: input.userId,
    p_call_id: callId,
    p_max_seconds: maxCallSeconds,
  });

  if (!reservation?.reserved || reservation.reservedSeconds <= 0) {
    return {
      ok: false,
      status: 403,
      error: 'live_voice_minutes_depleted',
      message: input.accessTier === 'cindy_only'
        ? "You've used this month's 15 live voice minutes with Cindy Mercer. Text coaching keeps working, or upgrade to the Autopilot + Virtual AI Coach bundle for 60 minutes/month."
        : "You've used this month's 60 live voice minutes. Text and voice-note coaching keep working, and live minutes reset next month.",
      remainingSeconds: 0,
    };
  }

  // Request short-lived signed Conversational AI URL; release 100% of reserved seconds on any failure.
  let signedUrl: string | undefined;
  try {
    const response = await fetcher(
      `https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(binding.agentId)}`,
      { headers: { 'xi-api-key': apiKey, accept: 'application/json' } },
    );
    if (response.ok) {
      const payload = (await response.json()) as { signed_url?: unknown };
      if (typeof payload.signed_url === 'string' && /^wss:\/\//.test(payload.signed_url)) {
        signedUrl = payload.signed_url;
      }
    }
  } catch {
    // Handled below with immediate reservation release.
  }

  if (!signedUrl) {
    await serviceRpc(input.env, 'apm_service_coach_settle_call', {
      p_user_id: input.userId,
      p_call_id: callId,
      p_actual_seconds: 0,
    }).catch(() => undefined);
    return {
      ok: false,
      status: 502,
      error: 'live_voice_provider_unavailable',
      message: 'Could not connect live voice right now. No minutes were deducted.',
    };
  }

  return {
    ok: true,
    callId,
    signedUrl,
    personaId: resolved.persona.id,
    maxDurationSeconds: reservation.reservedSeconds,
    balanceAfterReserveSeconds: reservation.balanceAfter,
    aiDisclosureLine: COACH_AI_DISCLOSURE_LINE,
    systemPrompt: buildLiveVoiceSystemPrompt({
      personaId: resolved.persona.id,
      promptOverlay: resolved.profile.promptOverlay,
      mode: input.mode,
      graph: input.graph,
    }),
  };
}

export async function endLiveVoiceSession(input: {
  env: ApiEnv;
  userId: string;
  callId: string;
  actualSeconds: number;
  safetyTriggered?: boolean;
}): Promise<{
  callId: string;
  settled: boolean;
  replayed: boolean;
  chargedSeconds: number;
  refundedSeconds: number;
  remainingSeconds: number;
}> {
  const clamped = Math.max(0, Math.min(900, Math.floor(input.actualSeconds)));
  const settled = await serviceRpc<{
    settled: boolean;
    replayed: boolean;
    chargedSeconds: number;
    refundedSeconds: number;
    balanceAfter: number;
  }>(input.env, 'apm_service_coach_settle_call', {
    p_user_id: input.userId,
    p_call_id: input.callId,
    p_actual_seconds: clamped,
  });

  if (settled.settled && settled.chargedSeconds > 0) {
    await recordCoachMediaUsage(input.env, {
      userId: input.userId,
      kind: 'live_voice',
      provider: 'elevenlabs',
      units: settled.chargedSeconds,
      costMicroUsd: settled.chargedSeconds * LIVE_VOICE_MICROUSD_PER_SECOND,
      referenceId: `call:${input.callId}`,
    }).catch(() => undefined);
  }

  if (input.safetyTriggered) {
    await recordAudit(
      input.env,
      input.userId,
      { actor: 'system', type: 'coaching.safety_stop' },
      { level: 'crisis', signals: ['live_voice_safety_stop'] },
      'live_voice_call',
      input.callId,
    ).catch(() => undefined);
  }

  return {
    callId: input.callId,
    settled: Boolean(settled.settled),
    replayed: Boolean(settled.replayed),
    chargedSeconds: Number(settled.chargedSeconds ?? 0),
    refundedSeconds: Number(settled.refundedSeconds ?? 0),
    remainingSeconds: Number(settled.balanceAfter ?? 0),
  };
}
