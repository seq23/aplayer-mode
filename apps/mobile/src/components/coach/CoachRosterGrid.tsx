import { virtualCoachCopy } from '../../content/sell';
import { Image, View } from 'react-native';
import { COACH_AI_DISCLOSURE_LINE, type CoachAccessTier, type CoachPersonaId } from '@apm/policy';
import type { CoachPersonaRosterItem } from '../../api/apmApi';
import { radius, spacing, useThemedStyles, type Theme } from '../../theme';
import { Body, Button, Card, CardTitle, Fill, Label, LinkButton, Muted, Pill, Row, Small, Stack } from '../ui';
import { coachRosterRows, personaInitials, visibleRosterForTier } from './roster';

export interface CoachRosterGridProps {
  tier: CoachAccessTier;
  personas?: readonly CoachPersonaRosterItem[];
  activePersonaId: CoachPersonaId | null;
  busyPersonaId?: CoachPersonaId;
  onSelectPersona: (personaId: CoachPersonaId) => void;
  onPreviewIntro?: (persona: CoachPersonaRosterItem) => void;
  onExploreBundle?: () => void;
  /** Server switch: live minutes are offered only while live calls are on. */
  liveCalls?: boolean;
}

/**
 * Virtual AI Coach selector (docs/39 §3):
 *   - none       -> renders nothing (Tier 1/2 never see coach portraits or previews)
 *   - cindy_only -> renders ONLY Cindy Mercer + one calm link to Bundle
 *   - full_coach -> calm 2x3 grid of all 6 AI coaches with active Moss ring & intro preview
 */
export function CoachRosterGrid({
  tier,
  personas,
  activePersonaId,
  busyPersonaId,
  onSelectPersona,
  onPreviewIntro,
  onExploreBundle,
  liveCalls = false,
}: CoachRosterGridProps) {
  const s = useThemedStyles(rosterStyles);
  const visible = visibleRosterForTier(tier, personas);

  if (tier === 'none' || visible.length === 0) return null;

  if (tier === 'cindy_only') {
    const cindy = visible[0]!;
    return (
      <Card tone="accent">
        <Row justify="space-between" wrap gap="xs">
          <Label tone="accent">Your Autopilot AI coach</Label>
          <Pill tone="solid">AI persona</Pill>
        </Row>
        <Row gap="sm" align="center">
          <CoachPortrait persona={cindy} active />
          <Fill>
            <CardTitle>{cindy.displayName}</CardTitle>
            <Small tone="inkMuted">{cindy.tagline}</Small>
          </Fill>
        </Row>
        <Body muted>{cindy.coachingEdge}</Body>
        {cindy.clips?.introUrl && onPreviewIntro ? (
          <Button
            label="Watch intro clip"
            icon="play-circle"
            variant="secondary"
            onPress={() => onPreviewIntro(cindy)}
          />
        ) : null}
        <Muted>{cindy.aiDisclosureLine || COACH_AI_DISCLOSURE_LINE}</Muted>
        {onExploreBundle ? (
          <LinkButton
            label={virtualCoachCopy({ liveCalls, videoRecaps: false }).bundleLink}
            onPress={onExploreBundle}
          />
        ) : null}
      </Card>
    );
  }

  const rows = coachRosterRows(visible);

  return (
    <Stack gap="sm">
      <Row justify="space-between" wrap gap="xs">
        <Label tone="accent">Choose your AI coach</Label>
        <Pill>6 AI personas · switch anytime</Pill>
      </Row>
      <Muted>{COACH_AI_DISCLOSURE_LINE}</Muted>
      {rows.map((pair, rowIndex) => (
        <View key={`row-${rowIndex}`} style={s.gridRow}>
          {pair.map((persona) => {
            const active = persona.id === activePersonaId;
            const saving = busyPersonaId === persona.id;
            return (
              <View key={persona.id} style={[s.cell, active && s.cellActive]}>
                <Stack gap="xs">
                  <Row justify="space-between" align="flex-start" gap="xs">
                    <CoachPortrait persona={persona} active={active} />
                    {active ? <Pill tone="solid">Active</Pill> : <Pill>AI</Pill>}
                  </Row>
                  <CardTitle>{persona.displayName}</CardTitle>
                  <Small tone="inkMuted">{persona.tagline}</Small>
                  <Stack gap="xxs">
                    {!active ? (
                      <Button
                        label={saving ? 'Switching…' : 'Select'}
                        variant="secondary"
                        busy={saving}
                        disabled={Boolean(busyPersonaId)}
                        accessibilityLabel={`Select ${persona.displayName}, AI coaching persona`}
                        onPress={() => onSelectPersona(persona.id)}
                      />
                    ) : null}
                    {persona.clips?.introUrl && onPreviewIntro ? (
                      <LinkButton
                        label="Watch intro"
                        accessibilityLabel={`Watch intro clip for ${persona.displayName}`}
                        onPress={() => onPreviewIntro(persona)}
                      />
                    ) : null}
                  </Stack>
                </Stack>
              </View>
            );
          })}
        </View>
      ))}
    </Stack>
  );
}

function CoachPortrait({ persona, active }: { persona: CoachPersonaRosterItem; active: boolean }) {
  const s = useThemedStyles(rosterStyles);
  const portraitUrl = persona.clips?.portraitUrl;
  if (portraitUrl) {
    return (
      <View style={[s.portraitRing, active && s.portraitRingActive]}>
        <Image
          source={{ uri: portraitUrl }}
          style={s.portraitImage}
          accessibilityLabel={`${persona.displayName}, AI coaching persona`}
        />
      </View>
    );
  }
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${persona.displayName}, AI coaching persona`}
      style={[s.portraitRing, active && s.portraitRingActive, s.monogram]}
    >
      <Small strong tone={active ? 'onAccent' : 'ink'}>{personaInitials(persona.displayName)}</Small>
    </View>
  );
}

const rosterStyles = ({ colors }: Theme) => ({
  gridRow: {
    flexDirection: 'row' as const,
    gap: spacing.sm,
  },
  cell: {
    flex: 1,
    minWidth: 0,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderColor: colors.line,
    padding: spacing.md,
  },
  cellActive: {
    backgroundColor: colors.accentSoft,
    borderColor: colors.accent,
    borderWidth: 2,
  },
  portraitRing: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    borderWidth: 2,
    borderColor: colors.line,
    overflow: 'hidden' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  portraitRingActive: {
    borderColor: colors.accent,
  },
  portraitImage: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
  },
  monogram: {
    backgroundColor: colors.surfaceMuted,
  },
});
