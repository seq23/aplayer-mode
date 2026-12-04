import { useEffect, useMemo, useState } from 'react';
import { Image, View } from 'react-native';
import { CINDY_CHARACTER_NOTICE, CINDY_PERSONA_ID, isCoachPersonaId, type CoachAccessTier, type CoachPersonaId } from '@apm/policy';
import type { CoachPersonaRosterItem } from '../../api/apmApi';
import { radius, useThemedStyles, type Theme } from '../../theme';
import { Initials, Muted, Small } from '../ui';
import { COACH_PORTRAITS } from './coachPortraits';
import { coachPortraitSources, personaInitials, visibleRosterForTier } from './roster';

type AvatarPersona = Pick<CoachPersonaRosterItem, 'id' | 'displayName'> & { clips?: { portraitUrl?: string | null } | null };

/**
 * One coach's face, everywhere a coach is shown (roster, call, plan, review, sell).
 * Source order (roster.coachPortraitSources): the R2 portrait when the server sets one, then her
 * bundled official avatar, then initials; a failed load moves to the next.
 * ring: 'active' = Moss selection ring, 'idle' = hairline, 'none' = bare circle.
 */
export function CoachAvatar({ persona, size, ring = 'none' }: { persona: AvatarPersona; size: number; ring?: 'none' | 'idle' | 'active' }) {
  const s = useThemedStyles(avatarStyles);
  const id = persona.id as string;
  const bundled = isCoachPersonaId(id) ? COACH_PORTRAITS[id as CoachPersonaId] : undefined;
  const remote = persona.clips?.portraitUrl ?? null;
  const sources = useMemo(() => coachPortraitSources(remote, Boolean(bundled)), [remote, bundled]);
  const [step, setStep] = useState(0);
  useEffect(() => setStep(0), [remote, id]);
  const source = sources[Math.min(step, sources.length - 1)]!;
  const label = `${persona.displayName}, AI coaching persona`;
  const border = ring === 'none' ? 0 : 2;
  const outer = { width: size, height: size, borderRadius: radius.pill, borderWidth: border };
  const inner = { width: size - border * 2, height: size - border * 2, borderRadius: radius.pill };
  const ringStyle = ring === 'active' ? s.ringActive : ring === 'idle' ? s.ringIdle : null;

  if (source.kind === 'initials') {
    const initials = personaInitials(persona.displayName);
    return (
      <View style={[s.frame, outer, ringStyle, s.monogram]} accessible accessibilityRole="image" accessibilityLabel={label}>
        {size >= 120 ? <Initials>{initials}</Initials> : <Small strong tone="onAccent">{initials}</Small>}
      </View>
    );
  }
  return (
    <View style={[s.frame, outer, ringStyle]} accessible accessibilityRole="image" accessibilityLabel={label}>
      <Image
        source={source.kind === 'remote' ? { uri: source.uri } : bundled!}
        style={inner}
        resizeMode="cover"
        accessibilityIgnoresInvertColors
        onError={() => setStep((n) => n + 1)}
      />
    </View>
  );
}

/**
 * The faces a member's plan includes, in one quiet row (Settings → Your plan, the coach sell section).
 * Tier 1/2 ('none') get nothing; Tier 3 and the full coach tier get the active coaches (today Cindy only).
 */
export function CoachFaceRow({ tier, personas, size = 36 }: { tier: CoachAccessTier; personas?: readonly CoachPersonaRosterItem[] | null; size?: number }) {
  const s = useThemedStyles(avatarStyles);
  const faces = visibleRosterForTier(tier, personas);
  if (faces.length === 0) return null;
  return (
    <View style={s.faceRow}>
      {faces.map((p) => <CoachAvatar key={p.id} persona={p} size={size} ring="idle" />)}
    </View>
  );
}

/** Cindy's fictional-character small print, wherever her card or call is shown (her order 4 Dec 2026). */
export function CoachCharacterNotice({ personaId, onCall = false }: { personaId: string; onCall?: boolean }) {
  if (personaId !== CINDY_PERSONA_ID) return null;
  return onCall ? <Small tone="onCallMuted">{CINDY_CHARACTER_NOTICE}</Small> : <Muted>{CINDY_CHARACTER_NOTICE}</Muted>;
}

const avatarStyles = ({ colors }: Theme) => ({
  frame: { overflow: 'hidden' as const, alignItems: 'center' as const, justifyContent: 'center' as const, borderColor: 'transparent', backgroundColor: colors.surfaceMuted },
  ringIdle: { borderColor: colors.line },
  ringActive: { borderColor: colors.accent },
  monogram: { backgroundColor: colors.accent },
  faceRow: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 8 },
});
