-- The account stop (decided 1 Jan 2027). A Player Mode is for adults: when Apple or Google says
-- the person is under 18, a parent uses "For parents", or the person says in chat they are under
-- 18 (public.coach_said_minor, 0135), the whole account stops on every device. Accounts already
-- marked in chat before this migration are stopped by it too: that is the decision.
-- Export, delete, cancel and support stay open (the Worker keeps that list, accountStop.ts).
--
-- One row per account, in the private schema: the app reaches it only through the functions
-- below. Writes are the Worker's (service role), for the person whose session it verified.
-- Kept about age: only "under 18 or adult", the date, and Apple or Google. No birthday, no range.
-- The row dies with the account (cascade); a data purge does not touch it first, so a delete
-- request that is still running never reopens the account.
--
-- A store stop is kept per store: only that store's own adult answer to "Check again" lifts it.
-- A parent stop is lifted by support alone. Additive: nothing here is read by the old Worker.

create table private.account_age_stops (
  user_id uuid primary key references auth.users(id) on delete cascade,
  store_answer text check (store_answer in ('under_18','adult')),
  store_answer_store text check (store_answer_store in ('apple','google')),
  store_answer_at timestamptz,
  apple_stopped_at timestamptz,
  google_stopped_at timestamptz,
  parent_off_at timestamptz,
  reopened_at timestamptz,
  reopened_reason text check (char_length(reopened_reason) between 1 and 300),
  updated_at timestamptz not null default now()
);
alter table private.account_age_stops enable row level security;
revoke all on private.account_age_stops from public, anon, authenticated;

