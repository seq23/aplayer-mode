-- 0111: Virtual AI Coach live-voice minute ledger, dynamic clips, media cost guardrails,
-- and media provider transparency policies (docs/39-VIRTUAL-AI-COACH-PLAN.md).
--
-- Strictly additive. All writes are server-side (service_role only); clients may SELECT
-- their own clips/usage rows and read media_provider_policies.

-- ---------------------------------------------------------------------------
-- 1. Append-only live-voice minute ledger (private schema, service-role only)
-- ---------------------------------------------------------------------------

create table if not exists private.coach_minute_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('monthly_grant','pack_credit','call_reserve','call_settle','call_release','monthly_expire')),
  seconds_delta integer not null,
  period_key text check (period_key is null or period_key ~ '^\d{4}-\d{2}$'),
  reference_id text unique check (reference_id is null or char_length(reference_id) between 1 and 200),
  created_at timestamptz not null default now()
);

create index if not exists coach_minute_ledger_user_idx
  on private.coach_minute_ledger (user_id, created_at desc);

alter table private.coach_minute_ledger enable row level security;
revoke all on table private.coach_minute_ledger from public, anon, authenticated;

drop policy if exists coach_minute_ledger_server_only on private.coach_minute_ledger;
create policy coach_minute_ledger_server_only
  on private.coach_minute_ledger for all to anon, authenticated
  using (false) with check (false);

insert into private.data_rights_tables (table_schema, table_name, user_column, redact_columns)
values ('private', 'coach_minute_ledger', 'user_id', '{}')
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 2. Atomic minute ledger RPCs (SECURITY DEFINER in private, INVOKER in public)
-- ---------------------------------------------------------------------------

