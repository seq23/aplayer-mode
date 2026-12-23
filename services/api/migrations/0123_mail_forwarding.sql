-- 0123: Gmail by forwarding (hand-forward only). Strictly additive; switched off by MAIL_FORWARDING_INGEST.
-- Server-only tables: row security on, no client grant, no client policy. The Worker reads and writes them
-- with the service credential for the signed-in (or address-matched) user id only.
-- No table here holds a subject, a sender or any mail text.
create table if not exists public.mail_forwarding_addresses (
  user_id uuid primary key references auth.users(id) on delete cascade,
  lookup_hash text not null unique,
  address_ciphertext text not null,
  address_iv text not null,
  paused_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.mail_forwarding_mailboxes (
  user_id uuid not null references auth.users(id) on delete cascade,
  mailbox_hash text not null,
  address_ciphertext text not null,
  address_iv text not null,
  confirmed_at timestamptz not null default now(),
  primary key (user_id, mailbox_hash)
);
create table if not exists public.mail_forwarding_receipts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  message_hash text,
  outcome text not null check (outcome in ('admitted','processing','done','retry','duplicate','refused_size','refused_limit',
    'refused_format','refused_sender','refused_plan','dropped_safety','dropped_empty','dropped_failed')),
  created_at timestamptz not null default now()
);
create index if not exists mail_forwarding_receipts_user_idx on public.mail_forwarding_receipts (user_id, created_at);
create index if not exists mail_forwarding_receipts_age_idx on public.mail_forwarding_receipts (created_at);
create table if not exists public.mail_forwarding_subscription_facts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source_ref text not null,
  service text not null check (char_length(service) between 1 and 100),
  amount numeric(12,2) not null check (amount >= 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  cadence text not null check (cadence in ('weekly','monthly','quarterly','yearly','unknown')),
  charged_on date not null,
  created_at timestamptz not null default now(),
  unique (user_id, source_ref, service)
);
alter table public.mail_forwarding_addresses enable row level security;
revoke all on table public.mail_forwarding_addresses from public, anon, authenticated;
grant select, insert, update, delete on table public.mail_forwarding_addresses to service_role;
alter table public.mail_forwarding_mailboxes enable row level security;
revoke all on table public.mail_forwarding_mailboxes from public, anon, authenticated;
grant select, insert, update, delete on table public.mail_forwarding_mailboxes to service_role;
alter table public.mail_forwarding_receipts enable row level security;
revoke all on table public.mail_forwarding_receipts from public, anon, authenticated;
grant select, insert, update, delete on table public.mail_forwarding_receipts to service_role;
alter table public.mail_forwarding_subscription_facts enable row level security;
revoke all on table public.mail_forwarding_subscription_facts from public, anon, authenticated;
grant select, insert, update, delete on table public.mail_forwarding_subscription_facts to service_role;

insert into private.data_rights_tables (table_schema, table_name, user_column, redact_columns)
values
  ('public', 'mail_forwarding_addresses', 'user_id', array['lookup_hash','address_ciphertext','address_iv']),
  ('public', 'mail_forwarding_mailboxes', 'user_id', array['mailbox_hash','address_ciphertext','address_iv']),
  ('public', 'mail_forwarding_receipts', 'user_id', array['message_hash']),
  ('public', 'mail_forwarding_subscription_facts', 'user_id', array[]::text[])
on conflict do nothing;

-- Deletes what came in by forwarding. Commitments already on the member's list stay.
create or replace function public.apm_service_mail_forwarding_wipe(p_user_id uuid)
returns void language sql security definer set search_path = '' as $$
  delete from public.mail_forwarding_subscription_facts where user_id = p_user_id;
  delete from public.message_signals where user_id = p_user_id and provider = 'google'
    and connection_id is null and external_message_id like 'fwd:%';
$$;

