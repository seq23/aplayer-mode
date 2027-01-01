-- AI chat laws (1 Jan 2027). Two additive things; no existing record is changed.
--
-- 1. A nameless count of help lines shown, by year (UTC) and kind, that survives account
--    deletion (Washington HB 2225 asks how many crisis referrals were issued). No user id,
--    no call id and no words are in it. The personal record stays the audit_events row,
--    which still leaves with the account.
-- 2. An account that said in chat it is under 18.

create table private.help_line_totals (
  year integer not null,
  kind text not null check (kind in ('crisis','medical','therapy_scope','adults_only','other')),
  is_test boolean not null,
  total bigint not null default 0,
  primary key (year, kind, is_test)
);
alter table private.help_line_totals enable row level security;
revoke all on private.help_line_totals from public, anon, authenticated;

-- App review and test accounts are counted apart. The mark is one only the operator can set:
-- the review allowlist (0070/0105), or app_metadata.test_account, which a person cannot edit.
create function private.is_test_account(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from auth.users u
     where u.id = p_user_id
       and (coalesce(pg_catalog.to_jsonb(u) -> 'raw_app_meta_data' ->> 'test_account', '') = 'true'
            or exists (select 1 from private.beta_allowlist b
                        where b.email = lower(btrim(u.email)) and b.review_plan is not null))
  );
$$;
revoke all on function private.is_test_account(uuid) from public, anon, authenticated;

create function private.help_line_kind(p_level text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_level in ('crisis','medical','therapy_scope','adults_only') then p_level else 'other' end;
$$;
revoke all on function private.help_line_kind(text) from public, anon, authenticated;

-- Every help-line record is counted here, whichever code path wrote it. The same helpKey for
-- the same account (a retried write, the route and its fallback, a webhook sent twice) is
-- kept and counted once.
create function private.count_help_line()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text := new.metadata ->> 'helpKey';
  v_test boolean;
begin
  if v_key is not null and new.user_id is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.user_id::text || ':' || v_key, 0));
    if exists (select 1 from public.audit_events a
                where a.user_id = new.user_id and a.event_type = 'coaching.safety_stop' and a.metadata ->> 'helpKey' = v_key) then
      return null;
    end if;
  end if;
  v_test := private.is_test_account(new.user_id);
  if v_test then
    new.metadata := new.metadata || pg_catalog.jsonb_build_object('testAccount', true);
  end if;
  insert into private.help_line_totals as t (year, kind, is_test, total)
  values (extract(year from new.created_at at time zone 'UTC')::integer, private.help_line_kind(new.metadata ->> 'level'), v_test, 1)
  on conflict (year, kind, is_test) do update set total = t.total + 1;
  return new;
end;
$$;
revoke all on function private.count_help_line() from public, anon, authenticated;

create trigger audit_events_count_help_line
  before insert on public.audit_events
  for each row when (new.event_type = 'coaching.safety_stop')
  execute function private.count_help_line();

-- The records already on file count too (accounts deleted before today are gone).
insert into private.help_line_totals (year, kind, is_test, total)
select extract(year from a.created_at at time zone 'UTC')::integer, private.help_line_kind(a.metadata ->> 'level'),
       private.is_test_account(a.user_id), count(*)
  from public.audit_events a
 where a.event_type = 'coaching.safety_stop'
 group by 1, 2, 3;

-- Under 18, said in chat: the account and the time, never the words. Kept until the account
-- is deleted, or support clears a mistake (RUNBOOK.md). The person can read their own row; only the Worker writes it.
create table public.coach_said_minor (
  user_id uuid primary key references auth.users(id) on delete cascade,
  said_at timestamptz not null default now()
);
alter table public.coach_said_minor enable row level security;
revoke all on public.coach_said_minor from public, anon, authenticated;
grant select on public.coach_said_minor to authenticated;
create policy coach_said_minor_select_own on public.coach_said_minor
  for select to authenticated using (user_id = (select auth.uid()));

create function public.apm_service_coach_record_said_minor(p_user_id uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.coach_said_minor (user_id) values (p_user_id) on conflict (user_id) do nothing;
$$;
revoke all on function public.apm_service_coach_record_said_minor(uuid) from public, anon, authenticated;
grant execute on function public.apm_service_coach_record_said_minor(uuid) to service_role;

insert into private.data_rights_tables (table_schema, table_name, user_column, redact_columns)
values ('public', 'coach_said_minor', 'user_id', '{}');
