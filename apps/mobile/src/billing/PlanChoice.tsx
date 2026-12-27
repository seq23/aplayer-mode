import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { AppState, View } from 'react-native';
import type { PurchasesPackage } from 'react-native-purchases';
import type { BillingPeriod, CoachBillingPlan, PaidPlan } from '@apm/policy';
import { CINDY_CHARACTER_NOTICE } from '@apm/policy';
import { CoachFaceRow } from '../components/coach/CoachAvatar';
import { Body, Button, Card, CardTitle, ChoiceRow, Disclosure, Figure, Heading, KeyValue, Label, Muted, Pill, Row, SectionTitle, Small, Stack, Tile, Toast, uiStyles } from '../components/ui';
import { fetchBillingOffering, fetchProductPlan, fetchWebBillingPortal, reconcileBilling, type BillingOfferingResponse, type ProductPlanResponse } from '../api/apmApi';
import { useSession } from '../state/session';
import { hasAnyAppAccess, hasCoachAddonAccess, hasDailyLoopAccess } from './access';
import { APPLE_STANDARD_EULA_URL, PAID_PLANS, PAY_AHEAD_LABEL, manageFailedCopy, manageOpeningCopy, periodChoiceOf, STORE_LABELS, buyBlockedReason, cardPrices, coachDuplicateBillingCopy, coachOffers, coachSubscriptionDisclosure, loadStoreOffering, storeManageUrl, storePrices, storeUnavailableCopy, subscriptionDisclosure, tierOffers, type CoachOffer, type StoreFault, type StoreLoad } from './catalog';
import { UNAVAILABLE_COPY, appDistribution, billingAvailability, buyPackage, identifyBillingUser, legalUrls, loadCoachAddonPackages, loadOffering, managementUrl, restoreStorePurchases, type StoreOffering } from './purchases';
import { coachSoldIn } from './distribution';
// iOS resolves this to webCheckout.ios.ts (no card checkout in an iPhone build; App Store 3.1.1).
import { WEB_CHECKOUT_COPY, coachWebCheckoutFor, webCheckoutFor } from './webCheckout';
import { COACH_LIVE_OFF, PLAN_SCREEN, TIER_GRID_WHAT, offerBanner, virtualCoachCopy, recommendedTier, tierGridWho, type OfferBanner } from '../content/sell';
import { openExternal } from '../links/external';
import { plainError } from '../api/errors';
import { AccountPanel } from '../components/intake/AccountPanel';
import { Testimonials } from '../components/Testimonials';
import { PREVIEW, PREVIEW_COPY } from '../preview/flag';
import { TrustLine } from './TrustLine';
import { TryAgain, useTryAgain } from '../components/tryAgain';

const PLAN_RANK: Record<string, number> = { beta: 0, chief_of_staff: 1, life_os: 2, autopilot: 3, household: 0 };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Beta builds only (never a store build): "Start with the closed beta". */
export const CLOSED_BETA_BUILD = process.env.EXPO_PUBLIC_CLOSED_BETA === 'true';

/**
 * The plan choice: the existing Phase D paywall (store disclosures, Restore, Terms and
 * Privacy, no free trial), with the introductory-offer banner and the two tier grids above
 * the purchase options. Used in Settings and as the onboarding step after the OS summary.
 */
