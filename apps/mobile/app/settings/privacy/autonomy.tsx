import { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import type { AutonomyLevel } from '@apm/domain';
import {
  Body,
  Button,
  Card,
  CardTitle,
  ErrorState,
  Flow,
  KeyValue,
  Pill,
  Screen,
  SectionTitle,
  uiStyles,
} from '../../../src/components/ui';
import { setPermission } from '../../../src/api/apmApi';
import { useLifeGraph } from '../../../src/state/lifeGraph';
import { featuresOf } from '../../../src/integrations/accounts';
import { useSession } from '../../../src/state/session';
import { plainError } from '../../../src/api/errors';

const labels: Record<AutonomyLevel, string> = {
  0: 'Observe',
  1: 'Remind',
  2: 'Recommend',
  3: 'Prepare',
  4: 'Approve & execute',
  5: 'Autopilot',
};

const controls = [
  { domain: 'calendar', actionType: 'event_write', title: 'Calendar changes' },
  { domain: 'email', actionType: 'send', title: 'Email sending' },
  { domain: 'life_graph', actionType: 'plan_logistics', title: 'Goal checklists and task moves' },
  { domain: 'routine', actionType: 'schedule', title: 'Routine scheduling' },
] as const;

function planCeiling(plan: string | undefined, status: string | undefined): AutonomyLevel {
  if (status !== 'active' && status !== 'trialing') return 0;
  if (plan === 'autopilot' || plan === 'household') return 5;
  if (plan === 'life_os') return 4;
  if (plan === 'beta' || plan === 'chief_of_staff') return 3;
  return 0;
}

export default function AutonomyScreen() {
  const { graph, refresh, productPlan } = useLifeGraph();
  const { emailActions } = featuresOf(productPlan);
  // Email sending is offered only while it can happen; a level she already gave stays, to reduce.
  const shown = controls.filter((control) => control.domain !== 'email' || emailActions
    || graph.permissions.some((item) => item.domain === 'email' && item.enabled && item.autonomyLevel > 0));
  const { accessToken } = useSession();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const ceiling = planCeiling(graph.entitlement?.plan, graph.entitlement?.status);

  const change = async (domain: string, actionType: string, level: AutonomyLevel) => {
    if (!accessToken || busy) return;
    const key = `${domain}:${actionType}`;
    setBusy(key);
    setError(undefined);
    try {
      await setPermission(domain, actionType, level, accessToken);
      await refresh();
    } catch (cause) {
      setError(plainError(cause, 'Unable to update permission.'));
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <Screen
      title="APM never grants itself authority."
      subtitle="A subscription can make a capability available. You still decide whether APM may use it in each part of your life."
    >
      <Card tone="accent">
        <Flow steps={['Observe','Remind','Recommend','Prepare','Approve & execute','Autopilot']} />
      </Card>

      {error ? <ErrorState message={error} /> : null}

      {/* Signed out: a level can only be changed on your account, so the levels show without buttons
          that would do nothing, and sign-in is offered (tap-through 27 Nov 2026). */}
      {!accessToken ? (
        <Card tone="warning">
          <CardTitle>You are not signed in</CardTitle>
          <Body muted>Sign in to change what APM may do in each part of your life.</Body>
          <Button label="Sign in" onPress={() => router.push('/account')} />
        </Card>
      ) : null}

      <SectionTitle>What APM may do</SectionTitle>
      <View style={uiStyles.stack}>
        {shown.map((control) => {
          const key = `${control.domain}:${control.actionType}`;
          const permission = graph.permissions.find((item) => item.domain === control.domain && item.actionType === control.actionType);
          const current = (permission?.enabled ? permission.autonomyLevel : 0) as AutonomyLevel;
          const lower = Math.min(ceiling, Math.max(0, current - 1)) as AutonomyLevel;
          const limit = control.domain === 'life_graph' ? Math.min(ceiling, 4) : ceiling;
          const higher = Math.min(limit, current + 1) as AutonomyLevel;
          return (
            <Card key={key}>
              <View style={uiStyles.row}>
                <CardTitle>{control.title}</CardTitle>
                <Pill>{labels[current]}</Pill>
              </View>
              <KeyValue label="Right now" value={labels[current]} />
              <KeyValue label="The most your plan allows" value={labels[limit as AutonomyLevel]} />
              <Body muted>APM moves up only when you raise it here. With Approve & execute it still asks you before each action. With Autopilot it may act without asking each time, inside the limits you set, until you take that back.</Body>
              {/* Only a real change is offered: at Observe there is nothing lower to reduce to. */}
              {accessToken && lower < current ? <Button label={busy === key ? 'Saving…' : `Reduce to ${labels[lower]}`} variant="secondary" onPress={() => void change(control.domain, control.actionType, lower)} /> : null}
              {control.domain === 'email' && !emailActions ? <Body muted>Nothing is emailed for you under this setting. You can reduce it any time.</Body> : null}
              {accessToken && current < limit && (control.domain !== 'email' || emailActions) ? <Button label={busy === key ? 'Saving…' : `Increase to ${labels[higher]}`} onPress={() => void change(control.domain, control.actionType, higher)} /> : null}
            </Card>
          );
        })}
      </View>

      <Card tone="warning">
        <CardTitle>Locked rule</CardTitle>
        <Body>Repeated approvals, ordinary usage, or upgrading a subscription never silently raises a permission. Standing authority must be explicit and revocable.</Body>
      </Card>
    </Screen>
  );
}
