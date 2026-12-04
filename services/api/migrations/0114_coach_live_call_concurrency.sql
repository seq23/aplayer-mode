-- 0114: An account-wide limit on open live calls per vendor (Tavus Starter: 1 video stream).
--
-- Strictly additive. Tavus Starter ($22/month, her yes 4 Dec 2026) runs ONE conversation at a
-- time account-wide. A second member who taps "Video call" while another call is open must get
-- a plain fallback to voice, decided here under the same per-vendor lock the spend cap takes, so
-- two starts can never both slip past the limit, and no vendor session is created for the
-- refused one (nothing billed, nothing reserved).
--
-- Every call that is not settled counts: 'opening', 'active' and 'closing' (a call the vendor has
-- not yet confirmed ended may still hold the stream). A retried start (same client request id)
-- and a member's own open call go straight to 0112's function, so a replay is never refused as
-- busy and the replace-my-stuck-call path keeps working.

create or replace function private.apm_coach_open_live_call_limited(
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
  p_max_open integer
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_open_calls integer;
begin
  if p_max_open is null or p_max_open < 1 or p_max_open > 50 or p_provider not in ('elevenlabs','tavus')
     or p_user_id is null or p_client_request_id is null then
    raise exception 'coach_invalid_request' using errcode = '22023';
  end if;

  -- The same lock 0112's open takes (advisory xact locks are re-entrant in one transaction).
  perform pg_catalog.pg_advisory_xact_lock(hashtext('coach_live_provider:' || p_provider));

  if not exists (select 1 from private.coach_live_calls c
                  where c.user_id = p_user_id and c.client_request_id = p_client_request_id)
     and not exists (select 1 from private.coach_live_calls c
                      where c.user_id = p_user_id and c.status in ('opening','active')) then
    select count(*) into v_open_calls
      from private.coach_live_calls c
     where c.provider = p_provider and c.status <> 'settled';
    if v_open_calls >= p_max_open then
      return jsonb_build_object('opened', false, 'replayed', false, 'reason', 'provider_busy', 'openCalls', v_open_calls);
    end if;
  end if;

  return private.apm_coach_open_live_call(p_call_id, p_user_id, p_provider, p_mode, p_persona_id, p_client_request_id,
    p_max_seconds, p_microusd_per_second, p_min_billed_seconds, p_cap_microusd, p_window_days);
end;
$$;

create or replace function public.apm_service_coach_open_live_call_limited(p_call_id uuid, p_user_id uuid, p_provider text, p_mode text, p_persona_id text, p_client_request_id text, p_max_seconds integer, p_microusd_per_second integer, p_min_billed_seconds integer, p_cap_microusd bigint, p_window_days integer, p_max_open integer)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.apm_coach_open_live_call_limited(p_call_id, p_user_id, p_provider, p_mode, p_persona_id, p_client_request_id, p_max_seconds, p_microusd_per_second, p_min_billed_seconds, p_cap_microusd, p_window_days, p_max_open); $$;

revoke all on function private.apm_coach_open_live_call_limited(uuid, uuid, text, text, text, text, integer, integer, integer, bigint, integer, integer) from public, anon, authenticated;
revoke all on function public.apm_service_coach_open_live_call_limited(uuid, uuid, text, text, text, text, integer, integer, integer, bigint, integer, integer) from public, anon, authenticated;
grant execute on function private.apm_coach_open_live_call_limited(uuid, uuid, text, text, text, text, integer, integer, integer, bigint, integer, integer) to service_role;
grant execute on function public.apm_service_coach_open_live_call_limited(uuid, uuid, text, text, text, text, integer, integer, integer, bigint, integer, integer) to service_role;
