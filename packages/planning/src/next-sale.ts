/**
 * Part 3 — "Where your next sale comes from".
 *
 * Pure, deterministic, zero model calls, zero outbound messages, zero media sessions,
 * zero forecasting / invented probabilities / deal values / CRM sync.
 *
 * Uses member-entered or member-confirmed facts only. Ranking runs entirely in code:
 *   1. Open opportunities with a confirmed buyer signal in the last 30 member-local days
 *      or a future buyer-agreed dated next step;
 *   2. Tier order:
 *        Tier 1 — buyer-agreed dated next step
 *        Tier 2 — buyer-requested proposal or renewal
 *        Tier 3 — explicit buyer interest
 *      (Seller reminders, unread emails, and social engagement alone never qualify.)
 *   3. Within a tier:
 *        earliest upcoming agreed date (>= asOfDate),
 *        then newest evidenceDate,
 *        then stable record order (createdAt, then id).
 */
import type {
  Commitment,
  Goal,
  IntegrationConnection,
  RadarItem,
  SalesBuyerSignalType,
  SalesEvidenceSourceKind,
  SalesOpportunity,
  SalesOpportunityStatus,
  SalesRelationshipKind,
} from '@apm/domain';
import { localDayOf } from './weekly-debrief.js';

export const NEXT_SALE_WINDOW_DAYS = 30;
export const NEXT_SALE_SOURCE_STALE_DAYS = 7;
export const NEXT_SALE_OWN_RECORDS_SOURCE = 'your confirmed opportunity records';

export const SALES_RELATIONSHIP_KINDS = ['existing_customer', 'prospect'] as const satisfies readonly SalesRelationshipKind[];
export const SALES_OPPORTUNITY_STATUSES = ['open', 'closed'] as const satisfies readonly SalesOpportunityStatus[];
export const SALES_EVIDENCE_SOURCE_KINDS = [
  'member_entered',
  'radar_confirmed',
  'commitment_confirmed',
] as const satisfies readonly SalesEvidenceSourceKind[];

export const SALES_BUYER_SIGNAL_TYPES = [
  'buyer_agreed_next_step',
  'buyer_requested_proposal_or_renewal',
  'explicit_buyer_interest',
  'seller_reminder',
  'unread_email',
  'social_engagement',
  'none',
] as const satisfies readonly SalesBuyerSignalType[];

export type QualifyingSignalTier = 1 | 2 | 3;

export const SIGNAL_TIER_META: Readonly<Record<SalesBuyerSignalType, {
  tier: QualifyingSignalTier | null;
  label: string;
  qualifying: boolean;
  nonQualifyingReason?: string;
}>> = {
  buyer_agreed_next_step: {
    tier: 1,
    label: 'Buyer-agreed dated next step',
    qualifying: true,
  },
  buyer_requested_proposal_or_renewal: {
    tier: 2,
    label: 'Buyer-requested proposal or renewal',
    qualifying: true,
  },
  explicit_buyer_interest: {
    tier: 3,
    label: 'Explicit buyer interest',
    qualifying: true,
  },
  seller_reminder: {
    tier: null,
    label: 'Seller reminder only',
    qualifying: false,
    nonQualifyingReason: 'A seller reminder alone does not count as buyer evidence.',
  },
  unread_email: {
    tier: null,
    label: 'Unread email only',
    qualifying: false,
    nonQualifyingReason: 'An unread email alone does not count as buyer evidence.',
  },
  social_engagement: {
    tier: null,
    label: 'Social engagement only',
    qualifying: false,
    nonQualifyingReason: 'Social engagement alone (likes, views, or follower counts) does not count as buyer evidence.',
  },
  none: {
    tier: null,
    label: 'No confirmed buyer signal',
    qualifying: false,
    nonQualifyingReason: 'No confirmed buyer signal has been recorded yet.',
  },
};

export type OpportunitySourceHealth = 'active' | 'stale' | 'revoked';

export type OpportunityEligibility =
  | 'selected'
  | 'eligible'
  | 'closed'
  | 'source_revoked'
  | 'non_qualifying_signal'
  | 'missing_agreed_date'
  | 'outside_window'
  | 'future_evidence_date';

export interface EvaluatedOpportunity {
  opportunity: SalesOpportunity;
  eligibility: OpportunityEligibility;
  tier: QualifyingSignalTier | null;
  tierLabel: string;
  relationshipLabel: string;
  sourceHealth: OpportunitySourceHealth;
  sourceNotice?: string;
  reason?: string;
  daysSinceEvidence?: number;
  hasUpcomingAgreedDate: boolean;
}

export interface NextSaleSuggestedAction {
  title: string;
  dueDate?: string;
  goalId?: string;
  goalTitle?: string;
  estimatedMinutes: number;
}

export interface NextSaleRecommendation {
  opportunity: SalesOpportunity;
  tier: QualifyingSignalTier;
  tierLabel: string;
  relationshipLabel: string;
  /** Count and period first, then exact source and as-of date. */
  countSummaryLine: string;
  /** e.g. "Maple · the manager accepted a Tuesday trial review, confirmed Dec 17." */
  headline: string;
  evidenceLine: string;
  sourceLine: string;
  sourceHealth: 'active' | 'stale';
  sourceNotice?: string;
  suggestedNextAction: NextSaleSuggestedAction;
}

export interface NextSaleCounts {
  recordsStatus: 'complete' | 'unavailable';
  source: string;
  period: string;
  asOfDate: string;
  asOfLabel: string;
  openTotal: number | null;
  qualifyingTotal: number | null;
  buyerAgreedNextStepCount: number | null;
  proposalOrRenewalCount: number | null;
  explicitInterestCount: number | null;
  renewalsQualifyingCount: number | null;
  newSalesQualifyingCount: number | null;
  excludedNonQualifyingCount: number | null;
  excludedOutsideWindowCount: number | null;
  excludedRevokedSourceCount: number | null;
  closedCount: number | null;
  deduplicatedCount: number;
}

