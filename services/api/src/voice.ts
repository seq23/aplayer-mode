import {
  COACH_AI_DISCLOSURE_LINE,
  COACH_MEDIA_LIMITS,
  type CoachAccessTier,
  type CoachPersonaId,
} from '@apm/policy';
import type { ApiEnv } from './env';
import { serviceRpc } from './db';
import { assessSafety } from './coach/safety';
import { STEP_LEAD } from './coach/machine';
import { parseElevenLabsAgentMap, resolvePersonaForUser } from './coach/personas';
import { claimCoachMediaCall, holdVoiceNote, recordCoachMediaUsage, settleVoiceNoteHold, VOICE_NOTE_MICROUSD_PER_CHAR } from './paidCalls';

/**
 * Layer 2 (ElevenLabs Flash v2.5 voice notes) — docs/39 §5. Live calls (voice and video) are
 * in coach/liveCalls.ts behind the provider seam in coach/avatarProvider.ts.
 *
 * Security & safety invariants:
 *   - Every synthesis and live-call start passes `claimCoachMediaCall` (fail-closed)
 *     and server-side persona gating (`resolvePersonaForUser`).
 *   - `assessSafety()` runs deterministically on spoken text before ElevenLabs is called;
 *     crisis or medical text immediately refuses media synthesis.
 *   - ElevenLabs API key never leaves the Worker. Requests ask `enable_logging=false`, which
 *     ElevenLabs honours only on plans with zero retention, so no zero-retention claim is made.
 */

export const ELEVENLABS_FLASH_MODEL = 'eleven_flash_v2_5';
/** What a voice note holds and books per character: ElevenLabs' price, set in paidCalls.ts. */
export { VOICE_NOTE_MICROUSD_PER_CHAR };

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

  // The closing step is the reply's last line: a long reply gives up part of its body, never the step.
  const at = raw.lastIndexOf(`\n${STEP_LEAD}`);
  const step = at > 0 ? raw.slice(at).replace(/\s+/g, ' ').trim() : '';
  if (step && step.length < maxChars / 2) {
    const body = truncateForVoiceNote(raw.slice(0, at), maxChars - step.length - 1);
    return { spokenText: `${body.spokenText} ${step}`, truncated: true };
  }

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

  // Held before the paid call; settled to the real cost after it. Unsettled means it stays counted.
  const holdId = await holdVoiceNote(input.env, fetcher);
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
    await settleVoiceNoteHold(input.env, holdId, fetcher); // Refused by ElevenLabs: nothing billed.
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
  }).then(() => settleVoiceNoteHold(input.env, holdId, fetcher)).catch(() => undefined);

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
