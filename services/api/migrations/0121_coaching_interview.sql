-- Confirmed interview facts are separate from the resumable draft and from provider context.
create table public.coaching_interviews (
  user_id uuid primary key references public.user_profiles(user_id) on delete cascade,
  context jsonb not null,
  updated_at timestamptz not null default now(),
  constraint coaching_interview_shape check (
    jsonb_typeof(context) = 'object'
    and context ?& array['business', 'fields']
    and (context - 'business' - 'fields') = '{}'::jsonb
    and jsonb_typeof(context->'business') = 'boolean'
    and jsonb_typeof(context->'fields') = 'object'
    and ((context->'fields') - array['offer','buyers','outcome','constraint','time','boundary']) = '{}'::jsonb
    and (context->'business' = 'true'::jsonb or not ((context->'fields') ?| array['offer','buyers']))
    and octet_length(context::text) <= 4200
  )
);
alter table public.coaching_interviews enable row level security;
revoke all on public.coaching_interviews from anon, authenticated;
grant select on public.coaching_interviews to authenticated;
create policy coaching_interview_select_own on public.coaching_interviews
  for select to authenticated using ((select auth.uid()) = user_id);

insert into private.data_rights_tables (table_schema, table_name, user_column, redact_columns)
values ('public', 'coaching_interviews', 'user_id', '{}');

