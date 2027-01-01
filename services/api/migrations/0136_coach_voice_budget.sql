-- 0136: the numbers behind the voice limit that grows with each paying member (her ruling 1 Jan
-- 2027). The Worker asks how many members are PAYING for a Virtual AI Coach and how many for
-- Autopilot. It replaces the yes/no of 0125 (apm_coach_paying_member_exists stays for the Worker still running during a
-- deploy; nothing new calls it). Counts only: no name, address or user id leaves the database.
-- Also the hold a voice note takes under the ceiling before ElevenLabs is asked. Additive.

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
    -- Voice notes count toward the ceiling only, never against the calls limit (her yes, 1 Jan 2027),
    -- so the Worker is told what notes have spent this month, holds still open included.
    'noteMicroUsd', coalesce((select sum(e.cost_microusd) from public.coach_media_usage_events e
                               where e.kind = 'voice_note' and e.provider = 'elevenlabs'
                                 and e.created_at >= private.apm_coach_cap_since('elevenlabs', 31)), 0)
                  + coalesce((select sum(s.cost_microusd) from private.coach_provider_spend s
                               where s.provider = 'elevenlabs' and s.reference_id like 'note_hold:%'
                                 and s.created_at >= private.apm_coach_cap_since('elevenlabs', 31)), 0),
    -- Voice calls running now (not ones the member has ended and that wait to be settled): one more
    -- beside them is held at the vendor's burst price.
    'openCalls', (select count(*) from private.coach_live_calls c where c.provider = 'elevenlabs' and c.status in ('opening', 'active')),
    'coach', (select count(*) from coach x where x.user_id not in (select id from review)),
    'autopilot', (select count(*) from autopilot x
                   where x.user_id not in (select user_id from coach) and x.user_id not in (select id from review))
  );
$$;

create or replace function public.apm_service_coach_voice_budget()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select private.apm_coach_voice_budget(); $$;

-- Three more warnings the same mail can tell once: the vendor's balance is below what the limit still
-- allows, the video plan is full, and the vendor's usage billing is on.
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
     where l in ('calls_full','calls_cindy','oversold','video_full','balance_low','video_plan_full','overage_on')
    returning 1
  )
  select count(*)::integer from written;
$$;

revoke all on function private.apm_coach_voice_budget() from public, anon, authenticated;
revoke all on function public.apm_service_coach_voice_budget() from public, anon, authenticated;
grant execute on function private.apm_coach_voice_budget() to service_role;
grant execute on function public.apm_service_coach_voice_budget() to service_role;

-- A voice note is held at the largest it can cost BEFORE ElevenLabs is asked, under the same lock
-- calls open under, so two requests at once can never both take the last of the ceiling. "Used"
-- counts every open hold, however new. The hold is a coach_provider_spend row, so a call opening
-- and the warnings count it too, until it is settled.
create or replace function private.apm_coach_hold_voice_note(p_hold_id uuid, p_microusd bigint, p_ceiling_microusd bigint)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_used bigint;
begin
  if p_hold_id is null or p_microusd is null or p_microusd <= 0 or p_ceiling_microusd is null then
    raise exception 'a voice note hold needs an id, an amount and a ceiling';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(hashtext('coach_live_provider:elevenlabs'));
  select coalesce((select sum(s.cost_microusd) from private.coach_provider_spend s
                    where s.provider = 'elevenlabs' and s.created_at >= private.apm_coach_cap_since('elevenlabs', 31)), 0)
       + coalesce((select sum(c.reserve_microusd) from private.coach_live_calls c
                    where c.provider = 'elevenlabs' and c.status <> 'settled'), 0)
       + coalesce((select sum(c.draw_reserve_microusd) from private.coach_live_calls c
                    where c.draw_provider = 'elevenlabs' and c.status <> 'settled'), 0)
    into v_used;
  if v_used + p_microusd > p_ceiling_microusd then
    return false;
  end if;
  insert into private.coach_provider_spend (provider, cost_microusd, reference_id)
    values ('elevenlabs', p_microusd, 'note_hold:' || p_hold_id);
  return true;
end;
$$;

-- Settled: the real cost is recorded (or nothing was billed), so the hold counts for nothing.
create or replace function private.apm_coach_settle_voice_note_hold(p_hold_id uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update private.coach_provider_spend set cost_microusd = 0 where reference_id = 'note_hold:' || p_hold_id;
$$;

create or replace function public.apm_service_coach_hold_voice_note(p_hold_id uuid, p_microusd bigint, p_ceiling_microusd bigint)
returns boolean
language sql
volatile
security invoker
set search_path = ''
as $$ select private.apm_coach_hold_voice_note(p_hold_id, p_microusd, p_ceiling_microusd); $$;

create or replace function public.apm_service_coach_settle_voice_note_hold(p_hold_id uuid)
returns void
language sql
volatile
security invoker
set search_path = ''
as $$ select private.apm_coach_settle_voice_note_hold(p_hold_id); $$;

revoke all on function private.apm_coach_hold_voice_note(uuid, bigint, bigint) from public, anon, authenticated;
revoke all on function public.apm_service_coach_hold_voice_note(uuid, bigint, bigint) from public, anon, authenticated;
revoke all on function private.apm_coach_settle_voice_note_hold(uuid) from public, anon, authenticated;
revoke all on function public.apm_service_coach_settle_voice_note_hold(uuid) from public, anon, authenticated;
grant execute on function private.apm_coach_hold_voice_note(uuid, bigint, bigint) to service_role;
grant execute on function public.apm_service_coach_hold_voice_note(uuid, bigint, bigint) to service_role;
grant execute on function private.apm_coach_settle_voice_note_hold(uuid) to service_role;
grant execute on function public.apm_service_coach_settle_voice_note_hold(uuid) to service_role;
