// What a plan link into /join says. It opens no checkout: it names the plan, its price and where
// to get it (the iPhone and Android apps, or Settings, Your plan in the web app). The card shows the
// plan's own promise from @apm/policy, the same sentence the plan screen shows. Neither page promises
// follow-up reply drafting: it is off in production (ACTION_EMAIL_EXECUTION is unset on the Worker;
// read 24 Dec 2026). Pure, so apps/mobile/test runs it in Node.
import { PLAN_PRICES, formatUsdCents, productPlanPolicies } from '@apm/policy';

export type JoinPlanLink = 'suite' | 'autopilot' | 'unrecognised';

/** undefined = no ?plan= at all (the Founding 100 / Executive Roundtable path). */
export function joinPlanLink(param: unknown): JoinPlanLink | undefined {
  if (param === undefined) return undefined;
  return param === 'suite' || param === 'autopilot' ? param : 'unrecognised';
}

const price = (plan: 'life_os' | 'autopilot') =>
  `${PLAN_PRICES[plan].displayName}: ${formatUsdCents(PLAN_PRICES[plan].monthlyUsdCents)} a month or ${formatUsdCents(PLAN_PRICES[plan].annualUsdCents)} a year.`;
const NOTHING_CHARGED = 'We have not opened a checkout and nothing has been charged.';
const WHERE = 'Get it in the iPhone or Android app. On the web, sign in, then open Settings, Your plan.';

export const PLAN_LINK_COPY: Readonly<Record<JoinPlanLink, { eyebrow: string; title: string; lines: readonly string[] }>> = {
  suite: {
    eyebrow: PLAN_PRICES.life_os.displayName,
    title: `Where to get ${PLAN_PRICES.life_os.displayName}`,
    lines: [productPlanPolicies.life_os.promise, price('life_os'), WHERE, NOTHING_CHARGED],
  },
  autopilot: {
    eyebrow: PLAN_PRICES.autopilot.displayName,
    title: `Where to get ${PLAN_PRICES.autopilot.displayName}`,
    lines: [productPlanPolicies.autopilot.promise, price('autopilot'), WHERE, NOTHING_CHARGED],
  },
  unrecognised: {
    eyebrow: 'Plans',
    title: 'We do not recognise that plan link',
    lines: [NOTHING_CHARGED],
  },
};

export const JOIN_GUARD_COPY = {
  planScreen: 'Open Your plan',
  roundtable: `Continue with ${PLAN_PRICES.chief_of_staff.displayName}`,
  heldTitle: 'You already have a plan',
  held: (name: string) => `Your account is on ${name}. We have not opened a second checkout.`,
  heldButton: 'Go to your plan',
  unopenedTitle: 'Checkout not opened',
  unread: 'We could not check your account just now, so we have not opened a checkout. Try again in a moment.',
} as const;

/** The name of the paid plan a signed-in account already holds, or undefined. */
export function heldPlanName(entitlement: { plan?: string; status?: string; hasPlan?: boolean; displayName?: string }): string | undefined {
  if (entitlement.hasPlan === false || entitlement.plan === 'beta') return undefined;
  if (!['active', 'trialing', 'past_due'].includes(entitlement.status ?? '')) return undefined;
  return entitlement.displayName?.trim() || 'a paid plan';
}
