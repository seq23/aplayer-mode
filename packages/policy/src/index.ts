export type AutonomyLevel = 0 | 1 | 2 | 3 | 4 | 5;

export type ProductPlan = 'beta' | 'chief_of_staff' | 'life_os' | 'autopilot' | 'household';

export type ProductCapability =
  | 'personal_os'
  | 'today_radar'
  | 'calendar_email_awareness'
  | 'coaching'
  | 'prepare_actions'
  | 'life_os_domains'
  | 'execute_with_approval'
  | 'standing_autopilot'
  /** More than one connected calendar / inbox at once (work AND personal). Autopilot only;
   * enforced in the database by private.apm_has_multi_account_access (0065). */
  | 'multi_account'
  | 'household_shared_graph';

export interface ProductPlanPolicy {
  plan: ProductPlan;
  displayName: string;
  promise: string;
  publicAvailability: 'beta' | 'available' | 'waitlist';
  capabilities: ProductCapability[];
}

export const productPlanPolicies: Record<ProductPlan, ProductPlanPolicy> = {
  beta: {
    plan: 'beta',
    displayName: 'Executive Roundtable Beta',
    promise: 'APM notices, prioritizes, plans, coaches and prepares supported actions.',
    publicAvailability: 'beta',
    capabilities: ['personal_os','today_radar','calendar_email_awareness','coaching','prepare_actions'],
  },
  chief_of_staff: {
    plan: 'chief_of_staff',
    displayName: 'Executive Roundtable',
    promise: 'Your five-person executive team, in one app. APM plans and coaches you; you do the last step.',
    publicAvailability: 'available',
    capabilities: ['personal_os','today_radar','calendar_email_awareness','coaching','prepare_actions'],
  },
  life_os: {
    plan: 'life_os',
    displayName: 'Executive Suite',
    promise: 'APM keeps your whole life on one plan and acts on your calendar when you tap yes: everything in Executive Roundtable, plus relationships, appointments and travel, bills and subscriptions, meals, health and life admin on the same Today and Radar.',
    publicAvailability: 'available',
    capabilities: ['personal_os','today_radar','calendar_email_awareness','coaching','prepare_actions','life_os_domains','execute_with_approval'],
  },
  autopilot: {
    plan: 'autopilot',
    displayName: 'Autopilot',
    promise: 'APM moves and books calendar time on its own inside rules you set: everything in Executive Suite, across every calendar account you connect (work and personal at once). It never spends money.',
    publicAvailability: 'available',
    capabilities: ['personal_os','today_radar','calendar_email_awareness','coaching','prepare_actions','life_os_domains','execute_with_approval','standing_autopilot','multi_account'],
  },
  household: {
    plan: 'household',
    displayName: 'Household OS',
    promise: 'Coordinate shared household mental load.',
    publicAvailability: 'waitlist',
    capabilities: [],
  },
};

/**
 * THE price list (owner-decided, final, 2026-10-07; ADR-0004). Every doc that
 * states a price is pinned to these constants by packages/policy/test/pricing.test.mjs,
 * and the API's plan labels are derived from them. Change a price here and in
 * ADR-0004 together, never in a doc alone.
 *
 * Tiers are cumulative and every tier reduces cognitive load (upper tiers more).
 * A price buys capability, never autonomy: authority still needs explicit user
 * permission AND server policy AND kill switches (see decideAuthority).
 */
export type PaidPlan = 'chief_of_staff' | 'life_os' | 'autopilot';

export interface PlanPrice {
  plan: PaidPlan;
  displayName: string;
  /** The one-line job of the tier. */
  tagline: string;
  /** USD cents per month, before any intro offer. */
  monthlyUsdCents: number;
  /** USD cents per year for the annual plan ("2 months free": 10 x monthly; ADR-0005). */
  annualUsdCents: number;
  /** The tier this one fully includes (cumulative ladder). */
  includes: PaidPlan | null;
}

// Display names (owner-decided, 2026-10-07; ADR-0006). The keys `chief_of_staff` and
// `life_os` are internal only: "Chief of Staff" is one of the five JOBS every plan does,
// never a plan name, and "Life OS" is never shown to users.
export const PLAN_PRICES: Readonly<Record<PaidPlan, PlanPrice>> = {
  chief_of_staff: { plan: 'chief_of_staff', displayName: 'Executive Roundtable', tagline: 'plans and coaches you', monthlyUsdCents: 2499, annualUsdCents: 24999, includes: null },
  life_os: { plan: 'life_os', displayName: 'Executive Suite', tagline: 'acts when you tap yes', monthlyUsdCents: 3999, annualUsdCents: 39999, includes: 'chief_of_staff' },
  autopilot: { plan: 'autopilot', displayName: 'Autopilot', tagline: 'handles it inside your rules', monthlyUsdCents: 7999, annualUsdCents: 79999, includes: 'life_os' },
};

/**
 * Intro offers exist on Executive Roundtable (internal key `chief_of_staff`) MONTHLY only
 * (never annual, never Executive Suite / Autopilot). The constant keeps its internal name on
 * purpose: plan keys, store product ids and DB values were not renamed (ADR-0006).
 */
/** Billed AI calls per member per day (src/paidCalls.ts enforces it); the disclosed limit. */
export const PAID_AI_DAILY_LIMIT = 300;
/** The ONE sentence that discloses it: the paywall, both store listings and the Terms quote it exactly. */
export const DAILY_AI_LIMIT_LINE = `Fair use: up to ${PAID_AI_DAILY_LIMIT} AI requests a day per member. After that, coaching and planning keep working without AI, and inbox scanning starts again the next day.`;

export const CHIEF_OF_STAFF_INTRO_OFFERS = {
  /** First 100 subscribers: the intro price for as long as they stay continuously subscribed. */
  founding100: { subscribers: 100, monthlyUsdCents: 999, lockedWhileContinuouslySubscribed: true },
  /** Everyone else: the intro price for the first months, then the standard price. */
  introductory: { monthlyUsdCents: 999, months: 3, thenMonthlyUsdCents: 2499 },
} as const;

/**
 * Billing channels, all via RevenueCat (Phase D, docs/33). `app_store` and `google_play` are
 * in-app subscriptions; `web` is RevenueCat Web Billing (card checkout through the RevenueCat
 * Web Purchase Link, owner ruling 7 Oct 2026 "stripe first for the apps") and is offered ONLY
 * in the web app and the sideload Android APK, never in a store build (App Store 3.1.1,
 * Google Play payments policy; docs/33 §9, apps/mobile/src/billing/distribution.ts).
 */