export function PlanChoice({ games = [], onboarding = false, onFinished, onProduct, onLoadFailed }: {
  games?: readonly string[];
  onboarding?: boolean;
  /** Onboarding: purchased, beta, or this build cannot buy → continue to Day 1. */
  onFinished?: (result: 'purchased' | 'beta' | 'continue') => void;
  onProduct?: (product: ProductPlanResponse) => void;
  /** The screen above says the failure on its own card (with Try again), so this one does not repeat it. */
  onLoadFailed?: (message: string) => void;
}) {
  const { accessToken, user, isAnonymous } = useSession();
  const availability = useMemo(() => billingAvailability(), []);
  const store = availability.available ? availability.store : undefined;
  const distribution = useMemo(() => appDistribution(), []);
  const { termsUrl, privacyUrl } = legalUrls(store, APPLE_STANDARD_EULA_URL);
  const [product, setProduct] = useState<ProductPlanResponse>();
  const [serverOffering, setServerOffering] = useState<BillingOfferingResponse>();
  const [storeOffering, setStoreOffering] = useState<StoreOffering>();
  const [coachStorePackages, setCoachStorePackages] = useState<PurchasesPackage[]>([]);
  /** The store side alone (RevenueCat + Play / App Store): an outage there is "unavailable", never an endless "Getting prices". */
  const [storeLoad, setStoreLoad] = useState<StoreLoad>('loading');
  const [storeFault, setStoreFault] = useState<{ fault: StoreFault; code?: string }>({ fault: 'unknown' });
  const [period, setPeriod] = useState<BillingPeriod>('monthly');
  const [busy, setBusy] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();
  const retry = useTryAgain(storeLoad === 'ready' && !error);
  const [reloadKey, setReloadKey] = useState(0);
  // A retry ends when the plans have been read again, not when it was asked for.
  const reloaded = useRef<() => void>(undefined);
  const reload = () => new Promise<void>((done) => { reloaded.current = done; setReloadKey((n) => n + 1); });
  /** A card checkout was opened in the browser; confirm with the server when the user comes back. */
  const [awaitingCard, setAwaitingCard] = useState(false);
  const recommended = recommendedTier(games);
  // Pay first (docs/33 §10): a buyer who paid before the setup questions never sees the paywall again.
  // The same for an account that already has access through a bounded beta grant (the App Review
  // account, migration 0070): a store build has no skip, so without this the reviewer was stuck here.
  useEffect(() => {
    if (onboarding && product && hasDailyLoopAccess(product.entitlement)) onFinished?.(product.entitlement.plan === 'beta' ? 'beta' : 'purchased');
    else if (onboarding && product && hasAnyAppAccess({ entitlement: product.entitlement, coachAccess: product.coachAccess })) onFinished?.('purchased');
  }, [onboarding, product, onFinished]);

  const loadPlan = useCallback(async () => {
    if (!accessToken) return undefined;
    const plan = await fetchProductPlan(accessToken);
    setProduct(plan); onProduct?.(plan);
    return plan;
  }, [accessToken, onProduct]);

  useEffect(() => {
    if (!accessToken) return;
    let active = true;
    let read = false;
    Promise.all([fetchProductPlan(accessToken), fetchBillingOffering(accessToken)])
      .then(async ([plan, offering]) => {
        if (!active) return;
        read = true;
        setProduct(plan); onProduct?.(plan);
        setServerOffering(offering);
        if (plan.billing?.period) setPeriod(periodChoiceOf(plan.billing.period));
        if (availability.available && user?.id && !isAnonymous) {
          if (active) { setStoreLoad('loading'); setStoreOffering(undefined); setCoachStorePackages([]); }
          // Show ONLY the offering the server named (Founding 100 is decided server-side).
          const storeSide = await loadStoreOffering(async () => { await identifyBillingUser(user.id); return loadOffering(offering.offeringId); });
          const coachPkgs = offering.coachOfferingId ? await loadCoachAddonPackages(offering.coachOfferingId) : [];
          if (!active) return;
          setStoreOffering(storeSide.state === 'ready' ? storeSide.offering : undefined);
          setCoachStorePackages(coachPkgs);
          if (storeSide.state === 'unavailable') setStoreFault({ fault: storeSide.fault, code: storeSide.code });
          setStoreLoad(storeSide.state);
        }
      })
      .catch((cause: unknown) => {
        if (!active) return;
        const message = plainError(cause, 'Plans did not load. Check your connection and try again.');
        if (!read && onLoadFailed) onLoadFailed(message);
        else setError(message);
      })
      .finally(() => { if (active) reloaded.current?.(); });
    return () => { active = false; };
  }, [accessToken, availability.available, isAnonymous, onLoadFailed, onProduct, user?.id, reloadKey]);

  const packagesById = useMemo(() => {
    const map: Record<string, PurchasesPackage> = {};
    for (const pkg of storeOffering?.availablePackages ?? []) map[pkg.identifier] = pkg;
    for (const pkg of coachStorePackages) map[pkg.identifier] = pkg;
    return map;
  }, [coachStorePackages, storeOffering]);
  const founding = serverOffering?.founding === true || serverOffering?.offering === 'founding';
  // A store build shows only the store's own price strings (none until it answers); card checkout charges the policy USD prices.
  const prices = useMemo(() => (distribution === 'store' ? storePrices(storeOffering) : cardPrices(founding)), [distribution, storeOffering, founding]);
  const coachPrices = useMemo(
    () => (distribution === 'store'
      ? storePrices({
          availablePackages: [...(storeOffering?.availablePackages ?? []), ...coachStorePackages],
          standardPackages: [...(storeOffering?.standardPackages ?? []), ...coachStorePackages],
        })
      : cardPrices(founding)),
    [coachStorePackages, distribution, founding, storeOffering],
  );
  const offers = tierOffers(period, founding, prices);
  const coachLive = serverOffering?.coachLive ?? COACH_LIVE_OFF;
  const VIRTUAL_COACH_COPY = virtualCoachCopy(coachLive);
  // The coach is an app feature only (coachSoldIn): the web app and sideload APK never offer it.
  const coachPlanOffers = coachSoldIn(distribution) ? coachOffers(period, coachPrices, VIRTUAL_COACH_COPY.bundleSummary) : [];
  const banner = offerBanner({ founding, spotsLeft: serverOffering?.spotsLeft ?? null, prices });
  const gridWho = tierGridWho(prices);
  // Card checkout (RevenueCat Web Billing): web app and sideload APK only; 'unavailable' in every store build.
  const cardCheckout = webCheckoutFor(distribution, founding);
  const coachCardCheckout = coachWebCheckoutFor(distribution);
  const cardPay = cardCheckout.kind !== 'unavailable';
  // A store build whose store can sell right now: the plan screen has no skip (no free trial).
  const storeSells = distribution === 'store' && availability.available;

  const entitlement = product?.entitlement;
  const coachAccess = product?.coachAccess;
  const billing = product?.billing ?? null;
  const usable = entitlement ? entitlement.status === 'active' || entitlement.status === 'trialing' : false;
  const currentPlan = usable ? entitlement?.plan ?? 'beta' : 'beta';
  const hasBundle = usable && currentPlan === 'autopilot' && Boolean(entitlement?.includesVirtualCoach);
  const hasCoachAddon = hasCoachAddonAccess(coachAccess);
  const duplicateCopy = coachDuplicateBillingCopy(coachAccess?.coachAddon?.store ?? billing?.store ?? store);
  // A subscription belongs to an account: an anonymous session saves the account first.
  const purchasesEnabled = availability.available && !isAnonymous && Boolean(privacyUrl) && Boolean(termsUrl) && Boolean(storeOffering);
  const cardEnabled = cardCheckout.kind === 'ready' && !isAnonymous && Boolean(user?.id) && Boolean(privacyUrl) && Boolean(termsUrl) && Boolean(serverOffering);
  const coachCardEnabled = coachCardCheckout.kind === 'ready' && !isAnonymous && Boolean(user?.id) && Boolean(privacyUrl) && Boolean(termsUrl) && Boolean(serverOffering);
  /** Already paying by card: plan changes go through the customer portal, never a second checkout. */
  const webSubscriber = usable && billing?.store === 'web';
  /** Paying through a store while on the web / sideload app: change it where it was bought. */
  const storeSubscriberHere = cardPay && usable && billing !== null && billing.store !== 'web';
  const disclosureChannel = cardPay ? 'web' : billing && billing.store !== 'web' ? billing.store : store ?? 'app_store';

  const confirmWithServer = async (before?: ProductPlanResponse) => {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const next = await loadPlan();
      if (next && (
        next.entitlement.plan !== before?.entitlement.plan
        || next.entitlement.storeProductId !== before?.entitlement.storeProductId
        || next.entitlement.status !== before?.entitlement.status
        || next.entitlement.includesVirtualCoach !== before?.entitlement.includesVirtualCoach
        || next.coachAccess?.tier !== before?.coachAccess?.tier
        || next.coachAccess?.coachAddon?.status !== before?.coachAccess?.coachAddon?.status
      )) return true;
      await sleep(2000);
    }
    return false;
  };

  const purchase = async (plan: PaidPlan) => {
    const offer = offers.find((item) => item.plan === plan);
    const pkg = offer ? packagesById[offer.packageId] : undefined;
    if (!pkg || busy) return;
    setBusy(plan); setError(undefined); setNotice(undefined);
    try {
      const outcome = await buyPackage(pkg);
      if (outcome === 'cancelled') return;
      setNotice('Confirming with the store…');
      const confirmed = await confirmWithServer(product);
      setNotice(confirmed ? 'Your plan is updated.' : 'The store accepted the purchase. Your plan updates here as soon as the store confirms it.');
      onFinished?.('purchased');
    } catch (cause) {
      setError(plainError(cause, 'The purchase did not complete. If you were charged, your plan turns on once the store confirms it; otherwise try again.'));
    } finally { setBusy(undefined); }
  };

  const payByCard = async (plan: PaidPlan) => {
    const offer = offers.find((item) => item.plan === plan);
    if (!offer || busy || cardCheckout.kind !== 'ready' || !cardEnabled || !user?.id) return;
    // The checkout carries the signed-in APM user id: the webhook maps the payment to this account.
    const url = cardCheckout.urlFor(offer.packageId, user.id);
    setError(undefined); setNotice(undefined);
    if (!url || !(await openExternal({ kind: 'web', url }))) { setError('The card checkout did not open. Try again.'); return; }
    setAwaitingCard(true);
  };

  const purchaseCoachOffer = async (offer: CoachOffer) => {
    const pkg = packagesById[offer.packageId];
    if (!pkg || busy) return;
    setBusy(offer.plan); setError(undefined); setNotice(undefined);
    try {
      const outcome = await buyPackage(pkg);
      if (outcome === 'cancelled') return;
      setNotice('Confirming with the store…');
      const confirmed = await confirmWithServer(product);
      setNotice(confirmed ? 'Your Virtual AI Coach plan is updated.' : 'The store accepted the purchase. Your plan updates here as soon as the store confirms it.');
      onFinished?.('purchased');
    } catch (cause) {
      setError(plainError(cause, 'The purchase did not complete. If you were charged, your plan turns on once the store confirms it; otherwise try again.'));
    } finally { setBusy(undefined); }
  };

  const payCoachByCard = async (offer: CoachOffer) => {
    const checkout = offer.subscriptionGroup === 'group_2_coach' ? coachCardCheckout : cardCheckout;
    const enabled = offer.subscriptionGroup === 'group_2_coach' ? coachCardEnabled : cardEnabled;
    if (busy || checkout.kind !== 'ready' || !enabled || !user?.id) return;
    const url = checkout.urlFor(offer.packageId, user.id);
    setError(undefined); setNotice(undefined);
    if (!url || !(await openExternal({ kind: 'web', url }))) { setError('The card checkout did not open. Try again.'); return; }
    setAwaitingCard(true);
  };

  const confirmCard = useCallback(async () => {
    setBusy('card'); setNotice(WEB_CHECKOUT_COPY.confirming);
    try {
      // The webhook can be late or missed: the server reads this account's subscription from RevenueCat.
      if (accessToken) await reconcileBilling(accessToken).catch(() => undefined);
      const confirmed = await confirmWithServer(product);
      setNotice(confirmed ? WEB_CHECKOUT_COPY.confirmed : WEB_CHECKOUT_COPY.pending);
      if (confirmed) { setAwaitingCard(false); onFinished?.('purchased'); }
    } catch (cause) {
      setError(plainError(cause, 'Your plan did not refresh. Check your connection and try again.'));
    } finally { setBusy(undefined); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product, onFinished, accessToken]);

  // Back from the card checkout (tab or app returns to the foreground): ask the server.
  useEffect(() => {
    if (!awaitingCard) return;
    const subscription = AppState.addEventListener('change', (next) => { if (next === 'active') void confirmCard(); });
    return () => subscription.remove();
  }, [awaitingCard, confirmCard]);

  const restore = async () => {
    if (busy || !availability.available) return;
    setBusy('restore'); setError(undefined); setNotice(undefined);
    try {
      await restoreStorePurchases();
      setNotice(await confirmWithServer(product) ? 'Purchases restored.' : 'Restore sent to the store. Any active subscription appears here once the store confirms it.');
    } catch (cause) {
      setError(plainError(cause, 'Restore did not finish. Try again.'));
    } finally { setBusy(undefined); }
  };

  /** Web / sideload "I already paid": the server reconciles from RevenueCat, then the plan reloads. */
  const checkCardPayment = async () => {
    if (busy || !accessToken) return;
    setBusy('reconcile'); setError(undefined); setNotice(WEB_CHECKOUT_COPY.confirming);
    try {
      const result = await reconcileBilling(accessToken);
      const plan = await loadPlan();
      const on = plan ? plan.entitlement.plan !== 'beta' && (plan.entitlement.status === 'active' || plan.entitlement.status === 'trialing') : false;
      setNotice(on ? WEB_CHECKOUT_COPY.confirmed : result.reconciled ? WEB_CHECKOUT_COPY.pending : WEB_CHECKOUT_COPY.notFound);
      if (on) { setAwaitingCard(false); onFinished?.('purchased'); }
    } catch (cause) {
      setError(plainError(cause, 'Your plan did not refresh. Check your connection and try again.'));
    } finally { setBusy(undefined); }
  };

  const manage = async () => {
    setError(undefined); setNotice(undefined);
    if (billing?.store === 'web') {
      // A store build never links out to a web billing page (App Store 3.1.1).
      if (!cardPay) { setNotice('This plan was not bought through this app, so it is managed where it was bought.'); return; }
      const portal = accessToken ? await fetchWebBillingPortal(accessToken).catch(() => undefined) : undefined;
      if (portal?.url && (await openExternal({ kind: 'web', url: portal.url }))) return;
      setNotice(WEB_CHECKOUT_COPY.manageFallback);
      return;
    }
    if (cardPay && !billing) { setNotice(WEB_CHECKOUT_COPY.manageFallback); return; }
    const where = billing?.store === 'google_play' || billing?.store === 'app_store' ? billing.store : store ?? 'app_store';
    // The tap is answered here first: the store page opens outside the app, and on the web only once
    // it has loaded, so the screen showed nothing until then (the tap-through found it dead, 5 Dec 2026).
    setNotice(manageOpeningCopy(where));
    const target = (availability.available ? await managementUrl() : undefined) ?? storeManageUrl(where);
    if (!(await openExternal({ kind: 'web', url: target }))) setNotice(manageFailedCopy(where));
  };

  const disclosureOffer = offers.find((item) => item.plan === (PLAN_RANK[currentPlan]! >= 1 ? currentPlan : 'chief_of_staff')) ?? offers[0]!;

  return (
    <View style={uiStyles.stack}>
      {error ? <Card tone="danger"><Body>{error}</Body><TryAgain retry={retry} variant="secondary" onPress={() => { setError(undefined); return reload(); }} /></Card> : null}
      <Toast message={notice} />

      {banner ? <OfferBannerCard banner={banner} /> : null}
      <Testimonials />

      {/* The buy buttons come right after the offer (docs/36 H2): the 13 grid rows used to sit
          in front of them, four screens of reading before the one thing to do. The grids fold
          into "Compare the three plans" below. */}
      <SectionTitle>Choose your plan</SectionTitle>
      <ChoiceRow<BillingPeriod> options={[{ id: 'monthly', label: 'Monthly' }, { id: 'annual', label: PAY_AHEAD_LABEL }]} value={period} onChange={setPeriod} />
      {!availability.available && !cardPay ? <Card tone="muted"><Body>{UNAVAILABLE_COPY[availability.reason]}</Body></Card> : null}
      {/* Free web preview only: nothing is bought; the sample plan lets the owner see the paid app. */}
      {PREVIEW && accessToken && !(usable && currentPlan !== 'beta') ? (
        <Button label={PREVIEW_COPY.samplePlan} variant="primary" busy={busy === 'reconcile'} disabled={Boolean(busy)}
          onPress={() => { setBusy('reconcile'); void reconcileBilling(accessToken).then(() => loadPlan()).then(() => onFinished?.('purchased')).finally(() => setBusy(undefined)); }} />
      ) : null}
      {cardCheckout.kind === 'not_configured' ? <Card tone="muted"><Body>{WEB_CHECKOUT_COPY.notConfigured}</Body></Card> : null}
      {storeSubscriberHere && billing && billing.store !== 'web' ? <Card tone="muted"><Body>{`Your plan is billed through ${STORE_LABELS[billing.store].settings}. Change or cancel it there; it works here on the same account.`}</Body></Card> : null}
      {/* The store did not answer (RevenueCat or Play / App Store down, Billing unavailable): say so; nothing is bought or granted. */}
      {availability.available && !isAnonymous && storeLoad === 'unavailable' ? <Card tone="warning"><Body>{storeUnavailableCopy(availability.store, storeFault.fault, storeFault.code)}</Body><TryAgain retry={retry} variant="secondary" onPress={reload} /></Card> : null}
      {(availability.available || cardCheckout.kind === 'ready') && isAnonymous ? (
        <Card tone="warning">
          <AccountPanel title="Save your account first" sub="A subscription belongs to an account, so it is never tied to one phone. No password: an emailed code, or Apple on iPhone." onDone={() => setReloadKey((n) => n + 1)} />
        </Card>
      ) : null}
      {(availability.available || cardCheckout.kind === 'ready') && (!privacyUrl || !termsUrl) ? <Card tone="muted"><Body>Purchases open once the Terms of Use and Privacy Policy links are configured for this build.</Body></Card> : null}
      {PAID_PLANS.map((planKey) => {
        const offer = offers.find((item) => item.plan === planKey)!;
        const card = product?.plans.find((plan) => plan.plan === planKey);
        const isCurrent = usable && currentPlan === planKey && !hasBundle && (billing?.period ?? 'monthly') === period;
        const pkg = packagesById[offer.packageId];
        const action = PLAN_RANK[planKey]! > PLAN_RANK[currentPlan]! ? 'Upgrade to' : PLAN_RANK[planKey]! < PLAN_RANK[currentPlan]! ? 'Switch to' : billing ? 'Switch to' : 'Subscribe to';
        return (
          <Card key={planKey} tone={isCurrent || planKey === recommended ? 'accent' : 'default'}>
            <Row justify="space-between" wrap gap="xs">
              <CardTitle>{offer.displayName}</CardTitle>
              {/* "solid": a soft pill on the accent card was invisible (successSoft = accentSoft). */}
              {isCurrent ? <Pill tone="solid">Current</Pill> : planKey === recommended ? <Pill tone="solid">{games.includes('parent') ? 'Most parents start here' : 'Recommended'}</Pill> : <Pill>{offer.tagline}</Pill>}
            </Row>
            {card ? <Body>{card.promise}</Body> : null}
            {offer.priceLabel ? <KeyValue label="Price" value={offer.priceLabel} /> : null}
            {offer.note ? <Body muted>{offer.note}</Body> : null}
            {planKey === 'autopilot' ? <Muted>{VIRTUAL_COACH_COPY.cindyIncludedLine}</Muted> : null}
            {/* No wall of dead buttons where this build cannot buy: the card above says where to. */}
            {!isCurrent && availability.available ? (
              <Button label={busy === planKey ? 'Opening the store…' : `${action} ${offer.displayName}`} accessibilityLabel={offer.priceLabel ? `${action} ${offer.displayName}, ${offer.priceLabel}` : undefined} variant={planKey === recommended ? 'primary' : 'secondary'} busy={busy === planKey}
                disabled={!purchasesEnabled || !pkg || Boolean(busy)} disabledReason={busy ? undefined : buyBlockedReason({ available: availability.available, isAnonymous, legalReady: Boolean(privacyUrl && termsUrl), planLoadFailed: Boolean(error), store: storeLoad, hasPackage: Boolean(pkg) })} onPress={() => purchase(planKey)} />
            ) : null}
            {/* Card checkout (web app + sideload APK only). Not configured yet: the calm card above, never a dead button. */}
            {!isCurrent && cardCheckout.kind === 'ready' && !storeSubscriberHere ? (webSubscriber
              ? <Button label={`${action} ${offer.displayName} in Manage subscription`} variant="secondary" disabled={Boolean(busy)} onPress={() => void manage()} />
              : <Button label={busy === 'card' ? WEB_CHECKOUT_COPY.confirming : `${WEB_CHECKOUT_COPY.button} · ${offer.displayName}`} accessibilityLabel={`${WEB_CHECKOUT_COPY.button}: ${action} ${offer.displayName}${offer.priceLabel ? `, ${offer.priceLabel}` : ''}`} variant={planKey === recommended ? 'primary' : 'secondary'} busy={busy === 'card'}
                  disabled={!cardEnabled || Boolean(busy)} disabledReason={busy ? undefined : isAnonymous ? WEB_CHECKOUT_COPY.account : !serverOffering ? 'Getting plans…' : undefined} onPress={() => void payByCard(planKey)} />) : null}
          </Card>
        );
      })}

      <SectionTitle>{VIRTUAL_COACH_COPY.sectionTitle}</SectionTitle>
      <Body muted>{VIRTUAL_COACH_COPY.sectionLead}</Body>
      {/* Faces only for coaches this member already has: Tier 1/2 see none, everyone else Cindy only (ACTIVE_COACH_IDS). */}
      <CoachFaceRow tier={coachAccess?.tier ?? 'none'} />
      <Muted>{CINDY_CHARACTER_NOTICE}</Muted>
      {coachAccess?.duplicateWarning ? (
        <Card tone="warning">
          <CardTitle>{duplicateCopy.title}</CardTitle>
          <Body>{duplicateCopy.body}</Body>
          <Button label={duplicateCopy.action} variant="secondary" onPress={() => void manage()} />
        </Card>
      ) : null}
      {coachPlanOffers.map((offer) => {
        const isBundle = offer.plan === 'autopilot_coach';
        const isCurrentCoach = isBundle
          ? hasBundle && periodChoiceOf(billing?.period) === period
          : hasCoachAddon && periodChoiceOf(coachAccess?.coachAddon?.period) === period;
        const pkg = packagesById[offer.packageId];
        const cardReady = isBundle ? cardCheckout.kind === 'ready' : coachCardCheckout.kind === 'ready';
        const canCard = isBundle ? cardEnabled : coachCardEnabled;
        const buttonPrefix = isBundle ? (usable ? 'Upgrade to' : 'Subscribe to') : 'Add';
        return (
          <Card key={offer.plan} tone={isCurrentCoach || isBundle ? 'accent' : 'default'}>
            <Row justify="space-between" wrap gap="xs">
              <CardTitle>{offer.displayName}</CardTitle>
              {isCurrentCoach ? <Pill tone="solid">Current</Pill> : isBundle ? <Pill tone="solid">Best value bundle</Pill> : <Pill>Standalone or add-on</Pill>}
            </Row>
            <Body>{isBundle ? VIRTUAL_COACH_COPY.bundleSummary : VIRTUAL_COACH_COPY.standaloneSummary}</Body>
            {offer.priceLabel ? <KeyValue label="Price" value={offer.priceLabel} /> : null}
            {offer.note ? <Body muted>{offer.note}</Body> : null}
            {isBundle && hasCoachAddon ? <Body strong tone="warning">{VIRTUAL_COACH_COPY.bundleUpgradeWarning}</Body> : null}
            <Muted>{VIRTUAL_COACH_COPY.disclosure}</Muted>
            {!isCurrentCoach && availability.available ? (
              <Button
                label={busy === offer.plan ? 'Opening the store…' : `${buttonPrefix} ${offer.displayName}`}
                accessibilityLabel={offer.priceLabel ? `${buttonPrefix} ${offer.displayName}, ${offer.priceLabel}` : undefined}
                variant={isBundle ? 'accent' : 'secondary'}
                busy={busy === offer.plan}
                disabled={!purchasesEnabled || !pkg || Boolean(busy)}
                disabledReason={busy ? undefined : buyBlockedReason({ available: availability.available, isAnonymous, legalReady: Boolean(privacyUrl && termsUrl), planLoadFailed: Boolean(error), store: storeLoad, hasPackage: Boolean(pkg) })}
                onPress={() => void purchaseCoachOffer(offer)}
              />
            ) : null}
            {!isCurrentCoach && cardReady && !storeSubscriberHere ? (webSubscriber && isBundle
              ? <Button label={`${buttonPrefix} ${offer.displayName} in Manage subscription`} variant="secondary" disabled={Boolean(busy)} onPress={() => void manage()} />
              : <Button
                  label={busy === 'card' ? WEB_CHECKOUT_COPY.confirming : `${WEB_CHECKOUT_COPY.button} · ${offer.displayName}`}
                  accessibilityLabel={`${WEB_CHECKOUT_COPY.button}: ${buttonPrefix} ${offer.displayName}${offer.priceLabel ? `, ${offer.priceLabel}` : ''}`}
                  variant={isBundle ? 'accent' : 'secondary'}
                  busy={busy === 'card'}
                  disabled={!canCard || Boolean(busy)}
                  disabledReason={busy ? undefined : isAnonymous ? WEB_CHECKOUT_COPY.account : !serverOffering ? 'Getting plans…' : undefined}
                  onPress={() => void payCoachByCard(offer)}
                />) : null}
          </Card>
        );
      })}

      <TrustLine channel={disclosureChannel} />

      {onboarding && CLOSED_BETA_BUILD ? (
        <Card tone="muted"><Body>{PLAN_SCREEN.betaLine}</Body><Button label="Start with the closed beta" variant="secondary" onPress={() => onFinished?.('beta')} /></Card>
      ) : null}
      {/* No free trial (docs/34 §14 #5; owner's call 13 Nov 2026): a store build that can sell has
          no skip here. Its way on is a plan, Restore purchases, Manage subscription and Try again,
          so a reviewer with a sandbox account can always subscribe. Never a dead end (docs/35 E6):
          a build that cannot buy keeps "Go to Today", and the free web preview keeps a skip,
          labelled as preview only, so the owner can look around. */}
      {onboarding && !CLOSED_BETA_BUILD && !storeSells ? (
        <Card tone="muted">
          <Body>{PREVIEW ? PREVIEW_COPY.skipNote : cardPay ? 'Not ready to choose? Your OS is installed and saved. Look around first; Today keeps the plans one tap away.' : `${availability.available ? '' : `${UNAVAILABLE_COPY[availability.reason]} `}Your OS is installed and saved to your account.`}</Body>
          <Button label={PREVIEW ? PREVIEW_COPY.skip : cardPay ? 'Decide later, show me Today' : 'Go to Today'} variant="secondary" onPress={() => onFinished?.('continue')} />
        </Card>
      ) : null}

      <Disclosure icon="columns" title={PLAN_SCREEN.compareTitle} summary={PLAN_SCREEN.compareSummary}>
        <TierGrid title={gridWho.title} note={gridWho.note} columns={gridWho.columns} rows={gridWho.rows} highlight={PAID_PLANS.indexOf(recommended)} />
        <TierGrid title={TIER_GRID_WHAT.title} columns={TIER_GRID_WHAT.columns} rows={TIER_GRID_WHAT.rows} highlight={PAID_PLANS.indexOf(recommended)} />
      </Disclosure>
      <Body muted>{`${PLAN_SCREEN.annualLine} ${PLAN_SCREEN.autonomyLine} ${PLAN_SCREEN.limitLine}`}</Body>

      <Card tone="muted">
        {/* On web there is no store to restore from: no dead Restore button, only the way to manage. */}
        {availability.available ? <Button label={busy === 'restore' ? 'Restoring…' : 'Restore purchases'} variant="secondary" disabled={Boolean(busy)} onPress={() => void restore()} /> : null}
        {/* Web / sideload: a card payment the webhook has not delivered yet is fetched from RevenueCat by the server. */}
        {!availability.available && cardPay && !isAnonymous ? <Button label={busy === 'reconcile' ? WEB_CHECKOUT_COPY.confirming : WEB_CHECKOUT_COPY.alreadyPaid} variant="secondary" disabled={Boolean(busy)} onPress={() => void checkCardPayment()} /> : null}
        <Button label="Manage subscription" variant="secondary" onPress={() => void manage()} />
      </Card>

      <SectionTitle>Subscription terms</SectionTitle>
      <Card tone="muted">
        {subscriptionDisclosure(disclosureChannel, disclosureOffer).map((line) => <Body key={line} muted>{line}</Body>)}
        {coachPlanOffers.map((offer) => (
          <View key={offer.plan} style={uiStyles.stackSm}>
            <Label>{offer.displayName}</Label>
            {coachSubscriptionDisclosure(disclosureChannel, offer).map((line) => <Muted key={`${offer.plan}-${line}`}>{line}</Muted>)}
          </View>
        ))}
        <View style={uiStyles.stackSm}>
          {termsUrl ? <Button label="Terms of Use" variant="secondary" onPress={() => void openExternal({ kind: 'web', url: termsUrl })} /> : null}
          {privacyUrl ? <Button label="Privacy Policy" variant="secondary" onPress={() => void openExternal({ kind: 'web', url: privacyUrl })} /> : null}
        </View>
      </Card>
    </View>
  );
}

