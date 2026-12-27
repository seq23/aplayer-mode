import { useCallback, useState } from 'react';
import { Redirect } from 'expo-router';
import { Body, Button, Card, CardTitle, KeyValue, Label, Muted, Screen } from '../../src/components/ui';
import { fetchWebBillingPortal, type ProductPlanResponse } from '../../src/api/apmApi';
import { PlanChoice } from '../../src/billing/PlanChoice';
import { CoachFaceRow } from '../../src/components/coach/CoachAvatar';
import { billingPeriodWords, coachDuplicateBillingCopy, storeManageUrl } from '../../src/billing/catalog';
import { appDistribution, billingAvailability, managementUrl } from '../../src/billing/purchases';
import { webCheckoutAllowed } from '../../src/billing/distribution';
import { openExternal } from '../../src/links/external';
import { idlePlanLine, planWaitingWords } from '../../src/content/words';
import { PLAN_SCREEN } from '../../src/content/sell';
import { PLAN_STATUS_WORDS as STATUS_WORDS } from '../../src/billing/planSummary';
import { useSession } from '../../src/state/session';
import { CINDY_CHARACTER_NOTICE, COACH_AI_DISCLOSURE_LINE } from '@apm/policy';
import { TryAgain, useTryAgain } from '../../src/components/tryAgain';

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

/** Settings → Your plan: the current plan, Virtual AI Coach allowance, and the shared plan choice (src/billing/PlanChoice). No placeholder products (App Review 2.1). */
export default function PlanScreen() {
  const { status, accessToken } = useSession();
  const [product, setProduct] = useState<ProductPlanResponse>();
  const onProduct = useCallback((next: ProductPlanResponse) => setProduct(next), []);
  // The plan answer that never came: said on the top card, with the way to ask again.
  const [planError, setPlanError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const retry = useTryAgain(Boolean(product?.entitlement));

  const entitlement = product?.entitlement;
  const billing = product?.billing ?? null;
  const coachAccess = product?.coachAccess;
  const duplicateCopy = coachDuplicateBillingCopy(coachAccess?.coachAddon?.store ?? billing?.store);

  const openManageSubscriptions = async () => {
    const channel = coachAccess?.coachAddon?.store ?? billing?.store;
    if (channel === 'web') {
      if (!webCheckoutAllowed(appDistribution())) return;
      const portal = accessToken ? await fetchWebBillingPortal(accessToken).catch(() => undefined) : undefined;
      if (portal?.url) await openExternal({ kind: 'web', url: portal.url });
      return;
    }
    const availability = billingAvailability();
    const target = (availability.available ? await managementUrl() : undefined)
      ?? storeManageUrl(channel === 'google_play' ? 'google_play' : 'app_store');
    await openExternal({ kind: 'web', url: target });
  };

  // Signed out: the guard the tabs use. `next` brings her back to this screen after she signs in.
  if (status === 'loading') return null;
  if (status !== 'signed_in') return <Redirect href={{ pathname: '/welcome', params: { next: 'plan' } }} />;

  return (
    <Screen title={PLAN_SCREEN.title} subtitle={PLAN_SCREEN.plate}>
      {coachAccess?.duplicateWarning ? (
        <Card tone="warning">
          <Label tone="warning">Action recommended</Label>
          <CardTitle>{duplicateCopy.title}</CardTitle>
          <Body>{duplicateCopy.body}</Body>
          <Button label={duplicateCopy.action} variant="secondary" onPress={() => void openManageSubscriptions()} />
        </Card>
      ) : null}

      <Card tone="accent">
        <CardTitle>{entitlement?.displayName ?? planWaitingWords(Boolean(planError))}</CardTitle>
        {!entitlement && planError ? (
          <>
            <Body>{planError}</Body>
            <TryAgain retry={retry} variant="secondary" onPress={() => { setPlanError(undefined); setAttempt((n) => n + 1); }} />
          </>
        ) : null}
        {entitlement ? (
          <>
            {entitlement.hasPlan === false ? null : <KeyValue label="Status" value={STATUS_WORDS[entitlement.status] ?? 'Not active'} />}
            {billing ? (
              <>
                <KeyValue label="Billing" value={`${billingPeriodWords(billing.period)} · ${billing.store === 'app_store' ? 'App Store' : billing.store === 'google_play' ? 'Google Play' : 'Card'}${billing.founding ? ' · Founding Member price' : ''}`} />
                <KeyValue label={billing.renews ? 'Renews' : 'Access until'} value={formatDate(billing.periodEnd)} />
                {billing.cancelAtPeriodEnd ? <Body muted>Auto-renew is off. You keep access until the end of the period you paid for.</Body> : null}
                {billing.billingIssue ? <Body>The payment could not renew your subscription. Update your payment method in {billing.store === 'app_store' ? 'your App Store account' : billing.store === 'google_play' ? 'Google Play' : 'Manage subscription'} to keep access.</Body> : null}
                {billing.pendingPlan ? <Body muted>Changes to {product?.plans.find((plan) => plan.plan === billing.pendingPlan)?.displayName ?? product?.coachPlans?.find((plan) => plan.plan === billing.pendingPlan)?.displayName ?? billing.pendingPlan} at your next renewal.</Body> : null}
              </>
            ) : null}
            {idlePlanLine(entitlement) === undefined ? (
              <>
                <KeyValue label="The most APM may do on its own" value={entitlement.maxAutonomyLabel} />
                <Body muted>{entitlement.promise}</Body>
              </>
            ) : idlePlanLine(entitlement) ? <Body>{idlePlanLine(entitlement)}</Body> : null}
          </>
        ) : null}
      </Card>

      {coachAccess && coachAccess.tier !== 'none' ? (
        <Card>
          <Label tone="accent">Virtual AI Coach</Label>
          <CardTitle>
            {coachAccess.tier === 'full_coach'
              ? (coachAccess.standalone ? 'Cindy Mercer (Virtual AI Coach)' : 'Cindy Mercer (Autopilot + Virtual AI Coach)')
              : 'Cindy Mercer (included with Autopilot)'}
          </CardTitle>
          <CoachFaceRow tier={coachAccess.tier} />
          {coachAccess.liveCalls === true ? (
            <KeyValue
              label="Live voice minutes left this month"
              value={`${Math.floor(Math.max(0, coachAccess.liveVoiceSecondsRemaining) / 60)} min`}
            />
          ) : null}
          {coachAccess.videoRecaps === true ? (
            <KeyValue
              label="Video recaps left this month"
              value={`${Math.max(0, coachAccess.dynamicClipsRemaining)} clips`}
            />
          ) : null}
          <KeyValue
            label="Voice notes left today"
            value={`${Math.max(0, coachAccess.voiceNotesRemainingToday)}`}
          />
          {coachAccess.coachAddon ? (
            <>
              <KeyValue
                label="Coach add-on billing"
                value={`${billingPeriodWords(coachAccess.coachAddon.period)} · ${coachAccess.coachAddon.store === 'app_store' ? 'App Store' : coachAccess.coachAddon.store === 'google_play' ? 'Google Play' : 'Card'}`}
              />
              <KeyValue
                label={coachAccess.coachAddon.renews ? 'Coach add-on renews' : 'Coach add-on until'}
                value={formatDate(coachAccess.coachAddon.periodEnd)}
              />
            </>
          ) : null}
          <Muted>{COACH_AI_DISCLOSURE_LINE}</Muted>
          <Muted>{CINDY_CHARACTER_NOTICE}</Muted>
        </Card>
      ) : null}

      <PlanChoice key={attempt} onProduct={onProduct} onLoadFailed={setPlanError} />

    </Screen>
  );
}
