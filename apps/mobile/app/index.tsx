import { Redirect } from 'expo-router';
import { useState } from 'react';
import { SavedToday } from '../src/components/SavedToday';
import { Body, Button, Card, CardTitle, LoadingState, Screen } from '../src/components/ui';
import { savedPlan } from '../src/state/keptCopy';
import { useLifeGraph } from '../src/state/lifeGraph';
import { useSession } from '../src/state/session';
import { useIntake } from '../src/intake/store';
import { landingRouteFor } from '../src/billing/access';

/**
 * Where the app opens: an installed OS → Today; a standalone Virtual AI Coach
 * subscriber → Coach (bypassing OS intake & OS paywall); an unfinished setup →
 * the next unanswered question; otherwise the welcome page.
 */
export default function Index() {
  const { status, user } = useSession();
  const { graph, coachAccess, syncStatus, syncError, refresh } = useLifeGraph();
  const { draft } = useIntake();
  // With no connection a retry fails at once and this screen comes back unchanged, so it says it tried.
  const [retried, setRetried] = useState(false);
  const started = Object.keys(draft.answers).length > 0;
  // An OS installed from this phone: setup is finished, so an outage must never reopen it (docs/35 E1).
  const installedHere = draft.installedVersion !== undefined && draft.installedVersion !== null;

  if (status === 'loading' || (status === 'signed_in' && (syncStatus === 'idle' || syncStatus === 'loading'))) {
    return <Screen fullBleed eyebrow="A Player Mode" title="Opening your APM…"><LoadingState label="Opening your APM" /><SavedToday owner={user?.id} after={2_500} /></Screen>;
  }

  if (status === 'signed_in' && syncStatus === 'error' && (!started || installedHere || savedPlan(user?.id))) {
    return (
      <Screen fullBleed eyebrow="A Player Mode" title="We couldn't reach your APM yet.">
        <Card tone="warning">
          <CardTitle>Everything on this phone is safe.</CardTitle>
          <Body muted>{syncError?.includes('configured') ? 'Setup isn\'t finished on this build.' : 'Check your connection and try again.'}</Body>
        </Card>
        <Button label="Try again" onPress={() => { setRetried(true); void refresh().catch(() => undefined); }} />
        {retried ? <Body muted>{'We tried again and still couldn\'t reach it.'}</Body> : null}
        <SavedToday owner={user?.id} />
      </Screen>
    );
  }

  const target = landingRouteFor({
    signedIn: status === 'signed_in',
    hasPersonalOS: Boolean(graph.personalOS),
    startedIntake: started,
    entitlement: graph.entitlement,
    coachAccess,
  });
  return <Redirect href={target} />;
}