export interface NextSaleSourceNotice {
  kind: 'stale' | 'revoked' | 'unavailable';
  label: string;
  detail: string;
  asOfDate: string;
}

export interface LinkableCommitmentOption {
  id: string;
  title: string;
  recipient?: string;
  dueDay?: string;
  sourceType: Commitment['provenance']['sourceType'];
  connectionId?: string;
}

export interface LinkableRadarOption {
  id: string;
  headline: string;
  type: RadarItem['type'];
  sourceLabel: string;
  createdDay?: string;
  connectionId?: string;
}

export interface NextSaleView {
  enabled: boolean;
  asOfDate: string;
  asOfLabel: string;
  periodLabel: string;
  recommendation: NextSaleRecommendation | null;
  emptyState: {
    headline: string;
    detail: string;
    actionLabel: string;
  } | null;
  counts: NextSaleCounts;
  sourceNotices: NextSaleSourceNotice[];
  opportunities: EvaluatedOpportunity[];
  linkableEvidence: {
    commitments: LinkableCommitmentOption[];
    radarItems: LinkableRadarOption[];
  };
}

export interface NextSaleBuildInput {
  enabled: boolean;
  asOfDate: string;
  timezone?: string;
  opportunities: SalesOpportunity[];
  connections?: IntegrationConnection[];
  radarItems?: RadarItem[];
  commitments?: Commitment[];
  goals?: Goal[];
  /** False when the opportunity store could not be read completely (prevents a false zero). */
  recordsComplete?: boolean;
}

export interface NextSaleNumberAnswer {
  status: 'answered' | 'absent' | 'unavailable';
  count: number | null;
  period: string;
  source: string;
  asOfDate: string;
  asOfLabel: string;
  answer: string;
}

export interface ValidatedSalesOpportunityInput {
  alias: string;
  relationshipKind: SalesRelationshipKind;
  offer: string;
  status: SalesOpportunityStatus;
  signalType: SalesBuyerSignalType;
  latestBuyerAction: string;
  evidenceDate: string;
  nextStep?: string;
  nextStepDate?: string;
  goalId?: string;
  sourceKind: SalesEvidenceSourceKind;
  linkedRadarItemId?: string;
  linkedCommitmentId?: string;
  linkedSourceConnectionId?: string;
  sourceLabel: string;
}

// ---------------------------------------------------------------------------
// Date helpers (pure YYYY-MM-DD calendar arithmetic; DST-safe)
// ---------------------------------------------------------------------------

const ISO_DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export function isValidIsoDay(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = ISO_DAY_RE.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return check.getUTCFullYear() === year
    && check.getUTCMonth() === month - 1
    && check.getUTCDate() === day;
}

function isoDayToUtcMs(isoDay: string): number {
  const [, y, m, d] = ISO_DAY_RE.exec(isoDay)!;
  return Date.UTC(Number(y), Number(m) - 1, Number(d));
}

/** Exact integer calendar-day difference: `later - earlier`. */
export function daysBetweenIsoDays(earlier: string, later: string): number {
  return Math.round((isoDayToUtcMs(later) - isoDayToUtcMs(earlier)) / 86_400_000);
}

export function formatShortIsoDay(isoDay: string): string {
  if (!isValidIsoDay(isoDay)) return isoDay;
  const [, , m, d] = ISO_DAY_RE.exec(isoDay)!;
  const monthLabel = MONTHS_SHORT[Number(m) - 1] ?? m;
  return `${monthLabel} ${Number(d)}`;
}

// ---------------------------------------------------------------------------
// Input validation & normalization
// ---------------------------------------------------------------------------

