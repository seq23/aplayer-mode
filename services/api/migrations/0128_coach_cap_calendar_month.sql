-- The shared ElevenLabs limit counts the calendar month (UTC), as members' minutes do (0111), and
-- the owner's warning also says how much of the use is voice notes and watches the video limit.
--
-- Before: minutes reset on the 1st but the limit counted the last 31 days, so a paying member could be
-- refused a call on the 1st. The limit's amount does not change. Tavus (video) keeps the last
-- 31 days: it bills on its own date. Voice notes already count in the limit (0112); they are only named here.
-- Every function below is its latest definition (0112, 0115, 0125) with only those edits; grants stay.

create or replace function private.apm_coach_cap_since(p_provider text, p_window_days integer)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select case when p_provider = 'elevenlabs'
    then date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'
    else now() - make_interval(days => p_window_days) end
$$;

revoke all on function private.apm_coach_cap_since(text, integer) from public, anon, authenticated;
grant execute on function private.apm_coach_cap_since(text, integer) to service_role;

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
     and s.created_at >= private.apm_coach_cap_since(p_provider, p_window_days);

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

create or replace function private.apm_coach_open_live_call_drawing(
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
  p_draw_floor_microusd bigint
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_fresh boolean;
  v_held_here bigint;
  v_draw_reserve bigint;
  v_draw_spent bigint;
  v_draw_in_flight bigint;
  v_draw_held bigint;
  v_result jsonb;
begin
  if p_provider not in ('elevenlabs','tavus') or p_user_id is null or p_client_request_id is null
     or p_max_seconds is null or p_max_seconds < 1 or p_max_seconds > 900
     or p_window_days is null or p_window_days < 28 or p_window_days > 62
     or (p_draw_provider is not null and (p_draw_provider not in ('elevenlabs','tavus') or p_draw_provider = p_provider
         or p_draw_microusd_per_second is null or p_draw_microusd_per_second < 1
         or p_draw_cap_microusd is null or p_draw_cap_microusd < 0
         or p_draw_floor_microusd is null or p_draw_floor_microusd < 0)) then
    raise exception 'coach_invalid_request' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(hashtext('coach_live_provider:' || p_provider));
  if p_draw_provider is not null then
    perform pg_catalog.pg_advisory_xact_lock(hashtext('coach_live_provider:' || p_draw_provider));
  end if;

  -- A retried start, or a member's own open call, goes straight on (0112 replays it or ends it).
  v_fresh := not exists (select 1 from private.coach_live_calls c
                          where c.user_id = p_user_id and c.client_request_id = p_client_request_id)
         and not exists (select 1 from private.coach_live_calls c
                          where c.user_id = p_user_id and c.status in ('opening','active'));

  if v_fresh and p_draw_provider is not null then
    v_draw_reserve := p_max_seconds::bigint * p_draw_microusd_per_second;
    -- In flight first, then spend (as 0112): a call settling between the reads counts at least once.
    select coalesce(sum(c.reserve_microusd), 0) into v_draw_in_flight
      from private.coach_live_calls c where c.provider = p_draw_provider and c.status <> 'settled';
    select coalesce(sum(c.draw_reserve_microusd), 0) into v_draw_held
      from private.coach_live_calls c where c.draw_provider = p_draw_provider and c.status <> 'settled';
    select coalesce(sum(s.cost_microusd), 0) into v_draw_spent
      from private.coach_provider_spend s
     where s.provider = p_draw_provider and s.created_at >= private.apm_coach_cap_since(p_draw_provider, p_window_days);
    if v_draw_spent + v_draw_in_flight + v_draw_held + v_draw_reserve + p_draw_floor_microusd > p_draw_cap_microusd then
      return jsonb_build_object('opened', false, 'replayed', false, 'reason', 'provider_cap', 'capProvider', p_draw_provider,
        'spentMicroUsd', v_draw_spent, 'inFlightMicroUsd', v_draw_in_flight + v_draw_held);
    end if;
  end if;

  -- What other vendors' calls hold on THIS vendor comes off this vendor's cap.
  select coalesce(sum(c.draw_reserve_microusd), 0) into v_held_here
    from private.coach_live_calls c where c.draw_provider = p_provider and c.status <> 'settled';

  v_result := private.apm_coach_open_live_call_limited(p_call_id, p_user_id, p_provider, p_mode, p_persona_id,
    p_client_request_id, p_max_seconds, p_microusd_per_second, p_min_billed_seconds,
    greatest(p_cap_microusd - v_held_here, 0), p_window_days, p_max_open);

  if v_fresh and p_draw_provider is not null and coalesce((v_result->>'opened')::boolean, false)
     and not coalesce((v_result->>'replayed')::boolean, false) then
    update private.coach_live_calls
       set draw_provider = p_draw_provider, draw_microusd_per_second = p_draw_microusd_per_second,
           draw_reserve_microusd = v_draw_reserve
     where call_id = p_call_id;
  end if;
  return v_result;
end;
$$;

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
  v_since timestamptz;
  v_notes bigint;
  v_video bigint;
  v_video_drops jsonb;
begin
  if p_window_days is null or p_window_days < 28 or p_window_days > 62
     or p_full_seconds is null or p_full_seconds < 0 or p_cindy_seconds is null or p_cindy_seconds < 0 then
    raise exception 'coach_invalid_request' using errcode = '22023';
  end if;

  -- What is gone from the allowance: recorded vendor spend in the window, plus the hold of any call
  -- that never closed and is older than any call can last (it still blocks new calls). A call that
  -- is on right now is not counted: it holds its longest length and gives most of it back.
  v_since := private.apm_coach_cap_since('elevenlabs', p_window_days);
  select coalesce((select sum(s.cost_microusd) from private.coach_provider_spend s
                    where s.provider = 'elevenlabs' and s.created_at >= v_since), 0)
       + coalesce((select sum(c.reserve_microusd) from private.coach_live_calls c
                    where c.provider = 'elevenlabs' and c.status <> 'settled' and c.created_at < now() - interval '30 minutes'), 0)
       + coalesce((select sum(c.draw_reserve_microusd) from private.coach_live_calls c
                    where c.draw_provider = 'elevenlabs' and c.status <> 'settled' and c.created_at < now() - interval '30 minutes'), 0)
    into v_used;

  -- When recorded use leaves the rolling window, a day at a time (the last row of the day, so a
  -- date given to her is never early).
  select coalesce(jsonb_agg(jsonb_build_object('at', (v_since at time zone 'UTC' + interval '1 month') at time zone 'UTC', 'microUsd', d.cost)), '[]'::jsonb) into v_drops
    from (select sum(s.cost_microusd) as cost from private.coach_provider_spend s
           where s.provider = 'elevenlabs' and s.created_at >= v_since) d
   where d.cost is not null;
  -- The voice notes inside v_used (0112 copies every one into coach_provider_spend), named for the owner.
  select coalesce(sum(e.cost_microusd), 0) into v_notes
    from public.coach_media_usage_events e
   where e.kind = 'voice_note' and e.provider = 'elevenlabs' and e.created_at >= v_since;
  -- Video calls: the vendor bills on its own date, so this one stays on the last p_window_days days.
  select coalesce((select sum(s.cost_microusd) from private.coach_provider_spend s
                    where s.provider = 'tavus' and s.created_at >= now() - make_interval(days => p_window_days)), 0)
       + coalesce((select sum(c.reserve_microusd) from private.coach_live_calls c
                    where c.provider = 'tavus' and c.status <> 'settled' and c.created_at < now() - interval '30 minutes'), 0)
    into v_video;
  select coalesce(jsonb_agg(jsonb_build_object('at', d.at, 'microUsd', d.cost) order by d.at), '[]'::jsonb) into v_video_drops
    from (select max(s.created_at) + make_interval(days => p_window_days) as at, sum(s.cost_microusd) as cost
            from private.coach_provider_spend s
           where s.provider = 'tavus' and s.created_at >= now() - make_interval(days => p_window_days)
           group by (s.created_at at time zone 'UTC')::date) d;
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
    'sent', v_sent, 'rearmed', v_rearmed, 'drops', v_drops,
    'noteMicroUsd', v_notes, 'videoUsedMicroUsd', v_video, 'videoDrops', v_video_drops);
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
     where l in ('calls_full','calls_cindy','oversold','video_full')
    returning 1
  )
  select count(*)::integer from written;
$$;
