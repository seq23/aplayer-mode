-- 0122: Coaching update Part 3 — "Where your next sale comes from".
--
-- Strictly additive.
--   * Adds public.sales_focus_settings (select-only for authenticated own row; writes
--     exclusively via service_role RPC) so members must explicitly opt in for a selling role.
--     Off by default: parents, students, clinicians and non-sellers see zero sales prompts.
--   * Adds private.sales_opportunities (server-only private table, RLS enabled, service_role
--     only) for member-entered or member-confirmed buyer signals, aliases, offers, dates, and
--     optional links to own goals, commitments, Radar items, or source connections.
--   * Registers both tables in private.data_rights_tables for export and erasure.
--   * Enforces tenant ownership, idempotency on (user_id, request_id), optimistic version
--     locking, and metadata-only audit events (IDs/enums only, never user text or deal details).

-- ---------------------------------------------------------------- A. Explicit selling-role opt-in
create table if not exists public.sales_focus_settings (
  user_id uuid primary key references public.user_profiles(user_id) on delete cascade,
  enabled boolean not null default false,
  version integer not null default 1 check (version >= 1),
  updated_at timestamptz not null default now()
);

alter table public.sales_focus_settings enable row level security;
revoke all on table public.sales_focus_settings from public, anon, authenticated;
grant select on table public.sales_focus_settings to authenticated;
drop policy if exists sales_focus_settings_select_own on public.sales_focus_settings;
create policy sales_focus_settings_select_own on public.sales_focus_settings
  for select to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------- B. Confirmed sales opportunities
create table if not exists private.sales_opportunities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid,
  alias text not null check (char_length(btrim(alias)) between 1 and 120),
  relationship_kind text not null check (relationship_kind in ('existing_customer', 'prospect')),
  offer text not null check (char_length(btrim(offer)) between 1 and 160),
  status text not null default 'open' check (status in ('open', 'closed')),
  signal_type text not null check (
    signal_type in (
      'buyer_agreed_next_step',
      'buyer_requested_proposal_or_renewal',
      'explicit_buyer_interest',
      'seller_reminder',
      'unread_email',
      'social_engagement',
      'none'
    )
  ),
  latest_buyer_action text not null check (char_length(btrim(latest_buyer_action)) between 2 and 300),
  evidence_date date not null,
  next_step text check (next_step is null or char_length(btrim(next_step)) between 1 and 300),
  next_step_date date,
  goal_id uuid references public.goals(id) on delete set null,
  source_kind text not null default 'member_entered' check (
    source_kind in ('member_entered', 'radar_confirmed', 'commitment_confirmed')
  ),
  linked_radar_item_id text check (
    linked_radar_item_id is null or char_length(btrim(linked_radar_item_id)) between 1 and 200
  ),
  linked_commitment_id uuid references public.commitments(id) on delete set null,
  linked_source_connection_id uuid references public.integration_connections(id) on delete set null,
  source_label text not null default 'your confirmed opportunity records' check (
    char_length(btrim(source_label)) between 1 and 140
  ),
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sales_opp_agreed_date_required check (
    signal_type <> 'buyer_agreed_next_step' or next_step_date is not null
  )
);

create unique index if not exists sales_opportunities_user_request_uidx
  on private.sales_opportunities (user_id, request_id)
  where request_id is not null;

create index if not exists sales_opportunities_user_lookup_idx
  on private.sales_opportunities (user_id, status, created_at asc);

alter table private.sales_opportunities enable row level security;
revoke all on table private.sales_opportunities from public, anon, authenticated;
drop policy if exists sales_opportunities_server_only on private.sales_opportunities;
create policy sales_opportunities_server_only on private.sales_opportunities
  for all to service_role using (true) with check (true);

insert into private.data_rights_tables (table_schema, table_name, user_column, redact_columns)
values
  ('public', 'sales_focus_settings', 'user_id', array[]::text[]),
  ('private', 'sales_opportunities', 'user_id', array[]::text[])
on conflict do nothing;

