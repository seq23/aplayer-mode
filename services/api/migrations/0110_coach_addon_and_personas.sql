-- 0110: Virtual AI Coach add-on entitlements (Group 2), Autopilot + Coach bundle (Group 1),
-- and user coach persona preferences (docs/39-VIRTUAL-AI-COACH-PLAN.md).
--
-- Strictly additive. Never mutates existing live entitlements or permissions.
-- Trust model:
--   * public.subscription_entitlements stays the Group 1 OS plan table. Buying the
--     Autopilot + Virtual AI Coach bundle (`autopilot_coach`) sets plan = 'autopilot' and
--     includes_virtual_coach = true so every existing SQL access helper (0015, 0018, 0044,
--     0064, 0065, 0100-0103) and older v1.0.x app builds keep working unchanged.
--   * public.coach_addon_entitlements is the Group 2 standalone/stacked Virtual AI Coach
--     entitlement table. Direct writes are revoked from anon/authenticated; only
--     private.apm_billing_apply_event writes it.
--   * public.user_coach_preferences stores the member's active persona and voice-note
--     autoplay toggle; writes go strictly through the governed function
--     private.apm_set_coach_preference (checking server-computed tier gating).

-- ---------------------------------------------------------------------------
-- 1. Extend private.billing_products and seed the 12 Phase 1 Coach products
-- ---------------------------------------------------------------------------

alter table private.billing_products
  add column if not exists entitlement_scope text not null default 'os_tier';

alter table private.billing_products
  drop constraint if exists billing_products_entitlement_scope_check;
alter table private.billing_products
  add constraint billing_products_entitlement_scope_check
  check (entitlement_scope in ('os_tier','coach_addon','voice_pack'));

alter table private.billing_products
  drop constraint if exists billing_products_plan_check;
alter table private.billing_products
  add constraint billing_products_plan_check
  check (plan in ('chief_of_staff','life_os','autopilot','autopilot_coach','virtual_coach'));

insert into private.billing_products (product_id, store, plan, billing_period, offer, entitlement_scope) values
  ('apm_autopilot_coach_monthly', 'app_store', 'autopilot_coach', 'monthly', 'standard', 'os_tier'),
  ('apm_autopilot_coach_annual', 'app_store', 'autopilot_coach', 'annual', 'standard', 'os_tier'),
  ('apm_coach_monthly', 'app_store', 'virtual_coach', 'monthly', 'standard', 'coach_addon'),
  ('apm_coach_annual', 'app_store', 'virtual_coach', 'annual', 'standard', 'coach_addon'),
  ('apm_autopilot_coach:monthly', 'google_play', 'autopilot_coach', 'monthly', 'standard', 'os_tier'),
  ('apm_autopilot_coach:annual', 'google_play', 'autopilot_coach', 'annual', 'standard', 'os_tier'),
  ('apm_coach:monthly', 'google_play', 'virtual_coach', 'monthly', 'standard', 'coach_addon'),
  ('apm_coach:annual', 'google_play', 'virtual_coach', 'annual', 'standard', 'coach_addon'),
  ('apm_web_autopilot_coach_monthly', 'web', 'autopilot_coach', 'monthly', 'standard', 'os_tier'),
  ('apm_web_autopilot_coach_annual', 'web', 'autopilot_coach', 'annual', 'standard', 'os_tier'),
  ('apm_web_coach_monthly', 'web', 'virtual_coach', 'monthly', 'standard', 'coach_addon'),
  ('apm_web_coach_annual', 'web', 'virtual_coach', 'annual', 'standard', 'coach_addon')
on conflict (product_id) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Group 1 Bundle flag on subscription_entitlements
-- ---------------------------------------------------------------------------

alter table public.subscription_entitlements
  add column if not exists includes_virtual_coach boolean not null default false;

alter table public.subscription_entitlements
  drop constraint if exists subscription_entitlements_pending_plan_check;
alter table public.subscription_entitlements
  add constraint subscription_entitlements_pending_plan_check
  check (pending_plan is null or pending_plan in ('chief_of_staff','life_os','autopilot','autopilot_coach'));

-- ---------------------------------------------------------------------------
-- 3. Group 2 standalone / stacked Virtual AI Coach entitlement table
-- ---------------------------------------------------------------------------

