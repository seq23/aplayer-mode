-- 0124: the forwarding alarm also counts a receipt left at 'processing' for over 10 minutes (a Worker
-- run that was cut off never writes its outcome). Replaces one function from 0123; changes no table or row.
create or replace function public.apm_service_mail_forwarding_sweep()
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  delete from public.mail_forwarding_receipts where created_at < now() - interval '30 days';
  delete from public.mail_forwarding_subscription_facts where created_at < now() - interval '13 months';
  return (select jsonb_build_object(
      'arrived', count(*),
      'processed', count(*) filter (where outcome in ('done','duplicate','dropped_safety','dropped_empty')),
      'refused', count(*) filter (where outcome like 'refused%'),
      'failed', count(*) filter (where outcome in ('retry','dropped_failed')
        or (outcome = 'processing' and created_at < now() - interval '10 minutes')))
    from public.mail_forwarding_receipts where created_at > now() - interval '1 hour');
end $$;
revoke all on function public.apm_service_mail_forwarding_sweep() from public, anon, authenticated;
grant execute on function public.apm_service_mail_forwarding_sweep() to service_role;
