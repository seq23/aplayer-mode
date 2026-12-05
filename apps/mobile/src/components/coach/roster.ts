// Pure Virtual AI Coach roster helpers (zero React Native imports so Node tests can run them).
import {
  ACTIVE_COACH_PERSONAS,
  CINDY_PERSONA_ID,
  COACH_AI_DISCLOSURE_LINE,
  type CoachAccessTier,
  type CoachPersonaId,
} from '@apm/policy';
import type { CoachPersonaRosterItem } from '../../api/apmApi';

/**
 * Strictly filters which personas are shown to a member:
 *   - none       -> [] (Tier 1/2: zero talking photos, zero coach previews)
 *   - cindy_only -> [Cindy Mercer] ONLY (Tier 3 Autopilot: never shows the other 5 coaches)
 *   - full_coach -> every ACTIVE coach in canonical order (today Cindy Mercer only)
 * Parked coaches (not in ACTIVE_COACH_IDS) are dropped even if a server lists them (only active ids are mapped).
 */
export function visibleRosterForTier(
  tier: CoachAccessTier,
  personas?: readonly CoachPersonaRosterItem[] | null,
): CoachPersonaRosterItem[] {
  if (tier === 'none') return [];

  const source: CoachPersonaRosterItem[] = personas && personas.length > 0
    ? [...personas]
    : ACTIVE_COACH_PERSONAS.map((p) => ({
        id: p.id,
        displayName: p.displayName,
        tagline: p.tagline,
        coachingEdge: p.coachingEdge,
        tierAvailability: p.tierAvailability,
        allowed: tier === 'full_coach' || p.id === CINDY_PERSONA_ID,
        aiDisclosureLine: COACH_AI_DISCLOSURE_LINE,
        clips: null,
      }));

  if (tier === 'cindy_only') {
    const cindy = source.find((p) => p.id === CINDY_PERSONA_ID);
    return cindy ? [{ ...cindy, allowed: true, aiDisclosureLine: cindy.aiDisclosureLine || COACH_AI_DISCLOSURE_LINE }] : [];
  }

  // Canonical order of the active coaches.
  const byId = new Map<CoachPersonaId, CoachPersonaRosterItem>(source.map((p) => [p.id, p]));
  return ACTIVE_COACH_PERSONAS.map((def) => {
    const item = byId.get(def.id);
    if (item) {
      return { ...item, allowed: true, aiDisclosureLine: item.aiDisclosureLine || COACH_AI_DISCLOSURE_LINE };
    }
    return {
      id: def.id,
      displayName: def.displayName,
      tagline: def.tagline,
      coachingEdge: def.coachingEdge,
      tierAvailability: def.tierAvailability,
      allowed: true,
      aiDisclosureLine: COACH_AI_DISCLOSURE_LINE,
      clips: null,
    };
  });
}

/** Splits the active coaches into pairs for the calm 2-column portrait grid. */
export function coachRosterRows(personas: readonly CoachPersonaRosterItem[]): CoachPersonaRosterItem[][] {
  const rows: CoachPersonaRosterItem[][] = [];
  for (let i = 0; i < personas.length; i += 2) {
    rows.push(personas.slice(i, i + 2));
  }
  return rows;
}

/** Calm 2-letter monogram fallback when a portrait image URL is not yet configured. */
export function personaInitials(displayName: string): string {
  const parts = displayName.trim().split(/[\s-]+/).filter(Boolean);
  if (parts.length === 0) return 'AI';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

export type CoachPortraitSource = { kind: 'remote'; uri: string } | { kind: 'bundled' } | { kind: 'initials' };

/**
 * The order a coach portrait tries its sources: the server's R2 portrait only when one is set
 * (an https URL), then the bundled official avatar, then initials. Each failed image load moves
 * to the next one, so an empty or missing R2 object never hides the bundled face.
 */
export function coachPortraitSources(remoteUrl: string | null | undefined, hasBundled: boolean): CoachPortraitSource[] {
  const out: CoachPortraitSource[] = [];
  const uri = typeof remoteUrl === 'string' ? remoteUrl.trim() : '';
  if (/^https:\/\/\S+$/i.test(uri)) out.push({ kind: 'remote', uri });
  if (hasBundled) out.push({ kind: 'bundled' });
  out.push({ kind: 'initials' });
  return out;
}
