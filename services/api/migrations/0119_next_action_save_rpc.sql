-- 0119: Governed, idempotent next-action save for Executive Review thinking tools (Part 2A).
--
-- Strictly additive. `public.next_actions` stays non-writable by clients (0035): direct
-- INSERT/UPDATE/DELETE remain revoked from anon and authenticated so no client can forge
-- completion evidence. Saving an explicitly confirmed next action goes through this
-- service-role RPC:
--   * verifies cross-account ownership of any linked goal_id and project_id;
--   * enforces idempotency per (user_id, request_id) so double taps and network retries
--     produce at most one open next action;
--   * always writes status = 'open' (completion stays exclusively apm_complete_next_action);
--   * records a metadata-only audit event (IDs only, never user text).
-- `public.next_actions` is already registered in private.data_rights_tables (0043).

alter table public.next_actions
  add column if not exists request_id uuid;

create unique index if not exists next_actions_user_request_uidx
  on public.next_actions (user_id, request_id)
  where request_id is not null;

create or replace function private.apm_save_next_action(
  p_user_id uuid,
  p_request_id uuid,
  p_title text,
  p_goal_id uuid default null,
  p_project_id uuid default null,
  p_estimated_minutes integer default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_title text := btrim(coalesce(p_title, ''));
  v_goal_id uuid := p_goal_id;
  v_project_goal_id uuid;
  v_row public.next_actions;
begin
  if p_user_id is null or p_request_id is null or char_length(v_title) not between 1 and 500 then
    raise exception 'loop_invalid_request' using errcode = '22023';
  end if;
  if p_estimated_minutes is not null and (p_estimated_minutes < 1 or p_estimated_minutes > 480) then
    raise exception 'loop_invalid_request' using errcode = '22023';
  end if;

  if p_project_id is not null then
    select pr.goal_id into v_project_goal_id
      from public.projects pr
     where pr.id = p_project_id and pr.user_id = p_user_id;
    if not found then
      raise exception 'loop_project_not_found' using errcode = '22023';
    end if;
    if v_goal_id is not null and v_project_goal_id is not null and v_project_goal_id <> v_goal_id then
      raise exception 'loop_invalid_request' using errcode = '22023';
    end if;
    if v_goal_id is null then
      v_goal_id := v_project_goal_id;
    end if;
  end if;

  if v_goal_id is not null then
    if not exists (select 1 from public.goals g where g.id = v_goal_id and g.user_id = p_user_id) then
      raise exception 'loop_goal_not_found' using errcode = '22023';
    end if;
  end if;

  insert into public.next_actions (user_id, goal_id, project_id, title, status, estimated_minutes, request_id)
  values (p_user_id, v_goal_id, p_project_id, v_title, 'open', p_estimated_minutes, p_request_id)
  on conflict (user_id, request_id) where request_id is not null do nothing
  returning * into v_row;

  if v_row.id is not null then
    insert into public.audit_events (user_id, event_type, actor_type, actor_ref, object_type, object_id, metadata)
    values (
      p_user_id,
      'next_action.created',
      'user',
      'worker',
      'next_action',
      v_row.id::text,
      jsonb_build_object('goalId', v_row.goal_id, 'projectId', v_row.project_id)
    );
    return jsonb_build_object('action', to_jsonb(v_row), 'replayed', false);
  end if;

  select * into v_row
    from public.next_actions
   where user_id = p_user_id and request_id = p_request_id;
  return jsonb_build_object('action', to_jsonb(v_row), 'replayed', true);
end;
$$;

create or replace function public.apm_service_save_next_action(
  p_user_id uuid,
  p_request_id uuid,
  p_title text,
  p_goal_id uuid default null,
  p_project_id uuid default null,
  p_estimated_minutes integer default null
)
returns jsonb
language sql
volatile
security invoker
set search_path = ''
as $$
  select private.apm_save_next_action(p_user_id, p_request_id, p_title, p_goal_id, p_project_id, p_estimated_minutes);
$$;

revoke all on function private.apm_save_next_action(uuid, uuid, text, uuid, uuid, integer) from public, anon, authenticated;
revoke all on function public.apm_service_save_next_action(uuid, uuid, text, uuid, uuid, integer) from public, anon, authenticated;
grant execute on function private.apm_save_next_action(uuid, uuid, text, uuid, uuid, integer) to service_role;
grant execute on function public.apm_service_save_next_action(uuid, uuid, text, uuid, uuid, integer) to service_role;