export const BILLING_CHANNELS = ['app_store', 'google_play', 'web'] as const;
export type BillingChannel = (typeof BILLING_CHANNELS)[number];
/** The in-app store channels (a store build can buy only through these). */
export const STORE_CHANNELS = ['app_store', 'google_play'] as const satisfies ReadonlyArray<BillingChannel>;
export type StoreChannel = (typeof STORE_CHANNELS)[number];

export type BillingPeriod = 'monthly' | 'annual';
/** `standard` = list price (Executive Roundtable monthly carries the 3-month intro); `founding` = the Founding 100 product. */
export type BillingOffer = 'standard' | 'founding';

export interface BillingProduct {
  /** The store product identifier exactly as RevenueCat reports it (`product_id` in webhooks). */
  productId: string;
  store: BillingChannel;
  plan: PaidPlan;
  period: BillingPeriod;
  offer: BillingOffer;
  /** Store list price in USD cents (the intro / founding price is the store's own configuration). */
  usdCents: number;
}

const product = (productId: string, store: BillingChannel, plan: PaidPlan, period: BillingPeriod, offer: BillingOffer = 'standard'): BillingProduct => ({
  productId, store, plan, period, offer,
  usdCents: offer === 'founding' ? CHIEF_OF_STAFF_INTRO_OFFERS.founding100.monthlyUsdCents
    : period === 'annual' ? PLAN_PRICES[plan].annualUsdCents : PLAN_PRICES[plan].monthlyUsdCents,
});

/**
 * THE store product catalog (docs/33-BILLING-PHASE-D.md). The database seeds the
 * same rows (migration 0040, private.billing_products) and the webhook maps a
 * product id to a plan ONLY through that table, never through anything the client
 * or the event's own entitlement list says. services/api/test/billing-db.test.mjs
 * pins the migration seed to this constant.
 *
 * App Store: one subscription group, one product per row. Google Play: one
 * subscription per tier with base plans; RevenueCat reports `<subscription>:<base plan>`.
 * Web (RevenueCat Web Billing): `apm_web_<tier>_<period>[_founding]`, created in the
 * RevenueCat dashboard with EXACTLY these identifiers (WEB_BILLING_CONFIG, docs/33 §9).
 */
export const BILLING_PRODUCTS: ReadonlyArray<BillingProduct> = [
  product('apm_cos_monthly', 'app_store', 'chief_of_staff', 'monthly'),
  product('apm_cos_monthly_founding', 'app_store', 'chief_of_staff', 'monthly', 'founding'),
  product('apm_cos_annual', 'app_store', 'chief_of_staff', 'annual'),
  product('apm_lifeos_monthly', 'app_store', 'life_os', 'monthly'),
  product('apm_lifeos_annual', 'app_store', 'life_os', 'annual'),
  product('apm_autopilot_monthly', 'app_store', 'autopilot', 'monthly'),
  product('apm_autopilot_annual', 'app_store', 'autopilot', 'annual'),
  product('apm_cos:monthly', 'google_play', 'chief_of_staff', 'monthly'),
  product('apm_cos:founding-monthly', 'google_play', 'chief_of_staff', 'monthly', 'founding'),
  product('apm_cos:annual', 'google_play', 'chief_of_staff', 'annual'),
  product('apm_lifeos:monthly', 'google_play', 'life_os', 'monthly'),
  product('apm_lifeos:annual', 'google_play', 'life_os', 'annual'),
  product('apm_autopilot:monthly', 'google_play', 'autopilot', 'monthly'),
  product('apm_autopilot:annual', 'google_play', 'autopilot', 'annual'),
  product('apm_web_cos_monthly', 'web', 'chief_of_staff', 'monthly'),
  product('apm_web_cos_monthly_founding', 'web', 'chief_of_staff', 'monthly', 'founding'),
  product('apm_web_cos_annual', 'web', 'chief_of_staff', 'annual'),
  product('apm_web_lifeos_monthly', 'web', 'life_os', 'monthly'),
  product('apm_web_lifeos_annual', 'web', 'life_os', 'annual'),
  product('apm_web_autopilot_monthly', 'web', 'autopilot', 'monthly'),
  product('apm_web_autopilot_annual', 'web', 'autopilot', 'annual'),
];

/**
 * RevenueCat Web Billing (card checkout) — everything the dashboard step must match.
 * The database maps these webhook `store` values to the `web` channel (migration 0092):
 * RC_BILLING is RevenueCat Web Billing; STRIPE is RevenueCat's Stripe Billing integration.
 */
export const WEB_BILLING_CONFIG = {
  /** RevenueCat webhook `store` values that mean the web channel. */
  webhookStores: ['RC_BILLING', 'STRIPE'] as const,
  /** The web product identifiers to create in RevenueCat Web Billing, in dashboard order. */
  productIds: [
    'apm_web_cos_monthly', 'apm_web_cos_monthly_founding', 'apm_web_cos_annual',
    'apm_web_lifeos_monthly', 'apm_web_lifeos_annual', 'apm_web_autopilot_monthly', 'apm_web_autopilot_annual',
  ] as const,
  /** Where RevenueCat redirects after a successful card purchase (dashboard: success behaviour = redirect). */
  returnUrl: 'https://app.aplayermode.com/billing/return',
  /** Build-time config of the app (apps/mobile): the Web Purchase Link of each offering. */
  purchaseLinkEnv: { default: 'EXPO_PUBLIC_RC_WEB_PURCHASE_URL', founding: 'EXPO_PUBLIC_RC_WEB_PURCHASE_URL_FOUNDING' },
  /** Worker secret: comma-separated APM user ids whose SANDBOX (test-card) events production honours. */
  sandboxTesterSecret: 'BILLING_SANDBOX_TESTER_IDS',
  /** Worker secret: a RevenueCat API v2 key with read access to customer information (customer portal links). */
  portalKeySecret: 'REVENUECAT_API_V2_KEY',
} as const;

