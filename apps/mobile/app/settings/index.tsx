import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { Body, Button, Card, CardTitle, ChoiceRow, ErrorState, KeyValue, ListRow, Muted, Screen, SectionTitle, TextField, Toast } from '../../src/components/ui';
import { useTheme, type SchemePreference } from '../../src/theme';
import { useSession } from '../../src/state/session';
import { useLifeGraph } from '../../src/state/lifeGraph';
import { CINDY_CHARACTER_NOTICE, CRISIS_PAGE_URL, PLAN_PRICES } from '@apm/policy';
import { planWaitingWords } from '../../src/content/words';
import { fetchProductPlan, requestDeletion, type ProductPlanResponse } from '../../src/api/apmApi';
import { planSummary } from '../../src/billing/planSummary';
import { plainError } from '../../src/api/errors';
import { UNAVAILABLE_COPY, billingAvailability, restoreStorePurchases } from '../../src/billing/purchases';
import { WEB_CHECKOUT_COPY } from '../../src/billing/webCheckout';
import { openExternal } from '../../src/links/external';
import { LEGAL_LINKS } from '../../src/links/legal';
import { TrustLine } from '../../src/billing/TrustLine';
import { forgetPartnerRef } from '../../src/billing/partnerRef';
import { clearKept } from '../../src/state/keptCopy';


/** Her plan by its ONE display name (ADR-0006); never retyped here. */
const PAID_KEYS = ['chief_of_staff', 'life_os', 'autopilot'] as const;
function planTitle(plan: string | undefined, usable: boolean): string {
  if (!usable || !plan || !(PAID_KEYS as readonly string[]).includes(plan)) return 'No plan yet';
  return PLAN_PRICES[plan as (typeof PAID_KEYS)[number]].displayName;
}