create table if not exists public.coach_addon_entitlements (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan text not null default 'virtual_coach' check (plan in ('virtual_coach')),
  status text not null default 'expired' check (status in ('active','trialing','past_due','cancelled','expired')),
  provider text check (provider is null or provider in ('app_store','google_play','web')),
  external_customer_id text,
  external_entitlement_id text,
  store_product_id text,
  billing_period text check (billing_period is null or billing_period in ('monthly','annual')),
  offer text check (offer is null or offer in ('standard')),
  billing_environment text check (billing_environment is null or billing_environment in ('production','sandbox')),
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  billing_issue_at timestamptz,
  pending_plan text check (pending_plan is null or pending_plan in ('virtual_coach')),
  last_event_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.coach_addon_entitlements enable row level security;
revoke all on table public.coach_addon_entitlements from anon;
revoke insert, update, delete, truncate, references, trigger on table public.coach_addon_entitlements from authenticated;
grant select on table public.coach_addon_entitlements to authenticated;

drop policy if exists coach_addon_entitlements_select_own on public.coach_addon_entitlements;
create policy coach_addon_entitlements_select_own
  on public.coach_addon_entitlements for select to authenticated
  using ((select auth.uid()) = user_id);

insert into private.data_rights_tables (table_schema, table_name, user_column, redact_columns)
values ('public', 'coach_addon_entitlements', 'user_id', '{}')
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 4. User coach persona preferences (governed write only; own-row SELECT)
-- ---------------------------------------------------------------------------

create table if not exists public.user_coach_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  persona_id text not null default 'cindy_mercer'
    check (persona_id in ('cindy_mercer','monique_grant','darius_brooks','grant_whitaker','mei_ling_chen','kenji_sato')),
  voice_autoplay boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.user_coach_preferences enable row level security;
revoke all on table public.user_coach_preferences from anon;
revoke insert, update, delete, truncate, references, trigger on table public.user_coach_preferences from authenticated;
grant select on table public.user_coach_preferences to authenticated;

drop policy if exists user_coach_preferences_select_own on public.user_coach_preferences;
create policy user_coach_preferences_select_own
  on public.user_coach_preferences for select to authenticated
  using ((select auth.uid()) = user_id);

insert into private.data_rights_tables (table_schema, table_name, user_column, redact_columns)
values ('public', 'user_coach_preferences', 'user_id', '{}')
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 5. Server-computed Coach access tier helpers
-- ---------------------------------------------------------------------------

create or replace function private.apm_coach_access_tier(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (
      select 1 from public.coach_addon_entitlements cae
       where cae.user_id = p_user_id
         and cae.status in ('active','trialing')
         and (cae.current_period_end is null or cae.current_period_end > now())
    ) then 'full_coach'
    when exists (
      select 1 from public.subscription_entitlements se
       where se.user_id = p_user_id
         and se.status in ('active','trialing')
         and se.plan = 'autopilot'
         and se.includes_virtual_coach = true
         and (se.current_period_end is null or se.current_period_end > now())
    ) then 'full_coach'
    when exists (
      select 1 from public.subscription_entitlements se
       where se.user_id = p_user_id
         and se.status in ('active','trialing')
         and se.plan = 'autopilot'
         and (se.current_period_end is null or se.current_period_end > now())
    ) then 'cindy_only'
    else 'none'
  end;
$$;

create or replace function private.apm_has_virtual_coach_access(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.apm_coach_access_tier(p_user_id) = 'full_coach';
$$;

revoke all on function private.apm_coach_access_tier(uuid) from public, anon;
grant execute on function private.apm_coach_access_tier(uuid) to authenticated, service_role;
revoke all on function private.apm_has_virtual_coach_access(uuid) from public, anon;
grant execute on function private.apm_has_virtual_coach_access(uuid) to authenticated, service_role;

-- Governed writer for user_coach_preferences (enforces server-side tier gating).
-- Always uses auth.uid() internally so a client can never write another user's preferences.
create or replace function private.apm_set_coach_preference(
  p_persona_id text,
  p_voice_autoplay boolean
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_tier text;
  v_persona text;
  v_row public.user_coach_preferences;
begin
  if v_uid is null then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  v_tier := private.apm_coach_access_tier(v_uid);
  if v_tier = 'none' then
    raise exception 'coach_access_required' using errcode = '42501';
  end if;

  v_persona := coalesce(p_persona_id, 'cindy_mercer');
  if v_persona not in ('cindy_mercer','monique_grant','darius_brooks','grant_whitaker','mei_ling_chen','kenji_sato') then
    raise exception 'coach_invalid_persona' using errcode = '22023';
  end if;
  if v_tier = 'cindy_only' and v_persona <> 'cindy_mercer' then
    raise exception 'coach_persona_not_entitled' using errcode = '42501';
  end if;

  insert into public.user_coach_preferences (user_id, persona_id, voice_autoplay, updated_at)
  values (v_uid, v_persona, coalesce(p_voice_autoplay, true), now())
  on conflict (user_id) do update
    set persona_id = excluded.persona_id,
        voice_autoplay = case when p_voice_autoplay is null then public.user_coach_preferences.voice_autoplay else p_voice_autoplay end,
        updated_at = now()
  returning * into v_row;

  return jsonb_build_object(
    'personaId', v_row.persona_id,
    'voiceAutoplay', v_row.voice_autoplay,
    'updatedAt', v_row.updated_at
  );
end;
$$;

create or replace function public.apm_set_coach_preference(p_persona_id text, p_voice_autoplay boolean default null)
returns jsonb
language sql
volatile
security invoker
set search_path = ''
as $$
  select private.apm_set_coach_preference(p_persona_id, p_voice_autoplay);
$$;

revoke all on function private.apm_set_coach_preference(text, boolean) from public, anon;
grant execute on function private.apm_set_coach_preference(text, boolean) to authenticated, service_role;
revoke all on function public.apm_set_coach_preference(text, boolean) from public, anon;
grant execute on function public.apm_set_coach_preference(text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Plan rank, webhook writer (Group 1 + Group 2), expiry sweep, reminders
-- ---------------------------------------------------------------------------

create or replace function private.apm_billing_plan_rank(p_plan text)
returns integer
language sql
immutable
security definer
set search_path = ''
as $$
  select case p_plan
    when 'chief_of_staff' then 1
    when 'life_os' then 2
    when 'autopilot' then 3
    when 'autopilot_coach' then 4
    when 'virtual_coach' then 1
    else 0
  end;
$$;
revoke all on function private.apm_billing_plan_rank(text) from public, anon, authenticated;

create or replace function private.apm_billing_apply_event(p_event jsonb, p_allow_sandbox boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
  v_id text;
  v_type text;
  v_app_user text;
  v_user uuid;
  v_store text;
  v_env text;
  v_event_at timestamptz;
  v_exp timestamptz;
  v_product private.billing_products;
  v_new private.billing_products;
  v_ent public.subscription_entitlements;
  v_coach public.coach_addon_entitlements;
  v_outcome text;
  v_existing text;
  v_founding boolean;
  v_offer text;
  v_status text;
  v_now timestamptz := now();
  v_def private.billing_events;
  v_effective_plan text;
  v_os_plan text;
  v_has_bundle boolean;
begin
  if p_event is null or jsonb_typeof(p_event) <> 'object' then
    raise exception 'billing_invalid_event' using errcode = '22023';
  end if;
  for v_key in select jsonb_object_keys(p_event) loop
    if v_key not in ('id','type','app_user_id','product_id','new_product_id','store','environment',
                     'event_timestamp_ms','expiration_at_ms','cancel_reason','period_type') then
      raise exception 'billing_invalid_event' using errcode = '22023';
    end if;
  end loop;
  for v_key in select k from unnest(array['id','type','app_user_id','product_id','new_product_id','store','environment','cancel_reason','period_type']) k loop
    if p_event ? v_key and jsonb_typeof(p_event->v_key) not in ('string','null') then
      raise exception 'billing_invalid_event' using errcode = '22023';
    end if;
  end loop;
  for v_key in select k from unnest(array['event_timestamp_ms','expiration_at_ms']) k loop
    if p_event ? v_key and jsonb_typeof(p_event->v_key) not in ('number','null') then
      raise exception 'billing_invalid_event' using errcode = '22023';
    end if;
  end loop;

  v_id := p_event->>'id';
  v_type := p_event->>'type';
  if v_id is null or char_length(v_id) not between 1 and 200 or v_type is null or v_type !~ '^[A-Z_]{1,64}$' then
    raise exception 'billing_invalid_event' using errcode = '22023';
  end if;
  if p_event->>'event_timestamp_ms' is null then
    raise exception 'billing_invalid_event' using errcode = '22023';
  end if;
  v_event_at := to_timestamp((p_event->>'event_timestamp_ms')::numeric / 1000.0);
  v_exp := case when p_event->>'expiration_at_ms' is null then null else to_timestamp((p_event->>'expiration_at_ms')::numeric / 1000.0) end;
  v_app_user := left(p_event->>'app_user_id', 200);
  v_store := left(p_event->>'store', 40);
  v_env := left(p_event->>'environment', 40);
  if v_app_user ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    select l.user_id into v_user from private.billing_checkout_links l where l.checkout_id = v_app_user::uuid;
    if v_user is null then
      select u.id into v_user from auth.users u where u.id = v_app_user::uuid;
    end if;
  end if;

  -- Idempotency: the first delivery of an event id wins; a replay changes nothing.
  insert into private.billing_events (event_id, event_type, app_user_id, user_id, product_id, store, environment, event_at, expiration_at, cancel_reason, outcome)
  values (v_id, v_type, v_app_user, v_user, left(p_event->>'product_id', 200), v_store, v_env, v_event_at, v_exp, left(p_event->>'cancel_reason', 64), 'processing')
  on conflict (event_id) do nothing;
  if not found then
    select be.outcome into v_existing from private.billing_events be where be.event_id = v_id;
    return jsonb_build_object('outcome', v_existing, 'replayed', true);
  end if;

  if v_type = 'TEST' then
    v_outcome := 'ignored_test';
  elsif v_env is distinct from 'PRODUCTION' and not (coalesce(p_allow_sandbox, false) and v_env = 'SANDBOX') then
    v_outcome := 'ignored_environment';
  elsif v_user is null then
    v_outcome := 'ignored_unknown_user';
  elsif v_type not in ('INITIAL_PURCHASE','RENEWAL','UNCANCELLATION','SUBSCRIPTION_EXTENDED','PRODUCT_CHANGE',
                       'CANCELLATION','BILLING_ISSUE','EXPIRATION','REFUND','REFUND_REVERSED') then
    v_outcome := 'ignored_unhandled_type';
  else
    select * into v_product from private.billing_products bp
     where bp.product_id = p_event->>'product_id'
       and bp.store = case v_store when 'APP_STORE' then 'app_store' when 'PLAY_STORE' then 'google_play'
                                    when 'RC_BILLING' then 'web' when 'STRIPE' then 'web' end;
    if v_product.product_id is null then
      v_outcome := 'ignored_unknown_product';
    end if;
  end if;

  if v_outcome is not null then
    update private.billing_events set outcome = v_outcome where event_id = v_id;
    return jsonb_build_object('outcome', v_outcome, 'replayed', false);
  end if;

  -- -------------------------------------------------------------------------
  -- Branch A: Group 2 Virtual AI Coach add-on (`coach_addon`)
  -- Completely isolated from Group 1 OS tiers and Founding 100 slots.
  -- -------------------------------------------------------------------------
  if v_product.entitlement_scope = 'coach_addon' then
    insert into public.coach_addon_entitlements (user_id, plan, status)
    values (v_user, 'virtual_coach', 'expired')
    on conflict (user_id) do nothing;
    select * into v_coach from public.coach_addon_entitlements c where c.user_id = v_user for update;

    if v_env = 'SANDBOX' and v_coach.provider is not null and coalesce(v_coach.billing_environment, 'production') = 'production'
       and (v_coach.status in ('active','trialing','past_due')
            or v_type not in ('INITIAL_PURCHASE','RENEWAL','UNCANCELLATION','SUBSCRIPTION_EXTENDED','REFUND_REVERSED')) then
      update private.billing_events set outcome = 'ignored_sandbox_over_production' where event_id = v_id;
      return jsonb_build_object('outcome', 'ignored_sandbox_over_production', 'replayed', false);
    end if;

    if v_coach.last_event_at is not null and v_event_at < v_coach.last_event_at then
      update private.billing_events set outcome = 'stale' where event_id = v_id;
      return jsonb_build_object('outcome', 'stale', 'replayed', false);
    end if;

    if v_type in ('CANCELLATION','BILLING_ISSUE','EXPIRATION','REFUND','PRODUCT_CHANGE','UNCANCELLATION','SUBSCRIPTION_EXTENDED')
       and v_coach.store_product_id is distinct from v_product.product_id then
      if v_type in ('CANCELLATION','EXPIRATION','REFUND') and not exists (
        select 1 from private.billing_events be
         where be.user_id = v_user and be.product_id = v_product.product_id and be.outcome in ('applied','applied_deferred')) then
        update private.billing_events set outcome = 'deferred' where event_id = v_id;
        return jsonb_build_object('outcome', 'deferred', 'replayed', false);
      end if;
      update private.billing_events set outcome = 'ignored_other_product' where event_id = v_id;
      return jsonb_build_object('outcome', 'ignored_other_product', 'replayed', false);
    end if;

    v_outcome := 'applied';

    if v_type in ('INITIAL_PURCHASE','RENEWAL','UNCANCELLATION','SUBSCRIPTION_EXTENDED','REFUND_REVERSED') then
      if v_exp is null then
        raise exception 'billing_invalid_event' using errcode = '22023';
      end if;
      v_status := case when v_exp > v_now then 'active' else 'expired' end;
      update public.coach_addon_entitlements set
        plan = 'virtual_coach',
        status = v_status,
        provider = v_product.store,
        external_customer_id = v_user::text,
        external_entitlement_id = 'virtual_coach',
        store_product_id = v_product.product_id,
        billing_period = v_product.billing_period,
        offer = 'standard',
        billing_environment = case when v_env = 'SANDBOX' then 'sandbox' else 'production' end,
        current_period_end = v_exp,
        cancel_at_period_end = case when v_type = 'SUBSCRIPTION_EXTENDED' then cancel_at_period_end else false end,
        billing_issue_at = null,
        pending_plan = null,
        last_event_at = v_event_at,
        updated_at = now()
      where user_id = v_user;

      for v_def in
        select * from private.billing_events be
         where be.user_id = v_user and be.product_id = v_product.product_id and be.outcome = 'deferred' and be.event_at > v_event_at
         order by be.event_at, be.event_id
      loop
        if v_def.event_type = 'CANCELLATION' and coalesce(v_def.cancel_reason, '') <> 'CUSTOMER_SUPPORT' then
          update public.coach_addon_entitlements set cancel_at_period_end = true,
            current_period_end = coalesce(v_def.expiration_at, current_period_end), last_event_at = v_def.event_at, updated_at = now()
          where user_id = v_user;
        else
          update public.coach_addon_entitlements set status = 'expired', cancel_at_period_end = false, pending_plan = null,
            current_period_end = case when v_def.event_type = 'EXPIRATION' then coalesce(v_def.expiration_at, current_period_end)
                                      else least(coalesce(current_period_end, v_now), v_now) end,
            last_event_at = v_def.event_at, updated_at = now()
          where user_id = v_user;
        end if;
        update private.billing_events set outcome = 'applied_deferred' where event_id = v_def.event_id;
        perform private.apm_billing_audit(v_user, 'billing.' || case when v_def.event_type = 'CANCELLATION' and coalesce(v_def.cancel_reason, '') <> 'CUSTOMER_SUPPORT' then 'cancellation'
                                                                 when v_def.event_type = 'EXPIRATION' then 'expiration' else 'refund' end,
          jsonb_build_object('eventId', v_def.event_id, 'productId', v_product.product_id, 'scope', 'coach_addon', 'deferred', true, 'appliedWith', v_id));
      end loop;

    elsif v_type = 'PRODUCT_CHANGE' then
      select * into v_new from private.billing_products bp
       where bp.product_id = p_event->>'new_product_id' and bp.store = v_product.store and bp.entitlement_scope = 'coach_addon';
      if v_new.product_id is null then
        v_outcome := 'ignored_unknown_product';
      else
        update public.coach_addon_entitlements set
          pending_plan = 'virtual_coach',
          last_event_at = v_event_at,
          updated_at = now()
        where user_id = v_user;
      end if;

    elsif v_type = 'CANCELLATION' and coalesce(p_event->>'cancel_reason', '') <> 'CUSTOMER_SUPPORT' then
      update public.coach_addon_entitlements set
        cancel_at_period_end = true,
        current_period_end = coalesce(v_exp, current_period_end),
        last_event_at = v_event_at,
        updated_at = now()
      where user_id = v_user;

    elsif v_type in ('REFUND','CANCELLATION') then
      update public.coach_addon_entitlements set
        status = 'expired', cancel_at_period_end = false, pending_plan = null,
        current_period_end = least(coalesce(current_period_end, v_now), v_now),
        last_event_at = v_event_at,
        updated_at = now()
      where user_id = v_user;
      v_type := 'REFUND';

    elsif v_type = 'BILLING_ISSUE' then
      update public.coach_addon_entitlements set
        status = case when v_exp is not null and v_exp > v_now then 'active' else 'past_due' end,
        billing_issue_at = v_event_at,
        current_period_end = coalesce(v_exp, current_period_end),
        last_event_at = v_event_at,
        updated_at = now()
      where user_id = v_user;

    elsif v_type = 'EXPIRATION' then
      update public.coach_addon_entitlements set
        status = 'expired', cancel_at_period_end = false, pending_plan = null,
        current_period_end = coalesce(v_exp, current_period_end),
        last_event_at = v_event_at,
        updated_at = now()
      where user_id = v_user;
    end if;

    update private.billing_events set outcome = v_outcome where event_id = v_id;
    if v_outcome = 'applied' then
      select * into v_coach from public.coach_addon_entitlements c where c.user_id = v_user;
      perform private.apm_billing_audit(v_user, 'billing.' || lower(v_type), jsonb_build_object(
        'eventId', v_id, 'productId', v_product.product_id, 'scope', 'coach_addon', 'plan', v_coach.plan, 'status', v_coach.status,
        'offer', v_coach.offer, 'periodEnd', v_coach.current_period_end, 'cancelAtPeriodEnd', v_coach.cancel_at_period_end));
    end if;
    return jsonb_build_object('outcome', v_outcome, 'replayed', false, 'plan', v_coach.plan, 'status', v_coach.status);
  end if;

  -- -------------------------------------------------------------------------
  -- Branch B: Group 1 OS tiers (including `autopilot_coach` bundle)
  -- -------------------------------------------------------------------------
  perform pg_catalog.pg_advisory_xact_lock(hashtext('apm_billing_founding_slots'));
  insert into public.subscription_entitlements (user_id, plan, status) values (v_user, 'beta', 'expired') on conflict (user_id) do nothing;
  select * into v_ent from public.subscription_entitlements e where e.user_id = v_user for update;

  if v_env = 'SANDBOX' and v_ent.provider is not null and coalesce(v_ent.billing_environment, 'production') = 'production'
     and (v_ent.status in ('active','trialing','past_due')
          or v_type not in ('INITIAL_PURCHASE','RENEWAL','UNCANCELLATION','SUBSCRIPTION_EXTENDED','REFUND_REVERSED')) then
    update private.billing_events set outcome = 'ignored_sandbox_over_production' where event_id = v_id;
    return jsonb_build_object('outcome', 'ignored_sandbox_over_production', 'replayed', false);
  end if;

  if v_ent.last_event_at is not null and v_event_at < v_ent.last_event_at then
    update private.billing_events set outcome = 'stale' where event_id = v_id;
    return jsonb_build_object('outcome', 'stale', 'replayed', false);
  end if;

  if v_type in ('CANCELLATION','BILLING_ISSUE','EXPIRATION','REFUND','PRODUCT_CHANGE','UNCANCELLATION','SUBSCRIPTION_EXTENDED')
     and v_ent.store_product_id is distinct from v_product.product_id then
    if v_type in ('CANCELLATION','EXPIRATION','REFUND') and not exists (
      select 1 from private.billing_events be
       where be.user_id = v_user and be.product_id = v_product.product_id and be.outcome in ('applied','applied_deferred')) then
      update private.billing_events set outcome = 'deferred' where event_id = v_id;
      return jsonb_build_object('outcome', 'deferred', 'replayed', false);
    end if;
    update private.billing_events set outcome = 'ignored_other_product' where event_id = v_id;
    return jsonb_build_object('outcome', 'ignored_other_product', 'replayed', false);
  end if;

  v_outcome := 'applied';
  v_effective_plan := case when v_ent.plan = 'autopilot' and v_ent.includes_virtual_coach then 'autopilot_coach' else v_ent.plan end;

  if v_type in ('INITIAL_PURCHASE','RENEWAL','UNCANCELLATION','SUBSCRIPTION_EXTENDED','REFUND_REVERSED') then
    if v_exp is null then
      raise exception 'billing_invalid_event' using errcode = '22023';
    end if;
    v_offer := 'standard';
    if v_product.offer = 'founding' and v_env = 'SANDBOX' then
      perform private.apm_billing_audit(v_user, 'billing.sandbox_founding_no_slot', jsonb_build_object('productId', v_product.product_id, 'eventId', v_id));
    elsif v_product.offer = 'founding' then
      v_founding := private.apm_billing_claim_founding(v_user, v_event_at);
      if v_founding then
        v_offer := 'founding';
      else
        perform private.apm_billing_audit(v_user, 'billing.founding_without_slot', jsonb_build_object('productId', v_product.product_id, 'eventId', v_id));
      end if;
    else
      perform private.apm_billing_lapse_founding(v_user, 'moved_off_founding_product');
    end if;
    v_status := case when v_exp > v_now then 'active' else 'expired' end;
    v_has_bundle := (v_product.plan = 'autopilot_coach');
    v_os_plan := case when v_has_bundle then 'autopilot' else v_product.plan end;
    update public.subscription_entitlements set
      plan = v_os_plan,
      includes_virtual_coach = v_has_bundle,
      status = v_status,
      provider = v_product.store,
      external_customer_id = v_user::text,
      external_entitlement_id = v_product.plan,
      store_product_id = v_product.product_id,
      billing_period = v_product.billing_period,
      offer = v_offer,
      billing_environment = case when v_env = 'SANDBOX' then 'sandbox' else 'production' end,
      current_period_end = v_exp,
      cancel_at_period_end = case when v_type = 'SUBSCRIPTION_EXTENDED' then cancel_at_period_end else false end,
      billing_issue_at = null,
      pending_plan = case when pending_plan = v_product.plan then null else pending_plan end,
      last_event_at = v_event_at,
      updated_at = now()
    where user_id = v_user;
    if v_status = 'expired' then
      perform private.apm_billing_lapse_founding(v_user, 'expired');
    end if;
    for v_def in
      select * from private.billing_events be
       where be.user_id = v_user and be.product_id = v_product.product_id and be.outcome = 'deferred' and be.event_at > v_event_at
       order by be.event_at, be.event_id
    loop
      if v_def.event_type = 'CANCELLATION' and coalesce(v_def.cancel_reason, '') <> 'CUSTOMER_SUPPORT' then
        update public.subscription_entitlements set cancel_at_period_end = true,
          current_period_end = coalesce(v_def.expiration_at, current_period_end), last_event_at = v_def.event_at, updated_at = now()
        where user_id = v_user;
      else
        update public.subscription_entitlements set status = 'expired', cancel_at_period_end = false, pending_plan = null,
          current_period_end = case when v_def.event_type = 'EXPIRATION' then coalesce(v_def.expiration_at, current_period_end)
                                    else least(coalesce(current_period_end, v_now), v_now) end,
          last_event_at = v_def.event_at, updated_at = now()
        where user_id = v_user;
        perform private.apm_billing_lapse_founding(v_user, case when v_def.event_type = 'EXPIRATION' then 'expired' else 'refunded' end);
      end if;
      update private.billing_events set outcome = 'applied_deferred' where event_id = v_def.event_id;
      perform private.apm_billing_audit(v_user, 'billing.' || case when v_def.event_type = 'CANCELLATION' and coalesce(v_def.cancel_reason, '') <> 'CUSTOMER_SUPPORT' then 'cancellation'
                                                               when v_def.event_type = 'EXPIRATION' then 'expiration' else 'refund' end,
        jsonb_build_object('eventId', v_def.event_id, 'productId', v_product.product_id, 'deferred', true, 'appliedWith', v_id));
    end loop;

  elsif v_type = 'PRODUCT_CHANGE' then
    select * into v_new from private.billing_products bp
     where bp.product_id = p_event->>'new_product_id' and bp.store = v_product.store and bp.entitlement_scope = 'os_tier';
    if v_new.product_id is null then
      v_outcome := 'ignored_unknown_product';
    elsif private.apm_billing_plan_rank(v_new.plan) > private.apm_billing_plan_rank(v_effective_plan) and v_ent.status = 'active' then
      perform private.apm_billing_lapse_founding(v_user, 'moved_off_founding_product');
      v_has_bundle := (v_new.plan = 'autopilot_coach');
      v_os_plan := case when v_has_bundle then 'autopilot' else v_new.plan end;
      update public.subscription_entitlements set
        plan = v_os_plan,
        includes_virtual_coach = v_has_bundle,
        external_entitlement_id = v_new.plan,
        store_product_id = v_new.product_id,
        billing_period = v_new.billing_period,
        offer = 'standard', pending_plan = null, cancel_at_period_end = false,
        current_period_end = coalesce(v_exp, current_period_end),
        last_event_at = v_event_at, updated_at = now()
      where user_id = v_user;
    else
      update public.subscription_entitlements set pending_plan = v_new.plan, last_event_at = v_event_at, updated_at = now()
      where user_id = v_user;
    end if;

  elsif v_type = 'CANCELLATION' and coalesce(p_event->>'cancel_reason', '') <> 'CUSTOMER_SUPPORT' then
    update public.subscription_entitlements set
      cancel_at_period_end = true,
      current_period_end = coalesce(v_exp, current_period_end),
      last_event_at = v_event_at, updated_at = now()
    where user_id = v_user;

  elsif v_type in ('REFUND','CANCELLATION') then
    update public.subscription_entitlements set
      status = 'expired', cancel_at_period_end = false, pending_plan = null,
      current_period_end = least(coalesce(current_period_end, v_now), v_now),
      last_event_at = v_event_at, updated_at = now()
    where user_id = v_user;
    perform private.apm_billing_lapse_founding(v_user, 'refunded');
    v_type := 'REFUND';

  elsif v_type = 'BILLING_ISSUE' then
    update public.subscription_entitlements set
      status = case when v_exp is not null and v_exp > v_now then 'active' else 'past_due' end,
      billing_issue_at = v_event_at,
      current_period_end = coalesce(v_exp, current_period_end),
      last_event_at = v_event_at, updated_at = now()
    where user_id = v_user;

  elsif v_type = 'EXPIRATION' then
    update public.subscription_entitlements set
      status = 'expired', cancel_at_period_end = false, pending_plan = null,
      current_period_end = coalesce(v_exp, current_period_end),
      last_event_at = v_event_at, updated_at = now()
    where user_id = v_user;
    perform private.apm_billing_lapse_founding(v_user, 'expired');
  end if;

  update private.billing_events set outcome = v_outcome where event_id = v_id;
  if v_outcome = 'applied' then
    select * into v_ent from public.subscription_entitlements e where e.user_id = v_user;
    v_effective_plan := case when v_ent.plan = 'autopilot' and v_ent.includes_virtual_coach then 'autopilot_coach' else v_ent.plan end;
    perform private.apm_billing_audit(v_user, 'billing.' || lower(v_type), jsonb_build_object(
      'eventId', v_id, 'productId', v_product.product_id, 'plan', v_effective_plan, 'status', v_ent.status,
      'offer', v_ent.offer, 'periodEnd', v_ent.current_period_end, 'cancelAtPeriodEnd', v_ent.cancel_at_period_end));
  else
    v_effective_plan := case when v_ent.plan = 'autopilot' and v_ent.includes_virtual_coach then 'autopilot_coach' else v_ent.plan end;
  end if;
  return jsonb_build_object('outcome', v_outcome, 'replayed', false, 'plan', v_effective_plan, 'status', v_ent.status);
end;
$$;

revoke all on function private.apm_billing_apply_event(jsonb, boolean) from public, anon, authenticated;
grant execute on function private.apm_billing_apply_event(jsonb, boolean) to service_role;

create or replace function private.apm_billing_expire_lapsed(p_now timestamptz)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row record;
  v_count integer := 0;
begin
  if p_now is null then
    raise exception 'billing_invalid_request' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(hashtext('apm_billing_founding_slots'));
  for v_row in
    update public.subscription_entitlements e
       set status = 'expired', cancel_at_period_end = false, pending_plan = null, updated_at = now()
     where e.provider in ('app_store','google_play','web')
       and e.status in ('active','trialing','past_due')
       and e.current_period_end is not null
       and e.current_period_end < p_now - interval '1 day'
    returning e.user_id, case when e.plan = 'autopilot' and e.includes_virtual_coach then 'autopilot_coach' else e.plan end as plan
  loop
    v_count := v_count + 1;
    perform private.apm_billing_lapse_founding(v_row.user_id, 'expired');
    perform private.apm_billing_audit(v_row.user_id, 'billing.expired_by_sweep', jsonb_build_object('plan', v_row.plan));
  end loop;
  for v_row in
    update public.subscription_entitlements e
       set status = 'expired', updated_at = now()
     where e.plan = 'beta' and e.provider is null and e.status in ('active','trialing')
       and (e.current_period_end is null or e.current_period_end <= p_now)
    returning e.user_id
  loop
    v_count := v_count + 1;
    perform private.apm_billing_audit(v_row.user_id, 'billing.beta_ended', '{}'::jsonb);
  end loop;
  for v_row in
    update public.coach_addon_entitlements c
       set status = 'expired', cancel_at_period_end = false, pending_plan = null, updated_at = now()
     where c.provider in ('app_store','google_play','web')
       and c.status in ('active','trialing','past_due')
       and c.current_period_end is not null
       and c.current_period_end < p_now - interval '1 day'
    returning c.user_id, c.plan
  loop
    v_count := v_count + 1;
    perform private.apm_billing_audit(v_row.user_id, 'billing.expired_by_sweep', jsonb_build_object('plan', v_row.plan, 'scope', 'coach_addon'));
  end loop;
  return v_count;
end;
$$;

revoke all on function private.apm_billing_expire_lapsed(timestamptz) from public, anon, authenticated;
grant execute on function private.apm_billing_expire_lapsed(timestamptz) to service_role;

-- Include autopilot_coach annual and Group 2 virtual_coach annual in daily R-SUB-03 reminders.
create or replace function private.apm_billing_renewal_reminders_due(p_now timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with all_due as (
    select e.user_id, u.email,
           case when e.plan = 'autopilot' and e.includes_virtual_coach then 'autopilot_coach' else e.plan end as plan,
           e.provider, e.current_period_end
      from public.subscription_entitlements e
      join auth.users u on u.id = e.user_id
     where e.provider in ('web','app_store')
       and e.billing_period = 'annual'
       and e.status = 'active'
       and not e.cancel_at_period_end
       and e.current_period_end >= p_now + interval '15 days'
       and e.current_period_end <= p_now + interval '45 days'
       and coalesce(u.email, '') <> ''
       and not exists (select 1 from private.billing_renewal_reminders r
                        where r.user_id = e.user_id and r.period_end = e.current_period_end)
    union all
    select c.user_id, u.email,
           c.plan,
           c.provider, c.current_period_end
      from public.coach_addon_entitlements c
      join auth.users u on u.id = c.user_id
     where c.provider in ('web','app_store')
       and c.billing_period = 'annual'
       and c.status = 'active'
       and not c.cancel_at_period_end
       and c.current_period_end >= p_now + interval '15 days'
       and c.current_period_end <= p_now + interval '45 days'
       and coalesce(u.email, '') <> ''
       and not exists (select 1 from private.billing_renewal_reminders r
                        where r.user_id = c.user_id and r.period_end = c.current_period_end)
  )
  select jsonb_build_object(
    'annualActive',
      (select count(*) from public.subscription_entitlements a
        where a.billing_period = 'annual' and a.status = 'active' and not a.cancel_at_period_end
          and a.provider in ('web','app_store','google_play'))
      +
      (select count(*) from public.coach_addon_entitlements c
        where c.billing_period = 'annual' and c.status = 'active' and not c.cancel_at_period_end
          and c.provider in ('web','app_store','google_play')),
    'due', coalesce((
      select jsonb_agg(jsonb_build_object('userId', d.user_id, 'email', d.email, 'plan', d.plan,
                                          'provider', d.provider, 'periodEnd', d.current_period_end)
                       order by d.current_period_end)
        from all_due d
    ), '[]'::jsonb));
$$;

revoke all on function private.apm_billing_renewal_reminders_due(timestamptz) from public, anon, authenticated;
grant execute on function private.apm_billing_renewal_reminders_due(timestamptz) to service_role;
