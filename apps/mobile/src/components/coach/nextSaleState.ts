/**
 * Pure state helpers for Part 3 ("Where your next sale comes from").
 * Bundled and tested directly in apps/mobile/test/next-sale.test.mjs.
 */
import type {
  SalesBuyerSignalType,
  SalesEvidenceSourceKind,
  SalesOpportunity,
  SalesOpportunityStatus,
  SalesRelationshipKind,
} from '@apm/domain';
import {
  isValidIsoDay,
  validateSalesOpportunityInput,
  type OpportunityEligibility,
} from '@apm/planning';
import { ApiError, plainError } from '../../api/errors';
import type { SaveNextActionResponse } from '../../api/apmApi';

export const NEXT_SALE_SIGNAL_CHOICES: ReadonlyArray<{
  id: SalesBuyerSignalType;
  label: string;
  detail: string;
}> = [
  {
    id: 'buyer_agreed_next_step',
    label: 'Buyer-agreed dated next step',
    detail: 'Top priority · The buyer confirmed a specific date for the next step.',
  },
  {
    id: 'buyer_requested_proposal_or_renewal',
    label: 'Buyer-requested proposal or renewal',
    detail: 'Second priority · The buyer asked for a proposal, outline, or renewal discussion.',
  },
  {
    id: 'explicit_buyer_interest',
    label: 'Explicit buyer interest',
    detail: 'Third priority · The buyer replied with direct interest in your offer.',
  },
  {
    id: 'seller_reminder',
    label: 'Seller reminder only',
    detail: 'Does not qualify alone · Logged for your reference only.',
  },
  {
    id: 'unread_email',
    label: 'Unread email only',
    detail: 'Does not qualify alone · Needs a confirmed buyer action.',
  },
  {
    id: 'social_engagement',
    label: 'Social engagement only',
    detail: 'Does not qualify alone · Likes and views do not count as buyer evidence.',
  },
];

export const NEXT_SALE_ACTION_MINUTES = [15, 20, 30, 45] as const;

export const NEXT_SALE_QUICK_QUESTIONS: ReadonlyArray<{ id: string; label: string; question: string }> = [
  { id: 'agreed', label: 'Agreed next steps', question: 'How many open opportunities have a buyer-agreed next step?' },
  { id: 'renewals', label: 'Renewals', question: 'How many open renewals have a confirmed buyer signal?' },
  { id: 'new_sales', label: 'New sales', question: 'How many open prospects have a confirmed buyer signal?' },
  { id: 'email', label: 'Email count', question: 'How many email buyer replies do I have?' },
];

export interface OpportunityFormDraft {
  editingId?: string;
  expectedVersion?: number;
  alias: string;
  relationshipKind: SalesRelationshipKind;
  offer: string;
  status: SalesOpportunityStatus;
  signalType: SalesBuyerSignalType;
  latestBuyerAction: string;
  evidenceDate: string;
  nextStep: string;
  nextStepDate: string;
  goalId?: string;
  sourceKind: SalesEvidenceSourceKind;
  linkedRadarItemId?: string;
  linkedCommitmentId?: string;
  linkedSourceConnectionId?: string;
  sourceLabel?: string;
}

export function emptyOpportunityDraft(asOfDate: string): OpportunityFormDraft {
  return {
    alias: '',
    relationshipKind: 'prospect',
    offer: '',
    status: 'open',
    signalType: 'buyer_agreed_next_step',
    latestBuyerAction: '',
    evidenceDate: isValidIsoDay(asOfDate) ? asOfDate : new Date().toISOString().slice(0, 10),
    nextStep: '',
    nextStepDate: '',
    sourceKind: 'member_entered',
  };
}

