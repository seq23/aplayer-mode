// Connected accounts (0065; owner decision 7 Oct 2026): Autopilot connects several calendars
// and inboxes at once (work AND personal); every other plan gets one of each. The database
// enforces the limit; this module only decides what the app SAYS, so a lower plan sees a
// plain upgrade note naming Autopilot instead of a button that would fail.
import { PLAN_PRICES, planHasCapability, type ProductPlan } from '@apm/policy';
import type { IntegrationConnection, IntegrationKind, SubscriptionEntitlement } from '@apm/domain';

/** What the server says works today (GET /v1/product/plan). */
export type ProductFeatures = { mailRead: boolean; emailActions: boolean };

/** Unknown (plan not loaded, offline, older server) is off: never promise what may not run. */
export const featuresOf = (plan?: { features?: ProductFeatures }): ProductFeatures =>
  ({ mailRead: plan?.features?.mailRead === true, emailActions: plan?.features?.emailActions === true });

export const radarSubtitle = (features: ProductFeatures): string =>
  `${features.mailRead ? 'Promises, deadlines and replies' : 'Promises and deadlines'} that are about to slip. APM only shows what it can explain.`;

export const nothingSlippingBody = (features: ProductFeatures): string =>
  `APM tells you here when a ${features.mailRead ? 'promise, deadline or reply' : 'promise or deadline'} needs you.`;

/** The setup card for "Messages I owe". `plain` drops the "(plan + email)" tail: nothing to buy or connect. */
export function repliesCarryLine(features: ProductFeatures): { does: string; plain: boolean } {
  if (!features.mailRead) return { does: 'APM doesn’t read mail for the replies you owe yet.', plain: true };
  const listed = 'Radar lists who is waiting on you once you connect email (offered on Day 2).';
  return { does: features.emailActions ? `${listed} Higher plans draft the replies.` : listed, plain: false };
}

const usable = (entitlement?: SubscriptionEntitlement) =>
  Boolean(entitlement && (entitlement.status === 'active' || entitlement.status === 'trialing'));

export function hasMultiAccount(entitlement?: SubscriptionEntitlement): boolean {
  return usable(entitlement) && planHasCapability(entitlement!.plan as ProductPlan, 'multi_account');
}

/** Mail is read for one thing today, subscription alerts, on Executive Suite and Autopilot. */
export function mailAlerts(entitlement?: SubscriptionEntitlement): boolean {
  return usable(entitlement) && (entitlement!.plan === 'life_os' || entitlement!.plan === 'autopilot');
}

/** Connecting an inbox is offered only where it gives something, or she already has one. */
export function offerMail(entitlement: SubscriptionEntitlement | undefined, connections: IntegrationConnection[], mailRead: boolean): boolean {
  return mailRead || mailAlerts(entitlement) || accountsOfKind(connections, 'email').length > 0;
}

export function mailSectionDetail(entitlement: SubscriptionEntitlement | undefined, mailRead: boolean): string {
  if (mailRead) return 'APM reads connected Outlook Mail for the promises and replies you owe. Executive Suite and Autopilot also get subscription alerts from it. Gmail can’t be connected yet; Google connects your calendar only.';
  return mailAlerts(entitlement)
    ? 'APM doesn’t read mail for promises or replies you owe yet. Connecting Outlook Mail gives subscription alerts only: unused services and price rises. Emails that need an answer will not show up in your plan. Gmail can’t be connected yet; Google connects your calendar only.'
    : 'APM doesn’t read mail for promises or replies you owe yet. Outlook Mail is used only for subscription alerts, on Executive Suite and Autopilot. Emails that need an answer will not show up in your plan. Connecting an Outlook calendar asks for your calendar, never your mail.';
}

/** The line on an inbox already connected: what APM does, and does not do, with it. */
export function mailAccountNote(entitlement: SubscriptionEntitlement | undefined, mailRead: boolean): string {
  if (mailRead) return 'This inbox is read for the promises and replies you owe.';
  return mailAlerts(entitlement)
    ? 'Mail isn’t read for promises or replies you owe yet. This inbox is used for subscription alerts only.'
    : 'Mail isn’t read for promises or replies you owe yet, and subscription alerts need Executive Suite or Autopilot, so nothing from this inbox shows in APM on your plan.';
}

