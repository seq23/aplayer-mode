-- 0130: the store reviewer's sample plan no longer runs out (24 Dec 2026).
--
-- The review account's free Autopilot plan ended on 30 Apr 2027 (0070, 0105, 0109), so a later store
-- review would have signed in and found no plan. Its own sign-in now renews it: the prepare step
-- the Worker runs after every right review code first moves that ONE address's allowlist end to a
-- year ahead, then grants as before. No other address or account is renewed, and a real store
-- subscription still governs. Switch it off: set review_plan to null on that row, or delete the
-- Worker secret APP_REVIEW_CODE. Additive: same function, same grants, one update added.
create or replace function public.apm_service_review_account_prepare(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_until timestamptz;
  v_plan text;
  v_sample uuid := md5(p_user_id::text || ':review-sample:shopping')::uuid;
begin
  -- Renew the ONE review address, only for its own account. Any refusal below rolls this back.
  update private.beta_allowlist b set granted_until = greatest(b.granted_until, now() + interval '1 year')
    from auth.users u
   where u.id = p_user_id and b.email = lower(btrim(u.email)) and b.email = 'appreview@aplayermode.com';

  select b.granted_until, b.review_plan into v_until, v_plan
    from auth.users u join private.beta_allowlist b on b.email = lower(btrim(u.email))
   where u.id = p_user_id and b.review_plan is not null and b.granted_until > now();
  if v_plan is null then raise exception 'review_account_only'; end if;

  -- A paid store or web subscription always governs: the grant never overwrites one. A sandbox
  -- purchase on this account (App Review testing it) is replaced by the grant on the next sign-in (0109).
  insert into public.subscription_entitlements (user_id, plan, status, provider, current_period_end, updated_at)
    values (p_user_id, v_plan, 'active', null, v_until, now())
    on conflict (user_id) do update set plan = excluded.plan, status = 'active', provider = null, store_product_id = null,
      billing_period = null, offer = null, billing_environment = null, cancel_at_period_end = false, pending_plan = null,
      current_period_end = excluded.current_period_end, updated_at = now()
    where public.subscription_entitlements.provider is null or public.subscription_entitlements.billing_environment = 'sandbox';

  -- Sample items, re-timed on every review sign-in so they are always ahead today.
  insert into public.life_admin_items (id, user_id, kind, title, status, importance, starts_at, ends_at, details, provenance_kind, source_type)
    values (v_sample, p_user_id, 'shopping', 'Pick up groceries for the week (sample)', 'scheduled', 2,
            now() + interval '2 hours', now() + interval '2 hours 30 minutes', '{"flexibleSchedule": true, "sample": true}', 'stated', 'manual')
    on conflict (id) do update set status = 'scheduled', starts_at = excluded.starts_at, ends_at = excluded.ends_at, completed_at = null, updated_at = now();
  insert into public.life_admin_items (id, user_id, kind, title, status, importance, due_at, amount_minor, currency, recurrence, details, provenance_kind, source_type)
    values (md5(p_user_id::text || ':review-sample:bill')::uuid, p_user_id, 'bill', 'Car insurance renewal (sample)', 'open', 4,
            now() + interval '3 days', 64000, 'USD', '{"frequency": "yearly"}', '{"sample": true}', 'stated', 'manual')
    on conflict (id) do update set status = 'open', due_at = excluded.due_at, completed_at = null, updated_at = now();
  insert into public.life_admin_items (id, user_id, kind, title, status, importance, starts_at, ends_at, details, provenance_kind, source_type)
    values (md5(p_user_id::text || ':review-sample:appointment')::uuid, p_user_id, 'appointment', 'Dentist check-up (sample)', 'scheduled', 3,
            now() + interval '1 day 5 hours', now() + interval '1 day 5 hours 30 minutes', '{"sample": true}', 'stated', 'manual')
    on conflict (id) do update set status = 'scheduled', starts_at = excluded.starts_at, ends_at = excluded.ends_at, completed_at = null, updated_at = now();

  return jsonb_build_object('plan', v_plan, 'until', v_until);
end;
$$;

