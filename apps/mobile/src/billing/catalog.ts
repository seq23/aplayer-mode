// Pure paywall logic (no React Native imports, so apps/mobile/test can run it in Node).
// Package ids come from packages/policy (ADR-0004, ADR-0005). Prices: a store build shows only the
// store's own price strings (none until it answers); card checkout shows the policy USD prices.
import { errorDiagnostic } from '../api/errors';
import {
  CHIEF_OF_STAFF_INTRO_OFFERS,
  COACH_BUNDLE_PRICE,
  COACH_PLAN_PRICES,
  PLAN_PRICES,
  REVENUECAT_CONFIG,
  VIRTUAL_COACH_ADDON_PRICE,
  coachLongDealLine,
  coachPackageFor,
  coachPeriodSuffix,
  coachRenewalWords,
  formatUsdCents,
  type CoachBillingPeriod,
  type BillingChannel,
  type StoreChannel,
  type BillingPeriod,
  type CoachBillingPlan,
  type PaidPlan,
} from '@apm/policy';

export const PAID_PLANS: readonly PaidPlan[] = ['chief_of_staff', 'life_os', 'autopilot'];
export const COACH_PLANS: readonly CoachBillingPlan[] = ['autopilot_coach', 'virtual_coach'];

export const STORE_LABELS: Readonly<Record<BillingChannel, { account: string; settings: string }>> = {
  app_store: { account: 'Apple ID', settings: 'App Store account settings' },
  google_play: { account: 'Google Play account', settings: 'Google Play subscriptions' },
  web: { account: 'card', settings: 'the customer portal (Manage subscription, or the link in any receipt email)' },
};

/** Store subscription-management pages (used when RevenueCat has no managementURL). */
export function storeManageUrl(store: StoreChannel, androidPackage = 'com.aplayermode.app'): string {
  return store === 'app_store'
    ? 'https://apps.apple.com/account/subscriptions'
    : `https://play.google.com/store/account/subscriptions?package=${encodeURIComponent(androidPackage)}`;
}

/** The paywall's longer choice: base plans and the coach alone yearly, the bundle every 6 months; each card says its own deal. */
export const PAY_AHEAD_LABEL = 'Pay ahead · months free';

/** Said the moment "Manage subscription" is tapped, before the store's page opens outside the app. */
export function manageOpeningCopy(store: StoreChannel): string {
  return `Opening ${STORE_LABELS[store].settings}…`;
}

/** Said when the store's page did not open: where to find it by hand. */
export function manageFailedCopy(store: StoreChannel): string {
  return store === 'app_store'
    ? 'App Store account settings did not open. On your iPhone, open Settings, tap your name, then Subscriptions.'
    : 'Google Play subscriptions did not open. In the Play Store app, tap your profile picture, then Payments & subscriptions, then Subscriptions.';
}

/** Apple's standard EULA: the iOS Terms of Use fallback until EXPO_PUBLIC_TERMS_URL is set. */
export const APPLE_STANDARD_EULA_URL = 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';

export function packageIdFor(plan: PaidPlan, period: BillingPeriod): string {
  return REVENUECAT_CONFIG.packages[plan][period];
}

/**
 * The coach package for the paywall's period choice. "Monthly" is monthly; the longer choice is each
 * plan's own longer period: the bundle every 6 months, the coach alone yearly (her ruling 5 Dec 2026).
 */
export function coachPackageIdFor(plan: CoachBillingPlan, choice: BillingPeriod): string {
  return coachPackageFor(plan, choice === 'monthly' ? 'monthly' : 'long');
}

/** The coach period the paywall's choice sells for this plan. */
export function coachPeriodFor(plan: CoachBillingPlan, choice: BillingPeriod): CoachBillingPeriod {
  return choice === 'monthly' ? 'monthly' : COACH_PLAN_PRICES[plan].long.period;
}

/** The paywall choice a stored billing period belongs to ('six_month' and 'annual' are the longer choice). */
export function periodChoiceOf(period: CoachBillingPeriod | null | undefined): BillingPeriod {
  return period === 'annual' || period === 'six_month' ? 'annual' : 'monthly';
}

/** "Monthly", "Yearly" or "Every 6 months": a stored billing period in words. */
export function billingPeriodWords(period: CoachBillingPeriod | null | undefined): string {
  return period === 'annual' ? 'Yearly' : period === 'six_month' ? 'Every 6 months' : 'Monthly';
}