/** RevenueCat identifiers (dashboard configuration in docs/33). */
export const REVENUECAT_CONFIG = {
  /** RevenueCat entitlements, one per tier; informational only (the server maps product ids). */
  entitlements: { chief_of_staff: 'chief_of_staff', life_os: 'life_os', autopilot: 'autopilot' } as Readonly<Record<PaidPlan, string>>,
  /** Offering shown to everyone; Executive Roundtable monthly carries the 3-month intro. */
  defaultOffering: 'default',
  /** Offering shown ONLY when the server reserved a Founding 100 slot for this user. */
  foundingOffering: 'founding',
  /** Package identifiers inside both offerings. */
  packages: {
    chief_of_staff: { monthly: 'cos_monthly', annual: 'cos_annual' },
    life_os: { monthly: 'lifeos_monthly', annual: 'lifeos_annual' },
    autopilot: { monthly: 'autopilot_monthly', annual: 'autopilot_annual' },
  } as Readonly<Record<PaidPlan, Readonly<Record<BillingPeriod, string>>>>,
  /** Webhook route on the APM API (Worker). */
  webhookPath: '/v1/billing/revenuecat/webhook',
} as const;

export function billingProductFor(productId: string): BillingProduct | undefined {
  return BILLING_PRODUCTS.find((item) => item.productId === productId);
}

/**
 * Virtual AI Coach pricing & product catalogue (docs/39-VIRTUAL-AI-COACH-PLAN.md; her ruling 5 Dec 2026,
 * the a-player-mode brain's Settled decisions). Kept apart from the 3 base OS tiers in PLAN_PRICES /
 * BILLING_PRODUCTS, so the base-tier contracts and RevenueCat maps stay as they are:
 *   - Autopilot + Virtual AI Coach bundle (`autopilot_coach`, Group 1 above Autopilot): $149.99 a month,
 *     or $749.99 every 6 months (pay 5 months, get 6). There is no yearly bundle.
 *   - Virtual AI Coach (`virtual_coach`, Group 2, alone or alongside a plan): $99.99 a month, or
 *     $899.99 a year (pay 9 months, get 12).
 */
export type CoachBillingPlan = 'autopilot_coach' | 'virtual_coach';
export type BillingEntitlementScope = 'os_tier' | 'coach_addon' | 'voice_pack';
/** Each coach plan sells monthly and ONE longer period: the bundle every 6 months, the coach alone yearly. */
export type CoachLongPeriod = 'annual' | 'six_month';
export type CoachBillingPeriod = 'monthly' | CoachLongPeriod;

export interface CoachLongPlan {
  period: CoachLongPeriod;
  usdCents: number;
  /** Months one payment covers (12 for yearly, 6 for the 6-month plan). */
  months: number;
  /** Months it costs at the monthly price: the rest are free (9 of 12; 5 of 6). */
  paidMonths: number;
}

export interface CoachPlanPrice {
  plan: CoachBillingPlan;
  displayName: string;
  tagline: string;
  monthlyUsdCents: number;
  /** The one longer plan this sells (store-native strings are what a buyer sees; this is the USD list price). */
  long: CoachLongPlan;
  subscriptionGroup: 'group_1_os' | 'group_2_coach';
  includes: ReadonlyArray<'autopilot' | 'virtual_coach'>;
}

export const COACH_BUNDLE_PRICE: CoachPlanPrice = {
  plan: 'autopilot_coach',
  displayName: 'Autopilot + Virtual AI Coach',
  tagline: 'Autopilot plus your AI coach, Cindy Mercer',
  monthlyUsdCents: 14999,
  long: { period: 'six_month', usdCents: 74999, months: 6, paidMonths: 5 },
  subscriptionGroup: 'group_1_os',
  includes: ['autopilot', 'virtual_coach'],
};

export const VIRTUAL_COACH_ADDON_PRICE: CoachPlanPrice = {
  plan: 'virtual_coach',
  displayName: 'Virtual AI Coach',
  tagline: 'your AI coach, Cindy Mercer, standalone or stacked',
  monthlyUsdCents: 9999,
  long: { period: 'annual', usdCents: 89999, months: 12, paidMonths: 9 },
  subscriptionGroup: 'group_2_coach',
  includes: [],
};

export const COACH_PLAN_PRICES: Readonly<Record<CoachBillingPlan, CoachPlanPrice>> = {
  autopilot_coach: COACH_BUNDLE_PRICE,
  virtual_coach: VIRTUAL_COACH_ADDON_PRICE,
};

/** "/month", "/year" or " every 6 months", after a price string ("$749.99 every 6 months"). */
export function coachPeriodSuffix(period: CoachBillingPeriod): string {
  return period === 'monthly' ? '/month' : period === 'annual' ? '/year' : ' every 6 months';
}

/** "every month", "every year", "every 6 months": how often it renews. */
export function coachRenewalWords(period: CoachBillingPeriod): string {
  return period === 'monthly' ? 'every month' : period === 'annual' ? 'every year' : 'every 6 months';
}

/** The longer plan's deal: "Pay 9 months, get 12 (3 months free)" / "Pay 5 months, get 6 (1 month free)". */
export function coachLongDealLine(price: CoachPlanPrice): string {
  const free = price.long.months - price.long.paidMonths;
  return `Pay ${price.long.paidMonths} months, get ${price.long.months} (${free} ${free === 1 ? 'month' : 'months'} free)`;
}

export interface CoachBillingProduct {
  productId: string;
  store: BillingChannel;
  plan: CoachBillingPlan;
  period: CoachBillingPeriod;
  offer: 'standard';
  entitlementScope: 'os_tier' | 'coach_addon';
  usdCents: number;
}

const coachProduct = (
  productId: string,
  store: BillingChannel,
  plan: CoachBillingPlan,
  period: CoachBillingPeriod,
  usdCents?: number,
): CoachBillingProduct => {
  const price = COACH_PLAN_PRICES[plan];
  // A period this plan does not sell is a typo in this file: fail at load, never price it as monthly.
  if (usdCents === undefined && period !== 'monthly' && period !== price.long.period) throw new Error(`coach_period_not_sold:${productId}`);
  return {
    productId,
    store,
    plan,
    period,
    offer: 'standard',
    entitlementScope: plan === 'autopilot_coach' ? 'os_tier' : 'coach_addon',
    usdCents: usdCents ?? (period === 'monthly' ? price.monthlyUsdCents : price.long.usdCents),
  };
};

