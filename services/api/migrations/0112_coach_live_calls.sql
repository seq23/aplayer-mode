-- 0112: Live coach calls (voice on ElevenLabs, video on Tavus) as server-owned sessions.
--
-- Strictly additive. Why: until now a live call's length came from the app (a client could
-- report 0 seconds), nothing capped the account-wide spend per vendor, and nothing ended a
-- session the app abandoned. Every live call is now one row here:
--   * opened atomically with the person's minute reservation AND the vendor's account-wide
--     spend cap (a rolling 31-day window, so no time zone or vendor billing date can reset it
--     early), counting calls still in flight at their worst-case cost;
--   * one open call per person (a retry with the same client request id replays the first);
--   * settled once, from the vendor's own record of the call, never from the app.

-- ---------------------------------------------------------------------------
-- 1. Widen the media usage ledger for the video vendor.
-- ---------------------------------------------------------------------------
alter table public.coach_media_usage_events drop constraint if exists coach_media_usage_events_kind_check;
alter table public.coach_media_usage_events add constraint coach_media_usage_events_kind_check
  check (kind in ('voice_note','dynamic_clip','live_voice','live_video'));
alter table public.coach_media_usage_events drop constraint if exists coach_media_usage_events_provider_check;
alter table public.coach_media_usage_events add constraint coach_media_usage_events_provider_check
  check (provider in ('elevenlabs','d_id','heygen','tavus'));

create index if not exists coach_media_usage_provider_created_idx
  on public.coach_media_usage_events (provider, created_at desc);

-- ---------------------------------------------------------------------------
-- 2. Live call sessions (private, service role only).
-- ---------------------------------------------------------------------------
create table if not exists private.coach_live_calls (
  call_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('elevenlabs','tavus')),
  mode text not null check (mode in ('voice','video')),
  persona_id text not null check (char_length(persona_id) between 1 and 64),
  client_request_id text not null check (char_length(client_request_id) between 8 and 80),
  provider_session_id text unique check (provider_session_id is null or char_length(provider_session_id) between 1 and 200),
  -- closing: the person hung up but the vendor cannot confirm the end yet (a join credential that
  -- is still valid, a session still running, or an unreadable vendor). It keeps its minute
  -- reservation and its worst-case cost on the cap until settled from the vendor's record, and
  -- no longer blocks the person's next call.
  status text not null default 'opening' check (status in ('opening','active','closing','settled')),
  reserved_seconds integer not null check (reserved_seconds between 1 and 900),
  reserve_microusd bigint not null check (reserve_microusd >= 0),
  user_seconds integer check (user_seconds is null or user_seconds >= 0),
  billed_seconds integer check (billed_seconds is null or billed_seconds >= 0),
  cost_microusd bigint check (cost_microusd is null or cost_microusd >= 0),
  -- The per-call join URL (and room token) so a retried start returns the SAME session instead of
  -- creating a second billed one. Cleared when the call settles.
  join_payload jsonb,
  settle_source text check (settle_source is null or char_length(settle_source) between 1 and 40),
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  unique (user_id, client_request_id)
);

create index if not exists coach_live_calls_open_idx
  on private.coach_live_calls (provider, status) where status <> 'settled';
create index if not exists coach_live_calls_user_idx
  on private.coach_live_calls (user_id, created_at desc);

alter table private.coach_live_calls enable row level security;
revoke all on table private.coach_live_calls from public, anon, authenticated;
drop policy if exists coach_live_calls_server_only on private.coach_live_calls;
create policy coach_live_calls_server_only on private.coach_live_calls for all to service_role using (true) with check (true);

insert into private.data_rights_tables (table_schema, table_name, user_column, redact_columns)
values ('private', 'coach_live_calls', 'user_id', array[]::text[])
on conflict do nothing;

-- Vendor spend with no person attached, so erasing an account never lowers a vendor's cap.
-- Every media usage event is copied here as it is written; the cap reads only this table.
create table if not exists private.coach_provider_spend (
  id bigint generated always as identity primary key,
  provider text not null check (char_length(provider) between 1 and 40),
  cost_microusd bigint not null check (cost_microusd >= 0),
  units integer,
  reference_id text,
  created_at timestamptz not null default now()
);
create index if not exists coach_provider_spend_provider_created_idx
  on private.coach_provider_spend (provider, created_at desc);
alter table private.coach_provider_spend enable row level security;
revoke all on table private.coach_provider_spend from public, anon, authenticated;
drop policy if exists coach_provider_spend_server_only on private.coach_provider_spend;
create policy coach_provider_spend_server_only on private.coach_provider_spend for all to service_role using (true) with check (true);