export interface StorePrice {
  /** The store's localized price, e.g. "$24.99" or "24,99 €". */
  priceString?: string;
  /** The store's localized intro price, when the store offers one to this user. */
  introPriceString?: string;
}

/**
 * Every price the paywall shows, by package id. `shown` is the offering on screen (the founding
 * offering's cos_monthly is the founding price); `standard` is the default offering (the regular
 * price the banner, the grid and the annual note compare against).
 *   * A store build shows ONLY what Google Play / the App Store returned: the price that store
 *     will charge, in the buyer's currency. Until it answers there is no price at all.
 *   * Card checkout (web, sideload APK) charges the ADR-0004 USD prices, so it shows those.
 */
export interface Prices {
  shown: Partial<Record<string, StorePrice>>;
  standard: Partial<Record<string, StorePrice>>;
}

export const NO_PRICES: Prices = { shown: {}, standard: {} };

/** Card checkout's prices (RevenueCat Web Billing, USD): exactly packages/policy. */
export function cardPrices(founding: boolean): Prices {
  const standard: Record<string, StorePrice> = {};
  for (const plan of PAID_PLANS) {
    standard[packageIdFor(plan, 'monthly')] = { priceString: formatUsdCents(PLAN_PRICES[plan].monthlyUsdCents) };
    standard[packageIdFor(plan, 'annual')] = { priceString: formatUsdCents(PLAN_PRICES[plan].annualUsdCents) };
  }
  for (const coach of [COACH_BUNDLE_PRICE, VIRTUAL_COACH_ADDON_PRICE]) {
    standard[coachPackageFor(coach.plan, 'monthly')] = { priceString: formatUsdCents(coach.monthlyUsdCents) };
    standard[coachPackageFor(coach.plan, 'long')] = { priceString: formatUsdCents(coach.long.usdCents) };
  }
  const cos = packageIdFor('chief_of_staff', 'monthly');
  standard[cos] = { ...standard[cos], introPriceString: formatUsdCents(CHIEF_OF_STAFF_INTRO_OFFERS.introductory.monthlyUsdCents) };
  const shown = founding ? { ...standard, [cos]: { priceString: formatUsdCents(CHIEF_OF_STAFF_INTRO_OFFERS.founding100.monthlyUsdCents) } } : standard;
  return { shown, standard };
}

/** The shape of a store package this file reads (react-native-purchases PurchasesPackage). */
export interface StorePackageLike { identifier: string; product: { priceString?: string; introPrice?: { priceString?: string } | null } }

/** A store build's prices: only the strings the store returned for each package. */
export function storePrices(offer?: { availablePackages: readonly StorePackageLike[]; standardPackages?: readonly StorePackageLike[] }): Prices {
  const read = (packages: readonly StorePackageLike[] = []) => {
    const out: Record<string, StorePrice> = {};
    for (const pkg of packages) out[pkg.identifier] = { priceString: pkg.product.priceString || undefined, introPriceString: pkg.product.introPrice?.priceString || undefined };
    return out;
  };
  return { shown: read(offer?.availablePackages), standard: read(offer?.standardPackages) };
}

export interface TierOffer {
  plan: PaidPlan;
  period: BillingPeriod;
  displayName: string;
  tagline: string;
  packageId: string;
  /** e.g. "$24.99/month"; absent while the store has not given a price (nothing is shown then). */
  priceLabel?: string;
  /** Annual saving line, or the Executive Roundtable monthly intro line. */
  note?: string;
  founding: boolean;
}

/**
 * The three tier cards for the chosen period. `founding` is the server's decision
 * (GET /v1/billing/offering); the app never infers it. Every figure comes from `prices`.
 */
