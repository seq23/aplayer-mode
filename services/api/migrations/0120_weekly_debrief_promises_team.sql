-- 0120: Weekly debrief Parts 2B + 2D — promises check, quarter check and weekly team note.
--
-- Strictly additive.
--   * Adds promise-check metadata and optimistic concurrency columns to public.commitments
--     (recipient alias, repair note, confirmation/completion timestamps, protected boundary flag,
--     idempotency request_id, version). Existing direct-write grants on public.commitments are
--     unchanged; the debrief routes use governed service-role RPCs so retries and second devices
--     cannot duplicate promises, reopen completed promises, or overwrite newer edits.
--   * Adds idempotency request_id, version and updated_at to public.weekly_reviews so a save
--     retry or second device cannot duplicate a review or overwrite a newer edit. Old rows stay
--     valid with version = 1.
--   * Adds two server-only private tables (registered in private.data_rights_tables for export
--     and erasure):
--       - private.weekly_debrief_milestone_progress: explicit member-confirmed quarter progress
--         (a completed daily action never silently becomes a completed milestone);
--       - private.weekly_debrief_team_feedback: explicit "useful" marks for prepared team work
--         and private member-only estimates of minutes saved (explicit 0 distinct from null).

alter table public.commitments
  add column if not exists recipient_label text check (recipient_label is null or char_length(btrim(recipient_label)) between 1 and 120),
  add column if not exists repair_note text check (repair_note is null or char_length(btrim(repair_note)) between 1 and 500),
  add column if not exists renegotiated_at timestamptz,
  add column if not exists confirmed_at timestamptz,
  add column if not exists completed_at timestamptz,
  add column if not exists protected_boundary boolean not null default false,
  add column if not exists request_id uuid,
  add column if not exists version integer not null default 1 check (version >= 1);

create unique index if not exists commitments_user_request_uidx
  on public.commitments (user_id, request_id)
  where request_id is not null;

alter table public.weekly_reviews
  add column if not exists request_id uuid,
  add column if not exists version integer not null default 1 check (version >= 1),
  add column if not exists updated_at timestamptz not null default now();

-- ---------------------------------------------------------------- A. Member-confirmed quarter progress
create table if not exists private.weekly_debrief_milestone_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  year_plan_id uuid not null references private.year_plans(id) on delete cascade,
  quarter_index smallint not null check (quarter_index between 1 and 4),
  goal_id uuid not null references public.goals(id) on delete cascade,
  local_day date not null,
  summary text not null check (char_length(btrim(summary)) between 1 and 300),
  source_label text not null check (char_length(btrim(source_label)) between 1 and 120),
  milestone_completed boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, request_id)
);

create index if not exists wd_milestone_progress_lookup_idx
  on private.weekly_debrief_milestone_progress (user_id, year_plan_id, quarter_index, local_day desc);

alter table private.weekly_debrief_milestone_progress enable row level security;
revoke all on table private.weekly_debrief_milestone_progress from public, anon, authenticated;
drop policy if exists wd_milestone_progress_server_only on private.weekly_debrief_milestone_progress;
create policy wd_milestone_progress_server_only on private.weekly_debrief_milestone_progress
  for all to service_role using (true) with check (true);

-- ---------------------------------------------------------------- B. Private team delivery feedback & estimates
create table if not exists private.weekly_debrief_team_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  action_id uuid not null references public.actions(id) on delete cascade,
  marked_useful boolean not null default false,
  marked_useful_at timestamptz,
  estimated_minutes_saved integer check (estimated_minutes_saved is null or estimated_minutes_saved between 0 and 600),
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, action_id)
);

create index if not exists wd_team_feedback_user_idx
  on private.weekly_debrief_team_feedback (user_id, updated_at desc);

alter table private.weekly_debrief_team_feedback enable row level security;
revoke all on table private.weekly_debrief_team_feedback from public, anon, authenticated;
drop policy if exists wd_team_feedback_server_only on private.weekly_debrief_team_feedback;
create policy wd_team_feedback_server_only on private.weekly_debrief_team_feedback
  for all to service_role using (true) with check (true);

