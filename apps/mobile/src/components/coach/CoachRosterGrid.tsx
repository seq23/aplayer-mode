import { virtualCoachCopy } from '../../content/sell';
import { View } from 'react-native';
import { COACH_AI_DISCLOSURE_LINE, type CoachAccessTier, type CoachPersonaId } from '@apm/policy';
import type { CoachPersonaRosterItem } from '../../api/apmApi';
import { radius, spacing, useThemedStyles, type Theme } from '../../theme';
import { Body, Button, Card, CardTitle, Fill, Label, LinkButton, Muted, Pill, Row, Small, Stack } from '../ui';
import { CoachAvatar, CoachCharacterNotice } from './CoachAvatar';
import { coachRosterRows, visibleRosterForTier } from './roster';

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
 *   - full_coach -> the one active coach's card while only one is active (today: Cindy Mercer,
 *                   ACTIVE_COACH_IDS); a calm 2-column grid with the Moss ring once more are added back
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

  if (tier === 'cindy_only' || visible.length === 1) {
    const cindy = visible[0]!;
    return (
      <Card tone="accent">
        <Row justify="space-between" wrap gap="xs">
          <Label tone="accent">{tier === 'cindy_only' ? 'Your Autopilot AI coach' : 'Your AI coach'}</Label>
          <Pill tone="solid">AI persona</Pill>
        </Row>
        <Row gap="sm" align="center">
          <CoachAvatar persona={cindy} size={56} ring="active" />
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
        <CoachCharacterNotice personaId={cindy.id} />
        {tier === 'cindy_only' && onExploreBundle ? (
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
        <Pill>{`${visible.length} AI personas · switch anytime`}</Pill>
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
                  <Row justify="space-between" align="flex-start" gap="xs" wrap>
                    <CoachAvatar persona={persona} size={56} ring={active ? 'active' : 'idle'} />
                    {active ? <Pill tone="solid">Active</Pill> : <Pill>AI</Pill>}
                  </Row>
                  <CardTitle>{persona.displayName}</CardTitle>
                  <Small tone="inkMuted">{persona.tagline}</Small>
                  <CoachCharacterNotice personaId={persona.id} />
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
});