create or replace function private.apm_coach_copy_provider_spend()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into private.coach_provider_spend (provider, cost_microusd, units, reference_id, created_at)
  values (new.provider, greatest(coalesce(new.cost_microusd, 0), 0), new.units, new.reference_id, coalesce(new.created_at, now()));
  return new;
end;
$$;
revoke all on function private.apm_coach_copy_provider_spend() from public, anon, authenticated;
drop trigger if exists coach_media_usage_copy_provider_spend on public.coach_media_usage_events;
create trigger coach_media_usage_copy_provider_spend after insert on public.coach_media_usage_events
  for each row execute function private.apm_coach_copy_provider_spend();
-- Spend already recorded before this migration.
insert into private.coach_provider_spend (provider, cost_microusd, units, reference_id, created_at)
select e.provider, greatest(e.cost_microusd, 0), e.units, e.reference_id, e.created_at
  from public.coach_media_usage_events e
 where e.created_at >= now() - interval '62 days';

-- ---------------------------------------------------------------------------
-- 3. Open: cap check + minute reservation + row, in one transaction.
-- ---------------------------------------------------------------------------
create or replace function private.apm_coach_open_live_call(
  p_call_id uuid,
  p_user_id uuid,
  p_provider text,
  p_mode text,
  p_persona_id text,
  p_client_request_id text,
  p_max_seconds integer,
  p_microusd_per_second integer,
  p_min_billed_seconds integer,
  p_cap_microusd bigint,
  p_window_days integer
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_existing private.coach_live_calls;
  v_open private.coach_live_calls;
  v_spent bigint;
  v_in_flight bigint;
  v_reservation jsonb;
  v_reserved integer;
  v_reserve_microusd bigint;
begin
  if p_call_id is null or p_user_id is null or p_provider not in ('elevenlabs','tavus') or p_mode not in ('voice','video')
     or p_client_request_id is null or char_length(p_client_request_id) not between 8 and 80
     or p_max_seconds is null or p_max_seconds < 1 or p_max_seconds > 900
     or p_microusd_per_second is null or p_microusd_per_second < 0
     or p_min_billed_seconds is null or p_min_billed_seconds < 0
     or p_cap_microusd is null or p_cap_microusd < 0
     or p_window_days is null or p_window_days < 28 or p_window_days > 62 then
    raise exception 'coach_invalid_request' using errcode = '22023';
  end if;

  -- Serialise every open on one vendor, so two calls can never both fit under the cap.
  perform pg_catalog.pg_advisory_xact_lock(hashtext('coach_live_provider:' || p_provider));
  perform pg_catalog.pg_advisory_xact_lock(hashtext('coach_minute_ledger:' || p_user_id::text));

  select * into v_existing from private.coach_live_calls
   where user_id = p_user_id and client_request_id = p_client_request_id;
  if v_existing.call_id is not null then
    return jsonb_build_object('opened', v_existing.status <> 'settled', 'replayed', true, 'callId', v_existing.call_id,
      'status', v_existing.status, 'provider', v_existing.provider, 'providerSessionId', v_existing.provider_session_id,
      'reservedSeconds', v_existing.reserved_seconds, 'join', v_existing.join_payload,
      'personaId', v_existing.persona_id, 'mode', v_existing.mode,
      'reason', case when v_existing.status = 'settled' then 'call_already_ended' when v_existing.status = 'opening' then 'call_starting' else null end);
  end if;

  select * into v_open from private.coach_live_calls
   where user_id = p_user_id and status in ('opening','active')
   order by created_at desc limit 1;
  if v_open.call_id is not null then
    return jsonb_build_object('opened', false, 'replayed', false, 'reason', 'call_in_progress',
      'openCallId', v_open.call_id, 'openProvider', v_open.provider, 'openProviderSessionId', v_open.provider_session_id);
  end if;

  -- In flight first, then spend: a call that settles between the two reads is then counted at
  -- least once (as a reservation or as spend), never zero times.
  select coalesce(sum(c.reserve_microusd), 0) into v_in_flight
    from private.coach_live_calls c
   where c.provider = p_provider and c.status <> 'settled';
  select coalesce(sum(s.cost_microusd), 0) into v_spent
    from private.coach_provider_spend s
   where s.provider = p_provider
     and s.created_at >= now() - make_interval(days => p_window_days);

  -- Worst case for this call: every reservable second plus the vendor's minimum.
  v_reserve_microusd := (greatest(p_max_seconds, p_min_billed_seconds))::bigint * p_microusd_per_second;
  if v_spent + v_in_flight + v_reserve_microusd > p_cap_microusd then
    return jsonb_build_object('opened', false, 'replayed', false, 'reason', 'provider_cap',
      'spentMicroUsd', v_spent, 'inFlightMicroUsd', v_in_flight);
  end if;

  v_reservation := private.apm_coach_reserve_call(p_user_id, p_call_id::text, p_max_seconds);
  v_reserved := coalesce((v_reservation->>'reservedSeconds')::integer, 0);
  if not coalesce((v_reservation->>'reserved')::boolean, false) or v_reserved <= 0 then
    return jsonb_build_object('opened', false, 'replayed', false, 'reason', 'minutes_depleted', 'balanceAfter', 0);
  end if;

  insert into private.coach_live_calls (call_id, user_id, provider, mode, persona_id, client_request_id, reserved_seconds, reserve_microusd)
  -- The cap holds the vendor's worst case (p_max_seconds, the vendor's own cutoff), never the
  -- person's smaller reservation: ElevenLabs cannot be ended by the server.
  values (p_call_id, p_user_id, p_provider, p_mode, p_persona_id, p_client_request_id, v_reserved, v_reserve_microusd);

  return jsonb_build_object('opened', true, 'replayed', false, 'callId', p_call_id, 'status', 'opening',
    'provider', p_provider, 'reservedSeconds', v_reserved, 'balanceAfter', (v_reservation->>'balanceAfter')::integer);