function cleanText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function validateSalesOpportunityInput(
  raw: Record<string, unknown>,
  asOfDate: string,
): { ok: true; value: ValidatedSalesOpportunityInput } | { ok: false; message: string } {
  const alias = cleanText(raw.alias);
  if (alias.length < 1 || alias.length > 120) {
    return { ok: false, message: 'Add a short name or alias for who you spoke with (up to 120 characters).' };
  }
  const relationshipKind = raw.relationshipKind;
  if (relationshipKind !== 'existing_customer' && relationshipKind !== 'prospect') {
    return { ok: false, message: 'Choose whether this is an existing customer or a prospect.' };
  }
  const offer = cleanText(raw.offer);
  if (offer.length < 1 || offer.length > 160) {
    return { ok: false, message: 'Name the offer or renewal they are considering (up to 160 characters).' };
  }
  const status = raw.status ?? 'open';
  if (status !== 'open' && status !== 'closed') {
    return { ok: false, message: 'Choose open or closed status.' };
  }
  const signalType = raw.signalType;
  if (typeof signalType !== 'string' || !(SALES_BUYER_SIGNAL_TYPES as readonly string[]).includes(signalType)) {
    return { ok: false, message: 'Choose the latest buyer signal.' };
  }
  const latestBuyerAction = cleanText(raw.latestBuyerAction);
  if (latestBuyerAction.length < 2 || latestBuyerAction.length > 300) {
    return { ok: false, message: 'Describe the latest buyer action in a short sentence (up to 300 characters).' };
  }
  const evidenceDate = typeof raw.evidenceDate === 'string' ? raw.evidenceDate.trim() : '';
  if (!isValidIsoDay(evidenceDate)) {
    return { ok: false, message: 'Enter the evidence date as YYYY-MM-DD.' };
  }
  if (isValidIsoDay(asOfDate) && daysBetweenIsoDays(evidenceDate, asOfDate) < 0) {
    return { ok: false, message: 'The evidence date cannot be in the future.' };
  }

  const nextStepRaw = cleanText(raw.nextStep);
  if (nextStepRaw.length > 300) {
    return { ok: false, message: 'Keep the next step under 300 characters.' };
  }
  const nextStepDateRaw = typeof raw.nextStepDate === 'string' ? raw.nextStepDate.trim() : '';
  if (nextStepDateRaw && !isValidIsoDay(nextStepDateRaw)) {
    return { ok: false, message: 'Enter the next-step date as YYYY-MM-DD, or leave it blank.' };
  }
  if (signalType === 'buyer_agreed_next_step' && !nextStepDateRaw) {
    return { ok: false, message: 'Add the agreed date when selecting a buyer-agreed dated next step.' };
  }

  const sourceKindRaw = raw.sourceKind ?? 'member_entered';
  if (
    sourceKindRaw !== 'member_entered'
    && sourceKindRaw !== 'radar_confirmed'
    && sourceKindRaw !== 'commitment_confirmed'
  ) {
    return { ok: false, message: 'Invalid evidence source kind.' };
  }
  const linkedRadarItemId = typeof raw.linkedRadarItemId === 'string' && raw.linkedRadarItemId.trim()
    ? raw.linkedRadarItemId.trim().slice(0, 200)
    : undefined;
  const linkedCommitmentId = typeof raw.linkedCommitmentId === 'string' && raw.linkedCommitmentId.trim()
    ? raw.linkedCommitmentId.trim()
    : undefined;
  const linkedSourceConnectionId = typeof raw.linkedSourceConnectionId === 'string' && raw.linkedSourceConnectionId.trim()
    ? raw.linkedSourceConnectionId.trim()
    : undefined;
  const goalId = typeof raw.goalId === 'string' && raw.goalId.trim() ? raw.goalId.trim() : undefined;

  const defaultSourceLabel = sourceKindRaw === 'radar_confirmed'
    ? 'Confirmed from Radar'
    : sourceKindRaw === 'commitment_confirmed'
      ? 'Confirmed from your promises'
      : NEXT_SALE_OWN_RECORDS_SOURCE;
  const sourceLabel = cleanText(raw.sourceLabel).slice(0, 140) || defaultSourceLabel;

  return {
    ok: true,
    value: {
      alias,
      relationshipKind,
      offer,
      status,
      signalType: signalType as SalesBuyerSignalType,
      latestBuyerAction,
      evidenceDate,
      ...(nextStepRaw ? { nextStep: nextStepRaw } : {}),
      ...(nextStepDateRaw ? { nextStepDate: nextStepDateRaw } : {}),
      ...(goalId ? { goalId } : {}),
      sourceKind: sourceKindRaw,
      ...(linkedRadarItemId ? { linkedRadarItemId } : {}),
      ...(linkedCommitmentId ? { linkedCommitmentId } : {}),
      ...(linkedSourceConnectionId ? { linkedSourceConnectionId } : {}),
      sourceLabel,
    },
  };
}

// ---------------------------------------------------------------------------
// Deduplication & source health
// ---------------------------------------------------------------------------

function normKey(value: string | undefined): string {
  return (value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function opportunityFingerprint(opp: SalesOpportunity): string {
  if (opp.linkedRadarItemId) return `radar:${opp.linkedRadarItemId}`;
  if (opp.linkedCommitmentId) return `commitment:${opp.linkedCommitmentId}`;
  return [
    'fact',
    normKey(opp.alias),
    normKey(opp.offer),
    opp.signalType,
    opp.evidenceDate,
    normKey(opp.latestBuyerAction),
  ].join('|');
}

function preferCanonicalOpportunity(a: SalesOpportunity, b: SalesOpportunity): SalesOpportunity {
  // If one is closed and the other is open for the exact same evidence, newer update wins.
  if (a.status !== b.status) {
    return a.updatedAt >= b.updatedAt ? a : b;
  }
  const aScore = (a.nextStepDate ? 2 : 0) + (a.nextStep ? 1 : 0);
  const bScore = (b.nextStepDate ? 2 : 0) + (b.nextStep ? 1 : 0);
  if (aScore !== bScore) return aScore > bScore ? a : b;
  const createdCmp = a.createdAt.localeCompare(b.createdAt);
  if (createdCmp !== 0) return createdCmp < 0 ? a : b;
  return a.id.localeCompare(b.id) <= 0 ? a : b;
}

export function deduplicateOpportunities(opportunities: SalesOpportunity[]): {
  unique: SalesOpportunity[];
  deduplicatedCount: number;
} {
  const byKey = new Map<string, SalesOpportunity>();
  let deduplicatedCount = 0;
  for (const opp of opportunities) {
    const key = opportunityFingerprint(opp);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, opp);
    } else {
      deduplicatedCount += 1;
      byKey.set(key, preferCanonicalOpportunity(existing, opp));
    }
  }
  return { unique: [...byKey.values()], deduplicatedCount };
}

