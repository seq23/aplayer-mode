-- Billing has saved period_type for every store since 0125, including events
-- that never reached partner trace. Keep 0125's paid default for older rows
-- with no recorded period and retain the separate web free-event check.
create or replace function private.apm_partner_paid_before(p_ids uuid[], p_before timestamptz, p_event_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from private.billing_events e
     where (e.user_id = any(p_ids) or e.app_user_id = any(p_ids::text[]))
       and e.event_type in ('INITIAL_PURCHASE','RENEWAL','NON_RENEWING_PURCHASE')
       and e.event_id is distinct from p_event_id
       and e.event_id not like 'reconcile%'
       and coalesce(e.period_type, '') not in ('TRIAL', 'PROMOTIONAL')
       and not exists (select 1 from private.partner_free_events f where f.event_id = e.event_id)
       and upper(coalesce(e.environment, 'PRODUCTION')) = 'PRODUCTION'
       and e.event_at < p_before - interval '1 minute'
  );
$$;
