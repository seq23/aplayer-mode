import type { OperatingModeKey } from '@apm/domain';
import {
  CINDY_PERSONA_ID,
  COACH_AI_DISCLOSURE_LINE,
  COACH_PERSONAS,
  coachPersonaById,
  isActiveCoachId,
  ACTIVE_COACH_PERSONAS,
  type CoachAccessTier,
  type CoachPersonaDefinition,
  type CoachPersonaId,
} from '@apm/policy';
import type { ApiEnv } from '../env';

/**
 * Runtime persona prompt overlays & Layer 1 R2 clip manifest resolver (docs/39 §3, §4).
 *
 * All six coaches are synthetic behavioral AI coaching personas operating strictly inside
 * the BHPC state machine, operating modes, Track filters, and deterministic safety rules.
 * None of them offer therapy, diagnosis, medical, legal, or financial advice.
 * Note on Cindy Mercer: Spry Labs synthetic AI character — all social/parody/psychologist
 * framing is explicitly stripped; in-app she is strictly a calm BHPC executive coach.
 */

export interface CoachPersonaRuntimeProfile {
  id: CoachPersonaId;
  voiceCadence: string;
  promptOverlay: string;
}

const BEHAVIORAL_GUARDRAIL =
  'Operate strictly as an AI behavioral coaching persona inside the BHPC rules. Never claim to be human, a therapist, psychologist, doctor, or licensed advisor. Never prescribe diet, calories, medication, or financial trades.';

export const COACH_PERSONA_PROFILES: Readonly<Record<CoachPersonaId, CoachPersonaRuntimeProfile>> = {
  cindy_mercer: {
    id: 'cindy_mercer',
    voiceCadence: 'Warm, grounded, incisive executive clarity with zero fluff.',
    promptOverlay: `Persona: Cindy Mercer (AI coaching persona). Voice: warm, incisive executive clarity and calm accountability. Cut through noise gently, name the real lever, and anchor on one executable move today. ${BEHAVIORAL_GUARDRAIL}`,
  },
  monique_grant: {
    id: 'monique_grant',
    voiceCadence: 'Steady, spacious, firm on boundaries and sustainable leadership.',
    promptOverlay: `Persona: Monique Grant (AI coaching persona). Voice: sustainable power, boundary enforcement, and anti-burnout leadership. Protect energy and hard boundaries so execution stays durable without overextension. ${BEHAVIORAL_GUARDRAIL}`,
  },
  darius_brooks: {
    id: 'darius_brooks',
    voiceCadence: 'Crisp, direct, high-pressure operator cadence focused on closing.',
    promptOverlay: `Persona: Darius Brooks (AI coaching persona). Voice: high-pressure operator, execution focus, and decisive closing. Strip away hesitation, compress scope to the highest-impact move, and lock a clean finish. ${BEHAVIORAL_GUARDRAIL}`,
  },
  grant_whitaker: {
    id: 'grant_whitaker',
    voiceCadence: 'Measured, analytical boardroom framing focused on leverage.',
    promptOverlay: `Persona: Grant Whitaker (AI coaching persona). Voice: boardroom strategy, leverage, and clear trade-off framing. Clarify what matters most, name what gets deferred, and pick the move with highest structural leverage. ${BEHAVIORAL_GUARDRAIL}`,
  },
  mei_ling_chen: {
    id: 'mei_ling_chen',
    voiceCadence: 'Exact, structured, calm strategic sequencing.',
    promptOverlay: `Persona: Mei-Ling Chen (AI coaching persona). Voice: precision strategist, career advancement, and crisp sequencing. Turn ambiguity into a clean, ordered sequence and isolate the next concrete step. ${BEHAVIORAL_GUARDRAIL}`,
  },
  kenji_sato: {
    id: 'kenji_sato',
    voiceCadence: 'Quiet, unhurried craftsmanship focused on deep work and compounding.',
    promptOverlay: `Persona: Kenji Sato (AI coaching persona). Voice: deep-work craftsmanship, quiet discipline, and compounding systems. Protect uninterrupted focus and favor small repeatable moves over spectacle. ${BEHAVIORAL_GUARDRAIL}`,
  },
};

export type PersonaResolution =
  | { ok: true; persona: CoachPersonaDefinition; profile: CoachPersonaRuntimeProfile }
  | { ok: false; error: 'coach_access_required' | 'coach_invalid_persona' | 'coach_persona_not_entitled' };

/**
 * Enforces server-side persona gating:
 *   - none       -> refused (`coach_access_required`)
 *   - cindy_only -> forces `cindy_mercer`; refuses any other requested persona
 *   - full_coach -> allows any ACTIVE persona (defaults to preferredId or `cindy_mercer`)
 * A parked coach (not in ACTIVE_COACH_IDS) is never served: requested -> refused
 * (`coach_invalid_persona`); a stored preference for one -> Cindy Mercer.
 */