function evaluateConnectionHealth(
  connectionId: string,
  connections: IntegrationConnection[],
  asOfDate: string,
  timezone?: string,
): { health: OpportunitySourceHealth; notice?: string } {
  const conn = connections.find((c) => c.id === connectionId);
  if (!conn || conn.status === 'disconnected' || Boolean(conn.pausedAt)) {
    const label = conn?.label || conn?.accountLabel || 'Linked account';
    return {
      health: 'revoked',
      notice: `${label} was disconnected or revoked. Confirm this opportunity as your own note or reconnect the account.`,
    };
  }
  if (conn.status === 'needs_reauth' || conn.status === 'error') {
    const label = conn.label || conn.accountLabel || 'Linked account';
    return {
      health: 'stale',
      notice: `${label} needs reconnection; linked evidence may be out of date.`,
    };
  }
  if (!conn.lastSyncAt) {
    return {
      health: 'stale',
      notice: `${conn.label || conn.accountLabel || 'Linked account'} has no recent sync date.`,
    };
  }
  const syncDay = localDayOf(conn.lastSyncAt, timezone);
  if (syncDay && isValidIsoDay(syncDay) && daysBetweenIsoDays(syncDay, asOfDate) > NEXT_SALE_SOURCE_STALE_DAYS) {
    return {
      health: 'stale',
      notice: `${conn.label || conn.accountLabel || 'Linked account'} last synced ${formatShortIsoDay(syncDay)} (stale).`,
    };
  }
  return { health: 'active' };
}

function evaluateOpportunitySource(
  opp: SalesOpportunity,
  connections: IntegrationConnection[],
  radarItems: RadarItem[],
  commitments: Commitment[],
  asOfDate: string,
  timezone?: string,
): { health: OpportunitySourceHealth; notice?: string } {
  // Member-entered facts with no linked external connector always stay valid (calendar-only, email-disabled, offline).
  if (opp.sourceKind === 'member_entered' && !opp.linkedSourceConnectionId && !opp.linkedRadarItemId && !opp.linkedCommitmentId) {
    return { health: 'active' };
  }

  if (opp.linkedSourceConnectionId) {
    const connCheck = evaluateConnectionHealth(opp.linkedSourceConnectionId, connections, asOfDate, timezone);
    if (connCheck.health !== 'active') return connCheck;
  }

  if (opp.linkedRadarItemId) {
    const item = radarItems.find((r) => r.id === opp.linkedRadarItemId);
    if (!item || item.status === 'dismissed') {
      return {
        health: 'revoked',
        notice: 'The linked Radar evidence is no longer active. Confirm this opportunity as your own note to include it.',
      };
    }
    // If Radar item came from an email source and every email connection is disconnected, treat as revoked.
    const usesEmail = item.sourceRefs.some((ref) => ref.sourceType === 'gmail' || ref.sourceType === 'outlook');
    if (usesEmail) {
      const emailConns = connections.filter((c) => c.kind === 'email');
      if (emailConns.length > 0 && emailConns.every((c) => c.status === 'disconnected' || Boolean(c.pausedAt))) {
        return {
          health: 'revoked',
          notice: 'The connected email source for this Radar item was revoked. Re-confirm as your own note to include it.',
        };
      }
      if (emailConns.length > 0 && emailConns.every((c) => c.status === 'needs_reauth' || c.status === 'error')) {
        return {
          health: 'stale',
          notice: 'The connected email source for this Radar item needs reconnection.',
        };
      }
    }
  }

  if (opp.linkedCommitmentId) {
    const commitment = commitments.find((c) => c.id === opp.linkedCommitmentId);
    if (!commitment || commitment.status === 'dismissed') {
      return {
        health: 'revoked',
        notice: 'The linked promise was dismissed or removed. Confirm this opportunity as your own note to include it.',
      };
    }
  }

  return { health: 'active' };
}

// ---------------------------------------------------------------------------
// Deterministic ranking & main builder
// ---------------------------------------------------------------------------

function relationshipDisplay(kind: SalesRelationshipKind): string {
  return kind === 'existing_customer' ? 'Existing customer · renewal' : 'Prospect · new sale';
}

function tierCountPhrase(tier: QualifyingSignalTier, count: number): string {
  const noun = count === 1 ? 'open opportunity' : 'open opportunities';
  if (tier === 1) return `${count} ${noun} with a buyer-agreed next step`;
  if (tier === 2) return `${count} ${noun} with a buyer-requested proposal or renewal`;
  return `${count} ${noun} with explicit buyer interest`;
}

function buildSuggestedNextAction(
  opp: SalesOpportunity,
  goals: Goal[],
): NextSaleSuggestedAction {
  const goal = opp.goalId ? goals.find((g) => g.id === opp.goalId) : undefined;
  const dateSuffix = opp.nextStepDate && isValidIsoDay(opp.nextStepDate)
    ? ` (${formatShortIsoDay(opp.nextStepDate)})`
    : '';
  const baseTitle = opp.nextStep?.trim()
    ? opp.nextStep.trim()
    : opp.relationshipKind === 'existing_customer'
      ? `Follow up with ${opp.alias} on ${opp.offer} renewal`
      : `Follow up with ${opp.alias} on ${opp.offer}`;
  const title = baseTitle.includes(formatShortIsoDay(opp.nextStepDate ?? '')) || !dateSuffix
    ? baseTitle.slice(0, 280)
    : `${baseTitle}${dateSuffix}`.slice(0, 280);
  return {
    title,
    ...(opp.nextStepDate && isValidIsoDay(opp.nextStepDate) ? { dueDate: opp.nextStepDate } : {}),
    ...(goal ? { goalId: goal.id, goalTitle: goal.title } : opp.goalId ? { goalId: opp.goalId } : {}),
    estimatedMinutes: 20,
  };
}

