/**
 * Governed server-side reads and writes for Part 3 ("Where your next sale comes from", migration 0122).
 * Every write goes through a service-role SECURITY DEFINER RPC that enforces opt-in gating,
 * tenant isolation, idempotency, optimistic version locking, and metadata-only audit events.
 */
import type { SalesOpportunity } from '@apm/domain';
import type { ValidatedSalesOpportunityInput } from '@apm/planning';
import type { ApiEnv } from './env';
import { SERVICE_ROLE_TOKEN } from './db';
import { LoopError, loopRpc } from './dailyLoopRepository';

export interface NextSaleStoredState {
  enabled: boolean;
  settingsVersion: number;
  opportunities: SalesOpportunity[];
  recordsComplete: boolean;
}

function serviceToken(env: ApiEnv): string {
  if (!env.SUPABASE_SECRET_KEY) throw new LoopError('loop_service_unavailable');
  return SERVICE_ROLE_TOKEN;
}

export async function readNextSaleState(env: ApiEnv, userId: string): Promise<NextSaleStoredState> {
  if (!env.SUPABASE_SECRET_KEY) {
    return { enabled: false, settingsVersion: 0, opportunities: [], recordsComplete: false };
  }
  const raw = await loopRpc<{ enabled?: boolean; settingsVersion?: number; opportunities?: SalesOpportunity[] } | null>(
    env,
    SERVICE_ROLE_TOKEN,
    'apm_service_next_sale_read',
    { p_user_id: userId },
  );
  return {
    enabled: Boolean(raw?.enabled),
    settingsVersion: typeof raw?.settingsVersion === 'number' ? raw.settingsVersion : 0,
    opportunities: Array.isArray(raw?.opportunities) ? raw.opportunities : [],
    recordsComplete: true,
  };
}

export function setNextSaleEnabled(env: ApiEnv, userId: string, enabled: boolean) {
  return loopRpc<{ enabled: boolean; version: number; updatedAt: string }>(
    env,
    serviceToken(env),
    'apm_service_next_sale_set_enabled',
    { p_user_id: userId, p_enabled: enabled },
  );
}

export function createSalesOpportunity(
  env: ApiEnv,
  userId: string,
  requestId: string,
  input: ValidatedSalesOpportunityInput,
) {
  return loopRpc<{ opportunity: SalesOpportunity; replayed: boolean }>(
    env,
    serviceToken(env),
    'apm_service_next_sale_create_opportunity',
    {
      p_user_id: userId,
      p_request_id: requestId,
      p_alias: input.alias,
      p_relationship_kind: input.relationshipKind,
      p_offer: input.offer,
      p_status: input.status,
      p_signal_type: input.signalType,
      p_latest_buyer_action: input.latestBuyerAction,
      p_evidence_date: input.evidenceDate,
      p_next_step: input.nextStep ?? null,
      p_next_step_date: input.nextStepDate ?? null,
      p_goal_id: input.goalId ?? null,
      p_source_kind: input.sourceKind,
      p_linked_radar_item_id: input.linkedRadarItemId ?? null,
      p_linked_commitment_id: input.linkedCommitmentId ?? null,
      p_linked_source_connection_id: input.linkedSourceConnectionId ?? null,
      p_source_label: input.sourceLabel,
    },
  );
}

export function updateSalesOpportunity(
  env: ApiEnv,
  userId: string,
  opportunityId: string,
  expectedVersion: number | undefined,
  input: ValidatedSalesOpportunityInput,
) {
  return loopRpc<{ opportunity: SalesOpportunity }>(
    env,
    serviceToken(env),
    'apm_service_next_sale_update_opportunity',
    {
      p_user_id: userId,
      p_opportunity_id: opportunityId,
      p_expected_version: expectedVersion ?? null,
      p_alias: input.alias,
      p_relationship_kind: input.relationshipKind,
      p_offer: input.offer,
      p_status: input.status,
      p_signal_type: input.signalType,
      p_latest_buyer_action: input.latestBuyerAction,
      p_evidence_date: input.evidenceDate,
      p_next_step: input.nextStep ?? null,
      p_next_step_date: input.nextStepDate ?? null,
      p_goal_id: input.goalId ?? null,
      p_source_kind: input.sourceKind,
      p_linked_radar_item_id: input.linkedRadarItemId ?? null,
      p_linked_commitment_id: input.linkedCommitmentId ?? null,
      p_linked_source_connection_id: input.linkedSourceConnectionId ?? null,
      p_source_label: input.sourceLabel,
    },
  );
}

export function deleteSalesOpportunity(
  env: ApiEnv,
  userId: string,
  opportunityId: string,
) {
  return loopRpc<{ deleted: boolean; id: string }>(
    env,
    serviceToken(env),
    'apm_service_next_sale_delete_opportunity',
    {
      p_user_id: userId,
      p_opportunity_id: opportunityId,
    },
  );
}
