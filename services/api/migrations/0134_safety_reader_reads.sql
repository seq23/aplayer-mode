-- The AI safety reader's cap (chat laws): one row per read it was allowed to make, so a flood of
-- messages cannot run the cost up. A count and a charge only: no message, no verdict. Additive.
create table if not exists private.safety_reader_reads (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  cost_microusd integer not null check (cost_microusd >= 0)
);
create index if not exists safety_reader_reads_created_idx on private.safety_reader_reads (created_at);
create index if not exists safety_reader_reads_user_idx on private.safety_reader_reads (user_id, created_at);
alter table private.safety_reader_reads enable row level security;
revoke all on table private.safety_reader_reads from public, anon, authenticated;

-- A person's own export lists these rows (time and charge). Erasing an account leaves them, with the
-- person removed, so the month's cap still counts what was spent.
insert into private.data_rights_tables (table_schema, table_name, user_column, redact_columns)
values ('private', 'safety_reader_reads', 'user_id', '{}')
on conflict do nothing;

-- Holds the reservation and returns its id, or null when a ceiling is reached: $10 of spend in the
-- calendar month (UTC), 2,000 reads a day across the app, 300 a day for one person. Null means the
-- word lists stand alone.
create or replace function public.apm_service_claim_safety_read(p_user_id uuid, p_reserve_microusd integer)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_day timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  v_month timestamptz := date_trunc('month', now() at time zone 'UTC') at time zone 'UTC';
  v_id bigint;
begin
  if p_user_id is null or p_reserve_microusd is null or p_reserve_microusd < 1 or p_reserve_microusd > 100000 then
    raise exception 'safety_read_invalid' using errcode = '22023';
  end if;
  -- One claim at a time, so two messages can never both fit under a ceiling.
  perform pg_catalog.pg_advisory_xact_lock(hashtext('safety_reader_cap'));
  if (select coalesce(sum(r.cost_microusd), 0) from private.safety_reader_reads r where r.created_at >= v_month)
       + p_reserve_microusd > 10000000 then
    return null;
  end if;
  if (select count(*) from private.safety_reader_reads r where r.created_at >= v_day) >= 2000 then
    return null;
  end if;
  if (select count(*) from private.safety_reader_reads r where r.user_id = p_user_id and r.created_at >= v_day) >= 300 then
    return null;
  end if;
  insert into private.safety_reader_reads (user_id, cost_microusd)
  values (p_user_id, p_reserve_microusd)
  returning id into v_id;
  return v_id;
end;
$$;

-- The real charge in place of the reservation.
create or replace function public.apm_service_settle_safety_read(p_id bigint, p_cost_microusd integer)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update private.safety_reader_reads set cost_microusd = greatest(coalesce(p_cost_microusd, cost_microusd), 0) where id = p_id
$$;

revoke all on function public.apm_service_claim_safety_read(uuid, integer) from public, anon, authenticated;
grant execute on function public.apm_service_claim_safety_read(uuid, integer) to service_role;
revoke all on function public.apm_service_settle_safety_read(bigint, integer) from public, anon, authenticated;
grant execute on function public.apm_service_settle_safety_read(bigint, integer) to service_role;