function compareEligible(a: EvaluatedOpportunity, b: EvaluatedOpportunity): number {
  // 1. Tier ascending (1: buyer-agreed dated next step, 2: proposal/renewal, 3: explicit interest)
  const tierA = a.tier ?? 99;
  const tierB = b.tier ?? 99;
  if (tierA !== tierB) return tierA - tierB;

  // 2. Earliest upcoming agreed date within a tier
  if (a.hasUpcomingAgreedDate !== b.hasUpcomingAgreedDate) {
    return a.hasUpcomingAgreedDate ? -1 : 1;
  }
  if (a.hasUpcomingAgreedDate && b.hasUpcomingAgreedDate) {
    const dateCmp = (a.opportunity.nextStepDate ?? '').localeCompare(b.opportunity.nextStepDate ?? '');
    if (dateCmp !== 0) return dateCmp;
  }

  // 3. Newest evidence date (descending)
  const evidenceCmp = b.opportunity.evidenceDate.localeCompare(a.opportunity.evidenceDate);
  if (evidenceCmp !== 0) return evidenceCmp;

  // 4. Stable record order (createdAt ascending, then id ascending)
  const createdCmp = a.opportunity.createdAt.localeCompare(b.opportunity.createdAt);
  if (createdCmp !== 0) return createdCmp;
  return a.opportunity.id.localeCompare(b.opportunity.id);
}

function buildLinkableEvidence(
  commitments: Commitment[],
  radarItems: RadarItem[],
  connections: IntegrationConnection[],
  timezone?: string,
): { commitments: LinkableCommitmentOption[]; radarItems: LinkableRadarOption[] } {
  const emailConnections = connections.filter((c) => c.kind === 'email');
  const emailRevoked = emailConnections.length > 0
    && emailConnections.every((c) => c.status === 'disconnected' || Boolean(c.pausedAt));

  const openCommitments: LinkableCommitmentOption[] = commitments
    .filter((c) => c.owner === 'user' && !['dismissed', 'closed', 'verified'].includes(c.status))
    .slice(0, 12)
    .map((c) => ({
      id: c.id,
      title: c.title,
      ...(c.recipientLabel ? { recipient: c.recipientLabel } : {}),
      ...(c.dueAt ? { dueDay: localDayOf(c.dueAt, timezone) } : {}),
      sourceType: c.provenance.sourceType,
    }));

  const openRadar: LinkableRadarOption[] = radarItems
    .filter((r) => {
      if (r.status !== 'open') return false;
      const isEmail = r.sourceRefs.some((ref) => ref.sourceType === 'gmail' || ref.sourceType === 'outlook');
      if (isEmail && emailRevoked) return false;
      return true;
    })
    .slice(0, 12)
    .map((r) => ({
      id: r.id,
      headline: r.headline,
      type: r.type,
      sourceLabel: r.sourceRefs[0]?.label ?? r.sourceRefs[0]?.sourceType ?? 'Radar',
      ...(r.createdAt ? { createdDay: localDayOf(r.createdAt, timezone) } : {}),
    }));

  return { commitments: openCommitments, radarItems: openRadar };
}