export function tierOffers(period: BillingPeriod, founding: boolean, prices: Prices): TierOffer[] {
  return PAID_PLANS.map((plan) => {
    const price = PLAN_PRICES[plan];
    const packageId = packageIdFor(plan, period);
    const store = prices.shown[packageId];
    const isFounding = founding && plan === 'chief_of_staff' && period === 'monthly';
    const unit = period === 'annual' ? 'year' : 'month';
    const priceLabel = store?.priceString ? `${store.priceString}/${unit}` : undefined;
    let note: string | undefined;
    // "this price" only beside a price: while the store is unknown there is none to point at.
    if (isFounding) note = priceLabel ? 'Founding 100: this price stays for as long as you stay continuously subscribed.' : undefined;
    else if (plan === 'chief_of_staff' && period === 'monthly') {
      // Only when the store offers the intro to THIS buyer (an ineligible buyer pays the list price).
      if (store?.introPriceString && store.priceString) note = `New subscribers: ${store.introPriceString}/month for the first ${CHIEF_OF_STAFF_INTRO_OFFERS.introductory.months} months, then ${store.priceString}/month.`;
    } else if (period === 'annual') {
      const perMonth = prices.standard[packageIdFor(plan, 'monthly')]?.priceString;
      if (perMonth) note = `2 months free versus ${perMonth}/month.`;
    }
    return { plan, period, displayName: price.displayName, tagline: price.tagline, packageId, priceLabel, note, founding: isFounding };
  });
}

export interface CoachOffer {
  plan: CoachBillingPlan;
  /** What it bills: monthly, or the plan's longer period (bundle 'six_month', coach alone 'annual'). */
  period: CoachBillingPeriod;
  displayName: string;
  tagline: string;
  subscriptionGroup: 'group_1_os' | 'group_2_coach';
  packageId: string;
  /** e.g. "$149.99/month", "$749.99 every 6 months" (the store's own string); absent while store prices have not loaded. */
  priceLabel?: string;
  /** Bundle savings / the longer plan's months free / standalone-or-stacked clarity note. */
  note?: string;
}

/**
 * Virtual AI Coach offers for the chosen period:
 *   - Autopilot + Virtual AI Coach (Group 1, ranked above Autopilot)
 *   - Virtual AI Coach Standalone / Add-On (Group 2, independent offering)
 * Store builds show ONLY store-native strings (never USD fallback while store is unknown).
 */
/** `bundleSummary`: what the bundle includes today (content/sell virtualCoachCopy, which follows the live switches). */
export function coachOffers(choice: BillingPeriod, prices: Prices, bundleSummary: string): CoachOffer[] {
  const defs = [COACH_BUNDLE_PRICE, VIRTUAL_COACH_ADDON_PRICE] as const;
  return defs.map((def) => {
    const period = coachPeriodFor(def.plan, choice);
    const packageId = coachPackageIdFor(def.plan, choice);
    const store = prices.shown[packageId] ?? prices.standard[packageId];
    const priceLabel = store?.priceString ? `${store.priceString}${coachPeriodSuffix(period)}` : undefined;
    let note: string | undefined;
    if (period !== 'monthly') {
      // The deal is beside a price only: while the store is unknown there is nothing to point at.
      const perMonth = (prices.standard[coachPackageIdFor(def.plan, 'monthly')] ?? prices.shown[coachPackageIdFor(def.plan, 'monthly')])?.priceString;
      if (priceLabel) {
        const deal = perMonth ? `${coachLongDealLine(def)}, compared with ${perMonth}/month.` : `${coachLongDealLine(def)}.`;
        note = def.plan === 'autopilot_coach'
          ? `${deal} Renews ${coachRenewalWords(period)}. Includes Autopilot and your AI coach, Cindy Mercer.`
          : `${deal} Works on its own or alongside Executive Roundtable or Executive Suite.`;
      }
    } else if (def.plan === 'autopilot_coach') {
      const bundlePrice = store?.priceString;
      const autopilotPrice = prices.standard[packageIdFor('autopilot', 'monthly')]?.priceString;
      const coachPrice = (prices.standard[coachPackageIdFor('virtual_coach', 'monthly')] ?? prices.shown[coachPackageIdFor('virtual_coach', 'monthly')])?.priceString;
      if (bundlePrice && autopilotPrice && coachPrice) {
        const isUsd = bundlePrice.startsWith('$') && autopilotPrice.startsWith('$') && coachPrice.startsWith('$');
        note = isUsd
          ? `Save $30/month versus ${autopilotPrice}/month + ${coachPrice}/month separately.`
          : `Bundle savings versus ${autopilotPrice}/month + ${coachPrice}/month separately.`;
      } else if (bundlePrice) {
        note = bundleSummary;
      }
    } else if (priceLabel) {
      note = 'Works on its own without an Executive OS plan, or stacked alongside Executive Roundtable or Executive Suite.';
    }
    return {
      plan: def.plan,
      period,
      displayName: def.displayName,
      tagline: def.tagline,
      subscriptionGroup: def.subscriptionGroup,
      packageId,
      priceLabel,
      note,
    };
  });
}