insert into private.data_rights_tables (table_schema, table_name, user_column, redact_columns)
values
  ('private', 'weekly_debrief_milestone_progress', 'user_id', array[]::text[]),
  ('private', 'weekly_debrief_team_feedback', 'user_id', array[]::text[])
on conflict do nothing;

-- ---------------------------------------------------------------- C. Read helpers (service_role only)
create or replace function private.apm_year_plan_for_date(p_user_id uuid, p_as_of date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', id,
    'startDate', start_date,
    'plan', plan,
    'goalIds', to_jsonb(goal_ids),
    'createdAt', created_at
  )
  from private.year_plans
  where user_id = p_user_id
    and start_date <= p_as_of
  order by start_date desc, created_at desc, id desc
  limit 1;
$$;

create or replace function private.apm_debrief_read_extras(p_user_id uuid, p_as_of date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'yearPlan', private.apm_year_plan_for_date(p_user_id, p_as_of),
    'milestoneProgress', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id,
        'yearPlanId', m.year_plan_id,
        'quarterIndex', m.quarter_index,
        'goalId', m.goal_id,
        'localDay', m.local_day,
        'summary', m.summary,
        'sourceLabel', m.source_label,
        'milestoneCompleted', m.milestone_completed,
        'createdAt', m.created_at
      ) order by m.local_day desc, m.created_at desc)
      from private.weekly_debrief_milestone_progress m
      where m.user_id = p_user_id
    ), '[]'::jsonb),
    'teamFeedback', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id,
        'actionId', f.action_id,
        'markedUseful', f.marked_useful,
        'markedUsefulAt', f.marked_useful_at,
        'estimatedMinutesSaved', f.estimated_minutes_saved,
        'version', f.version,
        'updatedAt', f.updated_at
      ) order by f.updated_at desc)
      from private.weekly_debrief_team_feedback f
      where f.user_id = p_user_id
    ), '[]'::jsonb),
    'revertedActionIds', coalesce((
      select jsonb_agg(distinct action_id)
      from (
        select e.action_id::text as action_id
          from public.autopilot_executions e
         where e.user_id = p_user_id and e.status = 'reverted' and e.action_id is not null
        union
        select a.object_id as action_id
          from public.audit_events a
         where a.user_id = p_user_id and a.event_type = 'action.undone' and a.object_id is not null
      ) reversed
    ), '[]'::jsonb)
  );
$$;