export function buildNextSaleView(input: NextSaleBuildInput): NextSaleView {
  const asOfDate = isValidIsoDay(input.asOfDate) ? input.asOfDate : new Date().toISOString().slice(0, 10);
  const asOfLabel = formatShortIsoDay(asOfDate);
  const periodLabel = `last ${NEXT_SALE_WINDOW_DAYS} days`;
  const recordsComplete = input.recordsComplete !== false;
  const connections = input.connections ?? [];
  const radarItems = input.radarItems ?? [];
  const commitments = input.commitments ?? [];
  const goals = input.goals ?? [];

  if (!input.enabled) {
    return {
      enabled: false,
      asOfDate,
      asOfLabel,
      periodLabel,
      recommendation: null,
      emptyState: null,
      counts: {
        recordsStatus: recordsComplete ? 'complete' : 'unavailable',
        source: NEXT_SALE_OWN_RECORDS_SOURCE,
        period: periodLabel,
        asOfDate,
        asOfLabel,
        openTotal: null,
        qualifyingTotal: null,
        buyerAgreedNextStepCount: null,
        proposalOrRenewalCount: null,
        explicitInterestCount: null,
        renewalsQualifyingCount: null,
        newSalesQualifyingCount: null,
        excludedNonQualifyingCount: null,
        excludedOutsideWindowCount: null,
        excludedRevokedSourceCount: null,
        closedCount: null,
        deduplicatedCount: 0,
      },
      sourceNotices: [],
      opportunities: [],
      linkableEvidence: { commitments: [], radarItems: [] },
    };
  }

  const { unique, deduplicatedCount } = deduplicateOpportunities(input.opportunities);
  const sourceNotices: NextSaleSourceNotice[] = [];
  if (!recordsComplete) {
    sourceNotices.push({
      kind: 'unavailable',
      label: NEXT_SALE_OWN_RECORDS_SOURCE,
      detail: `Your opportunity records could not be read completely as of ${asOfLabel}. Counts are unavailable until the records load.`,
      asOfDate,
    });
  }

  const evaluated: EvaluatedOpportunity[] = unique.map((opp) => {
    const meta = SIGNAL_TIER_META[opp.signalType] ?? SIGNAL_TIER_META.none;
    const sourceCheck = evaluateOpportunitySource(opp, connections, radarItems, commitments, asOfDate, input.timezone);
    const hasValidEvidenceDate = isValidIsoDay(opp.evidenceDate);
    const daysSinceEvidence = hasValidEvidenceDate ? daysBetweenIsoDays(opp.evidenceDate, asOfDate) : undefined;
    const hasValidNextDate = Boolean(opp.nextStepDate && isValidIsoDay(opp.nextStepDate));
    const hasUpcomingAgreedDate = Boolean(
      meta.qualifying
      && hasValidNextDate
      && opp.nextStepDate! >= asOfDate,
    );

    if (sourceCheck.health === 'revoked' && sourceCheck.notice) {
      sourceNotices.push({
        kind: 'revoked',
        label: opp.sourceLabel,
        detail: sourceCheck.notice,
        asOfDate,
      });
    } else if (sourceCheck.health === 'stale' && sourceCheck.notice) {
      sourceNotices.push({
        kind: 'stale',
        label: opp.sourceLabel,
        detail: sourceCheck.notice,
        asOfDate,
      });
    }

    let eligibility: OpportunityEligibility;
    let reason: string | undefined;

    if (opp.status !== 'open') {
      eligibility = 'closed';
      reason = 'Closed opportunity.';
    } else if (sourceCheck.health === 'revoked') {
      eligibility = 'source_revoked';
      reason = sourceCheck.notice ?? 'The linked source was revoked or disconnected.';
    } else if (!meta.qualifying) {
      eligibility = 'non_qualifying_signal';
      reason = meta.nonQualifyingReason ?? 'Not a confirmed buyer signal.';
    } else if (opp.signalType === 'buyer_agreed_next_step' && !hasValidNextDate) {
      eligibility = 'missing_agreed_date';
      reason = 'Buyer-agreed next step requires a confirmed date.';
    } else if (daysSinceEvidence === undefined || daysSinceEvidence < 0) {
      eligibility = 'future_evidence_date';
      reason = 'Evidence date must be on or before today.';
    } else {
      const within30Days = daysSinceEvidence <= NEXT_SALE_WINDOW_DAYS;
      const futureBuyerAgreed = opp.signalType === 'buyer_agreed_next_step' && hasUpcomingAgreedDate;
      if (!within30Days && !futureBuyerAgreed) {
        eligibility = 'outside_window';
        reason = `Last buyer evidence was ${daysSinceEvidence} days ago (older than ${NEXT_SALE_WINDOW_DAYS} days with no upcoming buyer-agreed step).`;
      } else {
        eligibility = 'eligible';
      }
    }

    return {
      opportunity: opp,
      eligibility,
      tier: meta.tier,
      tierLabel: meta.label,
      relationshipLabel: relationshipDisplay(opp.relationshipKind),
      sourceHealth: sourceCheck.health,
      ...(sourceCheck.notice ? { sourceNotice: sourceCheck.notice } : {}),
      ...(reason ? { reason } : {}),
      ...(daysSinceEvidence !== undefined ? { daysSinceEvidence } : {}),
      hasUpcomingAgreedDate,
    };
  });

  const eligible = evaluated.filter((item) => item.eligibility === 'eligible').sort(compareEligible);
  const winner = eligible[0] ?? null;
  if (winner) winner.eligibility = 'selected';

  const openItems = evaluated.filter((e) => e.opportunity.status === 'open');
  const tier1Count = eligible.filter((e) => e.tier === 1).length;
  const tier2Count = eligible.filter((e) => e.tier === 2).length;
  const tier3Count = eligible.filter((e) => e.tier === 3).length;
  const renewalsCount = eligible.filter((e) => e.opportunity.relationshipKind === 'existing_customer').length;
  const newSalesCount = eligible.filter((e) => e.opportunity.relationshipKind === 'prospect').length;

  const counts: NextSaleCounts = {
    recordsStatus: recordsComplete ? 'complete' : 'unavailable',
    source: NEXT_SALE_OWN_RECORDS_SOURCE,
    period: periodLabel,
    asOfDate,
    asOfLabel,
    openTotal: recordsComplete ? openItems.length : null,
    qualifyingTotal: recordsComplete ? eligible.length : null,
    buyerAgreedNextStepCount: recordsComplete ? tier1Count : null,
    proposalOrRenewalCount: recordsComplete ? tier2Count : null,
    explicitInterestCount: recordsComplete ? tier3Count : null,
    renewalsQualifyingCount: recordsComplete ? renewalsCount : null,
    newSalesQualifyingCount: recordsComplete ? newSalesCount : null,
    excludedNonQualifyingCount: recordsComplete
      ? evaluated.filter((e) => e.eligibility === 'non_qualifying_signal').length
      : null,
    excludedOutsideWindowCount: recordsComplete
      ? evaluated.filter((e) => e.eligibility === 'outside_window').length
      : null,
    excludedRevokedSourceCount: recordsComplete
      ? evaluated.filter((e) => e.eligibility === 'source_revoked').length
      : null,
    closedCount: recordsComplete
      ? evaluated.filter((e) => e.eligibility === 'closed').length
      : null,
    deduplicatedCount,
  };

  let recommendation: NextSaleRecommendation | null = null;
  if (winner && winner.tier) {
    const opp = winner.opportunity;
    const tierCount = winner.tier === 1 ? tier1Count : winner.tier === 2 ? tier2Count : tier3Count;
    const countSummaryLine = recordsComplete
      ? `${tierCountPhrase(winner.tier, tierCount)} · ${NEXT_SALE_OWN_RECORDS_SOURCE}, as of ${asOfLabel}.`
      : `Count unavailable (${NEXT_SALE_OWN_RECORDS_SOURCE} incomplete as of ${asOfLabel}).`;
    const actionClean = opp.latestBuyerAction.replace(/[.!?]+$/, '');
    const headline = `${opp.alias} · ${actionClean}, confirmed ${formatShortIsoDay(opp.evidenceDate)}.`;
    const evidenceParts = [
      winner.tierLabel,
      winner.relationshipLabel,
      opp.offer,
      `Evidence date ${formatShortIsoDay(opp.evidenceDate)}`,
      ...(opp.nextStepDate && isValidIsoDay(opp.nextStepDate)
        ? [`Agreed step ${formatShortIsoDay(opp.nextStepDate)}`]
        : []),
    ];
    recommendation = {
      opportunity: opp,
      tier: winner.tier,
      tierLabel: winner.tierLabel,
      relationshipLabel: winner.relationshipLabel,
      countSummaryLine,
      headline,
      evidenceLine: evidenceParts.join(' · '),
      sourceLine: `Source: ${opp.sourceLabel} · As of ${asOfLabel}`,
      sourceHealth: winner.sourceHealth === 'stale' ? 'stale' : 'active',
      ...(winner.sourceNotice ? { sourceNotice: winner.sourceNotice } : {}),
      suggestedNextAction: buildSuggestedNextAction(opp, goals),
    };
  }

  const emptyState = recommendation
    ? null
    : {
      headline: recordsComplete
        ? `No recent confirmed buyer signal in the ${periodLabel}.`
        : 'Opportunity records are unavailable right now.',
      detail: !recordsComplete
        ? `Your opportunity records could not be read completely as of ${asOfLabel}. You can still record a known buyer conversation below.`
        : openItems.length === 0
          ? `0 open opportunities with a confirmed buyer signal in the ${periodLabel} · ${NEXT_SALE_OWN_RECORDS_SOURCE}, as of ${asOfLabel}. Record a real buyer conversation to see one clear follow-up.`
          : `0 qualifying open opportunities in the ${periodLabel} · ${NEXT_SALE_OWN_RECORDS_SOURCE}, as of ${asOfLabel}. Seller reminders, unread emails, social engagement, revoked links, and signals older than ${NEXT_SALE_WINDOW_DAYS} days without an upcoming agreed step do not qualify.`,
      actionLabel: 'Record a buyer conversation',
    };

  // Deduplicate source notices by label+kind
  const uniqueNotices: NextSaleSourceNotice[] = [];
  const seenNotices = new Set<string>();
  for (const notice of sourceNotices) {
    const key = `${notice.kind}:${notice.label}:${notice.detail}`;
    if (!seenNotices.has(key)) {
      seenNotices.add(key);
      uniqueNotices.push(notice);
    }
  }

  // Order list: winner first, then remaining eligible in rank order, then non-eligible open, then closed
  const nonEligible = evaluated.filter((e) => e.eligibility !== 'selected' && e.eligibility !== 'eligible');
  const ordered = [
    ...(winner ? [winner] : []),
    ...eligible.filter((e) => e !== winner),
    ...nonEligible.filter((e) => e.opportunity.status === 'open'),
    ...nonEligible.filter((e) => e.opportunity.status === 'closed'),
  ];

  return {
    enabled: true,
    asOfDate,
    asOfLabel,
    periodLabel,
    recommendation,
    emptyState,
    counts,
    sourceNotices: uniqueNotices,
    opportunities: ordered,
    linkableEvidence: buildLinkableEvidence(commitments, radarItems, connections, input.timezone),
  };
}