create function private.apm_check_coaching_interview(p_context jsonb)
returns void language plpgsql immutable set search_path = ''
as $$
begin
  if jsonb_typeof(p_context->'fields') is distinct from 'object' or exists (
    select 1 from jsonb_each(p_context->'fields') as f(key, value)
    where jsonb_typeof(f.value) <> 'string'
       or char_length(f.value #>> '{}') not between 3 and 160
       or (f.value #>> '{}') ~* '[@\r\n]|https?://|www[.]|([0-9][[:blank:]().+-]*){7}'
  ) then
    raise exception 'invalid_coaching_interview' using errcode = '22023';
  end if;
end;
$$;
revoke all on function private.apm_check_coaching_interview(jsonb) from public, anon, authenticated;

-- A first-run install and its confirmed facts commit together. An install replay or a
-- second setup cannot replace a later coaching-settings edit.
create function private.apm_install_coaching_interview(p_payload jsonb)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_context jsonb := p_payload->'coaching_interview';
begin
  if v_uid is null then raise exception 'unauthorized' using errcode = '42501'; end if;
  if v_context is not null then
    if not exists (select 1 from public.consent_records where user_id = v_uid and kind = 'age_18_plus') then
      raise exception 'age_confirmation_required' using errcode = '42501';
    end if;
    perform private.apm_check_coaching_interview(v_context);
  end if;
  perform private.apm_save_methodology_intake(p_payload - 'coaching_interview');
  if v_context is not null then
    insert into public.coaching_interviews(user_id, context) values (v_uid, v_context)
    on conflict (user_id) do nothing;
  end if;
end;
$$;

create or replace function public.apm_save_methodology_intake(p_payload jsonb)
returns void language sql volatile security invoker set search_path = ''
as $$ select private.apm_install_coaching_interview(p_payload); $$;
revoke all on function private.apm_install_coaching_interview(jsonb) from public, anon;
grant execute on function private.apm_install_coaching_interview(jsonb) to authenticated;

-- Serialize first edits and repeat saves for this owner only. Accept a retry of the
-- same context, but prevent a stale device from replacing a different saved edit.
create function private.apm_edit_coaching_interview(p_context jsonb, p_base jsonb)
returns boolean language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_current jsonb;
begin
  if v_uid is null then raise exception 'unauthorized' using errcode = '42501'; end if;
  if not exists (select 1 from public.consent_records where user_id = v_uid and kind = 'age_18_plus') then
    raise exception 'age_confirmation_required' using errcode = '42501';
  end if;
  perform private.apm_check_coaching_interview(p_context);
  perform 1 from public.user_profiles where user_id = v_uid for update;
  select context into v_current from public.coaching_interviews where user_id = v_uid;
  if v_current = p_context then return true; end if;
  if v_current is distinct from p_base then return false; end if;
  insert into public.coaching_interviews(user_id, context) values (v_uid, p_context)
  on conflict (user_id) do update set context = excluded.context, updated_at = now();
  insert into public.audit_events(user_id, event_type, actor_type, object_type, object_id)
  values (v_uid, 'coaching_interview.confirmed', 'user', 'coaching_interview', v_uid::text);
  return true;
end;
$$;

create function public.apm_edit_coaching_interview(p_context jsonb, p_base jsonb)
returns boolean language sql volatile security invoker set search_path = ''
as $$ select private.apm_edit_coaching_interview(p_context, p_base); $$;
revoke all on function private.apm_edit_coaching_interview(jsonb,jsonb) from public, anon;
grant execute on function private.apm_edit_coaching_interview(jsonb,jsonb) to authenticated;
revoke all on function public.apm_edit_coaching_interview(jsonb,jsonb) from public, anon;
grant execute on function public.apm_edit_coaching_interview(jsonb,jsonb) to authenticated;

-- Check the age on read and before merging a device write, independent of the cron.
create function private.apm_intake_draft_fresh(p_draft public.intake_drafts, p_now timestamptz)
returns boolean language sql immutable set search_path = ''
as $$
  select case when p_draft.status = 'installed' then p_draft.installed_at
              else least(p_draft.updated_at, coalesce(p_draft.client_updated_at, p_draft.updated_at))
         end > p_now - interval '30 days'
$$;
revoke all on function private.apm_intake_draft_fresh(public.intake_drafts,timestamptz) from public, anon;
grant execute on function private.apm_intake_draft_fresh(public.intake_drafts,timestamptz) to authenticated;
alter policy intake_drafts_select_own on public.intake_drafts using (
  (select auth.uid()) = user_id and private.apm_intake_draft_fresh(intake_drafts, now())
);

create or replace function private.apm_get_intake_draft()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select private.apm_intake_draft_json(d) from public.intake_drafts d
  where user_id = auth.uid() and private.apm_intake_draft_fresh(d, now())
$$;

create function private.apm_save_current_intake_draft(p_draft jsonb)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_saved jsonb;
  v_row public.intake_drafts;
begin
  if v_uid is null then raise exception 'unauthorized' using errcode = '42501'; end if;
  perform private.apm_intake_check_draft(p_draft);
  if (p_draft->>'updatedAt')::numeric <= extract(epoch from now() - interval '30 days') * 1000 then
    return private.apm_get_intake_draft();
  end if;
  -- Serialize initial writes as well as updates. The original draft RPC locks an existing row.
  perform 1 from public.user_profiles where user_id = v_uid for update;
  delete from public.intake_drafts d where user_id = v_uid and not private.apm_intake_draft_fresh(d, now());
  v_saved := private.apm_save_intake_draft(p_draft);
  if v_saved->>'status' = 'installed' and coalesce(v_saved->'answers'->>'_ce_base', '') <> '' then
    update public.intake_drafts set status = 'pending_edit' where user_id = v_uid returning * into v_row;
    return private.apm_intake_draft_json(v_row);
  end if;
  return v_saved;
end;
$$;
create or replace function public.apm_save_intake_draft(p_draft jsonb)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.apm_save_current_intake_draft(p_draft); $$;
revoke all on function private.apm_save_intake_draft(jsonb) from authenticated;
revoke all on function private.apm_save_current_intake_draft(jsonb) from public, anon;
grant execute on function private.apm_save_current_intake_draft(jsonb) to authenticated;

create or replace function public.apm_service_merge_anonymous_draft(p_from uuid, p_to uuid)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
begin
  delete from public.intake_drafts d where user_id in (p_from, p_to) and not private.apm_intake_draft_fresh(d, now());
  return private.apm_service_merge_anonymous_draft(p_from, p_to);
end;
$$;

create or replace function private.apm_service_intake_maintenance(p_now timestamptz)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_deleted integer;
  v_stale jsonb;
begin
  delete from public.intake_drafts d where not private.apm_intake_draft_fresh(d, p_now);
  get diagnostics v_deleted = row_count;
  select coalesce(jsonb_agg(u.id), '[]'::jsonb) into v_stale from (
    select au.id from auth.users au
    where coalesce(au.is_anonymous, false)
      and coalesce(au.last_sign_in_at, au.created_at) < p_now - interval '30 days'
      and not exists (select 1 from public.intake_drafts d where d.user_id = au.id)
      and not exists (select 1 from public.personal_os p where p.user_id = au.id and p.updated_at >= p_now - interval '30 days')
    order by au.created_at
    limit 500
  ) u;
  return jsonb_build_object('deletedDrafts', v_deleted, 'staleAnonymous', v_stale);
end;
$$;
