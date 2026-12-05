-- 0113: The one-tap notice before a member's first live coach call.
--
-- Strictly additive. Her ruling (4 Dec 2026, "yes with a one tap notice"): a live call sends the
-- member's goal and focus to ElevenLabs (voice) and Tavus (video), so the member accepts a plain
-- notice once before the first call. The acceptance is stored here with its time and the notice
-- version; the API refuses to start a live call until the CURRENT version is accepted, so a new
-- version asks again. Service role only: the app never writes this table directly.

create table if not exists private.coach_live_notice_acceptances (
  user_id uuid not null references auth.users(id) on delete cascade,
  notice_version text not null check (notice_version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}\.[0-9]{1,3}$'),
  accepted_at timestamptz not null default now(),
  primary key (user_id, notice_version)
);
alter table private.coach_live_notice_acceptances enable row level security;
revoke all on table private.coach_live_notice_acceptances from public, anon, authenticated;
drop policy if exists coach_live_notice_server_only on private.coach_live_notice_acceptances;
create policy coach_live_notice_server_only on private.coach_live_notice_acceptances for all to service_role using (true) with check (true);

-- Export and erase reach it like every other user-owned table.
insert into private.data_rights_tables (table_schema, table_name, user_column, redact_columns)
values ('private', 'coach_live_notice_acceptances', 'user_id', array[]::text[])
on conflict do nothing;

-- Accept: idempotent, keeps the FIRST acceptance time.
create or replace function private.apm_coach_accept_live_notice(p_user_id uuid, p_notice_version text)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare v_at timestamptz;
begin
  if p_user_id is null or p_notice_version is null then raise exception 'invalid_request'; end if;
  insert into private.coach_live_notice_acceptances (user_id, notice_version)
  values (p_user_id, p_notice_version)
  on conflict (user_id, notice_version) do nothing;
  select accepted_at into v_at from private.coach_live_notice_acceptances
   where user_id = p_user_id and notice_version = p_notice_version;
  return jsonb_build_object('accepted', true, 'noticeVersion', p_notice_version, 'acceptedAt', v_at);
end;
$$;

-- Read: true only for this exact version.
create or replace function private.apm_coach_live_notice_accepted(p_user_id uuid, p_notice_version text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from private.coach_live_notice_acceptances
                  where user_id = p_user_id and notice_version = p_notice_version);
$$;

create or replace function public.apm_service_coach_accept_live_notice(p_user_id uuid, p_notice_version text)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.apm_coach_accept_live_notice(p_user_id, p_notice_version); $$;
create or replace function public.apm_service_coach_live_notice_accepted(p_user_id uuid, p_notice_version text)
returns boolean language sql stable security invoker set search_path = ''
as $$ select private.apm_coach_live_notice_accepted(p_user_id, p_notice_version); $$;

revoke all on function private.apm_coach_accept_live_notice(uuid, text) from public, anon, authenticated;
revoke all on function private.apm_coach_live_notice_accepted(uuid, text) from public, anon, authenticated;
revoke all on function public.apm_service_coach_accept_live_notice(uuid, text) from public, anon, authenticated;
revoke all on function public.apm_service_coach_live_notice_accepted(uuid, text) from public, anon, authenticated;
grant execute on function private.apm_coach_accept_live_notice(uuid, text) to service_role;
grant execute on function private.apm_coach_live_notice_accepted(uuid, text) to service_role;
grant execute on function public.apm_service_coach_accept_live_notice(uuid, text) to service_role;
grant execute on function public.apm_service_coach_live_notice_accepted(uuid, text) to service_role;
