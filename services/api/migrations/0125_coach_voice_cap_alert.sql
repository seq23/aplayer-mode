-- 0125: the numbers behind the early warning before members' voice calls run out.
-- All members share one ElevenLabs allowance per rolling window (0112/0115). These two functions
-- let the Worker read how full it is, when recorded use drops off, how many coach seconds members
-- were promised, and which warnings are still standing: one audit row when a level is told, one
-- when it falls back and may be told again (no new table). Counts, amounts and dates only: no
-- name, address or user id leaves the database. Additive.

create or replace function private.apm_coach_voice_cap_status(p_window_days integer, p_full_seconds integer, p_cindy_seconds integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_used bigint;
  v_promised_seconds bigint;
  v_members integer;
  v_sent jsonb;
  v_rearmed integer;
  v_drops jsonb;
begin
  if p_window_days is null or p_window_days < 28 or p_window_days > 62
     or p_full_seconds is null or p_full_seconds < 0 or p_cindy_seconds is null or p_cindy_seconds < 0 then
    raise exception 'coach_invalid_request' using errcode = '22023';
  end if;

  -- What is gone from the allowance: recorded vendor spend in the window, plus the hold of any call
  -- that never closed and is older than any call can last (it still blocks new calls). A call that
  -- is on right now is not counted: it holds its longest length and gives most of it back.
  select coalesce((select sum(s.cost_microusd) from private.coach_provider_spend s
                    where s.provider = 'elevenlabs' and s.created_at >= now() - make_interval(days => p_window_days)), 0)
       + coalesce((select sum(c.reserve_microusd) from private.coach_live_calls c
                    where c.provider = 'elevenlabs' and c.status <> 'settled' and c.created_at < now() - interval '30 minutes'), 0)
       + coalesce((select sum(c.draw_reserve_microusd) from private.coach_live_calls c
                    where c.draw_provider = 'elevenlabs' and c.status <> 'settled' and c.created_at < now() - interval '30 minutes'), 0)
    into v_used;

  -- When recorded use leaves the rolling window, a day at a time (the last row of the day, so a
  -- date given to her is never early).
  select coalesce(jsonb_agg(jsonb_build_object('at', d.at, 'microUsd', d.cost) order by d.at), '[]'::jsonb) into v_drops
    from (select max(s.created_at) + make_interval(days => p_window_days) as at, sum(s.cost_microusd) as cost
            from private.coach_provider_spend s
           where s.provider = 'elevenlabs' and s.created_at >= now() - make_interval(days => p_window_days)
           group by (s.created_at at time zone 'UTC')::date) d;

  -- Everyone who can place a live call today (the same rule the call itself uses, so trials and
  -- plans set by hand count) and the seconds each tier is granted a month (voice.ts).
  select count(*),
         coalesce(sum(case t.tier when 'full_coach' then p_full_seconds else p_cindy_seconds end), 0)
    into v_members, v_promised_seconds
    from (select private.apm_coach_access_tier(u.user_id) as tier
            from (select user_id from public.coach_addon_entitlements
                  union select user_id from public.subscription_entitlements) u) t
   where t.tier <> 'none';

  -- A level is standing when it was told and has not fallen back since.
  select coalesce(jsonb_agg(l.object_id), '[]'::jsonb) into v_sent
    from (select distinct on (a.object_id) a.object_id, a.event_type
            from public.audit_events a
           where a.user_id is null and a.actor_type = 'system' and a.object_type = 'voice_cap'
             and a.event_type in ('coach.voice_cap_alert','coach.voice_cap_rearm')
           order by a.object_id, a.created_at desc) l
   where l.event_type = 'coach.voice_cap_alert';

  select count(*) into v_rearmed from public.audit_events a
   where a.user_id is null and a.event_type = 'coach.voice_cap_rearm';

  return jsonb_build_object('usedMicroUsd', v_used, 'promisedSeconds', v_promised_seconds, 'members', v_members,
    'sent', v_sent, 'rearmed', v_rearmed, 'drops', v_drops);
end;
$$;

create or replace function private.apm_coach_voice_cap_mark(p_levels text[], p_rearm boolean)
returns integer
language sql
volatile
security definer
set search_path = ''
as $$
  with written as (
    insert into public.audit_events (user_id, event_type, actor_type, actor_ref, object_type, object_id)
    select null, case when p_rearm then 'coach.voice_cap_rearm' else 'coach.voice_cap_alert' end,
           'system', 'voice-cap-alert', 'voice_cap', l
      from unnest(p_levels) as l
     where l in ('calls_full','calls_cindy','oversold')
    returning 1
  )
  select count(*)::integer from written;
$$;

create or replace function public.apm_service_coach_voice_cap_status(p_window_days integer, p_full_seconds integer, p_cindy_seconds integer)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select private.apm_coach_voice_cap_status(p_window_days, p_full_seconds, p_cindy_seconds) $$;

create or replace function public.apm_service_coach_voice_cap_mark(p_levels text[], p_rearm boolean)
returns integer
language sql
volatile
security invoker
set search_path = ''
as $$ select private.apm_coach_voice_cap_mark(p_levels, p_rearm) $$;

revoke all on function private.apm_coach_voice_cap_status(integer, integer, integer) from public, anon, authenticated;
revoke all on function public.apm_service_coach_voice_cap_status(integer, integer, integer) from public, anon, authenticated;
revoke all on function private.apm_coach_voice_cap_mark(text[], boolean) from public, anon, authenticated;
revoke all on function public.apm_service_coach_voice_cap_mark(text[], boolean) from public, anon, authenticated;
grant execute on function private.apm_coach_voice_cap_status(integer, integer, integer) to service_role;
grant execute on function public.apm_service_coach_voice_cap_status(integer, integer, integer) to service_role;
grant execute on function private.apm_coach_voice_cap_mark(text[], boolean) to service_role;
grant execute on function public.apm_service_coach_voice_cap_mark(text[], boolean) to service_role;

-- Is anyone PAYING for a Virtual AI Coach right now (the add-on, or the bundle that includes it)?
-- The shared voice-call limit is higher once somebody is (her ruling 22 Dec 2026). Store or web billing
-- only, from our own records: trials, sandbox test purchases, a renewal that failed to charge and plans
-- set by hand do not count. A cancelled subscription counts until its paid period ends.
create or replace function private.apm_coach_paying_member_exists()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.coach_addon_entitlements c
     where c.status = 'active' and c.billing_issue_at is null
       and c.provider in ('app_store','google_play','web')
       and coalesce(c.billing_environment, 'production') = 'production'
       and (c.current_period_end is null or c.current_period_end > now())
  ) or exists (
    select 1 from public.subscription_entitlements s
     where s.plan = 'autopilot' and s.includes_virtual_coach and s.status = 'active' and s.billing_issue_at is null
       and s.provider in ('app_store','google_play','web')
       and coalesce(s.billing_environment, 'production') = 'production'
       and (s.current_period_end is null or s.current_period_end > now())
  );
$$;

create or replace function public.apm_service_coach_paying_member_exists()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$ select private.apm_coach_paying_member_exists(); $$;

revoke all on function private.apm_coach_paying_member_exists() from public, anon, authenticated;
revoke all on function public.apm_service_coach_paying_member_exists() from public, anon, authenticated;
grant execute on function private.apm_coach_paying_member_exists() to service_role;
grant execute on function public.apm_service_coach_paying_member_exists() to service_role;
