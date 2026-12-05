-- 0116: switching the active goal back works when the goal has more than one active project.
--
-- Strictly additive: replaces one function body, no table or data change. apm_set_foreground_goal
-- set foreground = true on EVERY active project of the new goal in one statement. The unique index
-- projects_one_foreground_idx (0005) allows one foreground active project per person, so a goal
-- with 2+ active projects (the App Review account has 4) failed with a server error. Now the old
-- foreground is cleared first and exactly one project of the new goal (its oldest active one) is
-- brought forward. Grants are unchanged (create or replace keeps them).

create or replace function private.apm_set_foreground_goal(p_goal_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.apm_loop_require_access();
  v_previous uuid;
begin
  if not exists (select 1 from public.goals g where g.id = p_goal_id and g.user_id = v_uid and g.status = 'active') then
    raise exception 'loop_goal_not_found' using errcode = 'P0002';
  end if;
  -- A parked plan never takes the foreground (BHPC Part VII: parking is an allocation choice).
  if exists (select 1 from public.goal_plans gp where gp.goal_id = p_goal_id and gp.user_id = v_uid and gp.status <> 'superseded' and gp.decision = 'park') then
    raise exception 'loop_goal_parked' using errcode = '55000';
  end if;
  if not exists (select 1 from public.personal_os p where p.user_id = v_uid) then
    raise exception 'loop_personal_os_missing' using errcode = 'P0002';
  end if;
  select p.foreground_goal_id into v_previous from public.personal_os p where p.user_id = v_uid;
  if v_previous is not distinct from p_goal_id then
    return jsonb_build_object('foregroundGoalId', p_goal_id, 'changed', false);
  end if;
  if private.apm_loop_week_one_locked(v_uid) then
    raise exception 'loop_week_one_lock' using errcode = '55000';
  end if;
  update public.personal_os set foreground_goal_id = p_goal_id, updated_at = now() where user_id = v_uid;
  -- One foreground project per person (projects_one_foreground_idx). Clear the old one first, then
  -- bring forward exactly one active project of the new goal: its oldest. Setting every project of
  -- the goal at once broke the index whenever the goal had more than one active project.
  update public.projects set foreground = false, updated_at = now()
   where user_id = v_uid and foreground and status = 'active';
  update public.projects set foreground = true, updated_at = now()
   where id = (select pr.id from public.projects pr
                where pr.user_id = v_uid and pr.goal_id = p_goal_id and pr.status = 'active'
                order by pr.created_at, pr.id limit 1);
  perform private.apm_loop_audit(v_uid, 'foreground.changed', 'goal', p_goal_id::text, jsonb_build_object('from', v_previous, 'to', p_goal_id));
  return jsonb_build_object('foregroundGoalId', p_goal_id, 'changed', true);
end;
$$;