/** Anti-double-billing banner copy when both Group 1 Bundle and Group 2 Virtual AI Coach are active. */
export function coachDuplicateBillingCopy(store?: BillingChannel | null): { title: string; body: string; action: string } {
  const where = store === 'app_store'
    ? 'Apple subscription settings'
    : store === 'google_play'
      ? 'Google Play subscriptions'
      : 'your subscription settings';
  return {
    title: 'You have two active Virtual AI Coach subscriptions',
    body: `Your Autopilot + Virtual AI Coach bundle already includes your AI coach. Cancel your separate Virtual AI Coach add-on in ${where} so you are not billed twice.`,
    action: 'Manage duplicate subscription',
  };
}

/** How long the paywall waits for the store (RevenueCat, then Google Play / the App Store) before it says plans are unavailable. */
export const STORE_ANSWER_MS = 15_000;

/**
 * Why the store side did not load, from the RevenueCat error code (PURCHASES_ERROR_CODE) so the
 * paywall tells the buyer the true cause and what fixes it:
 *   not_allowed  "3" PURCHASE_NOT_ALLOWED: Google Play billing unavailable on this phone (no Google
 *                account signed in to Play), or purchases switched off on the iPhone (Screen Time).
 *   network      "10" NETWORK, "35" OFFLINE_CONNECTION: the phone cannot reach the store.
 *   store        "2" STORE_PROBLEM, "12"/"16" backend, "32" product request timed out.
 *   not_set_up   "23" CONFIGURATION, "11" INVALID_CREDENTIALS, "5" product not available, or the
 *                offering came back missing / with no packages: nothing in this build can be bought.
 *   timeout      no answer within STORE_ANSWER_MS.
 *   unknown      any other code, or none.
 */
export type StoreFault = 'not_allowed' | 'network' | 'store' | 'not_set_up' | 'timeout' | 'unknown';

const FAULT_BY_CODE: Readonly<Record<string, StoreFault>> = {
  '3': 'not_allowed', '10': 'network', '35': 'network', '2': 'store', '12': 'store', '16': 'store', '32': 'store', '23': 'not_set_up', '11': 'not_set_up', '5': 'not_set_up',
};

export function storeFaultFor(code: string | undefined): StoreFault {
  return (code !== undefined && FAULT_BY_CODE[code]) || 'unknown';
}

export type StoreOfferingState<O> = { state: 'ready'; offering: O } | { state: 'unavailable'; fault: StoreFault; code?: string };

/**
 * The store side of the paywall, as one answer. A store that throws, never answers, has no such
 * offering or returns it with no packages (Play Billing unavailable, RevenueCat down) is
 * `unavailable`, with the cause: the paywall says so and buys nothing. Each cause is written to the
 * device log (logcat tag ReactNativeJS) as "[apm-billing] store plans unavailable: ...". It never
 * grants anything either way; only the server's entitlement row (GET /v1/product/plan) does.
 */
