-- 0137: whether a new voice call sits beside another open one (ElevenLabs bills a call above the
-- plan's concurrency double) is decided under the same lock that takes its money. Read before the
-- lock, as 0136's openCalls was, two calls started in the same instant both saw none and both were
-- held at the single price. Additive: 0115's function is unchanged and still serves a Worker
-- that is mid-deploy.
create or replace function private.apm_coach_open_live_call_burst(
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
  p_window_days integer,
  p_max_open integer,
  p_draw_provider text,
  p_draw_microusd_per_second integer,
  p_draw_cap_microusd bigint,
  p_draw_floor_microusd bigint,
  p_burst_multiplier integer
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_rate integer := p_microusd_per_second;
begin
  if p_burst_multiplier is null or p_burst_multiplier < 1 or p_burst_multiplier > 10 then
    raise exception 'coach_invalid_request' using errcode = '22023';
  end if;
  -- A call on its own, and a video call, is never doubled.
  if p_provider = 'elevenlabs' and p_burst_multiplier > 1 then
    perform pg_catalog.pg_advisory_xact_lock(hashtext('coach_live_provider:elevenlabs'));
    if exists (select 1 from private.coach_live_calls c
                where c.provider = 'elevenlabs' and c.status in ('opening','active')) then
      v_rate := p_microusd_per_second * p_burst_multiplier;
    end if;
  end if;
  return private.apm_coach_open_live_call_drawing(p_call_id, p_user_id, p_provider, p_mode, p_persona_id,
    p_client_request_id, p_max_seconds, v_rate, p_min_billed_seconds, p_cap_microusd, p_window_days,
    p_max_open, p_draw_provider, p_draw_microusd_per_second, p_draw_cap_microusd, p_draw_floor_microusd);
end;
$$;

create or replace function public.apm_service_coach_open_live_call_burst(p_call_id uuid, p_user_id uuid, p_provider text, p_mode text, p_persona_id text, p_client_request_id text, p_max_seconds integer, p_microusd_per_second integer, p_min_billed_seconds integer, p_cap_microusd bigint, p_window_days integer, p_max_open integer, p_draw_provider text, p_draw_microusd_per_second integer, p_draw_cap_microusd bigint, p_draw_floor_microusd bigint, p_burst_multiplier integer)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.apm_coach_open_live_call_burst(p_call_id, p_user_id, p_provider, p_mode, p_persona_id, p_client_request_id, p_max_seconds, p_microusd_per_second, p_min_billed_seconds, p_cap_microusd, p_window_days, p_max_open, p_draw_provider, p_draw_microusd_per_second, p_draw_cap_microusd, p_draw_floor_microusd, p_burst_multiplier) $$;

revoke all on function private.apm_coach_open_live_call_burst(uuid, uuid, text, text, text, text, integer, integer, integer, bigint, integer, integer, text, integer, bigint, bigint, integer) from public, anon, authenticated;
revoke all on function public.apm_service_coach_open_live_call_burst(uuid, uuid, text, text, text, text, integer, integer, integer, bigint, integer, integer, text, integer, bigint, bigint, integer) from public, anon, authenticated;
grant execute on function private.apm_coach_open_live_call_burst(uuid, uuid, text, text, text, text, integer, integer, integer, bigint, integer, integer, text, integer, bigint, bigint, integer) to service_role;
grant execute on function public.apm_service_coach_open_live_call_burst(uuid, uuid, text, text, text, text, integer, integer, integer, bigint, integer, integer, text, integer, bigint, bigint, integer) to service_role;

-- One more warning the same mail can tell once: 12 paying coach members, close to the $100 ceiling.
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
     where l in ('calls_full','calls_cindy','oversold','video_full','balance_low','video_plan_full','overage_on','coach_near_ceiling')
    returning 1
  )
  select count(*)::integer from written;
$$;