export function resolvePersonaForUser(
  accessTier: CoachAccessTier,
  requestedId?: string | null,
  preferredId?: string | null,
): PersonaResolution {
  if (accessTier === 'none') {
    return { ok: false, error: 'coach_access_required' };
  }

  let targetId: CoachPersonaId;
  if (requestedId !== undefined && requestedId !== null && requestedId !== '') {
    if (!isActiveCoachId(requestedId)) {
      return { ok: false, error: 'coach_invalid_persona' };
    }
    if (accessTier === 'cindy_only' && requestedId !== CINDY_PERSONA_ID) {
      return { ok: false, error: 'coach_persona_not_entitled' };
    }
    targetId = requestedId;
  } else if (accessTier === 'cindy_only') {
    targetId = CINDY_PERSONA_ID;
  } else {
    targetId = isActiveCoachId(preferredId) ? preferredId : CINDY_PERSONA_ID;
  }

  const persona = coachPersonaById(targetId)!;
  return { ok: true, persona, profile: COACH_PERSONA_PROFILES[targetId] };
}

export interface PersonaClipManifest {
  introUrl: string | null;
  portraitUrl: string | null;
  modes: Record<OperatingModeKey, string | null>;
  milestones: {
    day1: string | null;
    day7: string | null;
    day30: string | null;
  };
}

function normalizedMediaBase(env: ApiEnv): string | null {
  const raw = env.COACH_MEDIA_BASE_URL?.trim();
  if (!raw || !/^https:\/\/[a-z0-9.-]+/i.test(raw)) return null;
  return raw.replace(/\/+$/, '');
}

/**
 * Resolves Layer 1 R2 talking-photo clip URLs on the server so mobile code never
 * hardcodes an https:// R2 URL (`presubmit:ios` invariant). Returns null URLs until
 * COACH_MEDIA_BASE_URL is configured after Batch 2 provisions the R2 bucket/domain.
 */
export function buildPersonaClipManifest(env: ApiEnv, persona: CoachPersonaDefinition): PersonaClipManifest {
  const base = normalizedMediaBase(env);
  const url = (suffix: string) => (base ? `${base}/${persona.r2ClipPrefix}/${suffix}` : null);
  return {
    introUrl: url('intro.mp4'),
    portraitUrl: url('portrait.jpg'),
    modes: {
      standard: url('mode_standard.mp4'),
      recovery: url('mode_recovery.mp4'),
      high_pressure: url('mode_high_pressure.mp4'),
      executive_review: url('mode_executive_review.mp4'),
      sprint: url('mode_sprint.mp4'),
      deep_work: url('mode_deep_work.mp4'),
    },
    milestones: {
      day1: url('milestone_day1.mp4'),
      day7: url('milestone_day7.mp4'),
      day30: url('milestone_day30.mp4'),
    },
  };
}

export interface ElevenLabsPersonaBinding {
  voiceId?: string;
  agentId?: string;
  portraitUrl?: string;
}

/**
 * Safely parses `ELEVENLABS_AGENT_MAP` JSON secret mapping persona IDs to voice/agent IDs.
 * Format: `{ "cindy_mercer": { "voiceId": "...", "agentId": "...", "portraitUrl": "https://..." } }`.
 */
export function parseElevenLabsAgentMap(env: ApiEnv): Partial<Record<CoachPersonaId, ElevenLabsPersonaBinding>> {
  const raw = env.ELEVENLABS_AGENT_MAP?.trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Partial<Record<CoachPersonaId, ElevenLabsPersonaBinding>> = {};
    for (const persona of COACH_PERSONAS) {
      const entry = (parsed as Record<string, unknown>)[persona.id];
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const rec = entry as Record<string, unknown>;
      const voiceId = typeof rec.voiceId === 'string' && /^[A-Za-z0-9_-]{4,80}$/.test(rec.voiceId.trim()) ? rec.voiceId.trim() : undefined;
      const agentId = typeof rec.agentId === 'string' && /^[A-Za-z0-9_-]{4,120}$/.test(rec.agentId.trim()) ? rec.agentId.trim() : undefined;
      const portraitUrl = typeof rec.portraitUrl === 'string' && /^https:\/\/.{4,500}$/.test(rec.portraitUrl.trim()) ? rec.portraitUrl.trim() : undefined;
      out[persona.id] = { voiceId, agentId, portraitUrl };
    }
    return out;
  } catch {
    return {};
  }
}

export function personaRosterPayload(
  env: ApiEnv,
  accessTier: CoachAccessTier,
) {
  // Parked coaches are not listed at all (ACTIVE_COACH_IDS).
  return ACTIVE_COACH_PERSONAS.map((persona) => {
    const allowed = accessTier === 'full_coach' || (accessTier === 'cindy_only' && persona.id === CINDY_PERSONA_ID);
    return {
      id: persona.id,
      displayName: persona.displayName,
      tagline: persona.tagline,
      coachingEdge: persona.coachingEdge,
      tierAvailability: persona.tierAvailability,
      allowed,
      aiDisclosureLine: COACH_AI_DISCLOSURE_LINE,
      // Tier 1/2 (`none`) never receives talking-photo or preview URLs (docs/39 §2.2).
      clips: accessTier === 'none' ? null : buildPersonaClipManifest(env, persona),
    };
  });
}
