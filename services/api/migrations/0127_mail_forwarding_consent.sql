-- 0127: forwarded mail is read only after the member agrees, and the server holds that record.
-- Widens two checks on consent_records (0093) and one on mail_forwarding_receipts (0123), adds one
-- function and replaces one. Changes no row and drops no table or column.

alter table public.consent_records drop constraint consent_records_kind_check;
alter table public.consent_records add constraint consent_records_kind_check
  check (kind in ('age_18_plus', 'consumer_health_data', 'mail_forwarding'));
alter table public.consent_records drop constraint consent_records_check;
alter table public.consent_records add constraint consent_records_check
  check ((kind = 'age_18_plus' and decision = 'confirmed')
      or (kind = 'consumer_health_data' and decision in ('granted', 'declined', 'withdrawn'))
      or (kind = 'mail_forwarding' and decision in ('granted', 'withdrawn')));

alter table public.mail_forwarding_receipts drop constraint mail_forwarding_receipts_outcome_check;
alter table public.mail_forwarding_receipts add constraint mail_forwarding_receipts_outcome_check
  check (outcome in ('admitted', 'processing', 'done', 'retry', 'duplicate', 'refused_size', 'refused_limit',
    'refused_format', 'refused_sender', 'refused_plan', 'refused_consent', 'dropped_safety', 'dropped_empty', 'dropped_failed'));

-- Service role only: the Worker records the grant for the signed-in member it has just checked.
create or replace function public.apm_service_mail_forwarding_consent(p_user_id uuid, p_policy_version text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.consent_records (user_id, kind, decision, policy_version)
  values (p_user_id, 'mail_forwarding', 'granted', p_policy_version);
  insert into public.audit_events (user_id, event_type, actor_type, actor_ref, metadata)
  values (p_user_id, 'consent.mail_forwarding_granted', 'user', 'worker', jsonb_build_object('policyVersion', p_policy_version));
end $$;

-- Turning off also withdraws the consent, so turning on again asks again.
create or replace function public.apm_service_mail_forwarding_off(p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.mail_forwarding_addresses where user_id = p_user_id;
  delete from public.mail_forwarding_mailboxes where user_id = p_user_id;
  perform public.apm_service_mail_forwarding_wipe(p_user_id);
  insert into public.consent_records (user_id, kind, decision, policy_version)
  select p_user_id, 'mail_forwarding', 'withdrawn', latest.policy_version
  from (select decision, policy_version from public.consent_records
        where user_id = p_user_id and kind = 'mail_forwarding'
        order by recorded_at desc, id desc limit 1) latest
  where latest.decision = 'granted';
  insert into public.audit_events (user_id, event_type, actor_type, actor_ref, metadata)
  values (p_user_id, 'mail_forwarding.off', 'user', 'worker', '{}'::jsonb);
end $$;

revoke all on function public.apm_service_mail_forwarding_consent(uuid, text) from public, anon, authenticated;
grant execute on function public.apm_service_mail_forwarding_consent(uuid, text) to service_role;
revoke all on function public.apm_service_mail_forwarding_off(uuid) from public, anon, authenticated;
grant execute on function public.apm_service_mail_forwarding_off(uuid) to service_role;