/** The introductory offer, styled as a promotion: ribbon, intro price, the regular price stated as a future price (never struck), scarcity (server number only). */
export function OfferBannerCard({ banner }: { banner: OfferBanner }) {
  return (
    <View accessible accessibilityRole="summary" accessibilityLabel={`${banner.headline}. ${banner.now}. ${banner.regular}. ${banner.explain}${banner.scarcity ? ` ${banner.scarcity}.` : ''}`}>
      <Card tone="feature">
        <Pill tone="solid">{banner.ribbon}</Pill>
        <Heading>{banner.headline}</Heading>
        <Figure>{banner.now}</Figure>
        <Small tone="inkMuted">{banner.regular}</Small>
        <Body>{banner.explain}</Body>
        {banner.scarcity ? <Body strong tone="warning">{banner.scarcity}</Body> : null}
      </Card>
    </View>
  );
}

/** A tier grid: one card per row on a phone (no 4-column table at 390 pt, no sideways scroll). */
export function TierGrid({ title, note, columns, rows, highlight }: {
  title: string; note?: string; columns: readonly string[]; rows: ReadonlyArray<{ label: string; cells: readonly string[] }>; highlight?: number;
}) {
  return (
    <View style={uiStyles.stack}>
      <SectionTitle>{title}</SectionTitle>
      {note ? <Body muted>{note}</Body> : null}
      {rows.map((row) => (
        <Card key={row.label}>
          <CardTitle>{row.label}</CardTitle>
          <Stack gap="xxs">
            {row.cells.map((cell, i) => (
              <Tile key={`${row.label}-${columns[i]}`} highlight={i === highlight}>
                <Label tone={i === highlight ? 'accent' : 'inkMuted'}>{columns[i] ?? ''}</Label>
                <Body>{cell}</Body>
              </Tile>
            ))}
          </Stack>
        </Card>
      ))}
    </View>
  );
}
