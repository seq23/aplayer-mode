// What a plan link into /join may do. aplayermode.com/#plans links its two higher cards to
// /join?plan=suite and /join?plan=autopilot. Neither opens a checkout: each card promises
// follow-up reply drafting, which does not work in production (no approved model route reads
// mail signals and email sending is switched off; checked 22 Dec 2026). A plan goes on sale from
// this link only when every promise on its card works. Pure, so apps/mobile/test runs it in Node.
import { PLAN_PRICES, formatUsdCents } from '@apm/policy';

export type JoinPlanLink = 'suite' | 'autopilot' | 'unrecognised';

/** undefined = no ?plan= at all (the Founding 100 / Executive Roundtable path). */
export function joinPlanLink(param: unknown): JoinPlanLink | undefined {
  if (param === undefined) return undefined;
  return param === 'suite' || param === 'autopilot' ? param : 'unrecognised';
}

const price = (plan: 'life_os' | 'autopilot') =>
  `${PLAN_PRICES[plan].displayName}: ${formatUsdCents(PLAN_PRICES[plan].monthlyUsdCents)} a month or ${formatUsdCents(PLAN_PRICES[plan].annualUsdCents)} a year.`;
const NOTHING_CHARGED = 'We have not opened a checkout and nothing has been charged.';

export const PLAN_LINK_COPY: Readonly<Record<JoinPlanLink, { eyebrow: string; title: string; lines: readonly string[] }>> = {
  suite: {
    eyebrow: PLAN_PRICES.life_os.displayName,
    title: 'Not sold from this link yet',
    lines: [price('life_os'), 'This plan promises to draft follow-up replies to your email. That does not work yet, so this button does not sell it.', NOTHING_CHARGED],
  },
  autopilot: {
    eyebrow: PLAN_PRICES.autopilot.displayName,
    title: 'Not sold from this link yet',
    lines: [price('autopilot'), `Autopilot includes everything in ${PLAN_PRICES.life_os.displayName}. One of those things, drafting follow-up replies to your email, does not work yet, so this button does not sell it.`, NOTHING_CHARGED],
  },
  unrecognised: {
    eyebrow: 'Plans',
    title: 'We do not recognise that plan link',
    lines: [NOTHING_CHARGED],
  },
};

export const JOIN_GUARD_COPY = {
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