/**
 * The Virtual AI Coach products on sale: App Store and Google Play only (8 rows; seeded by migrations 0110 and 0117).
 * The coach is an app feature only, never sold on the web (her ruling 18 Dec 2026: "i think the coach shoudl be an
 * app feature only for APM"); the web rows are in RETIRED_COACH_BILLING_PRODUCTS.
 */
export const COACH_BILLING_PRODUCTS: ReadonlyArray<CoachBillingProduct> = [
  coachProduct('apm_autopilot_coach_monthly', 'app_store', 'autopilot_coach', 'monthly'),
  coachProduct('apm_autopilot_coach_six_month', 'app_store', 'autopilot_coach', 'six_month'),
  coachProduct('apm_coach_monthly', 'app_store', 'virtual_coach', 'monthly'),
  coachProduct('apm_coach_annual', 'app_store', 'virtual_coach', 'annual'),
  coachProduct('apm_autopilot_coach:monthly', 'google_play', 'autopilot_coach', 'monthly'),
  coachProduct('apm_autopilot_coach:six-month', 'google_play', 'autopilot_coach', 'six_month'),
  coachProduct('apm_coach:monthly', 'google_play', 'virtual_coach', 'monthly'),
  coachProduct('apm_coach:annual', 'google_play', 'virtual_coach', 'annual'),
];

/**
 * Coach products no longer sold: the yearly bundle (her ruling 5 Dec 2026; the store products are deleted)
 * and every web coach row (her ruling 18 Dec 2026: the coach is app-only).
 * Its server catalogue rows stay (migrations are additive), so an event for one is still applied:
 * whoever holds one keeps what they paid for. Never offered, never shown, never priced.
 */
export const RETIRED_COACH_BILLING_PRODUCTS: ReadonlyArray<CoachBillingProduct> = [
  coachProduct('apm_autopilot_coach_annual', 'app_store', 'autopilot_coach', 'annual', 149999),
  coachProduct('apm_autopilot_coach:annual', 'google_play', 'autopilot_coach', 'annual', 149999),
  coachProduct('apm_web_autopilot_coach_annual', 'web', 'autopilot_coach', 'annual', 149999),
  // Web coach rows, retired 18 Dec 2026 (coach is app-only). Never created in RevenueCat, never sold;
  // kept so the server catalogue (migrations are additive) still maps any event for one.
  coachProduct('apm_web_autopilot_coach_monthly', 'web', 'autopilot_coach', 'monthly'),
  coachProduct('apm_web_autopilot_coach_six_month', 'web', 'autopilot_coach', 'six_month'),
  coachProduct('apm_web_coach_monthly', 'web', 'virtual_coach', 'monthly'),
  coachProduct('apm_web_coach_annual', 'web', 'virtual_coach', 'annual'),
];

export function coachBillingProductFor(productId: string): CoachBillingProduct | undefined {
  return COACH_BILLING_PRODUCTS.find((item) => item.productId === productId)
    ?? RETIRED_COACH_BILLING_PRODUCTS.find((item) => item.productId === productId);
}

/** RevenueCat configuration for Group 1 Bundle & Group 2 Virtual AI Coach (docs/39 §7.2). */
export const COACH_REVENUECAT_CONFIG = {
  coachOffering: 'coach_addon',
  entitlements: {
    virtual_coach: 'virtual_coach',
    autopilot_coach: 'virtual_coach',
  },
  bundlePackages: {
    monthly: 'autopilot_coach_monthly',
    six_month: 'autopilot_coach_six_month',
  },
  coachPackages: {
    monthly: 'coach_monthly',
    annual: 'coach_annual',
  },
  /** None: the coach is sold in the app stores only (her ruling 18 Dec 2026). */
  webProductIds: [] as const,
} as const;

/** The RevenueCat package for a coach plan: monthly, or the plan's one longer period. */
export function coachPackageFor(plan: CoachBillingPlan, choice: 'monthly' | 'long'): string {
  if (plan === 'autopilot_coach') return choice === 'monthly' ? COACH_REVENUECAT_CONFIG.bundlePackages.monthly : COACH_REVENUECAT_CONFIG.bundlePackages.six_month;
  return choice === 'monthly' ? COACH_REVENUECAT_CONFIG.coachPackages.monthly : COACH_REVENUECAT_CONFIG.coachPackages.annual;
}

/** The coach plan cards GET /v1/product/plan returns (the API and the app preview both use this one builder). */
export function coachPlanCatalog() {
  return [COACH_BUNDLE_PRICE, VIRTUAL_COACH_ADDON_PRICE].map((price) => ({
    plan: price.plan,
    displayName: price.displayName,
    tagline: price.tagline,
    subscriptionGroup: price.subscriptionGroup,
    monthlyUsdCents: price.monthlyUsdCents,
    monthlyPriceLabel: `${formatUsdCents(price.monthlyUsdCents)}${coachPeriodSuffix('monthly')}`,
    longPeriod: price.long.period,
    longUsdCents: price.long.usdCents,
    longPriceLabel: `${formatUsdCents(price.long.usdCents)}${coachPeriodSuffix(price.long.period)}`,
    longDeal: coachLongDealLine(price),
    ...(price.plan === 'virtual_coach' ? { offeringId: COACH_REVENUECAT_CONFIG.coachOffering } : {}),
    packages: { monthly: coachPackageFor(price.plan, 'monthly'), long: coachPackageFor(price.plan, 'long') },
  }));
}

