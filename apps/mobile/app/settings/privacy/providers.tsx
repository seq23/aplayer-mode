import { useEffect, useState } from 'react';
import { View } from 'react-native';
import {
  Body,
  Card,
  CardTitle,
  ErrorState,
  KeyValue,
  Pill,
  Screen,
  SectionTitle,
  uiStyles,
} from '../../../src/components/ui';
import { fetchMediaProviders, fetchModelRoutes, type MediaProviderPolicyView } from '../../../src/api/apmApi';
import { useSession } from '../../../src/state/session';
import { plainError } from '../../../src/api/errors';

interface RouteView {
  route_id?: string;
  model_id?: string;
  provider_id?: string;
  status?: string;
  cost_class?: string;
  capabilities?: string[];
  data_classes_allowed?: string[];
  training_allowed?: boolean;
  retention?: string;
  policy_notes?: string;
  last_policy_reviewed_at?: string;
  last_eval_run_at?: string | null;
}

export default function ProvidersScreen() {
  const { accessToken } = useSession();
  const [routes, setRoutes] = useState<RouteView[]>([]);
  const [mediaProviders, setMediaProviders] = useState<MediaProviderPolicyView[]>([]);
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!accessToken) return;
    let active = true;
    void Promise.all([
      fetchModelRoutes(accessToken),
      fetchMediaProviders(accessToken).catch(() => ({ providers: [] })),
    ])
      .then(([routeResult, mediaResult]) => {
        if (!active) return;
        setRoutes(routeResult.routes as RouteView[]);
        setMediaProviders(mediaResult.providers);
      })
      .catch((cause: unknown) => {
        if (active) setError(plainError(cause, 'Unable to load the current model registry.'));
      });
    return () => { active = false; };
  }, [accessToken]);

  return (
    <Screen
      title="Current AI processing routes."
      subtitle="This page is backed by APM's server model and media provider registry. Candidate and restricted routes are shown for transparency but cannot process private data unless they are explicitly approved."
    >
      <Card tone="accent">
        <View style={uiStyles.row}><Pill tone="success">Private-data rule</Pill></View>
        <CardTitle>Private APM data requires an approved no-training route.</CardTitle>
        <Body muted>For private-life data, the privacy gateway also requires zero-data-retention eligibility and disables unauthorized provider fallback.</Body>
      </Card>

      {error ? <ErrorState message={error} /> : null}

      <SectionTitle>Voice & video coaching providers</SectionTitle>
      <View style={uiStyles.stack}>
        {/* Named for everyone, whatever their plan: the welcome screen and the account panel send people here. */}
        <Card>
          <CardTitle>ElevenLabs and Tavus</CardTitle>
          <Body muted>ElevenLabs makes coach voice notes and carries live voice calls. Tavus carries live video calls. On a call they receive the coaching context for that call (your north star, hard boundaries, current focus and active tracks), what you say, and on video your camera picture. Voice notes send the coach's reply text. They may keep call data, such as recordings and transcripts, under their own policies.</Body>
        </Card>
        {mediaProviders.length ? mediaProviders.map((provider) => (
          <Card key={provider.provider_id}>
            <View style={uiStyles.row}>
              <CardTitle>{provider.display_name}</CardTitle>
              <Pill tone={provider.training_allowed === false ? 'success' : 'warning'}>
                {provider.training_allowed === false ? 'No training' : provider.training_allowed ? 'Training allowed' : 'Training not confirmed'}
              </Pill>
            </View>
            <KeyValue label="Purposes" value={(provider.purposes ?? []).join(', ') || 'Not recorded'} />
            <KeyValue label="Data classes" value={(provider.data_classes_allowed ?? []).join(', ') || 'None'} />
            <KeyValue label="Public-model training permitted" value={provider.training_allowed === false ? 'No' : provider.training_allowed ? 'Yes' : 'Not confirmed by the vendor'} />
            <KeyValue label="Retention" value={mediaRetentionLabel(provider.retention)} />
            <KeyValue label="Last privacy review" value={provider.last_policy_reviewed_at || 'Not recorded'} />
            {provider.policy_notes ? <Body muted>{provider.policy_notes}</Body> : null}
          </Card>
        )) : null}
      </View>

      <SectionTitle>Live model registry</SectionTitle>
      <View style={uiStyles.stack}>
        {routes.length ? routes.map((route) => (
          <Card key={route.route_id ?? `${route.provider_id}-${route.model_id}`}>
            <View style={uiStyles.row}>
              <CardTitle>{route.model_id ?? 'Unknown model'}</CardTitle>
              <Pill tone={route.status === 'approved' ? 'success' : undefined}>{route.status ?? 'unknown'}</Pill>
            </View>
            <KeyValue label="Provider route" value={route.provider_id ?? 'Unknown'} />
            <KeyValue label="Cost class" value={route.cost_class ?? 'Unknown'} />
            <KeyValue label="Capabilities" value={(route.capabilities ?? []).join(', ') || 'Not recorded'} />
            <KeyValue label="Private-data classes" value={(route.data_classes_allowed ?? []).join(', ') || 'None'} />
            <KeyValue label="Public-model training permitted" value={route.training_allowed ? 'Yes' : 'No'} />
            <KeyValue label="Retention" value={route.retention ?? 'Unknown'} />
            <KeyValue label="Last privacy review" value={route.last_policy_reviewed_at ?? 'Not recorded'} />
            <KeyValue label="Last quality eval" value={route.last_eval_run_at ?? 'Not yet evaluated'} />
            {route.policy_notes ? <Body muted>{route.policy_notes}</Body> : null}
          </Card>
        )) : <Card><Body muted>No routes are currently visible to this account.</Body></Card>}
      </View>

      <Card tone="warning">
        <CardTitle>$0 does not override privacy.</CardTitle>
        <Body>A free endpoint becomes eligible only after its exact provider route passes APM privacy policy and task-specific quality evaluation.</Body>
      </Card>
    </Screen>
  );
}

/** Plain words for a media vendor's retention value; an unknown value is shown as it is. */
function mediaRetentionLabel(retention: string | undefined): string {
  if (!retention) return 'Unknown';
  if (retention === 'vendor_policy') return "The vendor's own retention policy";
  if (retention === '30d_user_r2') return 'Your private storage, deleted after 30 days';
  if (retention === 'zero') return 'Not kept';
  return retention;
}
