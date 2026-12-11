-- 0118: Plan your year (her ask 11 Dec 2026: "plan your year. from an exec coach", any time).
--
-- Strictly additive. A member's year plan: their look-back answers, at most 3 goals with a
-- milestone a quarter, a tiny daily habit each, a weekly rhythm and five if-then plans, as JSON
-- the API validated (packages/planning/src/year-plan.ts). The goals themselves are ordinary goals
-- with 90-day plans (apm_service_create_goal); this row records which goal each plan line became,
-- so a retried save never creates a goal twice. Service role only: the app never writes it.
-- Export and erase reach it like every other user-owned table.

create table if not exists private.year_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  start_date date not null,
  plan jsonb not null check (jsonb_typeof(plan) = 'object' and octet_length(plan::text) <= 32768),
  goal_ids uuid[] not null default '{}'::uuid[] check (cardinality(goal_ids) <= 3),
  created_at timestamptz not null default now(),
  unique (user_id, request_id)
);
create index if not exists year_plans_user_created on private.year_plans (user_id, created_at desc);
alter table private.year_plans enable row level security;
revoke all on table private.year_plans from public, anon, authenticated;
drop policy if exists year_plans_server_only on private.year_plans;
create policy year_plans_server_only on private.year_plans for all to service_role using (true) with check (true);

insert into private.data_rights_tables (table_schema, table_name, user_column, redact_columns)
values ('private', 'year_plans', 'user_id', array[]::text[])
on conflict do nothing;

-- Start (or replay) a save: one row per (member, request). A replay returns the stored row, with
-- the goals already made, so the caller creates only the ones still missing.
create or replace function private.apm_year_plan_begin(p_user_id uuid, p_request_id uuid, p_start_date date, p_plan jsonb)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare v_row private.year_plans;
begin
  if p_user_id is null or p_request_id is null or p_start_date is null or p_plan is null then raise exception 'invalid_request'; end if;
  insert into private.year_plans (user_id, request_id, start_date, plan)
  values (p_user_id, p_request_id, p_start_date, p_plan)
  on conflict (user_id, request_id) do nothing;
  select * into v_row from private.year_plans where user_id = p_user_id and request_id = p_request_id;
  return jsonb_build_object('id', v_row.id, 'startDate', v_row.start_date, 'plan', v_row.plan, 'goalIds', to_jsonb(v_row.goal_ids), 'createdAt', v_row.created_at);
end;
$$;

-- Record the goal made for plan line p_index (0-based). Only the owner's own goal, only once.
create or replace function private.apm_year_plan_set_goal(p_user_id uuid, p_plan_id uuid, p_index integer, p_goal_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare v_ids uuid[];
begin
  if p_index is null or p_index < 0 or p_index > 2 then raise exception 'invalid_request'; end if;
  if not exists (select 1 from public.goals where id = p_goal_id and user_id = p_user_id) then raise exception 'goal_not_found'; end if;
  select goal_ids into v_ids from private.year_plans where id = p_plan_id and user_id = p_user_id for update;
  if not found then raise exception 'year_plan_not_found'; end if;
  if cardinality(v_ids) <> p_index then raise exception 'year_plan_goal_out_of_order'; end if;
  update private.year_plans set goal_ids = array_append(goal_ids, p_goal_id) where id = p_plan_id and user_id = p_user_id
  returning goal_ids into v_ids;
  return jsonb_build_object('id', p_plan_id, 'goalIds', to_jsonb(v_ids));
end;
$$;

-- The member's latest year plan (null when none).
create or replace function private.apm_year_plan_latest(p_user_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('id', id, 'startDate', start_date, 'plan', plan, 'goalIds', to_jsonb(goal_ids), 'createdAt', created_at)
    from private.year_plans where user_id = p_user_id order by created_at desc, id desc limit 1;
$$;

create or replace function public.apm_service_year_plan_begin(p_user_id uuid, p_request_id uuid, p_start_date date, p_plan jsonb)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.apm_year_plan_begin(p_user_id, p_request_id, p_start_date, p_plan); $$;
create or replace function public.apm_service_year_plan_set_goal(p_user_id uuid, p_plan_id uuid, p_index integer, p_goal_id uuid)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.apm_year_plan_set_goal(p_user_id, p_plan_id, p_index, p_goal_id); $$;
create or replace function public.apm_service_year_plan_latest(p_user_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.apm_year_plan_latest(p_user_id); $$;

revoke all on function private.apm_year_plan_begin(uuid, uuid, date, jsonb) from public, anon, authenticated;
revoke all on function private.apm_year_plan_set_goal(uuid, uuid, integer, uuid) from public, anon, authenticated;
revoke all on function private.apm_year_plan_latest(uuid) from public, anon, authenticated;
revoke all on function public.apm_service_year_plan_begin(uuid, uuid, date, jsonb) from public, anon, authenticated;
revoke all on function public.apm_service_year_plan_set_goal(uuid, uuid, integer, uuid) from public, anon, authenticated;
revoke all on function public.apm_service_year_plan_latest(uuid) from public, anon, authenticated;
grant execute on function private.apm_year_plan_begin(uuid, uuid, date, jsonb) to service_role;
grant execute on function private.apm_year_plan_set_goal(uuid, uuid, integer, uuid) to service_role;
grant execute on function private.apm_year_plan_latest(uuid) to service_role;
grant execute on function public.apm_service_year_plan_begin(uuid, uuid, date, jsonb) to service_role;
grant execute on function public.apm_service_year_plan_set_goal(uuid, uuid, integer, uuid) to service_role;
grant execute on function public.apm_service_year_plan_latest(uuid) to service_role;