end;
$$;

-- The vendor's session id, once it exists. False when the call was already settled
-- (the Worker then ends the vendor session at once so nothing bills unowned).
create or replace function private.apm_coach_attach_live_call(p_call_id uuid, p_provider_session_id text, p_join jsonb)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare v_rows integer;
begin
  if p_call_id is null or p_provider_session_id is null or char_length(p_provider_session_id) not between 1 and 200 then
    raise exception 'coach_invalid_request' using errcode = '22023';
  end if;
  update private.coach_live_calls
     set provider_session_id = p_provider_session_id, status = 'active', join_payload = p_join
   where call_id = p_call_id and status = 'opening' and provider_session_id is null;
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

-- Hung up, end not yet confirmed by the vendor: stays counted (reservation and worst-case cost)
-- until settled, but no longer blocks the person's next call.
create or replace function private.apm_coach_mark_live_call_closing(p_call_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare v_rows integer;
begin
  if p_call_id is null then raise exception 'coach_invalid_request' using errcode = '22023'; end if;
  update private.coach_live_calls set status = 'closing'
   where call_id = p_call_id and status in ('active','closing') and provider_session_id is not null;
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

-- Settle once. p_user_seconds is what the person is charged (0 when the coach never joined);
-- p_billed_seconds and p_cost_microusd are the vendor's charge, recorded for the cap.
create or replace function private.apm_coach_settle_live_call(
  p_call_id uuid,
  p_user_seconds integer,
  p_billed_seconds integer,
  p_cost_microusd bigint,
  p_source text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_call private.coach_live_calls;
  v_minutes jsonb;
begin
  if p_call_id is null or p_user_seconds is null or p_user_seconds < 0 or p_billed_seconds is null or p_billed_seconds < 0
     or p_cost_microusd is null or p_cost_microusd < 0 or p_source is null or char_length(p_source) not between 1 and 40 then
    raise exception 'coach_invalid_request' using errcode = '22023';
  end if;

  select * into v_call from private.coach_live_calls where call_id = p_call_id for update;
  if v_call.call_id is null then
    raise exception 'coach_call_not_found' using errcode = 'P0002';
  end if;
  if v_call.status = 'settled' then
    return jsonb_build_object('settled', false, 'replayed', true, 'chargedSeconds', v_call.user_seconds,
      'balanceAfter', private.apm_coach_minute_balance(v_call.user_id));
  end if;

  v_minutes := private.apm_coach_settle_call(v_call.user_id, p_call_id::text, p_user_seconds);

  update private.coach_live_calls
     set status = 'settled', user_seconds = (v_minutes->>'chargedSeconds')::integer, billed_seconds = p_billed_seconds,
         cost_microusd = p_cost_microusd, settle_source = p_source, settled_at = now(), join_payload = null
   where call_id = p_call_id;

  if p_cost_microusd > 0 or p_billed_seconds > 0 then
    insert into public.coach_media_usage_events (user_id, kind, provider, units, cost_microusd, reference_id)
    values (v_call.user_id, case when v_call.mode = 'video' then 'live_video' else 'live_voice' end,
            v_call.provider, p_billed_seconds, p_cost_microusd, 'call:' || p_call_id::text);
  end if;

  return jsonb_build_object('settled', true, 'replayed', false,
    'chargedSeconds', (v_minutes->>'chargedSeconds')::integer,
    'refundedSeconds', (v_minutes->>'refundedSeconds')::integer,
    'balanceAfter', (v_minutes->>'balanceAfter')::integer);
end;
$$;

create or replace function private.apm_coach_get_live_call(p_call_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('callId', c.call_id, 'userId', c.user_id, 'provider', c.provider, 'mode', c.mode,
    'personaId', c.persona_id, 'providerSessionId', c.provider_session_id, 'status', c.status,
    'reservedSeconds', c.reserved_seconds, 'reserveMicroUsd', c.reserve_microusd, 'createdAt', c.created_at,
    'userSeconds', c.user_seconds)
    from private.coach_live_calls c where c.call_id = p_call_id;
$$;

create or replace function private.apm_coach_get_live_call_by_session(p_provider text, p_provider_session_id text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.apm_coach_get_live_call(c.call_id)
    from private.coach_live_calls c where c.provider = p_provider and c.provider_session_id = p_provider_session_id;
$$;

-- Calls past their own limit plus a grace period and still not settled (the cron ends and settles them).
create or replace function private.apm_coach_stale_live_calls(p_grace_seconds integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('callId', c.call_id, 'userId', c.user_id, 'provider', c.provider,
           'mode', c.mode, 'providerSessionId', c.provider_session_id, 'createdAt', c.created_at,
           'reservedSeconds', c.reserved_seconds, 'reserveMicroUsd', c.reserve_microusd) order by c.created_at), '[]'::jsonb)
    from private.coach_live_calls c
   where c.status <> 'settled'
     and c.created_at < now() - make_interval(secs => c.reserved_seconds + greatest(coalesce(p_grace_seconds, 0), 0));
$$;

create or replace function public.apm_service_coach_open_live_call(p_call_id uuid, p_user_id uuid, p_provider text, p_mode text, p_persona_id text, p_client_request_id text, p_max_seconds integer, p_microusd_per_second integer, p_min_billed_seconds integer, p_cap_microusd bigint, p_window_days integer)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.apm_coach_open_live_call(p_call_id, p_user_id, p_provider, p_mode, p_persona_id, p_client_request_id, p_max_seconds, p_microusd_per_second, p_min_billed_seconds, p_cap_microusd, p_window_days); $$;
create or replace function public.apm_service_coach_attach_live_call(p_call_id uuid, p_provider_session_id text, p_join jsonb)
returns boolean language sql volatile security invoker set search_path = ''
as $$ select private.apm_coach_attach_live_call(p_call_id, p_provider_session_id, p_join); $$;
create or replace function public.apm_service_coach_get_live_call_by_session(p_provider text, p_provider_session_id text)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.apm_coach_get_live_call_by_session(p_provider, p_provider_session_id); $$;
create or replace function public.apm_service_coach_mark_live_call_closing(p_call_id uuid)
returns boolean language sql volatile security invoker set search_path = ''
as $$ select private.apm_coach_mark_live_call_closing(p_call_id); $$;
create or replace function public.apm_service_coach_settle_live_call(p_call_id uuid, p_user_seconds integer, p_billed_seconds integer, p_cost_microusd bigint, p_source text)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.apm_coach_settle_live_call(p_call_id, p_user_seconds, p_billed_seconds, p_cost_microusd, p_source); $$;
create or replace function public.apm_service_coach_get_live_call(p_call_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.apm_coach_get_live_call(p_call_id); $$;
create or replace function public.apm_service_coach_stale_live_calls(p_grace_seconds integer)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.apm_coach_stale_live_calls(p_grace_seconds); $$;

revoke all on function private.apm_coach_open_live_call(uuid, uuid, text, text, text, text, integer, integer, integer, bigint, integer) from public, anon, authenticated;
revoke all on function private.apm_coach_attach_live_call(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function private.apm_coach_settle_live_call(uuid, integer, integer, bigint, text) from public, anon, authenticated;
revoke all on function private.apm_coach_mark_live_call_closing(uuid) from public, anon, authenticated;
revoke all on function public.apm_service_coach_mark_live_call_closing(uuid) from public, anon, authenticated;
revoke all on function private.apm_coach_get_live_call(uuid) from public, anon, authenticated;
revoke all on function private.apm_coach_get_live_call_by_session(text, text) from public, anon, authenticated;
revoke all on function private.apm_coach_stale_live_calls(integer) from public, anon, authenticated;
revoke all on function public.apm_service_coach_open_live_call(uuid, uuid, text, text, text, text, integer, integer, integer, bigint, integer) from public, anon, authenticated;
revoke all on function public.apm_service_coach_attach_live_call(uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.apm_service_coach_settle_live_call(uuid, integer, integer, bigint, text) from public, anon, authenticated;
revoke all on function public.apm_service_coach_get_live_call(uuid) from public, anon, authenticated;
revoke all on function public.apm_service_coach_get_live_call_by_session(text, text) from public, anon, authenticated;
revoke all on function public.apm_service_coach_stale_live_calls(integer) from public, anon, authenticated;

grant execute on function private.apm_coach_open_live_call(uuid, uuid, text, text, text, text, integer, integer, integer, bigint, integer) to service_role;
grant execute on function private.apm_coach_attach_live_call(uuid, text, jsonb) to service_role;
grant execute on function private.apm_coach_settle_live_call(uuid, integer, integer, bigint, text) to service_role;
grant execute on function private.apm_coach_mark_live_call_closing(uuid) to service_role;
grant execute on function public.apm_service_coach_mark_live_call_closing(uuid) to service_role;
grant execute on function private.apm_coach_get_live_call(uuid) to service_role;
grant execute on function private.apm_coach_get_live_call_by_session(text, text) to service_role;
grant execute on function private.apm_coach_stale_live_calls(integer) to service_role;
grant execute on function public.apm_service_coach_open_live_call(uuid, uuid, text, text, text, text, integer, integer, integer, bigint, integer) to service_role;
grant execute on function public.apm_service_coach_attach_live_call(uuid, text, jsonb) to service_role;
grant execute on function public.apm_service_coach_settle_live_call(uuid, integer, integer, bigint, text) to service_role;
grant execute on function public.apm_service_coach_get_live_call(uuid) to service_role;
grant execute on function public.apm_service_coach_get_live_call_by_session(text, text) to service_role;
grant execute on function public.apm_service_coach_stale_live_calls(integer) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Provider transparency: say only what is proven.
--    Neither ElevenLabs nor Tavus publishes a no-training or zero-retention promise that covers
--    this account (both say business customer data is governed by the customer agreement; a
--    zero-retention mode is Enterprise-only at ElevenLabs). So training is "not confirmed"
--    (null) and retention is the vendor's own policy. What we DO control is stated: call
--    recording off, agent audio recording off.
-- ---------------------------------------------------------------------------
alter table public.media_provider_policies alter column training_allowed drop not null;
alter table public.media_provider_policies drop constraint if exists media_provider_policies_retention_check;
alter table public.media_provider_policies add constraint media_provider_policies_retention_check
  check (retention in ('zero','ephemeral','30d_user_r2','vendor_policy'));

update public.media_provider_policies
   set purposes = array['voice_notes','live_voice'],
       training_allowed = null,
       retention = 'vendor_policy',
       policy_notes = 'Speaks your coach''s voice notes and live voice calls. We switch off audio recording on every coach agent. ElevenLabs keeps call data under its own retention policy; it has not confirmed to us that it never trains on it.',
       last_policy_reviewed_at = now()
 where provider_id = 'elevenlabs';

-- The clip renderers are not used (video recaps are off); their rows stop making promises.
update public.media_provider_policies
   set training_allowed = null, retention = 'vendor_policy',
       policy_notes = 'Not in use: personalized video recaps are switched off, so nothing is sent to ' || display_name || '.',
       last_policy_reviewed_at = now()
 where provider_id in ('d_id','heygen');

insert into public.media_provider_policies (provider_id, display_name, purposes, data_classes_allowed, training_allowed, retention, policy_notes)
values ('tavus', 'Tavus', array['live_video'], array['private_life'], null, 'vendor_policy',
        'Shows your coach''s face in live video calls. We switch call recording off. Tavus keeps call data under its own retention policy; it has not confirmed to us that it never trains on it.')
on conflict (provider_id) do update
   set display_name = excluded.display_name, purposes = excluded.purposes, training_allowed = excluded.training_allowed,
       retention = excluded.retention, policy_notes = excluded.policy_notes, last_policy_reviewed_at = now();

-- ---------------------------------------------------------------------------
-- 5. Erasure also removes live call rows.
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
  delete from private.coach_live_calls where user_id = v_er.user_id;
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