export default function SettingsScreen() {
  const { user, status, accessToken, signOut, updateName, isAnonymous } = useSession();
  // A plan never saved to an account lives only on this phone: signing out would lose it.
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const { refresh, graph } = useLifeGraph();
  const entitlement = graph.entitlement;
  const usable = entitlement?.status === 'active' || entitlement?.status === 'trialing';
  const [busy, setBusy] = useState<'restore' | 'delete' | 'signout' | 'name'>();
  // Your name: the one Today greets you with (identity.displayName), editable here.
  const [nameDraft, setNameDraft] = useState<string>();
  const shownName = nameDraft ?? graph.identity.displayName ?? '';
  const saveName = async () => {
    if (busy || !shownName.trim()) return;
    setBusy('name'); setError(undefined);
    try { await updateName(shownName); await refresh().catch(() => undefined); setNameDraft(undefined); setNotice('Saved. APM will use this name.'); }
    catch (cause) { setError(plainError(cause, 'Your name did not save. Try again.')); }
    finally { setBusy(undefined); }
  };
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { preference, setPreference } = useTheme();
  // The plan line reads the SAME source as Settings → Your plan (GET /v1/product/plan).
  const [product, setProduct] = useState<ProductPlanResponse>();
  const [planUnread, setPlanUnread] = useState(false);
  useEffect(() => {
    if (status !== 'signed_in' || !accessToken) return;
    let active = true;
    setPlanUnread(false);
    fetchProductPlan(accessToken).then((next) => { if (active) setProduct(next); }).catch(() => { if (active) setPlanUnread(true); });
    return () => { active = false; };
  }, [status, accessToken]);

  const handleSignOut = async () => {
    if (busy) return;
    setBusy('signout'); setError(undefined);
    try { await signOut(); router.replace('/welcome'); }
    catch (cause) { setError(plainError(cause, 'Sign-out did not finish. Try again.')); }
    finally { setBusy(undefined); }
  };

  // Restore Purchases lives here as well as on the paywall (App Review 3.1.1).
  const restore = async () => {
    if (busy) return;
    const availability = billingAvailability();
    // Web / sideload: card subscriptions follow the account; there is no store to restore from.
    if (!availability.available) { setNotice(availability.reason === 'web' || availability.reason === 'sideload' ? WEB_CHECKOUT_COPY.restore : UNAVAILABLE_COPY[availability.reason]); return; }
    setBusy('restore'); setError(undefined); setNotice(undefined);
    try {
      await restoreStorePurchases();
      await refresh().catch(() => undefined);
      setNotice('Restore sent to the store. Any active subscription shows under Your plan as soon as the store confirms it.');
    } catch (cause) { setError(plainError(cause, 'Restore did not finish. Try again.')); }
    finally { setBusy(undefined); }
  };

  // Account deletion in two taps from Settings: "Delete my account", then "Delete everything".
  // It calls the real data-rights delete (POST /v1/privacy/delete), then signs out.
  const deleteAccount = async () => {
    if (busy || !accessToken) return;
    setBusy('delete'); setError(undefined);
    try {
      await requestDeletion(accessToken);
      forgetPartnerRef();
      clearKept();
      await signOut().catch(() => undefined);
      router.replace({ pathname: '/welcome', params: { deleted: '1' } });
    } catch (cause) { setError(plainError(cause, 'Deletion was not requested. Check your connection and try again.')); }
    finally { setBusy(undefined); }
  };

  return (
    <Screen title="Your A Player Mode." subtitle="What APM knows, what it may do, and your plan.">
      {error ? <ErrorState message={error} /> : null}
      <Toast message={notice} />

      {status !== 'signed_in' ? (
        <Card tone="warning">
          <CardTitle>You are not signed in</CardTitle>
          <Body muted>Sign in to see your plan, your data and your settings.</Body>
          <Button label="Sign in" onPress={() => router.push('/account')} />
        </Card>
      ) : null}

      <SectionTitle>Your plan</SectionTitle>
      {status === 'signed_in' ? (
        <ListRow icon="credit-card" title={planSummary(product?.entitlement) ?? planWaitingWords(planUnread)} detail={!product && planUnread ? 'Open it to try again.' : 'See your plan, billing and renewal.'} onPress={() => router.push('/settings/plan')} />
      ) : null}
      <Card>
        <CardTitle>{planTitle(entitlement?.plan, usable)}</CardTitle>
        <Body muted>{usable ? 'Change how much APM carries, or manage your subscription.' : 'Pick how much APM carries for you.'}</Body>
        <Button label={usable ? 'Change plan' : 'See plans'} onPress={() => router.push('/settings/plan')} />
        <Button label={busy === 'restore' ? 'Restoring…' : 'Restore purchases'} variant="secondary" busy={busy === 'restore'} onPress={() => restore()} />
      </Card>

      {status === 'signed_in' ? (
        <>
          <SectionTitle>Your name</SectionTitle>
          <Card>
            <Muted>What APM calls you on Today.</Muted>
            <TextField accessibilityLabel="Your first name" value={shownName} onChangeText={setNameDraft} autoComplete="given-name" textContentType="givenName" placeholder="First name" />
            <Button label={busy === 'name' ? 'Saving…' : 'Save name'} busy={busy === 'name'} disabled={!shownName.trim() || shownName.trim() === (graph.identity.displayName ?? '')} onPress={() => void saveName()} />
          </Card>
        </>
      ) : null}

      <SectionTitle>Appearance</SectionTitle>
      <Card>
        <CardTitle>Light or dark</CardTitle>
        <Muted>System follows your phone's setting.</Muted>
        <ChoiceRow<SchemePreference> options={[{ id: 'system', label: 'System' }, { id: 'light', label: 'Light' }, { id: 'dark', label: 'Dark' }]} value={preference} onChange={setPreference} />
      </Card>

      <SectionTitle>Trust & control</SectionTitle>
      <ListRow icon="shield" title="Privacy & AI" detail="What APM knows, how AI is used, export or delete." onPress={() => router.push('/settings/privacy')} />
      <ListRow icon="bell" title="Notifications" detail="Your morning plan, approvals and urgent heads-ups. Nothing else." onPress={() => router.push('/settings/notifications')} />
      <ListRow icon="life-buoy" title="How we handle a crisis" detail="If you are in crisis, call or text 988 (US)." onPress={() => void openExternal({ kind: 'web', url: CRISIS_PAGE_URL })} />
      <TrustLine />

      <SectionTitle>Legal</SectionTitle>
      {LEGAL_LINKS.map((link) => (
        <ListRow key={link.url} icon={link.icon} title={link.title} detail={link.detail} onPress={() => void openExternal({ kind: 'web', url: link.url })} />
      ))}
      <Muted>{CINDY_CHARACTER_NOTICE}</Muted>

      {status === 'signed_in' ? <>
        <SectionTitle>Coaching</SectionTitle>
        <ListRow icon="message-circle" title="Coaching context" detail="Review or update what Cindy remembers." onPress={() => router.push('/settings/coaching')} />
        <ListRow icon="sliders" title="Selling role" detail={graph.salesRoleEnabled ? 'On · Where your next sale comes from is shown in Coach.' : 'Off · Turn on only if you have a sales goal.'} onPress={() => router.push('/next-sale')} />
      </> : null}

      <SectionTitle>Life</SectionTitle>
      <ListRow icon="tool" title="Change my plan" detail="Change your morning, rules or Tracks without redoing setup." onPress={() => router.push('/settings/os')} />
      <ListRow icon="edit-3" title="Diary" detail="Jot something down. No coaching." onPress={() => router.push('/diary')} />
      <ListRow icon="bar-chart-2" title="Weekly debrief" detail="A five-minute look back at your week." onPress={() => router.push('/review')} />
      <ListRow icon="home" title="Life areas" detail="Birthdays, bills, appointments and the rest of life admin." onPress={() => router.push('/settings/life')} />
      <ListRow icon="zap" title="Autopilot" detail="Routine work APM may do inside rules you set. Never money or health." onPress={() => router.push('/settings/autopilot')} />

      {status === 'signed_in' ? (
        <>
          <SectionTitle>Account</SectionTitle>
          {isAnonymous ? (
            <Card tone="warning">
              <CardTitle>Not saved yet</CardTitle>
              <Body>Your plan is only on this phone. Save it to an account so a lost phone or a sign-out never loses it.</Body>
              <Button label="Save my plan" onPress={() => router.push('/account')} />
              {!confirmSignOut ? (
                <Button label="Sign out" variant="secondary" onPress={() => setConfirmSignOut(true)} />
              ) : (
                <>
                  <Body strong>Sign out without saving? Your plan and answers on this phone are lost.</Body>
                  <Button label={busy === 'signout' ? 'Signing out…' : 'Sign out and lose my plan'} variant="danger" busy={busy === 'signout'} onPress={() => handleSignOut()} />
                  <Button label="Keep my plan" variant="secondary" onPress={() => setConfirmSignOut(false)} />
                </>
              )}
            </Card>
          ) : (
            <Card>
              {user?.email ? <KeyValue label="Signed in as" value={user.email} /> : <CardTitle>Signed in</CardTitle>}
              <Button label={busy === 'signout' ? 'Signing out…' : 'Sign out'} variant="secondary" busy={busy === 'signout'} onPress={() => handleSignOut()} />
            </Card>
          )}
        </>
      ) : null}

      {status === 'signed_in' ? (
        <>
          <SectionTitle>Delete account</SectionTitle>
          <Card tone="danger">
            {!confirmDelete ? (
              <>
                <Body>Delete your account and everything APM holds about you. Connected calendars and email are disconnected too.</Body>
                <Button label="Delete my account" variant="danger" onPress={() => setConfirmDelete(true)} />
              </>
            ) : (
              <>
                <CardTitle>Delete everything? This cannot be undone.</CardTitle>
                <Body>Your account, your OS, your history and your connections are erased within 24 hours, and you are signed out now. Deleting does not cancel a subscription: cancel it first under Your plan → Manage subscription.</Body>
                <Button label={busy === 'delete' ? 'Deleting…' : 'Delete everything'} variant="danger" onPress={() => void deleteAccount()} />
                <Button label="Keep my account" variant="secondary" onPress={() => setConfirmDelete(false)} />
              </>
            )}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