-- The signed-in person's own stop: one row, every reason. The chat mark is read where it is
-- kept, never copied, so support clearing it lifts the stop.
create function public.apm_my_account_stop()
returns table (parent_off boolean, apple_stopped boolean, google_stopped boolean, chat_said_minor boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select s.parent_off_at is not null, s.apple_stopped_at is not null, s.google_stopped_at is not null,
         exists (select 1 from public.coach_said_minor m where m.user_id = auth.uid())
    from (select 1) one
    left join private.account_age_stops s on s.user_id = auth.uid();
$$;
revoke all on function public.apm_my_account_stop() from public, anon;
grant execute on function public.apm_my_account_stop() to authenticated;

-- The same, for the Worker's own jobs (morning notification, proposals, calendars, mail).
create function public.apm_service_account_stop(p_user_id uuid)
returns table (parent_off boolean, apple_stopped boolean, google_stopped boolean, chat_said_minor boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select s.parent_off_at is not null, s.apple_stopped_at is not null, s.google_stopped_at is not null,
         exists (select 1 from public.coach_said_minor m where m.user_id = p_user_id)
    from (select 1) one
    left join private.account_age_stops s on s.user_id = p_user_id;
$$;
revoke all on function public.apm_service_account_stop(uuid) from public, anon, authenticated;
grant execute on function public.apm_service_account_stop(uuid) to service_role;

-- The stop as the Worker reads it after a write, with the calls that must now be ended.
create function private.account_stop_state(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with stop as (
    select * from public.apm_service_account_stop(p_user_id)
  )
  select jsonb_build_object(
    'parent_off', stop.parent_off,
    'apple_stopped', stop.apple_stopped,
    'google_stopped', stop.google_stopped,
    'chat_said_minor', stop.chat_said_minor,
    'live_call_ids', case
      when not (stop.parent_off or stop.apple_stopped or stop.google_stopped or stop.chat_said_minor) then '[]'::jsonb
      else coalesce((select jsonb_agg(c.call_id) from private.coach_live_calls c
                      where c.user_id = p_user_id and c.status in ('opening','active')), '[]'::jsonb)
    end)
    from stop;
$$;
revoke all on function private.account_stop_state(uuid) from public, anon, authenticated;

-- For the chat mark, which has its own writer (0135): the Worker reads the calls to end.
create function public.apm_service_account_stop_state(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.account_stop_state(p_user_id);
$$;
revoke all on function public.apm_service_account_stop_state(uuid) from public, anon, authenticated;
grant execute on function public.apm_service_account_stop_state(uuid) to service_role;

-- A store's answer. Only "under_18" and "adult" exist: anything else is refused, so a declined,
-- failed or empty check writes nothing. An adult answer lifts a stop only when the person asked
-- to check again, and only the stop the same store made.
create function public.apm_service_age_signal(p_user_id uuid, p_answer text, p_store text, p_check_again boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_answer is null or p_answer not in ('under_18','adult') or p_store is null or p_store not in ('apple','google') then
    raise exception 'invalid_age_signal' using errcode = '22023';
  end if;
  insert into private.account_age_stops as s
    (user_id, store_answer, store_answer_store, store_answer_at, apple_stopped_at, google_stopped_at)
  values
    (p_user_id, p_answer, p_store, now(),
     case when p_answer = 'under_18' and p_store = 'apple' then now() end,
     case when p_answer = 'under_18' and p_store = 'google' then now() end)
  on conflict (user_id) do update set
    store_answer = excluded.store_answer,
    store_answer_store = excluded.store_answer_store,
    store_answer_at = excluded.store_answer_at,
    apple_stopped_at = case
      when p_store <> 'apple' then s.apple_stopped_at
      when p_answer = 'under_18' then coalesce(s.apple_stopped_at, now())
      when p_check_again is true then null
      else s.apple_stopped_at end,
    google_stopped_at = case
      when p_store <> 'google' then s.google_stopped_at
      when p_answer = 'under_18' then coalesce(s.google_stopped_at, now())
      when p_check_again is true then null
      else s.google_stopped_at end,
    updated_at = now();
  return private.account_stop_state(p_user_id);
end;
$$;
revoke all on function public.apm_service_age_signal(uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function public.apm_service_age_signal(uuid, text, text, boolean) to service_role;

-- "For parents": turn this account off. Nothing the app can send turns it back on.
create function public.apm_service_parent_off(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.account_age_stops as s (user_id, parent_off_at)
  values (p_user_id, now())
  on conflict (user_id) do update set parent_off_at = coalesce(s.parent_off_at, now()), updated_at = now();
  return private.account_stop_state(p_user_id);
end;
$$;
revoke all on function public.apm_service_parent_off(uuid) from public, anon, authenticated;
grant execute on function public.apm_service_parent_off(uuid) to service_role;

-- Signing in carries the anonymous session's stops to the account, before that session is
-- deleted. It only ever adds a stop: nothing on the account is cleared.
create function public.apm_service_carry_account_stop(p_from uuid, p_to uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.account_age_stops as s
    (user_id, store_answer, store_answer_store, store_answer_at, apple_stopped_at, google_stopped_at, parent_off_at)
  select p_to, f.store_answer, f.store_answer_store, f.store_answer_at, f.apple_stopped_at, f.google_stopped_at, f.parent_off_at
    from private.account_age_stops f where f.user_id = p_from
  on conflict (user_id) do update set
    store_answer = case when excluded.store_answer_at > coalesce(s.store_answer_at, '-infinity') then excluded.store_answer else s.store_answer end,
    store_answer_store = case when excluded.store_answer_at > coalesce(s.store_answer_at, '-infinity') then excluded.store_answer_store else s.store_answer_store end,
    store_answer_at = greatest(s.store_answer_at, excluded.store_answer_at),
    apple_stopped_at = coalesce(s.apple_stopped_at, excluded.apple_stopped_at),
    google_stopped_at = coalesce(s.google_stopped_at, excluded.google_stopped_at),
    parent_off_at = coalesce(s.parent_off_at, excluded.parent_off_at),
    updated_at = now();
  insert into public.coach_said_minor (user_id, said_at)
  select p_to, m.said_at from public.coach_said_minor m where m.user_id = p_from
  on conflict (user_id) do nothing;
end;
$$;
revoke all on function public.apm_service_carry_account_stop(uuid, uuid) from public, anon, authenticated;
grant execute on function public.apm_service_carry_account_stop(uuid, uuid) to service_role;

-- Support reopens an account, from the SQL editor only (RUNBOOK). No API role may run it.
-- It clears every reason, the chat mark included (a mistake or a joke), and records the date and
-- reason. The store's last answer is cleared too; a later under-18 answer or statement stops again.
create function public.apm_support_reopen_account(p_email text, p_reason text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
  v_reopened integer;
begin
  if p_reason is null or char_length(btrim(p_reason)) = 0 then return 'reason_required'; end if;
  select array_agg(u.id) into v_ids from auth.users u where lower(u.email) = lower(btrim(p_email));
  if v_ids is null then return 'no_account'; end if;
  -- The RUNBOOK re-marks from these rows, so one left behind would stop the adult again.
  delete from private.age_follow_ups f where f.user_id = any(v_ids) and f.kind = 'mark_unsaved';
  with said as (
    delete from public.coach_said_minor m where m.user_id = any(v_ids) returning m.user_id
  ), cleared as (
    select said.user_id from said
    union
    select s.user_id from private.account_age_stops s
     where s.user_id = any(v_ids) and coalesce(s.apple_stopped_at, s.google_stopped_at, s.parent_off_at) is not null
  )
  insert into private.account_age_stops (user_id, reopened_at, reopened_reason)
  select cleared.user_id, now(), left(btrim(p_reason), 300) from cleared
  on conflict (user_id) do update set
    apple_stopped_at = null, google_stopped_at = null, parent_off_at = null,
    store_answer = null, store_answer_store = null, store_answer_at = null,
    reopened_at = excluded.reopened_at, reopened_reason = excluded.reopened_reason, updated_at = now();
  get diagnostics v_reopened = row_count;
  return case when v_reopened > 0 then 'reopened' else 'not_stopped' end;
end;
$$;
revoke all on function public.apm_support_reopen_account(text, text) from public, anon, authenticated, service_role;

-- Under-18 checks that did not finish (src/ageFollowUp.ts): a call not fully read, or a mark that
-- did not save. Account, call and time only, never words. Read from the SQL editor (RUNBOOK).
create table private.age_follow_ups (
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('call_unread', 'mark_unsaved')),
  call_id text not null default '',
  at timestamptz not null default now(),
  primary key (user_id, kind, call_id)
);
alter table private.age_follow_ups enable row level security;
revoke all on private.age_follow_ups from public, anon, authenticated;

create function public.apm_service_age_follow_up(p_user_id uuid, p_kind text, p_call_id text, p_done boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_done then
    delete from private.age_follow_ups f where f.user_id = p_user_id and f.kind = p_kind and f.call_id = p_call_id;
  else
    insert into private.age_follow_ups (user_id, kind, call_id) values (p_user_id, p_kind, p_call_id)
    on conflict (user_id, kind, call_id) do nothing;
  end if;
end;
$$;
revoke all on function public.apm_service_age_follow_up(uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function public.apm_service_age_follow_up(uuid, text, text, boolean) to service_role;

-- Export includes them; erasing the account removes them.
insert into private.data_rights_tables (table_schema, table_name, user_column, redact_columns)
values ('private', 'account_age_stops', 'user_id', array[]::text[]),
       ('private', 'age_follow_ups', 'user_id', array[]::text[])
on conflict do nothing;