// ---------------------------------------------------------------------------
// Deterministic Q&A for member questions about numbers on this page
// ---------------------------------------------------------------------------

const UNSUPPORTED_METRIC_RE = /\b(forecast\w*|predict\w*|revenue|pipeline value|deal value|dollar|arr|mrr|probabilit\w*|odds|chance|likelihood|win rate|close rate|conversion rate|likes|followers|impressions|views|crm|salesforce|hubspot)\b/i;
const EMAIL_SOURCE_RE = /\b(email|emails|inbox|gmail|outlook|replies|messages)\b/i;
const CALENDAR_SOURCE_RE = /\b(calendar|meetings|invites)\b/i;
const RENEWAL_RE = /\b(renewal|renewals|existing customer|existing customers|client|clients)\b/i;
const NEW_SALE_RE = /\b(new sale|new sales|prospect|prospects|new buyer|new buyers)\b/i;
const AGREED_STEP_RE = /\b(agreed|next step|next steps|scheduled|dated)\b/i;
const PROPOSAL_RE = /\b(proposal|proposals|quote|quotes)\b/i;
const INTEREST_RE = /\b(interest|interested)\b/i;
const CLOSED_RE = /\b(closed|won|lost)\b/i;

export function answerNextSaleNumberQuestion(
  rawQuestion: string,
  view: NextSaleView,
  connections: IntegrationConnection[] = [],
): NextSaleNumberAnswer {
  const question = cleanText(rawQuestion);
  const { counts, asOfDate, asOfLabel, periodLabel } = view;

  // 1. Explicitly absent / cut metrics (never invent forecasts, probabilities, deal values, likes, or CRM counts)
  if (UNSUPPORTED_METRIC_RE.test(question)) {
    return {
      status: 'absent',
      count: null,
      period: periodLabel,
      source: NEXT_SALE_OWN_RECORDS_SOURCE,
      asOfDate,
      asOfLabel,
      answer: `That number is not tracked here (as of ${asOfLabel}). Where your next sale comes from tracks only confirmed buyer signals and dates — never forecasts, probabilities, deal values, social counts, or CRM sync.`,
    };
  }

  // 2. Questions about email or calendar source counts: never fabricate 0 if not completely queried or disconnected
  if (EMAIL_SOURCE_RE.test(question)) {
    const emailConns = connections.filter((c) => c.kind === 'email');
    const active = emailConns.find((c) => c.status === 'connected' && !c.pausedAt);
    const revoked = emailConns.find((c) => c.status === 'disconnected' || Boolean(c.pausedAt));
    const reason = !emailConns.length
      ? 'email is not connected'
      : revoked && !active
        ? 'your email connection was disconnected or revoked'
        : !active
          ? 'your email connection needs reconnection'
          : 'this page never scans email automatically and counts only your confirmed opportunity records';
    return {
      status: 'unavailable',
      count: null,
      period: periodLabel,
      source: active?.label || active?.accountLabel || 'email (not queried)',
      asOfDate,
      asOfLabel,
      answer: `No count is available for email buyer signals in the ${periodLabel} — ${reason} (as of ${asOfLabel}). A zero is only shown when a source was completely queried for that period.`,
    };
  }

  if (CALENDAR_SOURCE_RE.test(question)) {
    const calConns = connections.filter((c) => c.kind === 'calendar');
    const active = calConns.find((c) => c.status === 'connected' && !c.pausedAt);
    const reason = !calConns.length
      ? 'no calendar is connected'
      : !active
        ? 'your calendar connection is disconnected or needs reconnection'
        : 'this page does not scan calendar counts on its own and counts only your confirmed opportunity records';
    return {
      status: 'unavailable',
      count: null,
      period: periodLabel,
      source: active?.label || active?.accountLabel || 'calendar (not queried)',
      asOfDate,
      asOfLabel,
      answer: `No count is available for calendar sales meetings in the ${periodLabel} — ${reason} (as of ${asOfLabel}). A zero is only shown when a source was completely queried for that period.`,
    };
  }

  // 3. If the confirmed opportunity store itself is unavailable, NEVER report 0!
  if (counts.recordsStatus !== 'complete' || counts.qualifyingTotal === null) {
    return {
      status: 'unavailable',
      count: null,
      period: periodLabel,
      source: NEXT_SALE_OWN_RECORDS_SOURCE,
      asOfDate,
      asOfLabel,
      answer: `Count unavailable for the ${periodLabel} — ${NEXT_SALE_OWN_RECORDS_SOURCE} could not be read completely as of ${asOfLabel}. A zero requires a complete queried source.`,
    };
  }

  // 4. Complete queried source: put count and period FIRST, then exact source and as-of date!
  if (CLOSED_RE.test(question)) {
    const n = counts.closedCount ?? 0;
    const noun = n === 1 ? 'closed opportunity' : 'closed opportunities';
    return {
      status: 'answered',
      count: n,
      period: 'recorded to date',
      source: NEXT_SALE_OWN_RECORDS_SOURCE,
      asOfDate,
      asOfLabel,
      answer: `${n} ${noun} recorded to date · Source: ${NEXT_SALE_OWN_RECORDS_SOURCE}, as of ${asOfLabel}.`,
    };
  }

  if (RENEWAL_RE.test(question)) {
    const n = counts.renewalsQualifyingCount ?? 0;
    const noun = n === 1 ? 'open renewal with a confirmed buyer signal' : 'open renewals with a confirmed buyer signal';
    return {
      status: 'answered',
      count: n,
      period: periodLabel,
      source: NEXT_SALE_OWN_RECORDS_SOURCE,
      asOfDate,
      asOfLabel,
      answer: `${n} ${noun} in the ${periodLabel} · Source: ${NEXT_SALE_OWN_RECORDS_SOURCE}, as of ${asOfLabel}.`,
    };
  }

  if (NEW_SALE_RE.test(question)) {
    const n = counts.newSalesQualifyingCount ?? 0;
    const noun = n === 1 ? 'open prospect opportunity with a confirmed buyer signal' : 'open prospect opportunities with a confirmed buyer signal';
    return {
      status: 'answered',
      count: n,
      period: periodLabel,
      source: NEXT_SALE_OWN_RECORDS_SOURCE,
      asOfDate,
      asOfLabel,
      answer: `${n} ${noun} in the ${periodLabel} · Source: ${NEXT_SALE_OWN_RECORDS_SOURCE}, as of ${asOfLabel}.`,
    };
  }

  if (AGREED_STEP_RE.test(question)) {
    const n = counts.buyerAgreedNextStepCount ?? 0;
    const noun = n === 1 ? 'open opportunity with a buyer-agreed next step' : 'open opportunities with a buyer-agreed next step';
    return {
      status: 'answered',
      count: n,
      period: periodLabel,
      source: NEXT_SALE_OWN_RECORDS_SOURCE,
      asOfDate,
      asOfLabel,
      answer: `${n} ${noun} in the ${periodLabel} · Source: ${NEXT_SALE_OWN_RECORDS_SOURCE}, as of ${asOfLabel}.`,
    };
  }

  if (PROPOSAL_RE.test(question)) {
    const n = counts.proposalOrRenewalCount ?? 0;
    const noun = n === 1 ? 'open opportunity with a buyer-requested proposal or renewal' : 'open opportunities with a buyer-requested proposal or renewal';
    return {
      status: 'answered',
      count: n,
      period: periodLabel,
      source: NEXT_SALE_OWN_RECORDS_SOURCE,
      asOfDate,
      asOfLabel,
      answer: `${n} ${noun} in the ${periodLabel} · Source: ${NEXT_SALE_OWN_RECORDS_SOURCE}, as of ${asOfLabel}.`,
    };
  }

  if (INTEREST_RE.test(question)) {
    const n = counts.explicitInterestCount ?? 0;
    const noun = n === 1 ? 'open opportunity with explicit buyer interest' : 'open opportunities with explicit buyer interest';
    return {
      status: 'answered',
      count: n,
      period: periodLabel,
      source: NEXT_SALE_OWN_RECORDS_SOURCE,
      asOfDate,
      asOfLabel,
      answer: `${n} ${noun} in the ${periodLabel} · Source: ${NEXT_SALE_OWN_RECORDS_SOURCE}, as of ${asOfLabel}.`,
    };
  }

  // Default: total qualifying open opportunities in the 30-day window
  const n = counts.qualifyingTotal;
  const noun = n === 1 ? 'open opportunity with a confirmed buyer signal' : 'open opportunities with a confirmed buyer signal';
  return {
    status: 'answered',
    count: n,
    period: periodLabel,
    source: NEXT_SALE_OWN_RECORDS_SOURCE,
    asOfDate,
    asOfLabel,
    answer: `${n} ${noun} in the ${periodLabel} · Source: ${NEXT_SALE_OWN_RECORDS_SOURCE}, as of ${asOfLabel}.`,
  };
}