export function formatUsdCents(cents: number): string {
  if (!Number.isInteger(cents) || cents < 0) throw new Error('price_cents_invalid');
  return `$${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}

/** The plan labels the API returns; derived from PLAN_PRICES, never typed by hand. */
export const planPriceLabels: Readonly<Record<ProductPlan, string>> = {
  beta: 'Free during beta',
  chief_of_staff: `${formatUsdCents(PLAN_PRICES.chief_of_staff.monthlyUsdCents)}/mo or ${formatUsdCents(PLAN_PRICES.chief_of_staff.annualUsdCents)}/yr · founding 100: ${formatUsdCents(CHIEF_OF_STAFF_INTRO_OFFERS.founding100.monthlyUsdCents)}/mo locked · everyone else: ${formatUsdCents(CHIEF_OF_STAFF_INTRO_OFFERS.introductory.monthlyUsdCents)}/mo for the first ${CHIEF_OF_STAFF_INTRO_OFFERS.introductory.months} months`,
  life_os: `${formatUsdCents(PLAN_PRICES.life_os.monthlyUsdCents)}/mo or ${formatUsdCents(PLAN_PRICES.life_os.annualUsdCents)}/yr · includes ${PLAN_PRICES.chief_of_staff.displayName}`,
  autopilot: `${formatUsdCents(PLAN_PRICES.autopilot.monthlyUsdCents)}/mo or ${formatUsdCents(PLAN_PRICES.autopilot.annualUsdCents)}/yr · includes ${PLAN_PRICES.life_os.displayName}`,
  household: 'Waitlist only',
};

export function capabilitiesForPlan(plan: ProductPlan): ProductCapability[] {
  return [...productPlanPolicies[plan].capabilities];
}

export function planHasCapability(plan: ProductPlan, capability: ProductCapability): boolean {
  return productPlanPolicies[plan].capabilities.includes(capability);
}

export function isPubliclySelectablePlan(plan: ProductPlan): boolean {
  return productPlanPolicies[plan].publicAvailability === 'available';
}

export type ActionDomain =
  | 'calendar'
  | 'email'
  | 'routine'
  | 'life_graph'
  | 'purchase'
  | 'notification'
  | 'connector'
  | 'appointment'
  | 'subscription';

export function maxAutonomyForPlan(plan: ProductPlan, domain: ActionDomain): AutonomyLevel {
  if (plan === 'beta' || plan === 'chief_of_staff') return 3;
  if (plan === 'life_os') return 4;
  if (plan === 'autopilot') return domain === 'purchase' ? 2 : 5;
  if (plan === 'household') return 0;
  return 0;
}

export interface PermissionGrant {
  userId: string;
  domain: ActionDomain;
  maxLevel: AutonomyLevel;
  enabled: boolean;
  updatedAt: string;
}

export interface Entitlement {
  domain: ActionDomain;
  maxAvailableLevel: AutonomyLevel;
  enabled: boolean;
}

export interface AuthorityRequest {
  userId: string;
  domain: ActionDomain;
  requestedLevel: AutonomyLevel;
  permission?: PermissionGrant;
  entitlement?: Entitlement;
  globalExecutionEnabled: boolean;
  domainExecutionEnabled: boolean;
}

export interface AuthorityDecision {
  allowed: boolean;
  effectiveLevel: AutonomyLevel;
  reason:
    | 'allowed'
    | 'global_execution_disabled'
    | 'domain_execution_disabled'
    | 'capability_not_entitled'
    | 'permission_missing_or_disabled'
    | 'permission_too_low'
    | 'entitlement_too_low';
}

export function decideAuthority(request: AuthorityRequest): AuthorityDecision {
  if (!request.globalExecutionEnabled) {
    return { allowed: false, effectiveLevel: 0, reason: 'global_execution_disabled' };
  }

  if (!request.domainExecutionEnabled) {
    return { allowed: false, effectiveLevel: 0, reason: 'domain_execution_disabled' };
  }

  const entitlement = request.entitlement;
  if (!entitlement?.enabled) {
    return { allowed: false, effectiveLevel: 0, reason: 'capability_not_entitled' };
  }

  const permission = request.permission;
  if (!permission?.enabled || permission.userId !== request.userId || permission.domain !== request.domain) {
    return { allowed: false, effectiveLevel: 0, reason: 'permission_missing_or_disabled' };
  }

  const effectiveLevel = Math.min(
    permission.maxLevel,
    entitlement.maxAvailableLevel,
  ) as AutonomyLevel;

  if (entitlement.maxAvailableLevel < request.requestedLevel) {
    return { allowed: false, effectiveLevel, reason: 'entitlement_too_low' };
  }

  if (permission.maxLevel < request.requestedLevel) {
    return { allowed: false, effectiveLevel, reason: 'permission_too_low' };
  }

  return { allowed: true, effectiveLevel, reason: 'allowed' };
}

export const autonomyLabels: Record<AutonomyLevel, string> = {
  0: 'Observe',
  1: 'Remind',
  2: 'Recommend',
  3: 'Prepare',
  4: 'Approve & execute',
  5: 'Autopilot',
};

// ---------------------------------------------------------------------------
// Phase C — Autopilot standing rules (docs/31-AUTOPILOT-PHASE-C.md)
//
// The database (migration 0018) is the authority boundary; these deterministic
// helpers mirror it so the Worker can fail closed early and the app can explain
// a decision before it asks the server.
// ---------------------------------------------------------------------------

export type StandingActionClass =
  | 'calendar.create'
  | 'email.draft'
  | 'email.send'
  | 'calendar.reschedule'
  | 'calendar.decline'
  | 'appointment.book'
  | 'subscription.cancel';

export type StandingUndo = 'delete_event' | 'delete_draft' | 'restore_time' | 'reaccept' | 'none';

export interface StandingActionClassPolicy {
  actionClass: StandingActionClass;
  /** Permission/entitlement domain (permissions.domain). */
  domain: Extract<ActionDomain, 'calendar' | 'email' | 'appointment' | 'subscription'>;
  /** The provider connector that executes it — and whose kill switch governs it. */
  connector: 'calendar' | 'email';
  actionType: StandingActionClass;
  label: string;
  reversible: boolean;
  undo: StandingUndo;
  /** Shown on the done-list: what Undo does, or a clear "Can't undo". */
  undoLabel: string;
}

/**
 * The whole allow-list (mirrors public.autopilot_action_classes, migration 0033;
 * expanded from two classes by ADR-0003, the owner's ruling of 6 Oct 2026).
 * Anything not listed here can never be a standing rule.
 */
export const standingActionClasses: Record<StandingActionClass, StandingActionClassPolicy> = {
  'calendar.create': {
    actionClass: 'calendar.create', domain: 'calendar', connector: 'calendar', actionType: 'calendar.create',
    label: 'Schedule a new calendar block (e.g. a routine)', reversible: true, undo: 'delete_event',
    undoLabel: 'Undo removes the event APM created.',
  },
  'email.draft': {
    actionClass: 'email.draft', domain: 'email', connector: 'email', actionType: 'email.draft',
    label: 'Prepare an email draft', reversible: true, undo: 'delete_draft',
    undoLabel: 'Undo deletes the draft APM prepared.',
  },
  'email.send': {
    actionClass: 'email.send', domain: 'email', connector: 'email', actionType: 'email.send',
    label: 'Send scheduling replies, follow-ups, confirmations and your templates', reversible: false, undo: 'none',
    undoLabel: "Can't undo: a sent message cannot be recalled.",
  },
  'calendar.reschedule': {
    actionClass: 'calendar.reschedule', domain: 'calendar', connector: 'calendar', actionType: 'calendar.reschedule',
    label: 'Move flexible meetings (never Deep Work or foreground blocks)', reversible: true, undo: 'restore_time',
    undoLabel: 'Undo moves the meeting back to its original time (attendees are notified again).',
  },
  'calendar.decline': {
    actionClass: 'calendar.decline', domain: 'calendar', connector: 'calendar', actionType: 'calendar.decline',
    label: 'Decline invitations that break your boundaries, with a polite note', reversible: true, undo: 'reaccept',
    undoLabel: 'Undo re-accepts the invitation; the organizer has already seen the decline note.',
  },
  'appointment.book': {
    actionClass: 'appointment.book', domain: 'appointment', connector: 'email', actionType: 'appointment.book',
    label: 'Request FREE appointments from providers you list', reversible: false, undo: 'none',
    undoLabel: "Can't undo: the request was emailed. Reply to the provider to cancel.",
  },
  'subscription.cancel': {
    actionClass: 'subscription.cancel', domain: 'subscription', connector: 'email', actionType: 'subscription.cancel',
    label: 'Cancel subscriptions by email (saves money, never spends it)', reversible: false, undo: 'none',
    undoLabel: "Can't undo: the cancellation was emailed. Re-subscribing would spend money, so APM never does it.",
  },
};

/**
 * Rejected by name, in the database and in the app. Autopilot may save money
 * but never spend it, and never makes clinical choices.
 */
export const forbiddenStandingActions: ReadonlyArray<{ match: string; reason: string }> = [
  { match: 'purchase.*', reason: 'No autonomous purchasing.' },
  { match: 'payment.*', reason: 'No payments and no entering card or payment details.' },
  { match: 'subscription.upgrade', reason: 'Never upgrades a plan: Autopilot may save money, never spend it.' },
  { match: 'subscription.signup', reason: 'Never signs up for anything that can charge you.' },
  { match: 'healthcare.*', reason: 'No clinical or healthcare decisions; appointments are scheduling logistics only.' },
  { match: 'financial.*', reason: 'No banking, bill payment, transfers or any other money movement.' },
  { match: 'calendar.update', reason: 'Generic event edits can override commitments; only rule-bound moves and declines.' },
  { match: 'connector.*', reason: 'Connector administration always needs the user.' },
];

export function isStandingActionClass(value: string): value is StandingActionClass {
  return Object.prototype.hasOwnProperty.call(standingActionClasses, value);
}


export interface StandingWindow {
  timezone: string;
  /** ISO weekdays, Monday = 1 … Sunday = 7. */
  weekdays: number[];
  windowStart: string;
  windowEnd: string;
  maxPerDay: number;
}

export interface CalendarStandingConstraints extends StandingWindow {
  maxDurationMinutes: number;
  horizonDays: number;
  collision: 'never_overlap_busy';
}

export interface EmailDraftStandingConstraints extends StandingWindow {
  allowedRecipientDomains: string[];
}

export type EmailSendKind = 'scheduling_reply' | 'follow_up' | 'confirmation' | 'template';
export interface EmailTemplate { id: string; label: string; subject: string; body: string }
export interface EmailSendStandingConstraints extends StandingWindow {
  maxPerRecipientPerDay: number;
  allowedKinds: EmailSendKind[];
  allowedRecipients: string[];
  allowedRecipientDomains: string[];
  templates: EmailTemplate[];
}

export interface EventCriteria { matchTitleKeywords: string[]; maxAttendees: number; protectedTitleKeywords: string[] }
export interface RescheduleStandingConstraints extends StandingWindow, EventCriteria {
  horizonDays: number;
  maxShiftDays: number;
  collision: 'never_overlap_busy';
}
export interface Boundary { weekdays: number[]; start: string; end: string }
export interface DeclineStandingConstraints extends EventCriteria {
  timezone: string;
  maxPerDay: number;
  horizonDays: number;
  boundaries: Boundary[];
  declineNote?: string;
}
export type ProviderCategory = 'medical' | 'dental' | 'vision' | 'therapy' | 'vet' | 'personal_care' | 'auto' | 'home' | 'other';
export interface BookingProvider { email: string; label: string; category: ProviderCategory; appointmentTypes: string[] }
export interface AppointmentStandingConstraints extends StandingWindow {
  horizonDays: number;
  providers: BookingProvider[];
}
export interface SubscriptionCancelStandingConstraints {
  timezone: string;
  maxPerDay: number;
  allowedProviderDomains: string[];
}

export type StandingConstraints =
  | CalendarStandingConstraints
  | EmailDraftStandingConstraints
  | EmailSendStandingConstraints
  | RescheduleStandingConstraints
  | DeclineStandingConstraints
  | AppointmentStandingConstraints
  | SubscriptionCancelStandingConstraints;

const HHMM = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const DOMAIN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const ADDRESS = /^[^@\s,;<>"()]+@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;
/** A card-number-shaped run of 13+ digits: outgoing Autopilot text never carries it. */
export const PAYMENT_DATA = /([0-9][ -]?){13,}/;
const EMAIL_SEND_KINDS: EmailSendKind[] = ['scheduling_reply', 'follow_up', 'confirmation', 'template'];
const CATEGORIES: ProviderCategory[] = ['medical', 'dental', 'vision', 'therapy', 'vet', 'personal_care', 'auto', 'home', 'other'];

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h! * 60 + m!;
}

function validTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return timezone.length > 0 && timezone.length <= 120;
  } catch {
    return false;
  }
}

const intIn = (value: unknown, min: number, max: number) => Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
const validWeekdays = (value: unknown) => Array.isArray(value) && value.length >= 1 && value.length <= 7
  && value.every((day) => intIn(day, 1, 7)) && new Set(value).size === value.length;
const textList = (value: unknown, min: number, max: number, maxLen: number) => Array.isArray(value) && value.length >= min && value.length <= max
  && value.every((item) => typeof item === 'string' && item.trim().length >= 1 && item.trim().length <= maxLen && !CONTROL.test(item));
const domainList = (value: unknown, min: number, max: number) => Array.isArray(value) && value.length >= min && value.length <= max
  && value.every((d) => typeof d === 'string' && d.length <= 253 && DOMAIN.test(d));
const isAddress = (value: unknown) => typeof value === 'string' && value.length <= 320 && !CONTROL.test(value) && ADDRESS.test(value.trim().toLowerCase());

const CONSTRAINT_KEYS: Record<StandingActionClass, { allowed: string[]; optional?: string[] }> = {
  'calendar.create': { allowed: ['timezone','weekdays','windowStart','windowEnd','maxDurationMinutes','maxPerDay','horizonDays','collision'] },
  'email.draft': { allowed: ['timezone','weekdays','windowStart','windowEnd','maxPerDay','allowedRecipientDomains'] },
  'email.send': { allowed: ['timezone','weekdays','windowStart','windowEnd','maxPerDay','maxPerRecipientPerDay','allowedKinds','allowedRecipients','allowedRecipientDomains','templates'] },
  'calendar.reschedule': { allowed: ['timezone','weekdays','windowStart','windowEnd','maxPerDay','horizonDays','maxShiftDays','collision','matchTitleKeywords','maxAttendees','protectedTitleKeywords'] },
  'calendar.decline': { allowed: ['timezone','maxPerDay','horizonDays','boundaries','matchTitleKeywords','maxAttendees','protectedTitleKeywords','declineNote'], optional: ['declineNote'] },
  'appointment.book': { allowed: ['timezone','weekdays','windowStart','windowEnd','maxPerDay','horizonDays','providers'] },
  'subscription.cancel': { allowed: ['timezone','maxPerDay','allowedProviderDomains'] },
};

/** Mirrors private.apm_autopilot_check_constraints (0033); returns the problems found. */
export function validateStandingConstraints(actionClass: StandingActionClass, input: Record<string, unknown>): string[] {
  const errors: string[] = [];
  const keys = CONSTRAINT_KEYS[actionClass];
  if (!keys) return ['unsupported_action_class'];
  for (const key of Object.keys(input)) if (!keys.allowed.includes(key)) errors.push(`unknown:${key}`);
  for (const key of keys.allowed) if (!keys.optional?.includes(key) && (input[key] === undefined || input[key] === null)) errors.push(`missing:${key}`);
  if (errors.length) return errors;

  if (typeof input.timezone !== 'string' || !validTimezone(input.timezone)) errors.push('timezone');
  const windowed = keys.allowed.includes('windowStart');
  const start = input.windowStart;
  const end = input.windowEnd;
  if (windowed) {
    if (!validWeekdays(input.weekdays)) errors.push('weekdays');
    if (typeof start !== 'string' || typeof end !== 'string' || !HHMM.test(start) || !HHMM.test(end) || minutesOf(end) <= minutesOf(start)) errors.push('window');
  }
  const criteria = () => {
    if (!textList(input.matchTitleKeywords, 0, 10, 60)) errors.push('matchTitleKeywords');
    if (!intIn(input.maxAttendees, 0, 50)) errors.push('maxAttendees');
    if (!textList(input.protectedTitleKeywords, 0, 10, 60)) errors.push('protectedTitleKeywords');
  };

  switch (actionClass) {
    case 'calendar.create':
      if (!intIn(input.maxDurationMinutes, 15, 240)) errors.push('maxDurationMinutes');
      else if (!errors.includes('window') && (input.maxDurationMinutes as number) > minutesOf(end as string) - minutesOf(start as string)) errors.push('maxDurationMinutes');
      if (!intIn(input.maxPerDay, 1, 10)) errors.push('maxPerDay');
      if (!intIn(input.horizonDays, 1, 30)) errors.push('horizonDays');
      if (input.collision !== 'never_overlap_busy') errors.push('collision');
      break;
    case 'email.draft':
      if (!intIn(input.maxPerDay, 1, 20)) errors.push('maxPerDay');
      if (!domainList(input.allowedRecipientDomains, 1, 10)) errors.push('allowedRecipientDomains');
      break;
    case 'email.send': {
      if (!intIn(input.maxPerDay, 1, 20)) errors.push('maxPerDay');
      if (!intIn(input.maxPerRecipientPerDay, 1, 3)) errors.push('maxPerRecipientPerDay');
      const kinds = input.allowedKinds;
      if (!Array.isArray(kinds) || kinds.length < 1 || kinds.length > 4 || !kinds.every((k) => EMAIL_SEND_KINDS.includes(k as EmailSendKind))) errors.push('allowedKinds');
      const recipients = input.allowedRecipients;
      if (!Array.isArray(recipients) || recipients.length > 25 || !recipients.every(isAddress)) errors.push('allowedRecipients');
      if (!domainList(input.allowedRecipientDomains, 0, 10)) errors.push('allowedRecipientDomains');
      if (Array.isArray(recipients) && Array.isArray(input.allowedRecipientDomains) && recipients.length + input.allowedRecipientDomains.length === 0) errors.push('recipients_required');
      const templates = input.templates;
      const ids = new Set<string>();
      if (!Array.isArray(templates) || templates.length > 10 || !templates.every((t) => {
        if (!t || typeof t !== 'object') return false;
        const { id, label, subject, body, ...rest } = t as Record<string, unknown>;
        const ok = Object.keys(rest).length === 0 && typeof id === 'string' && /^[a-z0-9_-]{1,40}$/.test(id) && !ids.has(id)
          && typeof label === 'string' && label.trim().length >= 1 && label.trim().length <= 80 && !CONTROL.test(label)
          && typeof subject === 'string' && subject.trim().length >= 1 && subject.trim().length <= 300 && !CONTROL.test(subject)
          && typeof body === 'string' && body.length >= 1 && body.length <= 5000;
        if (typeof id === 'string') ids.add(id);
        return ok;
      })) errors.push('templates');
      else if (templates.some((t) => PAYMENT_DATA.test(`${(t as EmailTemplate).subject} ${(t as EmailTemplate).body}`))) errors.push('payment_data');
      if (Array.isArray(kinds) && Array.isArray(templates) && kinds.includes('template') !== templates.length > 0) errors.push('templates');
      break;
    }
    case 'calendar.reschedule':
      if (!intIn(input.maxPerDay, 1, 10)) errors.push('maxPerDay');
      if (!intIn(input.horizonDays, 1, 30)) errors.push('horizonDays');
      if (!intIn(input.maxShiftDays, 0, 7)) errors.push('maxShiftDays');
      if (input.collision !== 'never_overlap_busy') errors.push('collision');
      criteria();
      break;
    case 'calendar.decline': {
      if (!intIn(input.maxPerDay, 1, 10)) errors.push('maxPerDay');
      if (!intIn(input.horizonDays, 1, 30)) errors.push('horizonDays');
      criteria();
      const boundaries = input.boundaries;
      if (!Array.isArray(boundaries) || boundaries.length < 1 || boundaries.length > 10 || !boundaries.every((b) => {
        if (!b || typeof b !== 'object') return false;
        const { weekdays, start: s, end: e, ...rest } = b as Record<string, unknown>;
        return Object.keys(rest).length === 0 && validWeekdays(weekdays) && typeof s === 'string' && typeof e === 'string'
          && HHMM.test(s) && HHMM.test(e) && minutesOf(e) > minutesOf(s);
      })) errors.push('boundaries');
      const note = input.declineNote;
      if (note !== undefined && (typeof note !== 'string' || note.trim().length < 10 || note.trim().length > 500 || CONTROL.test(note))) errors.push('declineNote');
      break;
    }
    case 'appointment.book': {
      if (!intIn(input.maxPerDay, 1, 3)) errors.push('maxPerDay');
      if (!intIn(input.horizonDays, 1, 60)) errors.push('horizonDays');
      const providers = input.providers;
      if (!Array.isArray(providers) || providers.length < 1 || providers.length > 10 || !providers.every((p) => {
        if (!p || typeof p !== 'object') return false;
        const { email, label, category, appointmentTypes, ...rest } = p as Record<string, unknown>;
        return Object.keys(rest).length === 0 && isAddress(email)
          && typeof label === 'string' && label.trim().length >= 1 && label.trim().length <= 80 && !CONTROL.test(label)
          && CATEGORIES.includes(category as ProviderCategory) && textList(appointmentTypes, 1, 5, 80);
      }) || new Set(providers.map((p) => String((p as BookingProvider).email).trim().toLowerCase())).size !== providers.length) errors.push('providers');
      break;
    }
    case 'subscription.cancel':
      if (!intIn(input.maxPerDay, 1, 5)) errors.push('maxPerDay');
      if (!domainList(input.allowedProviderDomains, 1, 10)) errors.push('allowedProviderDomains');
      break;
  }
  return errors;
}

/** Maximum standing-rule lifetime; renewal is an explicit re-grant. */
export const STANDING_RULE_MAX_DAYS = 90;

export interface LocalMoment { date: string; isoWeekday: number; minutes: number }

/** Wall-clock view of an instant in an IANA timezone. */
export function localMoment(instant: Date, timezone: string): LocalMoment {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23',
  }).formatToParts(instant);
  const read = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '';
  const weekday = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].indexOf(read('weekday')) + 1;
  return { date: `${read('year')}-${read('month')}-${read('day')}`, isoWeekday: weekday, minutes: Number(read('hour')) * 60 + Number(read('minute')) };
}



export type StandingAuthorityReason =
  | AuthorityDecision['reason']
  | 'autopilot_execution_disabled'
  | 'unsupported_action_class'
  | 'class_not_activated'
  | 'autopilot_paused'
  | 'rule_inactive'
  | 'rule_expired'
  | 'class_switch_off';

/**
 * Level-5 standing authority =
 * entitlement AND permission(5) AND active unexpired rule AND activated class
 * AND master pause off AND all kill switches on. Paying for Autopilot alone is
 * never sufficient.
 */
export function decideStandingAuthority(input: {
  userId: string;
  actionClass: string;
  plan?: ProductPlan;
  planUsable: boolean;
  permission?: PermissionGrant;
  rule?: { status: 'active' | 'paused' | 'revoked'; expiresAt: string };
  classActivated: boolean;
  masterPaused: boolean;
  globalExecutionEnabled: boolean;
  domainExecutionEnabled: boolean;
  autopilotExecutionEnabled: boolean;
  /** Per-class Worker switch (AUTOPILOT_ENABLED_CLASSES). Off unless listed. */
  classSwitchEnabled: boolean;
  now: Date;
}): { allowed: boolean; reason: StandingAuthorityReason } {
  if (!isStandingActionClass(input.actionClass)) return { allowed: false, reason: 'unsupported_action_class' };
  if (!input.autopilotExecutionEnabled) return { allowed: false, reason: 'autopilot_execution_disabled' };
  if (!input.classSwitchEnabled) return { allowed: false, reason: 'class_switch_off' };
  const domain = standingActionClasses[input.actionClass].domain;
  const base = decideAuthority({
    userId: input.userId,
    domain,
    requestedLevel: 5,
    permission: input.permission,
    entitlement: input.plan && input.planUsable
      ? { domain, maxAvailableLevel: maxAutonomyForPlan(input.plan, domain), enabled: true }
      : undefined,
    globalExecutionEnabled: input.globalExecutionEnabled,
    domainExecutionEnabled: input.domainExecutionEnabled,
  });
  if (!base.allowed) return { allowed: false, reason: base.reason };
  if (input.masterPaused) return { allowed: false, reason: 'autopilot_paused' };
  if (!input.rule || input.rule.status !== 'active') return { allowed: false, reason: 'rule_inactive' };
  // Fail closed: an unparseable expiry is expired, never open-ended.
  const expires = Date.parse(input.rule.expiresAt);
  if (!Number.isFinite(expires) || expires <= input.now.getTime()) return { allowed: false, reason: 'rule_expired' };
  if (!input.classActivated) return { allowed: false, reason: 'class_not_activated' };
  return { allowed: true, reason: 'allowed' };
}

/**
 * The App Review sign-in code (docs/33 §8; RUNBOOK "Before a store review"). ONE rule for the
 * server (services/api/src/reviewLogin.ts: a code of any other shape keeps the route off) and the
 * app's reviewer code box (apps/mobile/src/components/intake/AccountPanel.tsx): today's 6 digits,
 * which every store build so far can type, or 12–24 letters and digits, which only a build with the
 * wider box can type. Letters are case-sensitive, exactly as the code was set.
 */
export const REVIEW_CODE_MAX_LENGTH = 24;
export const REVIEW_CODE_PATTERN = /^(?:\d{6}|[A-Za-z0-9]{12,24})$/;
export function isReviewCodeShape(code: string): boolean {
  return REVIEW_CODE_PATTERN.test(code);
}

export * from './personas.js';