/** A calendar read more than this long ago is called out even with no recorded error. */
export const CALENDAR_STALE_AFTER_MS = 6 * 3_600_000;

/** Never silently stale: what a connected calendar says when its last refresh is not good. */
export function calendarRefreshNote(account: IntegrationConnection, now: Date = new Date()): string | undefined {
  if (account.kind !== 'calendar' || account.pausedAt || account.provider === 'device') return undefined;
  const last = account.lastSyncAt ? new Date(account.lastSyncAt) : undefined;
  const failing = account.status === 'error' || account.status === 'needs_reauth' || Boolean(account.lastErrorCode);
  if (!failing && (!last || now.getTime() - last.getTime() <= CALENDAR_STALE_AFTER_MS)) return undefined;
  const since = last
    ? `${last.toDateString() === now.toDateString() ? '' : `${last.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, `}${last.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
    : undefined;
  const fix = account.status === 'needs_reauth' ? ' Reconnect it, or disconnect it.' : '';
  return `Couldn’t refresh ${since ? `since ${since}` : 'yet'}. APM checks this calendar live before it books, and books nothing while it can’t be read.${fix}`;
}

/** Cloud accounts of a kind the user still has (paused ones included; disconnected ones gone). */
export function accountsOfKind(connections: IntegrationConnection[], kind: IntegrationKind): IntegrationConnection[] {
  return connections
    .filter((item) => item.kind === kind && item.provider !== 'device' && item.status !== 'disconnected')
    .sort((a, b) => Number(Boolean(b.isPrimary)) - Number(Boolean(a.isPrimary)));
}

export function liveAccountsOfKind(connections: IntegrationConnection[], kind: IntegrationKind): IntegrationConnection[] {
  return accountsOfKind(connections, kind).filter((item) => !item.pausedAt);
}

/** The user's own name first ("Work"), then the provider's account name. */
export function accountName(connection: IntegrationConnection): string {
  return connection.label ?? connection.accountLabel ?? 'Connected account';
}

export const KIND_NOUN: Record<IntegrationKind, string> = { calendar: 'calendar', email: 'inbox' };
/** The empty-state heading: "Connect a calendar", "Connect an inbox". */
export const connectHeading = (kind: IntegrationKind): string => `Connect ${/^[aeiou]/i.test(KIND_NOUN[kind]) ? "an" : "a"} ${KIND_NOUN[kind]}`;

/** Whether "Add another account" is a button, or an upgrade note naming Autopilot. */
export function addAnotherAccount(entitlement: SubscriptionEntitlement | undefined, connections: IntegrationConnection[], kind: IntegrationKind):
  { allowed: true } | { allowed: false; upgradeNote: string } {
  if (hasMultiAccount(entitlement) || liveAccountsOfKind(connections, kind).length === 0) return { allowed: true };
  return {
    allowed: false,
    upgradeNote: `${PLAN_PRICES.autopilot.displayName} connects another ${KIND_NOUN[kind]}, so work and personal run at once. Your plan includes one ${KIND_NOUN[kind]}.`,
  };
}

/** Plain words for a paused account: what it means, and how to get it back. */
export function pausedNote(connection: IntegrationConnection, entitlement?: SubscriptionEntitlement): string | undefined {
  if (!connection.pausedAt) return undefined;
  const noun = KIND_NOUN[connection.kind];
  return hasMultiAccount(entitlement)
    ? `Paused: APM is not reading or acting on this ${noun}. Reactivate it to use it again.`
    : `Paused: your plan includes one ${noun}, so APM is not reading or acting on this one. Nothing was deleted. Upgrade to ${PLAN_PRICES.autopilot.displayName} to reactivate it, or make it your primary ${noun} instead.`;
}

/**
 * Which account an item came from, shown on Today only when more than one account of that
 * kind is connected (a single-account user never sees the noise).
 */
export function sourceAccountLabel(connections: IntegrationConnection[], kind: IntegrationKind, connectionIds: string[] | undefined): string | undefined {
  if (!connectionIds?.length || accountsOfKind(connections, kind).length < 2) return undefined;
  const names = connectionIds
    .map((id) => connections.find((item) => item.id === id))
    .filter((item): item is IntegrationConnection => Boolean(item))
    .map(accountName);
  return names.length ? [...new Set(names)].join(' + ') : undefined;
}
