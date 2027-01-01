-- 0135: the numbers behind the voice limit that grows with each paying member (her ruling 1 Jan
-- 2027). The Worker asks how many members are PAYING for a Virtual AI Coach and how many for
-- Autopilot, and how much of this month's ElevenLabs allowance is recorded as used. It replaces the
-- yes/no of 0125 (apm_coach_paying_member_exists stays for the Worker still running during a
-- deploy; nothing new calls it). Counts and amounts only: no name, address or user id leaves the
-- database. Additive.

-- "Paying" as 0125 defines it: store or web billing, production, active, no failed renewal, paid
-- period not over, not a trial or free grant. A refund ends the row (status 'expired'). The store
-- reviewer's account never counts, whatever it bought. One member counts once: anyone with a coach
-- (the add-on, or the bundle that includes it) is a coach member, never also an Autopilot one.
create or replace function private.apm_coach_voice_budget()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with review as (
    select u.id from auth.users u
      join private.beta_allowlist b on b.email = lower(btrim(u.email))
     where b.review_plan is not null
  ), coach as (
    select c.user_id from public.coach_addon_entitlements c
     where c.status = 'active' and c.billing_issue_at is null
       and c.provider in ('app_store','google_play','web')
       and coalesce(c.billing_environment, 'production') = 'production'
       and (c.current_period_end is null or c.current_period_end > now())
       and not private.apm_coach_period_is_free(c.user_id, 'virtual_coach')
    union
    select s.user_id from public.subscription_entitlements s
     where s.plan = 'autopilot' and s.includes_virtual_coach and s.status = 'active' and s.billing_issue_at is null
       and s.provider in ('app_store','google_play','web')
       and coalesce(s.billing_environment, 'production') = 'production'
       and (s.current_period_end is null or s.current_period_end > now())
       and not private.apm_coach_period_is_free(s.user_id, 'autopilot_coach')
  ), autopilot as (
    select s.user_id from public.subscription_entitlements s
     where s.plan = 'autopilot' and not s.includes_virtual_coach and s.status = 'active' and s.billing_issue_at is null
       and s.provider in ('app_store','google_play','web')
       and coalesce(s.billing_environment, 'production') = 'production'
       and (s.current_period_end is null or s.current_period_end > now())
       and not private.apm_coach_period_is_free(s.user_id, 'autopilot')
  )
  select jsonb_build_object(
    'coach', (select count(*) from coach x where x.user_id not in (select id from review)),
    'autopilot', (select count(*) from autopilot x
                   where x.user_id not in (select user_id from coach) and x.user_id not in (select id from review)),
    -- The same "used" the warning reads (0128): this UTC month's recorded ElevenLabs spend, calls and
    -- voice notes, plus the hold of any call that never closed.
    'usedMicroUsd',
      coalesce((select sum(s.cost_microusd) from private.coach_provider_spend s
                 where s.provider = 'elevenlabs' and s.created_at >= private.apm_coach_cap_since('elevenlabs', 31)), 0)
      + coalesce((select sum(c.reserve_microusd) from private.coach_live_calls c
                   where c.provider = 'elevenlabs' and c.status <> 'settled' and c.created_at < now() - interval '30 minutes'), 0)
      + coalesce((select sum(c.draw_reserve_microusd) from private.coach_live_calls c
                   where c.draw_provider = 'elevenlabs' and c.status <> 'settled' and c.created_at < now() - interval '30 minutes'), 0)
  );
$$;

create or replace function public.apm_service_coach_voice_budget()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select private.apm_coach_voice_budget(); $$;

-- Two more warnings the same mail can tell once: the vendor's balance is below what the limit still
-- allows, and the video plan is full.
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
     where l in ('calls_full','calls_cindy','oversold','video_full','balance_low','video_plan_full')
    returning 1
  )
  select count(*)::integer from written;
$$;

revoke all on function private.apm_coach_voice_budget() from public, anon, authenticated;
revoke all on function public.apm_service_coach_voice_budget() from public, anon, authenticated;
grant execute on function private.apm_coach_voice_budget() to service_role;
grant execute on function public.apm_service_coach_voice_budget() to service_role;