create or replace function public.apm_service_mail_forwarding_off(p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.mail_forwarding_addresses where user_id = p_user_id;
  delete from public.mail_forwarding_mailboxes where user_id = p_user_id;
  perform public.apm_service_mail_forwarding_wipe(p_user_id);
  insert into public.audit_events (user_id, event_type, actor_type, actor_ref, metadata)
  values (p_user_id, 'mail_forwarding.off', 'user', 'worker', '{}'::jsonb);
end $$;

-- Turn on, or (p_new) replace the address so the old one is dead at once. Also lifts a pause.
create or replace function public.apm_service_mail_forwarding_on(
  p_user_id uuid, p_lookup_hash text, p_ciphertext text, p_iv text,
  p_mailbox_hash text, p_mailbox_ciphertext text, p_mailbox_iv text, p_new boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from auth.users u where u.id = p_user_id and to_jsonb(u)->>'email_confirmed_at' is not null) then
    raise exception 'mail_forwarding_email_unconfirmed' using errcode = '42501';
  end if;
  insert into public.mail_forwarding_addresses as a (user_id, lookup_hash, address_ciphertext, address_iv)
  values (p_user_id, p_lookup_hash, p_ciphertext, p_iv)
  on conflict (user_id) do update set
    lookup_hash = case when p_new then excluded.lookup_hash else a.lookup_hash end,
    address_ciphertext = case when p_new then excluded.address_ciphertext else a.address_ciphertext end,
    address_iv = case when p_new then excluded.address_iv else a.address_iv end,
    paused_at = null;
  delete from public.mail_forwarding_mailboxes where user_id = p_user_id;
  insert into public.mail_forwarding_mailboxes (user_id, mailbox_hash, address_ciphertext, address_iv)
  values (p_user_id, p_mailbox_hash, p_mailbox_ciphertext, p_mailbox_iv);
  insert into public.audit_events (user_id, event_type, actor_type, actor_ref, metadata)
  values (p_user_id, 'mail_forwarding.on', 'user', 'worker', jsonb_build_object('newAddress', p_new));
end $$;

-- The door. Runs before the message is read: known, live, under every limit.
create or replace function public.apm_service_mail_forwarding_admit(p_lookup_hash text, p_raw_size bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_address public.mail_forwarding_addresses;
  v_outcome text := 'admitted';
  v_receipt uuid;
begin
  select * into v_address from public.mail_forwarding_addresses where lookup_hash = p_lookup_hash for update;
  if not found or v_address.paused_at is not null
     or exists (select 1 from public.data_rights_jobs j where j.user_id = v_address.user_id
                and j.job_type = 'delete' and j.status in ('requested','processing')) then
    return jsonb_build_object('outcome', 'closed');
  end if;
  if (select count(*) from public.mail_forwarding_receipts r where r.user_id = v_address.user_id
        and r.outcome <> 'refused_limit' and r.created_at > now() - interval '10 minutes') >= 10
     or (select count(*) from public.mail_forwarding_receipts r where r.user_id = v_address.user_id
        and r.outcome <> 'refused_limit' and r.created_at > now() - interval '24 hours') >= 50
     or (select count(*) from public.mail_forwarding_receipts r where r.outcome <> 'refused_limit'
        and r.created_at > now() - interval '24 hours') >= 2000 then
    -- A flood cannot grow the table without end.
    if (select count(*) from public.mail_forwarding_receipts r where r.user_id = v_address.user_id
          and r.outcome = 'refused_limit' and r.created_at > now() - interval '24 hours') < 500 then
      insert into public.mail_forwarding_receipts (user_id, outcome) values (v_address.user_id, 'refused_limit');
    end if;
    return jsonb_build_object('outcome', 'refused_limit');
  end if;
  if p_raw_size is null or p_raw_size > 1048576 then v_outcome := 'refused_size'; end if;
  insert into public.mail_forwarding_receipts (user_id, outcome) values (v_address.user_id, v_outcome) returning id into v_receipt;
  return jsonb_build_object('outcome', v_outcome, 'userId', v_address.user_id, 'receiptId', v_receipt);
end $$;

-- Repeats by Message-ID. 'new' = first try, 'last' = the one retry, 'duplicate' = nothing to do.
create or replace function public.apm_service_mail_forwarding_claim(p_receipt_id uuid, p_message_hash text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
  v_answer text := 'new';
begin
  select user_id into v_user from public.mail_forwarding_receipts where id = p_receipt_id;
  if v_user is null or p_message_hash is null then raise exception 'mail_forwarding_no_receipt'; end if;
  perform 1 from public.mail_forwarding_addresses where user_id = v_user for update;
  if exists (select 1 from public.mail_forwarding_receipts r where r.user_id = v_user and r.message_hash = p_message_hash
      and (r.outcome in ('done','dropped_safety','dropped_empty','dropped_failed')
        or (r.outcome = 'processing' and r.created_at > now() - interval '10 minutes'))) then
    v_answer := 'duplicate';
  elsif exists (select 1 from public.mail_forwarding_receipts r where r.user_id = v_user and r.message_hash = p_message_hash
      and r.outcome in ('retry','processing')) then
    v_answer := 'last';
  end if;
  update public.mail_forwarding_receipts set message_hash = p_message_hash,
    outcome = case when v_answer = 'duplicate' then 'duplicate' else 'processing' end where id = p_receipt_id;
  return v_answer;
end $$;

create or replace function public.apm_service_mail_forwarding_finish(p_receipt_id uuid, p_outcome text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
  update public.mail_forwarding_receipts set outcome = p_outcome where id = p_receipt_id returning user_id into v_user;
  if v_user is null then return; end if;
  -- Turned off while this message was being read: keep nothing from it.
  if not exists (select 1 from public.mail_forwarding_addresses a where a.user_id = v_user) then
    perform public.apm_service_mail_forwarding_wipe(v_user);
  end if;
  if p_outcome in ('refused_size','refused_format','refused_sender')
     and (select count(*) from public.mail_forwarding_receipts r where r.user_id = v_user
       and r.outcome in ('refused_size','refused_format','refused_sender') and r.created_at > now() - interval '1 hour') >= 10 then
    update public.mail_forwarding_addresses set paused_at = coalesce(paused_at, now()) where user_id = v_user;
  end if;
end $$;

-- Retention (30 days of counts, 13 months of subscription facts) and the last hour for the alarms.
create or replace function public.apm_service_mail_forwarding_sweep()
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  delete from public.mail_forwarding_receipts where created_at < now() - interval '30 days';
  delete from public.mail_forwarding_subscription_facts where created_at < now() - interval '13 months';
  return (select jsonb_build_object(
      'arrived', count(*),
      'processed', count(*) filter (where outcome in ('done','duplicate','dropped_safety','dropped_empty')),
      'refused', count(*) filter (where outcome like 'refused%'),
      'failed', count(*) filter (where outcome in ('retry','dropped_failed')))
    from public.mail_forwarding_receipts where created_at > now() - interval '1 hour');
end $$;
revoke all on function public.apm_service_mail_forwarding_wipe(uuid) from public, anon, authenticated;
grant execute on function public.apm_service_mail_forwarding_wipe(uuid) to service_role;
revoke all on function public.apm_service_mail_forwarding_off(uuid) from public, anon, authenticated;
grant execute on function public.apm_service_mail_forwarding_off(uuid) to service_role;
revoke all on function public.apm_service_mail_forwarding_on(uuid,text,text,text,text,text,text,boolean) from public, anon, authenticated;
grant execute on function public.apm_service_mail_forwarding_on(uuid,text,text,text,text,text,text,boolean) to service_role;
revoke all on function public.apm_service_mail_forwarding_admit(text,bigint) from public, anon, authenticated;
grant execute on function public.apm_service_mail_forwarding_admit(text,bigint) to service_role;
revoke all on function public.apm_service_mail_forwarding_claim(uuid,text) from public, anon, authenticated;
grant execute on function public.apm_service_mail_forwarding_claim(uuid,text) to service_role;
revoke all on function public.apm_service_mail_forwarding_finish(uuid,text) from public, anon, authenticated;
grant execute on function public.apm_service_mail_forwarding_finish(uuid,text) to service_role;
revoke all on function public.apm_service_mail_forwarding_sweep() from public, anon, authenticated;
grant execute on function public.apm_service_mail_forwarding_sweep() to service_role;
