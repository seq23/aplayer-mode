-- 0125: the numbers behind the early warning before members' voice calls run out.
-- All members share one ElevenLabs allowance per rolling window (0112/0115). These two functions
-- let the Worker read how full it is, how many paid coach seconds are sold against it, and record
-- which warnings already went out (one audit row per level; no new table). Counts only: no name,
-- address or user id leaves the database. Additive.

create or replace function private.apm_coach_voice_cap_status(p_window_days integer, p_full_seconds integer, p_cindy_seconds integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_used bigint;
  v_paid_seconds bigint;
  v_members integer;
  v_sent jsonb;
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

  -- Paid seconds sold per window: active, real (not sandbox), bought plans. A trial or a plan set
  -- by hand (no provider) is not "sold".
  with paying as (
    select e.user_id, true as full_coach from public.coach_addon_entitlements e
     where e.status = 'active' and e.provider is not null and coalesce(e.billing_environment, 'production') = 'production'
       and (e.current_period_end is null or e.current_period_end > now())
    union all
    select s.user_id, coalesce(s.includes_virtual_coach, false) from public.subscription_entitlements s
     where s.plan = 'autopilot' and s.status = 'active' and s.provider is not null
       and coalesce(s.billing_environment, 'production') = 'production'
       and (s.current_period_end is null or s.current_period_end > now())
  ), per_member as (
    select user_id, bool_or(full_coach) as full_coach from paying group by user_id
  )
  select coalesce(sum(case when full_coach then p_full_seconds else p_cindy_seconds end), 0)
    into v_paid_seconds from per_member;

  -- Everyone who can place a live call today (the same rule the call itself uses).
  select count(*) into v_members
    from (select user_id from public.coach_addon_entitlements
          union select user_id from public.subscription_entitlements) u
   where private.apm_coach_access_tier(u.user_id) <> 'none';

  select coalesce(jsonb_agg(distinct a.object_id), '[]'::jsonb) into v_sent
    from public.audit_events a
   where a.user_id is null and a.actor_type = 'system' and a.event_type = 'coach.voice_cap_alert'
     and a.created_at >= now() - make_interval(days => p_window_days);

  return jsonb_build_object('usedMicroUsd', v_used, 'paidSeconds', v_paid_seconds, 'members', v_members, 'sent', v_sent);
end;
$$;

create or replace function private.apm_coach_voice_cap_mark(p_levels text[])
returns integer
language sql
volatile
security definer
set search_path = ''
as $$
  with written as (
    insert into public.audit_events (user_id, event_type, actor_type, actor_ref, object_type, object_id)
    select null, 'coach.voice_cap_alert', 'system', 'voice-cap-alert', 'voice_cap', l
      from unnest(p_levels) as l
     where l in ('use_50','use_80','oversold')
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

create or replace function public.apm_service_coach_voice_cap_mark(p_levels text[])
returns integer
language sql
volatile
security invoker
set search_path = ''
as $$ select private.apm_coach_voice_cap_mark(p_levels) $$;

revoke all on function private.apm_coach_voice_cap_status(integer, integer, integer) from public, anon, authenticated;
revoke all on function public.apm_service_coach_voice_cap_status(integer, integer, integer) from public, anon, authenticated;
revoke all on function private.apm_coach_voice_cap_mark(text[]) from public, anon, authenticated;
revoke all on function public.apm_service_coach_voice_cap_mark(text[]) from public, anon, authenticated;
grant execute on function private.apm_coach_voice_cap_status(integer, integer, integer) to service_role;
grant execute on function public.apm_service_coach_voice_cap_status(integer, integer, integer) to service_role;
grant execute on function private.apm_coach_voice_cap_mark(text[]) to service_role;
grant execute on function public.apm_service_coach_voice_cap_mark(text[]) to service_role;