export function draftFromOpportunity(opp: SalesOpportunity): OpportunityFormDraft {
  return {
    editingId: opp.id,
    expectedVersion: opp.version,
    alias: opp.alias,
    relationshipKind: opp.relationshipKind,
    offer: opp.offer,
    status: opp.status,
    signalType: opp.signalType,
    latestBuyerAction: opp.latestBuyerAction,
    evidenceDate: opp.evidenceDate,
    nextStep: opp.nextStep ?? '',
    nextStepDate: opp.nextStepDate ?? '',
    ...(opp.goalId ? { goalId: opp.goalId } : {}),
    sourceKind: opp.sourceKind,
    ...(opp.linkedRadarItemId ? { linkedRadarItemId: opp.linkedRadarItemId } : {}),
    ...(opp.linkedCommitmentId ? { linkedCommitmentId: opp.linkedCommitmentId } : {}),
    ...(opp.linkedSourceConnectionId ? { linkedSourceConnectionId: opp.linkedSourceConnectionId } : {}),
    sourceLabel: opp.sourceLabel,
  };
}

export function validateOpportunityDraft(draft: OpportunityFormDraft, asOfDate: string): string | undefined {
  const checked = validateSalesOpportunityInput(
    {
      alias: draft.alias,
      relationshipKind: draft.relationshipKind,
      offer: draft.offer,
      status: draft.status,
      signalType: draft.signalType,
      latestBuyerAction: draft.latestBuyerAction,
      evidenceDate: draft.evidenceDate,
      ...(draft.nextStep.trim() ? { nextStep: draft.nextStep.trim() } : {}),
      ...(draft.nextStepDate.trim() ? { nextStepDate: draft.nextStepDate.trim() } : {}),
      ...(draft.goalId ? { goalId: draft.goalId } : {}),
      sourceKind: draft.sourceKind,
      ...(draft.linkedRadarItemId ? { linkedRadarItemId: draft.linkedRadarItemId } : {}),
      ...(draft.linkedCommitmentId ? { linkedCommitmentId: draft.linkedCommitmentId } : {}),
      ...(draft.linkedSourceConnectionId ? { linkedSourceConnectionId: draft.linkedSourceConnectionId } : {}),
      ...(draft.sourceLabel ? { sourceLabel: draft.sourceLabel } : {}),
    },
    asOfDate,
  );
  return checked.ok ? undefined : checked.message;
}

export function eligibilityBadge(eligibility: OpportunityEligibility): {
  label: string;
  tone: 'neutral' | 'success' | 'warning' | 'danger' | 'accent';
} {
  switch (eligibility) {
    case 'selected': return { label: 'Next follow-up', tone: 'accent' };
    case 'eligible': return { label: 'Eligible', tone: 'success' };
    case 'closed': return { label: 'Closed', tone: 'neutral' };
    case 'source_revoked': return { label: 'Source revoked', tone: 'warning' };
    case 'outside_window': return { label: 'Older than 30 days', tone: 'warning' };
    case 'missing_agreed_date': return { label: 'Needs agreed date', tone: 'warning' };
    case 'future_evidence_date': return { label: 'Check date', tone: 'warning' };
    case 'non_qualifying_signal': return { label: 'Not a buyer signal', tone: 'neutral' };
  }
}

/** Prevents synchronous double-taps from launching concurrent writes. */
export function createNextSaleSaveGuard() {
  let inflight = false;
  return {
    async run<T>(task: () => Promise<T>): Promise<T | undefined> {
      if (inflight) return undefined;
      inflight = true;
      try { return await task(); }
      finally { inflight = false; }
    },
  };
}

export type SaveActionOutcome =
  | { kind: 'saved'; response: SaveNextActionResponse }
  | { kind: 'refused'; message: string };

/** Retries a lost network response (status 0) once with the exact same requestId. */
export async function saveNextSaleActionOnce(
  body: { requestId: string; title: string; goalId?: string; estimatedMinutes?: number },
  submit: (payload: { requestId: string; title: string; goalId?: string; estimatedMinutes?: number }) => Promise<SaveNextActionResponse>,
): Promise<SaveActionOutcome> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return { kind: 'saved', response: await submit(body) };
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 0 && attempt === 0) continue;
      if (cause instanceof ApiError && cause.status === 400) {
        return { kind: 'refused', message: plainError(cause, 'Write one clear follow-up step before saving.') };
      }
      throw cause;
    }
  }
  throw new Error('Save did not finish.');
}
