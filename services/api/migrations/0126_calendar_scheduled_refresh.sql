-- Scheduled calendar refresh (the */15 cron). Additive: one column, one service-only function.
alter table public.integration_connections add column if not exists refresh_attempted_at timestamptz;

-- The cron has no member session, so 0065's apm_replace_calendar_window (auth.uid()) cannot be
-- used. Same replacement, for one named member and one named connection, server key only.
create or replace function public.apm_service_replace_calendar_window(
  p_user_id uuid, p_connection_id uuid, p_provider text, p_from timestamptz, p_to timestamptz, p_events jsonb
)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if p_user_id is null or p_connection_id is null or p_provider is null or p_from is null or p_to is null or p_to < p_from
     or p_events is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 5000 then
    raise exception 'calendar_invalid_snapshot' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_events) e
     group by e->>'external_event_id' having count(*) > 1
  ) or exists (select 1 from jsonb_array_elements(p_events) e where coalesce(e->>'external_event_id', '') = '' or e->>'provider' is distinct from p_provider) then
    raise exception 'calendar_duplicate_event' using errcode = '22023';
  end if;
  -- Hold the connection row: a disconnect or pause during the refresh either waits for this
  -- write and then removes it, or has already happened and nothing is written (-1).
  perform 1 from public.integration_connections ic
    where ic.id = p_connection_id and ic.user_id = p_user_id and ic.provider = p_provider and ic.kind = 'calendar'
      and ic.status in ('connected', 'error') and ic.paused_at is null
    for update;
  if not found or not private.apm_connection_usable(p_user_id, p_connection_id, 'calendar') then return -1; end if;
  -- Only events the provider no longer returns are removed. A stored event keeps its id, so a
  -- card waiting on it (move this meeting) still finds it after a refresh.
  delete from public.calendar_events c
   where c.user_id = p_user_id and c.provider = p_provider and c.connection_id = p_connection_id
     and c.starts_at >= p_from and c.starts_at <= p_to
     and c.external_event_id not in (select e->>'external_event_id' from jsonb_array_elements(p_events) e);
  insert into public.calendar_events (
    user_id, connection_id, provider, external_event_id, calendar_external_id, title, location, starts_at, ends_at,
    timezone, all_day, availability, recurrence, organizer, attendees, source_version, deleted, observed_at, updated_at
  )
  select p_user_id, p_connection_id, p_provider, e->>'external_event_id', e->>'calendar_external_id', coalesce(e->>'title', ''), e->>'location',
         (e->>'starts_at')::timestamptz, (e->>'ends_at')::timestamptz, e->>'timezone', coalesce((e->>'all_day')::boolean, false),
         coalesce(e->>'availability', 'busy'), coalesce(e->'recurrence', '{}'::jsonb), coalesce(e->'organizer', '{}'::jsonb),
         coalesce(e->'attendees', '[]'::jsonb), e->>'source_version', coalesce((e->>'deleted')::boolean, false), now(), now()
    from jsonb_array_elements(p_events) e
  on conflict (user_id, provider, connection_id, external_event_id) do update set
    calendar_external_id = excluded.calendar_external_id, title = excluded.title,
    location = excluded.location, starts_at = excluded.starts_at, ends_at = excluded.ends_at, timezone = excluded.timezone,
    all_day = excluded.all_day, availability = excluded.availability, recurrence = excluded.recurrence, organizer = excluded.organizer,
    attendees = excluded.attendees, source_version = excluded.source_version, deleted = excluded.deleted,
    observed_at = excluded.observed_at, updated_at = excluded.updated_at;
  get diagnostics v_count = row_count;
  update public.integration_connections
     set status = 'connected', last_sync_at = now(), last_error_code = null, updated_at = now()
   where id = p_connection_id;
  return v_count;
end;
$$;
revoke all on function public.apm_service_replace_calendar_window(uuid, uuid, text, timestamptz, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.apm_service_replace_calendar_window(uuid, uuid, text, timestamptz, timestamptz, jsonb) to service_role;

-- The member's own Sync keeps ids the same way. 0065's function; only the delete changed.
create or replace function public.apm_replace_calendar_window(
  p_provider text, p_connection_id uuid, p_from timestamptz, p_to timestamptz, p_events jsonb
)
returns integer
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_count integer;
begin
  if v_uid is null then raise exception 'unauthorized' using errcode = '42501'; end if;
  if p_provider is null or p_from is null or p_to is null or p_to < p_from
     or p_events is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 5000 then
    raise exception 'calendar_invalid_snapshot' using errcode = '22023';
  end if;
  if (p_connection_id is null) <> (p_provider = 'device') then
    raise exception 'calendar_invalid_snapshot' using errcode = '22023';
  end if;
  if p_connection_id is not null and not private.apm_connection_usable(v_uid, p_connection_id, 'calendar') then
    raise exception 'connection_paused' using errcode = '42501';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_events) e
     group by e->>'external_event_id' having count(*) > 1
  ) or exists (select 1 from jsonb_array_elements(p_events) e where coalesce(e->>'external_event_id', '') = '' or e->>'provider' is distinct from p_provider) then
    raise exception 'calendar_duplicate_event' using errcode = '22023';
  end if;
  -- Only THIS account's window is replaced; the other calendars are untouched.
  delete from public.calendar_events c
   where c.user_id = v_uid and c.provider = p_provider
     and c.connection_id is not distinct from p_connection_id
     and c.starts_at >= p_from and c.starts_at <= p_to
     and c.external_event_id not in (select e->>'external_event_id' from jsonb_array_elements(p_events) e);
  insert into public.calendar_events (
    user_id, connection_id, provider, external_event_id, calendar_external_id, title, location, starts_at, ends_at,
    timezone, all_day, availability, recurrence, organizer, attendees, source_version, deleted, observed_at, updated_at
  )
  select v_uid, p_connection_id, p_provider, e->>'external_event_id', e->>'calendar_external_id', coalesce(e->>'title', ''), e->>'location',
         (e->>'starts_at')::timestamptz, (e->>'ends_at')::timestamptz, e->>'timezone', coalesce((e->>'all_day')::boolean, false),
         coalesce(e->>'availability', 'busy'), coalesce(e->'recurrence', '{}'::jsonb), coalesce(e->'organizer', '{}'::jsonb),
         coalesce(e->'attendees', '[]'::jsonb), e->>'source_version', coalesce((e->>'deleted')::boolean, false), now(), now()
    from jsonb_array_elements(p_events) e
  on conflict (user_id, provider, connection_id, external_event_id) do update set
    calendar_external_id = excluded.calendar_external_id, title = excluded.title,
    location = excluded.location, starts_at = excluded.starts_at, ends_at = excluded.ends_at, timezone = excluded.timezone,
    all_day = excluded.all_day, availability = excluded.availability, recurrence = excluded.recurrence, organizer = excluded.organizer,
    attendees = excluded.attendees, source_version = excluded.source_version, deleted = excluded.deleted,
    observed_at = excluded.observed_at, updated_at = excluded.updated_at;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.apm_replace_calendar_window(text, uuid, timestamptz, timestamptz, jsonb) from public, anon;
grant execute on function public.apm_replace_calendar_window(text, uuid, timestamptz, timestamptz, jsonb) to authenticated;