export async function loadStoreOffering<O extends { availablePackages: readonly unknown[] }>(
  load: () => Promise<O | undefined>, timeoutMs = STORE_ANSWER_MS, log: (line: string) => void = (line) => console.warn(line),
): Promise<StoreOfferingState<O>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const unavailable = (fault: StoreFault, code?: string, detail?: string): StoreOfferingState<O> => {
    log(`[apm-billing] store plans unavailable: fault=${fault} code=${code ?? 'none'}${detail ? ` ${detail}` : ''}`);
    return code === undefined ? { state: 'unavailable', fault } : { state: 'unavailable', fault, code };
  };
  try {
    const timedOut = Symbol('timeout');
    const timeout = new Promise<typeof timedOut>((resolve) => { timer = setTimeout(() => resolve(timedOut), timeoutMs); });
    const offering = await Promise.race([load(), timeout]);
    if (offering === timedOut) return unavailable('timeout', undefined, `no answer in ${timeoutMs} ms`);
    if (!offering) return unavailable('not_set_up', undefined, 'offering missing');
    if (offering.availablePackages.length === 0) return unavailable('not_set_up', undefined, 'offering has no packages');
    return { state: 'ready', offering };
  } catch (cause) {
    const { code, detail } = errorDiagnostic(cause);
    return unavailable(storeFaultFor(code), code, detail);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** What the paywall says when the store side did not load: the true cause, that nothing was charged, and what fixes it. */
export function storeUnavailableCopy(store: StoreChannel, fault: StoreFault, code?: string): string {
  const who = store === 'google_play' ? 'Google Play' : 'The App Store';
  const safe = 'Nothing was charged and your setup is saved.';
  switch (fault) {
    case 'not_allowed':
      return store === 'google_play'
        ? `Google Play can't take payments on this phone yet. Open the Play Store app and sign in with your Google account, then tap Try again. ${safe}`
        : `This iPhone doesn't allow in-app purchases. Allow them in Settings > Screen Time > Content & Privacy Restrictions, then tap Try again. ${safe}`;
    case 'network':
      return `This phone can't reach ${who === 'The App Store' ? 'the App Store' : who} right now. Check your internet connection, then tap Try again. ${safe}`;
    case 'not_set_up':
      return `Plans can't be bought in this version of the app yet. ${safe}`;
    case 'store':
    case 'timeout':
      return `${who} is not answering right now, so plans cannot be bought yet. ${safe} Try again in a moment.`;
    default:
      return `${who} could not load the plans${code ? ` (error ${code})` : ''}. ${safe} Try again in a moment.`;
  }
}

export type StoreLoad = 'loading' | 'ready' | 'unavailable';

/** Why a store buy button is disabled, in words (never a silent grey button; docs/36 H5). */
export function buyBlockedReason(input: {
  available: boolean; isAnonymous: boolean; legalReady: boolean; planLoadFailed: boolean; store: StoreLoad; hasPackage: boolean;
}): string | undefined {
  if (!input.available) return undefined; // the unavailable card above says why
  if (input.isAnonymous) return 'Save your account above first. Then you can subscribe.';
  if (!input.legalReady) return undefined; // the configuration card above says why
  if (input.planLoadFailed) return 'Plans did not load. Tap Try again above.';
  if (input.store === 'unavailable') return 'Not available right now. Tap Try again above.';
  if (input.store === 'loading') return 'Getting prices from the store…';
  if (!input.hasPackage) return 'This plan is not in the store yet. Pick another or decide later.';
  return undefined;
}

/**
 * The trust line (paywall and Settings): what APM never does, in four plain lines. Each line
 * is a rule the code enforces, so it may only change with that code:
 *   - never spends: Autopilot may cancel to save money, never sign up, upgrade or pay
 *     (packages/policy, R-SUB-05; `subscription.cancel` / free bookings only);
 *   - no surprise messages: a moved meeting sends the calendar's own update to the people invited
 *     (services/api: sendUpdates=all, and a move with other people is refused without it), sending
 *     email is off in production (no ACTION_EMAIL_EXECUTION), and calendar rules expire and can be
 *     revoked (policy STANDING_ACTIONS). Switching email on changes this line in the same change
 *     (promise-fixes.test.mjs);
 *   - undo: Autopilot's calendar changes undo (StandingUndo). Tap-approved items on Today
 *     have no Undo (only moved meetings do), so the line promises undo for Autopilot only;
 *   - billing: the store that bills, cancel without a call, and the yearly renewal email
 *     (services/api/src/renewalReminders.ts, migration 0098: App Store and card plans, sent
 *     15 to 45 days before renewal; Google Play is left out because it sends its own).
 */
export function trustLines(channel: BillingChannel): { title: string; body: string }[] {
  const reminder = channel === 'google_play' ? '' : ' On a yearly plan, we email you at least 15 days before it renews.';
  const billed = channel === 'app_store'
    ? { title: 'Billed by Apple', body: `Cancel any time in your iPhone's Settings, no call needed.${reminder}` }
    : channel === 'google_play'
      ? { title: 'Billed by Google Play', body: 'Cancel any time in Google Play, no call needed.' }
      : { title: 'Billed to your card', body: `Cancel any time in Manage subscription, no call needed.${reminder}` };
  return [
    { title: 'Never spends your money', body: 'APM never buys anything for you, upgrades a plan or enters a card.' },
    { title: 'No surprise messages', body: 'When APM moves a meeting, your calendar sends its usual update to the people invited. Calendar rules you set expire, and you can switch one off any time.' },
    { title: 'Undo', body: "Autopilot's calendar changes undo in one tap." },
    billed,
  ];
}

/**
 * The store-required subscription disclosure (App Store Review Guideline 3.1.2, Google
 * Play subscription policy): what is bought, price and period, auto-renewal, how the
 * charge happens, how to cancel, and the intro / founding terms. Links to the Terms of
 * Use and Privacy Policy are rendered beside it.
 */
export function subscriptionDisclosure(store: BillingChannel, offer: TierOffer): string[] {
  const unit = offer.period === 'annual' ? 'year' : 'month';
  const labels = STORE_LABELS[store];
  const lines = [
    offer.priceLabel
      ? `${offer.displayName} (${offer.period === 'annual' ? 'yearly' : 'monthly'}) is an auto-renewing subscription at ${offer.priceLabel}.`
      : `${offer.displayName} (${offer.period === 'annual' ? 'yearly' : 'monthly'}) is an auto-renewing subscription; ${store === 'app_store' ? 'the App Store' : store === 'google_play' ? 'Google Play' : 'checkout'} shows its price before you confirm.`,
    `Payment is charged to your ${labels.account} when you confirm the purchase.`,
    store === 'web'
      ? `It renews automatically every ${unit} at the then-current price until you cancel; each renewal is charged to the same card at the start of the new period.`
      : `It renews automatically every ${unit} at the then-current price unless auto-renew is turned off at least 24 hours before the end of the current period; renewal is charged within the 24 hours before the period ends.`,
    `Manage or cancel any time in ${labels.settings}. Cancelling stops the next renewal; you keep access until the end of the period you paid for.`,
    'There is no free trial.',
  ];
  if (offer.founding) lines.push('Founding 100: the founding price holds only while the subscription stays continuously active. If it lapses, the founding price ends and re-subscribing is at the current price.');
  else if (offer.note && offer.plan === 'chief_of_staff' && offer.period === 'monthly') lines.push(`${offer.note} The intro price is for new subscribers only, as the ${store === 'web' ? 'checkout' : 'store'} determines.`);
  lines.push('Buying a plan makes capability available. It never gives APM permission to act for you; you grant that separately, and you can revoke it.');
  return lines;
}

/** Store-required subscription disclosure (App Store 3.1.2 / Play) for Virtual AI Coach & Bundle. */
export function coachSubscriptionDisclosure(store: BillingChannel, offer: CoachOffer): string[] {
  const every = coachRenewalWords(offer.period);
  const kind = offer.period === 'annual' ? 'yearly' : offer.period === 'six_month' ? '6-month' : 'monthly';
  const labels = STORE_LABELS[store];
  const lines = [
    offer.priceLabel
      ? `${offer.displayName} (${kind}) is an auto-renewing subscription at ${offer.priceLabel}.`
      : `${offer.displayName} (${kind}) is an auto-renewing subscription; ${store === 'app_store' ? 'the App Store' : store === 'google_play' ? 'Google Play' : 'checkout'} shows its price before you confirm.`,
    `Payment is charged to your ${labels.account} when you confirm the purchase.`,
    store === 'web'
      ? `It renews automatically ${every} at the then-current price until you cancel; each renewal is charged to the same card at the start of the new period.`
      : `It renews automatically ${every} at the then-current price unless auto-renew is turned off at least 24 hours before the end of the current period; renewal is charged within the 24 hours before the period ends.`,
    `Manage or cancel any time in ${labels.settings}. Cancelling stops the next renewal; you keep access until the end of the period you paid for.`,
    'There is no free trial.',
  ];
  if (offer.plan === 'virtual_coach') {
    lines.push('Virtual AI Coach works standalone on the Coach tab with no Executive OS plan required, or stacked alongside Executive Roundtable or Executive Suite.');
  } else {
    lines.push('If you already hold a separate Virtual AI Coach add-on, cancel that separate add-on after upgrading to this bundle so you are not billed twice.');
  }
  return lines;
}
