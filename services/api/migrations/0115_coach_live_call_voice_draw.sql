-- 0115: A video call also spends ElevenLabs credits; count them on the ElevenLabs cap.
--
-- Strictly additive. Cindy's Tavus persona speaks with her ElevenLabs voice through the
-- account's own ElevenLabs key (scripts/tavus-cindy-pal.mjs), so every Tavus video call draws on
-- the same ElevenLabs wallet that voice calls and the voice fallback need. Until now only the
-- Tavus cap counted a video call, so a busy week of video could empty the wallet and leave the
-- voice fallback with nothing.
--
-- Every open now goes through apm_coach_open_live_call_drawing:
--   * a call that draws on a second vendor (video -> ElevenLabs) holds its worst case there too
--     (the vendor cutoff x the draw rate), checked under that vendor's lock against its cap, and
--     is refused unless one more full voice call (p_draw_floor_microusd) still fits afterwards,
--     so video can never take the last of what the voice fallback needs;
--   * every call on a vendor sees the holds other vendors' calls keep there (a voice open sees
--     the ElevenLabs held by video calls in flight);
--   * when a drawing call settles, the second vendor's spend is booked at the vendor's billed
--     seconds x the draw rate (a trigger, so every settle path books it: hang-up, webhook, cron,
--     failed start), with no person attached, like all vendor spend.
-- Lock order: the call's own vendor, then the drawn vendor, then the person's minute ledger.
-- Voice never takes the Tavus lock, so no two opens can wait on each other.

alter table private.coach_live_calls
  add column if not exists draw_provider text check (draw_provider is null or draw_provider in ('elevenlabs','tavus')),
  add column if not exists draw_microusd_per_second integer not null default 0 check (draw_microusd_per_second >= 0),
  add column if not exists draw_reserve_microusd bigint not null default 0 check (draw_reserve_microusd >= 0);

create index if not exists coach_live_calls_draw_open_idx
  on private.coach_live_calls (draw_provider, status) where status <> 'settled' and draw_provider is not null;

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
     where s.provider = p_draw_provider and s.created_at >= now() - make_interval(days => p_window_days);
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

-- Settled: book the drawn vendor's spend from the vendor's billed seconds (every settle path).
create or replace function private.apm_coach_book_live_call_draw()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.status = 'settled' and old.status <> 'settled' and new.draw_provider is not null
     and coalesce(new.billed_seconds, 0) > 0 and new.draw_microusd_per_second > 0 then
    insert into private.coach_provider_spend (provider, cost_microusd, units, reference_id)
    values (new.draw_provider, new.billed_seconds::bigint * new.draw_microusd_per_second, new.billed_seconds,
            'call:' || new.call_id::text || ':draw');
  end if;
  return new;
end;
$$;
revoke all on function private.apm_coach_book_live_call_draw() from public, anon, authenticated;
drop trigger if exists coach_live_calls_book_draw on private.coach_live_calls;
create trigger coach_live_calls_book_draw after update of status on private.coach_live_calls
  for each row execute function private.apm_coach_book_live_call_draw();

create or replace function public.apm_service_coach_open_live_call_drawing(p_call_id uuid, p_user_id uuid, p_provider text, p_mode text, p_persona_id text, p_client_request_id text, p_max_seconds integer, p_microusd_per_second integer, p_min_billed_seconds integer, p_cap_microusd bigint, p_window_days integer, p_max_open integer, p_draw_provider text, p_draw_microusd_per_second integer, p_draw_cap_microusd bigint, p_draw_floor_microusd bigint)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.apm_coach_open_live_call_drawing(p_call_id, p_user_id, p_provider, p_mode, p_persona_id, p_client_request_id, p_max_seconds, p_microusd_per_second, p_min_billed_seconds, p_cap_microusd, p_window_days, p_max_open, p_draw_provider, p_draw_microusd_per_second, p_draw_cap_microusd, p_draw_floor_microusd); $$;

revoke all on function private.apm_coach_open_live_call_drawing(uuid, uuid, text, text, text, text, integer, integer, integer, bigint, integer, integer, text, integer, bigint, bigint) from public, anon, authenticated;
revoke all on function public.apm_service_coach_open_live_call_drawing(uuid, uuid, text, text, text, text, integer, integer, integer, bigint, integer, integer, text, integer, bigint, bigint) from public, anon, authenticated;
grant execute on function private.apm_coach_open_live_call_drawing(uuid, uuid, text, text, text, text, integer, integer, integer, bigint, integer, integer, text, integer, bigint, bigint) to service_role;
grant execute on function public.apm_service_coach_open_live_call_drawing(uuid, uuid, text, text, text, text, integer, integer, integer, bigint, integer, integer, text, integer, bigint, bigint) to service_role;
