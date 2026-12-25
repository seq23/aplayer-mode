import { router } from 'expo-router';
import {
  Body,
  Button,
  Card,
  CardTitle,
  Label,
  Pill,
  Screen,
  Row,
  SectionTitle,
  EmptyState,
} from '../../src/components/ui';
import { useLifeGraph } from '../../src/state/lifeGraph';
import { featuresOf, radarSubtitle } from '../../src/integrations/accounts';
import { radarTag } from '../../src/content/words';
import { ReportThis } from '../../src/components/ReportThis';
import { ForwardedHeldBack } from '../../src/components/HeldBackNotice';
import { reportContent } from '../../src/api/apmApi';
import { useSession } from '../../src/state/session';
import { isStandaloneCoachUser, standaloneOsOptInCopy } from '../../src/billing/access';

export default function RadarScreen() {
  const { graph, coachAccess, productPlan } = useLifeGraph();
  const { accessToken } = useSession();
  const items = graph.radarItems.filter((item) => item.status === 'open');
  const highAttention = items.filter((item) => item.severity === 'critical' || item.severity === 'high');
  const standaloneCoach = !graph.personalOS && isStandaloneCoachUser({ entitlement: graph.entitlement, coachAccess });
  const standaloneCopy = standaloneOsOptInCopy('radar');

  return (
    <Screen
      eyebrow="Radar"
      title="What APM sees coming."
      subtitle={radarSubtitle(featuresOf(productPlan))}
    >
      {standaloneCoach ? (
        <Card tone="accent">
          <Label tone="accent">Virtual AI Coach</Label>
          <CardTitle>{standaloneCopy.title}</CardTitle>
          <Body muted>{standaloneCopy.body}</Body>
          <Button label={standaloneCopy.primaryAction} onPress={() => router.navigate('/(tabs)/apm')} />
          <Button label={standaloneCopy.secondaryAction} variant="secondary" onPress={() => router.push('/settings/plan')} />
        </Card>
      ) : null}

      {items.length ? (
        <Row wrap gap="xs">
          {highAttention.length ? <Pill tone="warning">{`${highAttention.length} important`}</Pill> : null}
          <Pill>{`${items.length} open`}</Pill>
        </Row>
      ) : null}

      <ForwardedHeldBack />

      <SectionTitle>Needs attention</SectionTitle>
      {items.length === 0 ? (
        <EmptyState icon="compass" title="Nothing slipping right now." body="Radar stays quiet until something really needs you. Connect your calendar and it watches that too." actionLabel="Connect an account" onAction={() => router.push('/settings/privacy/connections')} />
      ) : (
        items.map((item) => (
          <Card key={item.id} tone={item.severity === 'critical' || item.severity === 'high' ? 'warning' : 'default'}>
            <Pill tone={item.severity === 'critical' || item.severity === 'high' ? 'warning' : 'neutral'}>
              {radarTag(item.type, item.severity)}
            </Pill>
            <CardTitle>{item.headline}</CardTitle>
            <Body muted>{item.summary}</Body>
            {item.reasonCodes.some((code) => code.startsWith('subscription.')) ? <Pill>AI finding</Pill> : null}
            {accessToken ? <ReportThis what="item" send={(reason) => reportContent({ kind: 'radar_item', ref: item.id, reason }, accessToken)} /> : null}
            <Button
              label="Why APM saw this"
              variant="secondary"
              onPress={() => router.push({ pathname: '/radar/why', params: { id: item.id } })}
            />
          </Card>
        ))
      )}
    </Screen>
  );
}