-- ---------------------------------------------------------------- C. JSON helper
create or replace function private.apm_sales_opportunity_json(p_row private.sales_opportunities)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', p_row.id,
    'userId', p_row.user_id,
    'alias', p_row.alias,
    'relationshipKind', p_row.relationship_kind,
    'offer', p_row.offer,
    'status', p_row.status,
    'signalType', p_row.signal_type,
    'latestBuyerAction', p_row.latest_buyer_action,
    'evidenceDate', p_row.evidence_date::text,
    'nextStep', p_row.next_step,
    'nextStepDate', p_row.next_step_date::text,
    'goalId', p_row.goal_id,
    'sourceKind', p_row.source_kind,
    'linkedRadarItemId', p_row.linked_radar_item_id,
    'linkedCommitmentId', p_row.linked_commitment_id,
    'linkedSourceConnectionId', p_row.linked_source_connection_id,
    'sourceLabel', p_row.source_label,
    'version', p_row.version,
    'createdAt', p_row.created_at,
    'updatedAt', p_row.updated_at
  ));
$$;
revoke all on function private.apm_sales_opportunity_json(private.sales_opportunities) from public, anon, authenticated;

-- ---------------------------------------------------------------- D. Read settings + opportunities
create or replace function private.apm_next_sale_read(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_enabled boolean := false;
  v_version integer := 0;
  v_opps jsonb := '[]'::jsonb;
begin
  if p_user_id is null then
    raise exception 'loop_invalid_request' using errcode = '22023';
  end if;
  select s.enabled, s.version into v_enabled, v_version
    from public.sales_focus_settings s
   where s.user_id = p_user_id;
  v_enabled := coalesce(v_enabled, false);
  v_version := coalesce(v_version, 0);

  if v_enabled then
    select coalesce(jsonb_agg(private.apm_sales_opportunity_json(o) order by o.created_at asc, o.id asc), '[]'::jsonb)
      into v_opps
      from private.sales_opportunities o
     where o.user_id = p_user_id;
  end if;

  return jsonb_build_object(
    'enabled', v_enabled,
    'settingsVersion', v_version,
    'opportunities', v_opps
  );
end;
$$;

create or replace function public.apm_service_next_sale_read(p_user_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select private.apm_next_sale_read(p_user_id); $$;

-- ---------------------------------------------------------------- E. Enable / disable selling role
create or replace function private.apm_next_sale_set_enabled(
  p_user_id uuid,
  p_enabled boolean
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.sales_focus_settings;
begin
  if p_user_id is null or p_enabled is null then
    raise exception 'loop_invalid_request' using errcode = '22023';
  end if;
  if not exists (select 1 from public.user_profiles p where p.user_id = p_user_id) then
    raise exception 'loop_invalid_request' using errcode = '22023';
  end if;

  insert into public.sales_focus_settings (user_id, enabled, version, updated_at)
  values (p_user_id, p_enabled, 1, now())
  on conflict (user_id) do update
    set enabled = excluded.enabled,
        version = public.sales_focus_settings.version + 1,
        updated_at = now()
  returning * into v_row;

  insert into public.audit_events (user_id, event_type, actor_type, actor_ref, object_type, object_id, metadata)
  values (
    p_user_id,
    'next_sale.settings_updated',
    'user',
    'worker',
    'sales_focus_settings',
    p_user_id::text,
    jsonb_build_object('enabled', v_row.enabled, 'version', v_row.version)
  );

  return jsonb_build_object(
    'enabled', v_row.enabled,
    'version', v_row.version,
    'updatedAt', v_row.updated_at
  );
end;
$$;

create or replace function public.apm_service_next_sale_set_enabled(
  p_user_id uuid,
  p_enabled boolean
)
returns jsonb
language sql
volatile
security invoker
set search_path = ''
as $$ select private.apm_next_sale_set_enabled(p_user_id, p_enabled); $$;

-- ---------------------------------------------------------------- F. Cross-account reference validator
create or replace function private.apm_next_sale_check_refs(
  p_user_id uuid,
  p_goal_id uuid,
  p_linked_commitment_id uuid,
  p_linked_source_connection_id uuid,
  p_linked_radar_item_id text
)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_goal_id is not null then
    if not exists (select 1 from public.goals g where g.id = p_goal_id and g.user_id = p_user_id) then
      raise exception 'loop_goal_not_found' using errcode = '22023';
    end if;
  end if;
  if p_linked_commitment_id is not null then
    if not exists (select 1 from public.commitments c where c.id = p_linked_commitment_id and c.user_id = p_user_id) then
      raise exception 'loop_commitment_not_found' using errcode = '22023';
    end if;
  end if;
  if p_linked_source_connection_id is not null then
    if not exists (select 1 from public.integration_connections ic where ic.id = p_linked_source_connection_id and ic.user_id = p_user_id) then
      raise exception 'loop_invalid_request' using errcode = '22023';
    end if;
  end if;
  if p_linked_radar_item_id is not null
     and p_linked_radar_item_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    if exists (select 1 from public.radar_items r where r.id = p_linked_radar_item_id::uuid and r.user_id <> p_user_id) then
      raise exception 'loop_invalid_request' using errcode = '22023';
    end if;
  end if;
end;
$$;
revoke all on function private.apm_next_sale_check_refs(uuid, uuid, uuid, uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- G. Create opportunity (idempotent)
create or replace function private.apm_next_sale_create_opportunity(
  p_user_id uuid,
  p_request_id uuid,
  p_alias text,
  p_relationship_kind text,
  p_offer text,
  p_status text,
  p_signal_type text,
  p_latest_buyer_action text,
  p_evidence_date date,
  p_next_step text default null,
  p_next_step_date date default null,
  p_goal_id uuid default null,
  p_source_kind text default 'member_entered',
  p_linked_radar_item_id text default null,
  p_linked_commitment_id uuid default null,
  p_linked_source_connection_id uuid default null,
  p_source_label text default 'your confirmed opportunity records'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_alias text := btrim(coalesce(p_alias, ''));
  v_offer text := btrim(coalesce(p_offer, ''));
  v_action text := btrim(coalesce(p_latest_buyer_action, ''));
  v_next_step text := nullif(btrim(coalesce(p_next_step, '')), '');
  v_source_label text := coalesce(nullif(btrim(coalesce(p_source_label, '')), ''), 'your confirmed opportunity records');
  v_radar_id text := nullif(btrim(coalesce(p_linked_radar_item_id, '')), '');
  v_enabled boolean := false;
  v_row private.sales_opportunities;
begin
  if p_user_id is null or p_request_id is null or p_evidence_date is null then
    raise exception 'loop_invalid_request' using errcode = '22023';
  end if;
  select enabled into v_enabled from public.sales_focus_settings where user_id = p_user_id;
  if coalesce(v_enabled, false) is not true then
    raise exception 'loop_sales_role_not_enabled' using errcode = '42501';
  end if;
  if char_length(v_alias) not between 1 and 120
     or char_length(v_offer) not between 1 and 160
     or char_length(v_action) not between 2 and 300
     or (v_next_step is not null and char_length(v_next_step) > 300)
     or char_length(v_source_label) > 140
     or (p_signal_type = 'buyer_agreed_next_step' and p_next_step_date is null) then
    raise exception 'loop_invalid_request' using errcode = '22023';
  end if;

  perform private.apm_next_sale_check_refs(
    p_user_id, p_goal_id, p_linked_commitment_id, p_linked_source_connection_id, v_radar_id
  );

  insert into private.sales_opportunities (
    user_id, request_id, alias, relationship_kind, offer, status, signal_type,
    latest_buyer_action, evidence_date, next_step, next_step_date, goal_id,
    source_kind, linked_radar_item_id, linked_commitment_id, linked_source_connection_id, source_label
  )
  values (
    p_user_id, p_request_id, v_alias, p_relationship_kind, v_offer, coalesce(p_status, 'open'), p_signal_type,
    v_action, p_evidence_date, v_next_step, p_next_step_date, p_goal_id,
    coalesce(p_source_kind, 'member_entered'), v_radar_id, p_linked_commitment_id, p_linked_source_connection_id, v_source_label
  )
  on conflict (user_id, request_id) where request_id is not null do nothing
  returning * into v_row;

  if v_row.id is not null then
    insert into public.audit_events (user_id, event_type, actor_type, actor_ref, object_type, object_id, metadata)
    values (
      p_user_id,
      'next_sale.opportunity_created',
      'user',
      'worker',
      'sales_opportunity',
      v_row.id::text,
      jsonb_build_object(
        'relationshipKind', v_row.relationship_kind,
        'signalType', v_row.signal_type,
        'status', v_row.status,
        'sourceKind', v_row.source_kind,
        'hasGoal', v_row.goal_id is not null,
        'hasLinkedCommitment', v_row.linked_commitment_id is not null,
        'hasLinkedRadar', v_row.linked_radar_item_id is not null
      )
    );
    return jsonb_build_object('opportunity', private.apm_sales_opportunity_json(v_row), 'replayed', false);
  end if;

  select * into v_row
    from private.sales_opportunities
   where user_id = p_user_id and request_id = p_request_id;
  if v_row.alias <> v_alias or v_row.offer <> v_offer or v_row.evidence_date <> p_evidence_date or v_row.signal_type <> p_signal_type then
    raise exception 'loop_request_reused' using errcode = '22023';
  end if;
  return jsonb_build_object('opportunity', private.apm_sales_opportunity_json(v_row), 'replayed', true);
end;
$$;

create or replace function public.apm_service_next_sale_create_opportunity(
  p_user_id uuid,
  p_request_id uuid,
  p_alias text,
  p_relationship_kind text,
  p_offer text,
  p_status text,
  p_signal_type text,
  p_latest_buyer_action text,
  p_evidence_date date,
  p_next_step text default null,
  p_next_step_date date default null,
  p_goal_id uuid default null,
  p_source_kind text default 'member_entered',
  p_linked_radar_item_id text default null,
  p_linked_commitment_id uuid default null,
  p_linked_source_connection_id uuid default null,
  p_source_label text default 'your confirmed opportunity records'
)
returns jsonb
language sql
volatile
security invoker
set search_path = ''
as $$
  select private.apm_next_sale_create_opportunity(
    p_user_id, p_request_id, p_alias, p_relationship_kind, p_offer, p_status, p_signal_type,
    p_latest_buyer_action, p_evidence_date, p_next_step, p_next_step_date, p_goal_id,
    p_source_kind, p_linked_radar_item_id, p_linked_commitment_id, p_linked_source_connection_id, p_source_label
  );
$$;

-- ---------------------------------------------------------------- H. Update opportunity (optimistic lock)
create or replace function private.apm_next_sale_update_opportunity(
  p_user_id uuid,
  p_opportunity_id uuid,
  p_expected_version integer,
  p_alias text,
  p_relationship_kind text,
  p_offer text,
  p_status text,
  p_signal_type text,
  p_latest_buyer_action text,
  p_evidence_date date,
  p_next_step text default null,
  p_next_step_date date default null,
  p_goal_id uuid default null,
  p_source_kind text default 'member_entered',
  p_linked_radar_item_id text default null,
  p_linked_commitment_id uuid default null,
  p_linked_source_connection_id uuid default null,
  p_source_label text default 'your confirmed opportunity records'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_alias text := btrim(coalesce(p_alias, ''));
  v_offer text := btrim(coalesce(p_offer, ''));
  v_action text := btrim(coalesce(p_latest_buyer_action, ''));
  v_next_step text := nullif(btrim(coalesce(p_next_step, '')), '');
  v_source_label text := coalesce(nullif(btrim(coalesce(p_source_label, '')), ''), 'your confirmed opportunity records');
  v_radar_id text := nullif(btrim(coalesce(p_linked_radar_item_id, '')), '');
  v_enabled boolean := false;
  v_existing private.sales_opportunities;
  v_row private.sales_opportunities;
begin
  if p_user_id is null or p_opportunity_id is null or p_evidence_date is null then
    raise exception 'loop_invalid_request' using errcode = '22023';
  end if;
  select enabled into v_enabled from public.sales_focus_settings where user_id = p_user_id;
  if coalesce(v_enabled, false) is not true then
    raise exception 'loop_sales_role_not_enabled' using errcode = '42501';
  end if;

  select * into v_existing
    from private.sales_opportunities
   where id = p_opportunity_id and user_id = p_user_id
   for update;
  if not found then
    raise exception 'loop_opportunity_not_found' using errcode = '22023';
  end if;
  if p_expected_version is not null and v_existing.version <> p_expected_version then
    raise exception 'loop_stale_edit' using errcode = '22023';
  end if;

  if char_length(v_alias) not between 1 and 120
     or char_length(v_offer) not between 1 and 160
     or char_length(v_action) not between 2 and 300
     or (v_next_step is not null and char_length(v_next_step) > 300)
     or char_length(v_source_label) > 140
     or (p_signal_type = 'buyer_agreed_next_step' and p_next_step_date is null) then
    raise exception 'loop_invalid_request' using errcode = '22023';
  end if;

  perform private.apm_next_sale_check_refs(
    p_user_id, p_goal_id, p_linked_commitment_id, p_linked_source_connection_id, v_radar_id
  );

  update private.sales_opportunities
     set alias = v_alias,
         relationship_kind = p_relationship_kind,
         offer = v_offer,
         status = p_status,
         signal_type = p_signal_type,
         latest_buyer_action = v_action,
         evidence_date = p_evidence_date,
         next_step = v_next_step,
         next_step_date = p_next_step_date,
         goal_id = p_goal_id,
         source_kind = coalesce(p_source_kind, 'member_entered'),
         linked_radar_item_id = v_radar_id,
         linked_commitment_id = p_linked_commitment_id,
         linked_source_connection_id = p_linked_source_connection_id,
         source_label = v_source_label,
         version = version + 1,
         updated_at = now()
   where id = p_opportunity_id and user_id = p_user_id
   returning * into v_row;

  insert into public.audit_events (user_id, event_type, actor_type, actor_ref, object_type, object_id, metadata)
  values (
    p_user_id,
    'next_sale.opportunity_updated',
    'user',
    'worker',
    'sales_opportunity',
    v_row.id::text,
    jsonb_build_object(
      'relationshipKind', v_row.relationship_kind,
      'signalType', v_row.signal_type,
      'status', v_row.status,
      'sourceKind', v_row.source_kind,
      'version', v_row.version
    )
  );

  return jsonb_build_object('opportunity', private.apm_sales_opportunity_json(v_row));
end;
$$;

create or replace function public.apm_service_next_sale_update_opportunity(
  p_user_id uuid,
  p_opportunity_id uuid,
  p_expected_version integer,
  p_alias text,
  p_relationship_kind text,
  p_offer text,
  p_status text,
  p_signal_type text,
  p_latest_buyer_action text,
  p_evidence_date date,
  p_next_step text default null,
  p_next_step_date date default null,
  p_goal_id uuid default null,
  p_source_kind text default 'member_entered',
  p_linked_radar_item_id text default null,
  p_linked_commitment_id uuid default null,
  p_linked_source_connection_id uuid default null,
  p_source_label text default 'your confirmed opportunity records'
)
returns jsonb
language sql
volatile
security invoker
set search_path = ''
as $$
  select private.apm_next_sale_update_opportunity(
    p_user_id, p_opportunity_id, p_expected_version, p_alias, p_relationship_kind, p_offer, p_status, p_signal_type,
    p_latest_buyer_action, p_evidence_date, p_next_step, p_next_step_date, p_goal_id,
    p_source_kind, p_linked_radar_item_id, p_linked_commitment_id, p_linked_source_connection_id, p_source_label
  );
$$;

-- ---------------------------------------------------------------- I. Delete opportunity
create or replace function private.apm_next_sale_delete_opportunity(
  p_user_id uuid,
  p_opportunity_id uuid
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_deleted uuid;
begin
  if p_user_id is null or p_opportunity_id is null then
    raise exception 'loop_invalid_request' using errcode = '22023';
  end if;
  delete from private.sales_opportunities
   where id = p_opportunity_id and user_id = p_user_id
   returning id into v_deleted;
  if v_deleted is null then
    raise exception 'loop_opportunity_not_found' using errcode = '22023';
  end if;

  insert into public.audit_events (user_id, event_type, actor_type, actor_ref, object_type, object_id, metadata)
  values (
    p_user_id,
    'next_sale.opportunity_deleted',
    'user',
    'worker',
    'sales_opportunity',
    v_deleted::text,
    '{}'::jsonb
  );

  return jsonb_build_object('deleted', true, 'id', v_deleted);
end;
$$;

create or replace function public.apm_service_next_sale_delete_opportunity(
  p_user_id uuid,
  p_opportunity_id uuid
)
returns jsonb
language sql
volatile
security invoker
set search_path = ''
as $$ select private.apm_next_sale_delete_opportunity(p_user_id, p_opportunity_id); $$;

-- ---------------------------------------------------------------- J. Lock every RPC to service_role only
revoke all on function private.apm_next_sale_read(uuid) from public, anon, authenticated;
revoke all on function public.apm_service_next_sale_read(uuid) from public, anon, authenticated;
grant execute on function private.apm_next_sale_read(uuid) to service_role;
grant execute on function public.apm_service_next_sale_read(uuid) to service_role;

revoke all on function private.apm_next_sale_set_enabled(uuid, boolean) from public, anon, authenticated;
revoke all on function public.apm_service_next_sale_set_enabled(uuid, boolean) from public, anon, authenticated;
grant execute on function private.apm_next_sale_set_enabled(uuid, boolean) to service_role;
grant execute on function public.apm_service_next_sale_set_enabled(uuid, boolean) to service_role;

revoke all on function private.apm_next_sale_create_opportunity(uuid, uuid, text, text, text, text, text, text, date, text, date, uuid, text, text, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.apm_service_next_sale_create_opportunity(uuid, uuid, text, text, text, text, text, text, date, text, date, uuid, text, text, uuid, uuid, text) from public, anon, authenticated;
grant execute on function private.apm_next_sale_create_opportunity(uuid, uuid, text, text, text, text, text, text, date, text, date, uuid, text, text, uuid, uuid, text) to service_role;
grant execute on function public.apm_service_next_sale_create_opportunity(uuid, uuid, text, text, text, text, text, text, date, text, date, uuid, text, text, uuid, uuid, text) to service_role;

revoke all on function private.apm_next_sale_update_opportunity(uuid, uuid, integer, text, text, text, text, text, text, date, text, date, uuid, text, text, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.apm_service_next_sale_update_opportunity(uuid, uuid, integer, text, text, text, text, text, text, date, text, date, uuid, text, text, uuid, uuid, text) from public, anon, authenticated;
grant execute on function private.apm_next_sale_update_opportunity(uuid, uuid, integer, text, text, text, text, text, text, date, text, date, uuid, text, text, uuid, uuid, text) to service_role;
grant execute on function public.apm_service_next_sale_update_opportunity(uuid, uuid, integer, text, text, text, text, text, text, date, text, date, uuid, text, text, uuid, uuid, text) to service_role;

revoke all on function private.apm_next_sale_delete_opportunity(uuid, uuid) from public, anon, authenticated;
revoke all on function public.apm_service_next_sale_delete_opportunity(uuid, uuid) from public, anon, authenticated;
grant execute on function private.apm_next_sale_delete_opportunity(uuid, uuid) to service_role;
grant execute on function public.apm_service_next_sale_delete_opportunity(uuid, uuid) to service_role;