-- ---------------------------------------------------------------- D. Governed promise writes
create or replace function private.apm_debrief_create_promise(
  p_user_id uuid,
  p_request_id uuid,
  p_title text,
  p_recipient_label text,
  p_due_at timestamptz default null,
  p_goal_id uuid default null,
  p_protected_boundary boolean default false
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_title text := btrim(coalesce(p_title, ''));
  v_recipient text := btrim(coalesce(p_recipient_label, ''));
  v_row public.commitments;
begin
  if p_user_id is null or p_request_id is null
     or char_length(v_title) not between 1 and 300
     or char_length(v_recipient) not between 1 and 120 then
    raise exception 'loop_invalid_request' using errcode = '22023';
  end if;

  if p_goal_id is not null and not exists (
    select 1 from public.goals g where g.id = p_goal_id and g.user_id = p_user_id
  ) then
    raise exception 'loop_goal_not_found' using errcode = '22023';
  end if;

  insert into public.commitments (
    user_id, goal_id, title, owner, status, due_at,
    provenance_kind, source_type, source_ref, confidence,
    recipient_label, confirmed_at, protected_boundary, request_id, version
  )
  values (
    p_user_id, p_goal_id, v_title, 'user', 'understood', p_due_at,
    'stated', 'manual', 'manual:' || p_request_id::text, 1,
    v_recipient, now(), coalesce(p_protected_boundary, false), p_request_id, 1
  )
  on conflict (user_id, request_id) where request_id is not null do nothing
  returning * into v_row;

  if v_row.id is not null then
    insert into public.audit_events (user_id, event_type, actor_type, actor_ref, object_type, object_id, metadata)
    values (
      p_user_id,
      'commitment.created',
      'user',
      'worker',
      'commitment',
      v_row.id::text,
      jsonb_build_object('goalId', v_row.goal_id, 'hasDueDate', v_row.due_at is not null, 'protectedBoundary', v_row.protected_boundary)
    );
    return jsonb_build_object('commitment', to_jsonb(v_row), 'replayed', false);
  end if;

  select * into v_row
    from public.commitments
   where user_id = p_user_id and request_id = p_request_id;
  if v_row.title <> v_title or coalesce(v_row.recipient_label, '') <> v_recipient then
    raise exception 'loop_request_reused' using errcode = '22023';
  end if;
  return jsonb_build_object('commitment', to_jsonb(v_row), 'replayed', true);
end;
$$;

create or replace function private.apm_debrief_confirm_promise(
  p_user_id uuid,
  p_commitment_id uuid,
  p_expected_version integer,
  p_owner text,
  p_recipient_label text default null,
  p_goal_id uuid default null,
  p_protected_boundary boolean default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.commitments;
  v_recipient text := nullif(btrim(coalesce(p_recipient_label, '')), '');
begin
  if p_user_id is null or p_commitment_id is null or p_owner not in ('user', 'other') then
    raise exception 'loop_invalid_request' using errcode = '22023';
  end if;
  if p_owner = 'user' and (v_recipient is null or char_length(v_recipient) > 120) then
    raise exception 'loop_invalid_request' using errcode = '22023';
  end if;
  if p_goal_id is not null and not exists (
    select 1 from public.goals g where g.id = p_goal_id and g.user_id = p_user_id
  ) then
    raise exception 'loop_goal_not_found' using errcode = '22023';
  end if;

  select * into v_row from public.commitments
   where id = p_commitment_id and user_id = p_user_id
   for update;
  if not found then
    raise exception 'loop_commitment_not_found' using errcode = '22023';
  end if;
  if v_row.status in ('closed', 'verified', 'executed') then
    raise exception 'loop_commitment_already_done' using errcode = '55000';
  end if;
  if p_expected_version is not null and v_row.version <> p_expected_version then
    raise exception 'loop_stale_edit' using errcode = '55000';
  end if;

  update public.commitments
     set owner = p_owner,
         recipient_label = case when p_owner = 'user' then v_recipient else recipient_label end,
         goal_id = case when p_owner = 'user' and p_goal_id is not null then p_goal_id else goal_id end,
         protected_boundary = coalesce(p_protected_boundary, protected_boundary),
         confirmed_at = now(),
         user_corrected_at = now(),
         version = version + 1,
         updated_at = now()
   where id = v_row.id and user_id = p_user_id
   returning * into v_row;

  insert into public.audit_events (user_id, event_type, actor_type, actor_ref, object_type, object_id, metadata)
  values (
    p_user_id,
    'commitment.confirmed',
    'user',
    'worker',
    'commitment',
    v_row.id::text,
    jsonb_build_object('owner', v_row.owner, 'goalId', v_row.goal_id)
  );
  return jsonb_build_object('commitment', to_jsonb(v_row));
end;
$$;

create or replace function private.apm_debrief_update_promise(
  p_user_id uuid,
  p_commitment_id uuid,
  p_expected_version integer,
  p_outcome text,
  p_revised_due_at timestamptz default null,
  p_repair_note text default null,
  p_confirmed_repair boolean default false,
  p_goal_id uuid default null,
  p_recipient_label text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.commitments;
  v_note text := nullif(btrim(coalesce(p_repair_note, '')), '');
  v_recipient text := nullif(btrim(coalesce(p_recipient_label, '')), '');
begin
  if p_user_id is null or p_commitment_id is null or p_outcome not in ('done', 'still_open', 'renegotiate') then
    raise exception 'loop_invalid_request' using errcode = '22023';
  end if;
  if v_note is not null and char_length(v_note) > 500 then
    raise exception 'loop_invalid_request' using errcode = '22023';
  end if;
  if v_recipient is not null and char_length(v_recipient) > 120 then
    raise exception 'loop_invalid_request' using errcode = '22023';
  end if;
  if p_goal_id is not null and not exists (
    select 1 from public.goals g where g.id = p_goal_id and g.user_id = p_user_id
  ) then
    raise exception 'loop_goal_not_found' using errcode = '22023';
  end if;

  select * into v_row from public.commitments
   where id = p_commitment_id and user_id = p_user_id
   for update;
  if not found then
    raise exception 'loop_commitment_not_found' using errcode = '22023';
  end if;
  if v_row.owner <> 'user' then
    raise exception 'loop_invalid_request' using errcode = '22023';
  end if;

  -- A completed promise can NEVER be reopened by a retry or a stale second device.
  if v_row.status in ('closed', 'verified', 'executed') then
    if p_outcome = 'done' then
      return jsonb_build_object('commitment', to_jsonb(v_row), 'replayed', true);
    end if;
    raise exception 'loop_commitment_already_done' using errcode = '55000';
  end if;

  if p_expected_version is not null and v_row.version <> p_expected_version then
    raise exception 'loop_stale_edit' using errcode = '55000';
  end if;

  if p_outcome = 'renegotiate' then
    if not coalesce(p_confirmed_repair, false) or (p_revised_due_at is null and v_note is null) then
      raise exception 'loop_confirmation_required' using errcode = '22023';
    end if;
    update public.commitments
       set status = 'deferred',
           due_at = coalesce(p_revised_due_at, due_at),
           repair_note = coalesce(v_note, repair_note),
           recipient_label = coalesce(v_recipient, recipient_label),
           goal_id = coalesce(p_goal_id, goal_id),
           renegotiated_at = now(),
           confirmed_at = coalesce(confirmed_at, now()),
           user_corrected_at = now(),
           version = version + 1,
           updated_at = now()
     where id = v_row.id and user_id = p_user_id
     returning * into v_row;
  elsif p_outcome = 'done' then
    update public.commitments
       set status = 'closed',
           completed_at = now(),
           recipient_label = coalesce(v_recipient, recipient_label),
           goal_id = coalesce(p_goal_id, goal_id),
           confirmed_at = coalesce(confirmed_at, now()),
           user_corrected_at = now(),
           version = version + 1,
           updated_at = now()
     where id = v_row.id and user_id = p_user_id
     returning * into v_row;
  else
    update public.commitments
       set status = case when status in ('captured', 'dismissed') then 'understood' else status end,
           recipient_label = coalesce(v_recipient, recipient_label),
           goal_id = coalesce(p_goal_id, goal_id),
           confirmed_at = coalesce(confirmed_at, now()),
           user_corrected_at = now(),
           version = version + 1,
           updated_at = now()
     where id = v_row.id and user_id = p_user_id
     returning * into v_row;
  end if;

  insert into public.audit_events (user_id, event_type, actor_type, actor_ref, object_type, object_id, metadata)
  values (
    p_user_id,
    'commitment.updated',
    'user',
    'worker',
    'commitment',
    v_row.id::text,
    jsonb_build_object('outcome', p_outcome, 'hasRevisedDate', p_revised_due_at is not null, 'hasRepairNote', v_note is not null)
  );
  return jsonb_build_object('commitment', to_jsonb(v_row), 'replayed', false);
end;
$$;

-- ---------------------------------------------------------------- E. Member-confirmed quarter progress write
create or replace function private.apm_debrief_confirm_milestone_progress(
  p_user_id uuid,
  p_request_id uuid,
  p_year_plan_id uuid,
  p_quarter_index integer,
  p_goal_id uuid,
  p_local_day date,
  p_summary text,
  p_source_label text,
  p_milestone_completed boolean default false
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_summary text := btrim(coalesce(p_summary, ''));
  v_source text := btrim(coalesce(p_source_label, ''));
  v_goal_ids uuid[];
  v_row private.weekly_debrief_milestone_progress;
begin
  if p_user_id is null or p_request_id is null or p_year_plan_id is null or p_goal_id is null or p_local_day is null
     or p_quarter_index is null or p_quarter_index not between 1 and 4
     or char_length(v_summary) not between 1 and 300
     or char_length(v_source) not between 1 and 120 then
    raise exception 'loop_invalid_request' using errcode = '22023';
  end if;

  select yp.goal_ids into v_goal_ids
    from private.year_plans yp
   where yp.id = p_year_plan_id and yp.user_id = p_user_id;
  if not found then
    raise exception 'loop_plan_not_found' using errcode = '22023';
  end if;
  if not exists (select 1 from public.goals g where g.id = p_goal_id and g.user_id = p_user_id)
     or not (p_goal_id = any(v_goal_ids)) then
    raise exception 'loop_goal_not_found' using errcode = '22023';
  end if;

  insert into private.weekly_debrief_milestone_progress (
    user_id, request_id, year_plan_id, quarter_index, goal_id, local_day, summary, source_label, milestone_completed
  )
  values (
    p_user_id, p_request_id, p_year_plan_id, p_quarter_index, p_goal_id, p_local_day, v_summary, v_source, coalesce(p_milestone_completed, false)
  )
  on conflict (user_id, request_id) do nothing
  returning * into v_row;

  if v_row.id is not null then
    insert into public.audit_events (user_id, event_type, actor_type, actor_ref, object_type, object_id, metadata)
    values (
      p_user_id,
      'milestone_progress.confirmed',
      'user',
      'worker',
      'goal',
      p_goal_id::text,
      jsonb_build_object('yearPlanId', p_year_plan_id, 'quarterIndex', p_quarter_index, 'milestoneCompleted', v_row.milestone_completed)
    );
    return jsonb_build_object('progress', jsonb_build_object(
      'id', v_row.id, 'yearPlanId', v_row.year_plan_id, 'quarterIndex', v_row.quarter_index,
      'goalId', v_row.goal_id, 'localDay', v_row.local_day, 'summary', v_row.summary,
      'sourceLabel', v_row.source_label, 'milestoneCompleted', v_row.milestone_completed, 'createdAt', v_row.created_at
    ), 'replayed', false);
  end if;

  select * into v_row from private.weekly_debrief_milestone_progress
   where user_id = p_user_id and request_id = p_request_id;
  return jsonb_build_object('progress', jsonb_build_object(
    'id', v_row.id, 'yearPlanId', v_row.year_plan_id, 'quarterIndex', v_row.quarter_index,
    'goalId', v_row.goal_id, 'localDay', v_row.local_day, 'summary', v_row.summary,
    'sourceLabel', v_row.source_label, 'milestoneCompleted', v_row.milestone_completed, 'createdAt', v_row.created_at
  ), 'replayed', true);
end;
$$;

-- ---------------------------------------------------------------- F. Team delivery usefulness & minutes estimate
create or replace function private.apm_debrief_set_team_feedback(
  p_user_id uuid,
  p_action_id uuid,
  p_expected_version integer default null,
  p_marked_useful boolean default null,
  p_set_minutes boolean default false,
  p_estimated_minutes_saved integer default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_action public.actions;
  v_existing private.weekly_debrief_team_feedback;
  v_row private.weekly_debrief_team_feedback;
  v_useful boolean;
  v_minutes integer;
begin
  if p_user_id is null or p_action_id is null then
    raise exception 'loop_invalid_request' using errcode = '22023';
  end if;
  if p_set_minutes and p_estimated_minutes_saved is not null
     and (p_estimated_minutes_saved < 0 or p_estimated_minutes_saved > 600) then
    raise exception 'loop_invalid_request' using errcode = '22023';
  end if;

  select * into v_action from public.actions a
   where a.id = p_action_id and a.user_id = p_user_id;
  if not found then
    raise exception 'loop_action_not_found' using errcode = '22023';
  end if;
  if v_action.status not in ('prepared', 'verified', 'closed') then
    raise exception 'loop_action_not_eligible' using errcode = '55000';
  end if;

  select * into v_existing from private.weekly_debrief_team_feedback f
   where f.user_id = p_user_id and f.action_id = p_action_id
   for update;

  if found then
    if p_expected_version is not null and v_existing.version <> p_expected_version then
      raise exception 'loop_stale_edit' using errcode = '55000';
    end if;
    v_useful := coalesce(p_marked_useful, v_existing.marked_useful);
    v_minutes := case when p_set_minutes then p_estimated_minutes_saved else v_existing.estimated_minutes_saved end;
    update private.weekly_debrief_team_feedback
       set marked_useful = v_useful,
           marked_useful_at = case
             when v_useful and marked_useful_at is null then now()
             when not v_useful then null
             else marked_useful_at
           end,
           estimated_minutes_saved = v_minutes,
           version = version + 1,
           updated_at = now()
     where id = v_existing.id
     returning * into v_row;
  else
    if p_expected_version is not null and p_expected_version <> 0 then
      raise exception 'loop_stale_edit' using errcode = '55000';
    end if;
    v_useful := coalesce(p_marked_useful, false);
    v_minutes := case when p_set_minutes then p_estimated_minutes_saved else null end;
    insert into private.weekly_debrief_team_feedback (
      user_id, action_id, marked_useful, marked_useful_at, estimated_minutes_saved, version
    )
    values (
      p_user_id, p_action_id, v_useful, case when v_useful then now() else null end, v_minutes, 1
    )
    returning * into v_row;
  end if;

  insert into public.audit_events (user_id, event_type, actor_type, actor_ref, object_type, object_id, metadata)
  values (
    p_user_id,
    'team_delivery.feedback_saved',
    'user',
    'worker',
    'action',
    p_action_id::text,
    jsonb_build_object('markedUseful', v_row.marked_useful, 'hasEstimate', v_row.estimated_minutes_saved is not null)
  );
  return jsonb_build_object(
    'id', v_row.id,
    'actionId', v_row.action_id,
    'markedUseful', v_row.marked_useful,
    'markedUsefulAt', v_row.marked_useful_at,
    'estimatedMinutesSaved', v_row.estimated_minutes_saved,
    'version', v_row.version,
    'updatedAt', v_row.updated_at
  );
end;
$$;

-- ---------------------------------------------------------------- G. Idempotent + versioned weekly review save
create or replace function private.apm_debrief_save_review(
  p_user_id uuid,
  p_week_start date,
  p_summary jsonb,
  p_adjustment text default null,
  p_request_id uuid default null,
  p_expected_version integer default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_today date;
  v_adj text := nullif(btrim(coalesce(p_adjustment, '')), '');
  v_existing public.weekly_reviews;
  v_row public.weekly_reviews;
begin
  if p_user_id is null then
    raise exception 'loop_unauthenticated' using errcode = '42501';
  end if;
  if not private.apm_has_core_access(p_user_id) then
    raise exception 'loop_entitlement_required' using errcode = '42501';
  end if;
  v_today := private.apm_local_today(p_user_id);
  if p_week_start is null or p_week_start > v_today or p_week_start < v_today - 13
     or p_summary is null or jsonb_typeof(p_summary) <> 'object'
     or (v_adj is not null and char_length(v_adj) not between 3 and 500) then
    raise exception 'loop_invalid_request' using errcode = '22023';
  end if;

  select * into v_existing
    from public.weekly_reviews
   where user_id = p_user_id and week_start = p_week_start
   for update;

  if found then
    if p_request_id is not null and v_existing.request_id = p_request_id then
      return jsonb_build_object('review', to_jsonb(v_existing), 'replayed', true);
    end if;
    if p_expected_version is not null and v_existing.version <> p_expected_version then
      raise exception 'loop_stale_edit' using errcode = '55000';
    end if;
    update public.weekly_reviews
       set summary = p_summary,
           adjustment = v_adj,
           request_id = coalesce(p_request_id, request_id),
           version = version + 1,
           completed_at = now(),
           updated_at = now()
     where id = v_existing.id
     returning * into v_row;
  else
    if p_expected_version is not null and p_expected_version > 0 then
      raise exception 'loop_stale_edit' using errcode = '55000';
    end if;
    insert into public.weekly_reviews (user_id, week_start, summary, adjustment, request_id, version, completed_at, updated_at)
    values (p_user_id, p_week_start, p_summary, v_adj, p_request_id, 1, now(), now())
    returning * into v_row;
  end if;

  perform private.apm_loop_audit(
    p_user_id,
    'weekly_review.completed',
    'weekly_review',
    v_row.id::text,
    jsonb_build_object(
      'weekStart', p_week_start,
      'adjustment', v_row.adjustment is not null,
      'yearPlanId', p_summary->'quarterCheck'->>'yearPlanId',
      'quarterIndex', p_summary->'quarterCheck'->'quarterIndex'
    )
  );
  return jsonb_build_object('review', to_jsonb(v_row), 'replayed', false);
end;
$$;

-- ---------------------------------------------------------------- H. Service-role public wrappers
create or replace function public.apm_service_year_plan_for_date(p_user_id uuid, p_as_of date)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.apm_year_plan_for_date(p_user_id, p_as_of); $$;

create or replace function public.apm_service_debrief_read_extras(p_user_id uuid, p_as_of date)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.apm_debrief_read_extras(p_user_id, p_as_of); $$;

create or replace function public.apm_service_debrief_create_promise(
  p_user_id uuid, p_request_id uuid, p_title text, p_recipient_label text,
  p_due_at timestamptz default null, p_goal_id uuid default null, p_protected_boundary boolean default false
)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.apm_debrief_create_promise(p_user_id, p_request_id, p_title, p_recipient_label, p_due_at, p_goal_id, p_protected_boundary); $$;

create or replace function public.apm_service_debrief_confirm_promise(
  p_user_id uuid, p_commitment_id uuid, p_expected_version integer, p_owner text,
  p_recipient_label text default null, p_goal_id uuid default null, p_protected_boundary boolean default null
)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.apm_debrief_confirm_promise(p_user_id, p_commitment_id, p_expected_version, p_owner, p_recipient_label, p_goal_id, p_protected_boundary); $$;

create or replace function public.apm_service_debrief_update_promise(
  p_user_id uuid, p_commitment_id uuid, p_expected_version integer, p_outcome text,
  p_revised_due_at timestamptz default null, p_repair_note text default null, p_confirmed_repair boolean default false,
  p_goal_id uuid default null, p_recipient_label text default null
)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.apm_debrief_update_promise(p_user_id, p_commitment_id, p_expected_version, p_outcome, p_revised_due_at, p_repair_note, p_confirmed_repair, p_goal_id, p_recipient_label); $$;

create or replace function public.apm_service_debrief_confirm_milestone_progress(
  p_user_id uuid, p_request_id uuid, p_year_plan_id uuid, p_quarter_index integer, p_goal_id uuid,
  p_local_day date, p_summary text, p_source_label text, p_milestone_completed boolean default false
)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.apm_debrief_confirm_milestone_progress(p_user_id, p_request_id, p_year_plan_id, p_quarter_index, p_goal_id, p_local_day, p_summary, p_source_label, p_milestone_completed); $$;

create or replace function public.apm_service_debrief_set_team_feedback(
  p_user_id uuid, p_action_id uuid, p_expected_version integer default null,
  p_marked_useful boolean default null, p_set_minutes boolean default false, p_estimated_minutes_saved integer default null
)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.apm_debrief_set_team_feedback(p_user_id, p_action_id, p_expected_version, p_marked_useful, p_set_minutes, p_estimated_minutes_saved); $$;

create or replace function public.apm_service_debrief_save_review(
  p_user_id uuid, p_week_start date, p_summary jsonb, p_adjustment text default null,
  p_request_id uuid default null, p_expected_version integer default null
)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.apm_debrief_save_review(p_user_id, p_week_start, p_summary, p_adjustment, p_request_id, p_expected_version); $$;

revoke all on function private.apm_year_plan_for_date(uuid, date) from public, anon, authenticated;
revoke all on function private.apm_debrief_read_extras(uuid, date) from public, anon, authenticated;
revoke all on function private.apm_debrief_create_promise(uuid, uuid, text, text, timestamptz, uuid, boolean) from public, anon, authenticated;
revoke all on function private.apm_debrief_confirm_promise(uuid, uuid, integer, text, text, uuid, boolean) from public, anon, authenticated;
revoke all on function private.apm_debrief_update_promise(uuid, uuid, integer, text, timestamptz, text, boolean, uuid, text) from public, anon, authenticated;
revoke all on function private.apm_debrief_confirm_milestone_progress(uuid, uuid, uuid, integer, uuid, date, text, text, boolean) from public, anon, authenticated;
revoke all on function private.apm_debrief_set_team_feedback(uuid, uuid, integer, boolean, boolean, integer) from public, anon, authenticated;
revoke all on function private.apm_debrief_save_review(uuid, date, jsonb, text, uuid, integer) from public, anon, authenticated;

revoke all on function public.apm_service_year_plan_for_date(uuid, date) from public, anon, authenticated;
revoke all on function public.apm_service_debrief_read_extras(uuid, date) from public, anon, authenticated;
revoke all on function public.apm_service_debrief_create_promise(uuid, uuid, text, text, timestamptz, uuid, boolean) from public, anon, authenticated;
revoke all on function public.apm_service_debrief_confirm_promise(uuid, uuid, integer, text, text, uuid, boolean) from public, anon, authenticated;
revoke all on function public.apm_service_debrief_update_promise(uuid, uuid, integer, text, timestamptz, text, boolean, uuid, text) from public, anon, authenticated;
revoke all on function public.apm_service_debrief_confirm_milestone_progress(uuid, uuid, uuid, integer, uuid, date, text, text, boolean) from public, anon, authenticated;
revoke all on function public.apm_service_debrief_set_team_feedback(uuid, uuid, integer, boolean, boolean, integer) from public, anon, authenticated;
revoke all on function public.apm_service_debrief_save_review(uuid, date, jsonb, text, uuid, integer) from public, anon, authenticated;

grant execute on function private.apm_year_plan_for_date(uuid, date) to service_role;
grant execute on function private.apm_debrief_read_extras(uuid, date) to service_role;
grant execute on function private.apm_debrief_create_promise(uuid, uuid, text, text, timestamptz, uuid, boolean) to service_role;
grant execute on function private.apm_debrief_confirm_promise(uuid, uuid, integer, text, text, uuid, boolean) to service_role;
grant execute on function private.apm_debrief_update_promise(uuid, uuid, integer, text, timestamptz, text, boolean, uuid, text) to service_role;
grant execute on function private.apm_debrief_confirm_milestone_progress(uuid, uuid, uuid, integer, uuid, date, text, text, boolean) to service_role;
grant execute on function private.apm_debrief_set_team_feedback(uuid, uuid, integer, boolean, boolean, integer) to service_role;
grant execute on function private.apm_debrief_save_review(uuid, date, jsonb, text, uuid, integer) to service_role;

grant execute on function public.apm_service_year_plan_for_date(uuid, date) to service_role;
grant execute on function public.apm_service_debrief_read_extras(uuid, date) to service_role;
grant execute on function public.apm_service_debrief_create_promise(uuid, uuid, text, text, timestamptz, uuid, boolean) to service_role;
grant execute on function public.apm_service_debrief_confirm_promise(uuid, uuid, integer, text, text, uuid, boolean) to service_role;
grant execute on function public.apm_service_debrief_update_promise(uuid, uuid, integer, text, timestamptz, text, boolean, uuid, text) to service_role;
grant execute on function public.apm_service_debrief_confirm_milestone_progress(uuid, uuid, uuid, integer, uuid, date, text, text, boolean) to service_role;
grant execute on function public.apm_service_debrief_set_team_feedback(uuid, uuid, integer, boolean, boolean, integer) to service_role;
grant execute on function public.apm_service_debrief_save_review(uuid, date, jsonb, text, uuid, integer) to service_role;