create or replace function private.apm_coach_minute_balance(p_user_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(coalesce(sum(seconds_delta), 0), 0)::integer
    from private.coach_minute_ledger
   where user_id = p_user_id;
$$;

create or replace function private.apm_coach_ensure_monthly_grant(
  p_user_id uuid,
  p_period_key text,
  p_seconds integer
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_base_ref text;
  v_expire_ref text;
  v_upgrade_ref text;
  v_existing_grant integer;
  v_non_pack_balance integer;
  v_granted boolean := false;
  v_balance integer;
begin
  if p_user_id is null or p_period_key is null or p_period_key !~ '^\d{4}-\d{2}$' or p_seconds is null or p_seconds <= 0 or p_seconds > 86400 then
    raise exception 'coach_invalid_request' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(hashtext('coach_minute_ledger:' || p_user_id::text));

  v_base_ref := 'monthly_grant:' || p_user_id::text || ':' || p_period_key;
  select coalesce(sum(seconds_delta), 0)::integer
    into v_existing_grant
    from private.coach_minute_ledger
   where user_id = p_user_id
     and kind = 'monthly_grant'
     and period_key = p_period_key;

  if v_existing_grant = 0 then
    -- Expire any unused monthly allowance from prior periods without touching pack_credit rows.
    select coalesce(sum(seconds_delta), 0)::integer
      into v_non_pack_balance
      from private.coach_minute_ledger
     where user_id = p_user_id
       and kind <> 'pack_credit';

    if v_non_pack_balance > 0 then
      v_expire_ref := 'monthly_expire:' || p_user_id::text || ':' || p_period_key;
      insert into private.coach_minute_ledger (user_id, kind, seconds_delta, period_key, reference_id)
      values (p_user_id, 'monthly_expire', -v_non_pack_balance, p_period_key, v_expire_ref)
      on conflict (reference_id) do nothing;
    end if;

    insert into private.coach_minute_ledger (user_id, kind, seconds_delta, period_key, reference_id)
    values (p_user_id, 'monthly_grant', p_seconds, p_period_key, v_base_ref)
    on conflict (reference_id) do nothing;
    if found then
      v_granted := true;
    end if;
  elsif p_seconds > v_existing_grant then
    -- Same-month upgrade (e.g. Autopilot Cindy 15m -> Bundle 60m): credit the exact delta once.
    v_upgrade_ref := 'monthly_grant_upgrade:' || p_user_id::text || ':' || p_period_key || ':' || p_seconds::text;
    insert into private.coach_minute_ledger (user_id, kind, seconds_delta, period_key, reference_id)
    values (p_user_id, 'monthly_grant', p_seconds - v_existing_grant, p_period_key, v_upgrade_ref)
    on conflict (reference_id) do nothing;
    if found then
      v_granted := true;
    end if;
  end if;

  v_balance := private.apm_coach_minute_balance(p_user_id);
  return jsonb_build_object('granted', v_granted, 'balanceSeconds', v_balance);
end;
$$;

create or replace function private.apm_coach_reserve_call(
  p_user_id uuid,
  p_call_id text,
  p_max_seconds integer
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ref text;
  v_existing private.coach_minute_ledger;
  v_balance integer;
  v_reserve integer;
  v_period text := to_char(now() at time zone 'UTC', 'YYYY-MM');
begin
  if p_user_id is null or p_call_id is null or char_length(p_call_id) not between 1 and 120
     or p_max_seconds is null or p_max_seconds < 1 or p_max_seconds > 900 then
    raise exception 'coach_invalid_request' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(hashtext('coach_minute_ledger:' || p_user_id::text));

  v_ref := 'call_reserve:' || p_call_id;
  select * into v_existing from private.coach_minute_ledger where reference_id = v_ref;
  if v_existing.id is not null then
    if v_existing.user_id <> p_user_id then
      raise exception 'coach_call_conflict' using errcode = '42501';
    end if;
    return jsonb_build_object(
      'reserved', true,
      'replayed', true,
      'reservedSeconds', abs(v_existing.seconds_delta),
      'balanceAfter', private.apm_coach_minute_balance(p_user_id)
    );
  end if;

  v_balance := private.apm_coach_minute_balance(p_user_id);
  if v_balance <= 0 then
    return jsonb_build_object('reserved', false, 'replayed', false, 'reservedSeconds', 0, 'balanceAfter', 0);
  end if;

  v_reserve := least(v_balance, p_max_seconds);
  insert into private.coach_minute_ledger (user_id, kind, seconds_delta, period_key, reference_id)
  values (p_user_id, 'call_reserve', -v_reserve, v_period, v_ref);

  return jsonb_build_object(
    'reserved', true,
    'replayed', false,
    'reservedSeconds', v_reserve,
    'balanceAfter', greatest(v_balance - v_reserve, 0)
  );
end;
$$;

create or replace function private.apm_coach_settle_call(
  p_user_id uuid,
  p_call_id text,
  p_actual_seconds integer
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_res private.coach_minute_ledger;
  v_settle_ref text;
  v_reserved integer;
  v_charged integer;
  v_refund integer;
  v_kind text;
begin
  if p_user_id is null or p_call_id is null or char_length(p_call_id) not between 1 and 120 then
    raise exception 'coach_invalid_request' using errcode = '22023';
  end if;

  select * into v_res
    from private.coach_minute_ledger
   where reference_id = 'call_reserve:' || p_call_id
     and kind = 'call_reserve'
     and user_id = p_user_id;
  if v_res.id is null then
    raise exception 'coach_call_not_found' using errcode = 'P0002';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(hashtext('coach_minute_ledger:' || v_res.user_id::text));

  v_settle_ref := 'call_settle:' || p_call_id;
  v_reserved := abs(v_res.seconds_delta);
  if exists (select 1 from private.coach_minute_ledger where reference_id = v_settle_ref) then
    return jsonb_build_object(
      'settled', false,
      'replayed', true,
      'chargedSeconds', 0,
      'refundedSeconds', 0,
      'balanceAfter', private.apm_coach_minute_balance(v_res.user_id)
    );
  end if;

  v_charged := greatest(0, least(v_reserved, coalesce(p_actual_seconds, v_reserved)));
  v_refund := v_reserved - v_charged;
  v_kind := case when v_charged = 0 then 'call_release' else 'call_settle' end;

  insert into private.coach_minute_ledger (user_id, kind, seconds_delta, period_key, reference_id)
  values (v_res.user_id, v_kind, v_refund, v_res.period_key, v_settle_ref);

  return jsonb_build_object(
    'settled', true,
    'replayed', false,
    'chargedSeconds', v_charged,
    'refundedSeconds', v_refund,
    'balanceAfter', private.apm_coach_minute_balance(v_res.user_id)
  );
end;
$$;

create or replace function public.apm_service_coach_minute_balance(p_user_id uuid)
returns integer language sql stable security invoker set search_path = ''
as $$ select private.apm_coach_minute_balance(p_user_id); $$;

create or replace function public.apm_service_coach_ensure_monthly_grant(p_user_id uuid, p_period_key text, p_seconds integer)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.apm_coach_ensure_monthly_grant(p_user_id, p_period_key, p_seconds); $$;

create or replace function public.apm_service_coach_reserve_call(p_user_id uuid, p_call_id text, p_max_seconds integer)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.apm_coach_reserve_call(p_user_id, p_call_id, p_max_seconds); $$;

create or replace function public.apm_service_coach_settle_call(p_user_id uuid, p_call_id text, p_actual_seconds integer)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.apm_coach_settle_call(p_user_id, p_call_id, p_actual_seconds); $$;

revoke all on function private.apm_coach_minute_balance(uuid) from public, anon, authenticated;
revoke all on function private.apm_coach_ensure_monthly_grant(uuid, text, integer) from public, anon, authenticated;
revoke all on function private.apm_coach_reserve_call(uuid, text, integer) from public, anon, authenticated;
revoke all on function private.apm_coach_settle_call(uuid, text, integer) from public, anon, authenticated;
revoke all on function public.apm_service_coach_minute_balance(uuid) from public, anon, authenticated;
revoke all on function public.apm_service_coach_ensure_monthly_grant(uuid, text, integer) from public, anon, authenticated;
revoke all on function public.apm_service_coach_reserve_call(uuid, text, integer) from public, anon, authenticated;
revoke all on function public.apm_service_coach_settle_call(uuid, text, integer) from public, anon, authenticated;

grant execute on function private.apm_coach_minute_balance(uuid) to service_role;
grant execute on function private.apm_coach_ensure_monthly_grant(uuid, text, integer) to service_role;
grant execute on function private.apm_coach_reserve_call(uuid, text, integer) to service_role;
grant execute on function private.apm_coach_settle_call(uuid, text, integer) to service_role;
grant execute on function public.apm_service_coach_minute_balance(uuid) to service_role;
grant execute on function public.apm_service_coach_ensure_monthly_grant(uuid, text, integer) to service_role;
grant execute on function public.apm_service_coach_reserve_call(uuid, text, integer) to service_role;
grant execute on function public.apm_service_coach_settle_call(uuid, text, integer) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Dynamic personalized talking-photo clips (Layer 3)
-- ---------------------------------------------------------------------------

create table if not exists public.coach_dynamic_clips (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  persona_id text not null
    check (persona_id in ('cindy_mercer','monique_grant','darius_brooks','grant_whitaker','mei_ling_chen','kenji_sato')),
  kind text not null check (kind in ('weekly_debrief','milestone')),
  status text not null default 'queued' check (status in ('queued','rendering','ready','failed')),
  provider text not null check (provider in ('d_id','heygen')),
  provider_job_id text,
  r2_key text,
  script_text text,
  script_chars integer not null default 0 check (script_chars between 0 and 600),
  cost_microusd bigint not null default 0 check (cost_microusd >= 0),
  error_code text,
  expires_at timestamptz not null default (now() + interval '30 days'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists coach_dynamic_clips_user_idx
  on public.coach_dynamic_clips (user_id, created_at desc);
create index if not exists coach_dynamic_clips_provider_job_idx
  on public.coach_dynamic_clips (provider_job_id) where provider_job_id is not null;

alter table public.coach_dynamic_clips enable row level security;
revoke all on table public.coach_dynamic_clips from anon;
revoke insert, update, delete, truncate, references, trigger on table public.coach_dynamic_clips from authenticated;
grant select on table public.coach_dynamic_clips to authenticated;

drop policy if exists coach_dynamic_clips_select_own on public.coach_dynamic_clips;
create policy coach_dynamic_clips_select_own
  on public.coach_dynamic_clips for select to authenticated
  using ((select auth.uid()) = user_id);

insert into private.data_rights_tables (table_schema, table_name, user_column, redact_columns)
values ('public', 'coach_dynamic_clips', 'user_id', '{}')
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 4. Media usage ledger & fail-closed cost sum RPC (mirrors 0107 pattern)
-- ---------------------------------------------------------------------------

create table if not exists public.coach_media_usage_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('voice_note','dynamic_clip','live_voice')),
  provider text not null check (provider in ('elevenlabs','d_id','heygen')),
  units integer not null default 0 check (units >= 0),
  cost_microusd bigint not null default 0 check (cost_microusd >= 0),
  reference_id text,
  created_at timestamptz not null default now()
);

create index if not exists coach_media_usage_user_kind_idx
  on public.coach_media_usage_events (user_id, kind, created_at desc);
create index if not exists coach_media_usage_created_idx
  on public.coach_media_usage_events (created_at desc);

alter table public.coach_media_usage_events enable row level security;
revoke all on table public.coach_media_usage_events from anon;
revoke insert, update, delete, truncate, references, trigger on table public.coach_media_usage_events from authenticated;
grant select on table public.coach_media_usage_events to authenticated;

drop policy if exists coach_media_usage_events_select_own on public.coach_media_usage_events;
create policy coach_media_usage_events_select_own
  on public.coach_media_usage_events for select to authenticated
  using ((select auth.uid()) = user_id);

insert into private.data_rights_tables (table_schema, table_name, user_column, redact_columns)
values ('public', 'coach_media_usage_events', 'user_id', '{}')
on conflict do nothing;

-- When p_user_id is provided: one user's media micro-USD spend since p_since.
-- When p_user_id is null: global media micro-USD spend across all users since p_since.
create or replace function public.apm_coach_media_cost_microusd_since(p_user_id uuid, p_since timestamptz)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(greatest(cost_microusd, 0)), 0)::bigint
    from public.coach_media_usage_events
   where created_at >= p_since
     and (p_user_id is null or user_id = p_user_id);
$$;

revoke all on function public.apm_coach_media_cost_microusd_since(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.apm_coach_media_cost_microusd_since(uuid, timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- 5. Media provider transparency table (Trust Center -> Privacy -> Providers)
-- ---------------------------------------------------------------------------

create table if not exists public.media_provider_policies (
  provider_id text primary key,
  display_name text not null,
  purposes text[] not null,
  data_classes_allowed text[] not null,
  training_allowed boolean not null default false,
  retention text not null check (retention in ('zero','ephemeral','30d_user_r2')),
  policy_notes text not null,
  last_policy_reviewed_at timestamptz not null default now()
);

alter table public.media_provider_policies enable row level security;
revoke all on table public.media_provider_policies from anon;
revoke insert, update, delete, truncate, references, trigger on table public.media_provider_policies from authenticated;
grant select on table public.media_provider_policies to authenticated;

drop policy if exists media_provider_policies_read on public.media_provider_policies;
create policy media_provider_policies_read
  on public.media_provider_policies for select to authenticated
  using (true);

insert into public.media_provider_policies (
  provider_id, display_name, purposes, data_classes_allowed, training_allowed, retention, policy_notes
) values
  (
    'elevenlabs',
    'ElevenLabs',
    array['voice_notes','live_voice'],
    array['private_life'],
    false,
    'zero',
    'Server-proxied voice notes (Flash v2.5, <=600 chars) and capped live voice coaching with zero-data-retention enabled and model training disabled.'
  ),
  (
    'd_id',
    'D-ID',
    array['dynamic_video_clips'],
    array['private_life'],
    false,
    'zero',
    'Primary async talking-photo renderer for Weekly Debrief and milestone recaps. No training on member scripts or audio; finished MP4 stored in user-scoped R2 with 30-day automatic expiry.'
  ),
  (
    'heygen',
    'HeyGen',
    array['dynamic_video_clips'],
    array['private_life'],
    false,
    'zero',
    'Fallback async talking-photo renderer for Weekly Debrief and milestone recaps when D-ID is unavailable. No training on member data; finished MP4 stored in user-scoped R2 with 30-day automatic expiry.'
  )
on conflict (provider_id) do nothing;

-- ---------------------------------------------------------------------------
-- 6. Extend data-rights erasure purge to explicitly delete coach media tables
-- ---------------------------------------------------------------------------

create or replace function private.apm_service_data_rights_purge(p_job_id uuid, p_steps jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare v_er private.data_rights_erasures;
begin
  select * into v_er from private.data_rights_erasures e where e.job_id = p_job_id and e.status = 'processing' for update;
  if v_er.job_id is null then raise exception 'data_rights_job_not_found' using errcode = 'P0002'; end if;
  delete from public.ai_usage_events where user_id = v_er.user_id;
  delete from public.analytics_events where user_id = v_er.user_id;
  delete from public.user_coach_preferences where user_id = v_er.user_id;
  delete from public.coach_dynamic_clips where user_id = v_er.user_id;
  delete from public.coach_media_usage_events where user_id = v_er.user_id;
  delete from private.coach_minute_ledger where user_id = v_er.user_id;
  delete from public.coach_addon_entitlements where user_id = v_er.user_id;
  update public.integration_connections set encrypted_credentials = null, credential_iv = null, status = 'disconnected', updated_at = now()
   where user_id = v_er.user_id;
  update public.push_subscriptions set active = false, updated_at = now() where user_id = v_er.user_id;
  update private.billing_events set user_id = null, app_user_id = null where user_id = v_er.user_id;
  update private.data_rights_erasures set steps = steps || coalesce(p_steps, '{}'::jsonb) where job_id = p_job_id;
end;
$$;

revoke all on function private.apm_service_data_rights_purge(uuid, jsonb) from public, anon, authenticated;
grant execute on function private.apm_service_data_rights_purge(uuid, jsonb) to service_role;
