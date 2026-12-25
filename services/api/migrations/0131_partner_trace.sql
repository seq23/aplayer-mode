-- 0131: partner trace for website purchases (services/api/src/partner.ts, docs/43-PARTNER-TRACE.md).
-- ADDITIVE ONLY: four new private tables, their service-role functions and one BEFORE DELETE
-- trigger on auth.users that removes these rows with the account. No existing row is read for
-- writing or changed, and billing (apm_billing_apply_event) is untouched.
-- user_id here is the RevenueCat app user id: the account id, or the checkout id a pay-first
-- purchase was made under (0096), so it has no foreign key to auth.users.

create table if not exists private.partner_members (
  user_id uuid primary key,
  code text not null check (code ~ '^APM-[A-HJKMNP-Z2-9]{6}$'),
  first_paid_at timestamptz,
  tagged_at timestamptz not null default now()
);

create table if not exists private.partner_reports (
  -- What the partner program calls this payment: its transaction id and purchase time (partner.ts).
  -- The program drops a name it already holds, and a transaction id alone may repeat on renewals.
  order_ref text primary key check (order_ref ~ '^[A-Za-z0-9_-]{1,200}$'),
  transaction_id text check (char_length(transaction_id) between 1 and 200),
  user_id uuid not null,
  code text not null check (code ~ '^APM-[A-HJKMNP-Z2-9]{6}$'),
  amount_cents bigint check (amount_cents > 0),
  occurred_at timestamptz not null,
  sale_state text not null check (sale_state in ('pending','sent','cancelled','rejected','held','settled')),
  reversal_sent_cents bigint not null default 0,
  notice text,
  notice_told_at timestamptz,
  attempts integer not null default 0,
  first_tried_at timestamptz,
  alerted_at timestamptz,
  last_error text,
  -- 'settled': a person has dealt with a held payment (docs/43). The amount is fixed when the sale is noted.
  check (sale_state in ('held','settled') or amount_cents is not null)
);
create index if not exists partner_reports_user_idx on private.partner_reports (user_id);
create index if not exists partner_reports_transaction_idx on private.partner_reports (transaction_id);

-- A refund is kept as RevenueCat names it (transaction id and that payment's purchase time, no member,
-- no code), so one that arrives before its sale still counts. purchased_at_ms 0: it named no time.
-- refunded_cents null: the whole payment.
create table if not exists private.partner_refunds (
  transaction_id text not null check (char_length(transaction_id) between 1 and 200),
  purchased_at_ms bigint not null,
  refunded_cents bigint check (refunded_cents >= 0),
  -- The refund events seen for this payment: the same one delivered twice is one refund.
  event_ids text[] not null default '{}',
  received_at timestamptz not null default now(),
  primary key (transaction_id, purchased_at_ms)
);

-- A trial or free grant's event id. billing_events keeps no period type, and a free start is not
-- money, so it must not count as "has already paid". No person is named here.
create table if not exists private.partner_free_events (
  event_id text primary key check (char_length(event_id) between 1 and 200)
);

alter table private.partner_members enable row level security;
alter table private.partner_reports enable row level security;
alter table private.partner_refunds enable row level security;
alter table private.partner_free_events enable row level security;
revoke all on table private.partner_members, private.partner_reports, private.partner_refunds, private.partner_free_events from public, anon, authenticated;
create policy partner_members_server_only on private.partner_members for all to anon, authenticated using (false) with check (false);
create policy partner_reports_server_only on private.partner_reports for all to anon, authenticated using (false) with check (false);
create policy partner_refunds_server_only on private.partner_refunds for all to anon, authenticated using (false) with check (false);
create policy partner_free_events_server_only on private.partner_free_events for all to anon, authenticated using (false) with check (false);
-- The person's own data: in the data-rights export (and erased by the trigger below).
insert into private.data_rights_tables (table_schema, table_name, user_column, redact_columns)
values ('private', 'partner_members', 'user_id', '{}'), ('private', 'partner_reports', 'user_id', '{}')
on conflict do nothing;

-- Every id one person is known by: the id given, their account, and the checkouts attached to it.
create or replace function private.apm_partner_ids(p_user_id uuid)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  with member as (
    select coalesce((select l.user_id from private.billing_checkout_links l where l.checkout_id = p_user_id), p_user_id) as id
  )
  select array(
    select p_user_id
    union select id from member
    union select l.checkout_id from private.billing_checkout_links l, member m where l.user_id = m.id
  );
$$;

-- Paid for anything, in any store, before p_before. Reconcile's own rows are not a payment record,
-- and a trial or a free grant is not money.
create or replace function private.apm_partner_paid_before(p_ids uuid[], p_before timestamptz, p_event_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from private.billing_events e
     where (e.user_id = any(p_ids) or e.app_user_id = any(p_ids::text[]))
       and e.event_type in ('INITIAL_PURCHASE','RENEWAL','NON_RENEWING_PURCHASE')
       and e.event_id is distinct from p_event_id
       and e.event_id not like 'reconcile%'
       and not exists (select 1 from private.partner_free_events f where f.event_id = e.event_id)
       and upper(coalesce(e.environment, 'PRODUCTION')) = 'PRODUCTION'
       and e.event_at < p_before - interval '1 minute'
  );
$$;

-- The stored payment a refund names. With no purchase time, the latest stored payment with that
-- transaction id. No match: null, never a guess at another payment.
create or replace function private.apm_partner_refunded_sale(p_transaction_id text, p_purchased_at_ms bigint)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select r.order_ref from private.partner_reports r
   where r.transaction_id = p_transaction_id
     and (p_purchased_at_ms = 0 or r.occurred_at = to_timestamp(p_purchased_at_ms::numeric / 1000.0))
   order by r.occurred_at desc limit 1;
$$;

-- One production website (RC_BILLING) event, already read and checked by the Worker.
-- True when a payment has two or more separate part refunds and no whole one. RevenueCat's docs do
-- not say whether the second reports the running total or only its own part, so nothing more is taken
-- off and a person decides (docs/43).
create or replace function private.apm_partner_refund_unsure(p_transaction_id text, p_order_ref text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(cardinality(f.event_ids)) > 1 and not bool_or(f.refunded_cents is null), false)
    from private.partner_refunds f
   where f.transaction_id = p_transaction_id
     and private.apm_partner_refunded_sale(f.transaction_id, f.purchased_at_ms) = p_order_ref;
$$;

create or replace function private.apm_partner_record(p jsonb)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user uuid := (p->>'user_id')::uuid;
  v_ids uuid[];
  v_member uuid;
  v_ref text := p->>'order_ref';
  v_txn text := p->>'transaction_id';
  v_kind text := p->>'kind';
  v_ms bigint := floor((p->>'at_ms')::numeric);
  v_sale text;
  v_code text := p->>'code';
  v_at timestamptz := to_timestamp((p->>'at_ms')::numeric / 1000.0);
  v_cents bigint := (p->>'cents')::bigint;
  v_hold text := p->>'hold';
  v_new boolean;
  v_tag private.partner_members;
begin
  if v_kind = 'refund' then
    v_new := not exists (select 1 from private.partner_refunds f
                          where f.transaction_id = v_txn and p->>'event_id' = any(f.event_ids));
    insert into private.partner_refunds as r (transaction_id, purchased_at_ms, refunded_cents, event_ids)
    values (v_txn, v_ms, v_cents, array[p->>'event_id'])
    on conflict (transaction_id, purchased_at_ms) do update set
      refunded_cents = case when r.refunded_cents is null or excluded.refunded_cents is null then null
                            else greatest(r.refunded_cents, excluded.refunded_cents) end,
      event_ids = case when excluded.event_ids <@ r.event_ids then r.event_ids else r.event_ids || excluded.event_ids end;
    v_sale := private.apm_partner_refunded_sale(v_txn, v_ms);
    if v_new and v_cents is not null and private.apm_partner_refund_unsure(v_txn, v_sale) then
      -- A sale settled by hand earlier is listed again: this refund is news.
      update private.partner_reports set notice = 'refund_second_partial', notice_told_at = null,
             sale_state = case when sale_state = 'settled' then 'held' else sale_state end
       where order_ref = v_sale;
      return 'refund_second_partial';
    end if;
    -- Payments are stored under this transaction id but none at this time: nothing is taken off, a
    -- person is told.
    if private.apm_partner_refunded_sale(v_txn, v_ms) is null then
      update private.partner_reports set notice = 'refund_unmatched', notice_told_at = null
       where order_ref = private.apm_partner_refunded_sale(v_txn, 0);
      if found then return 'refund_unmatched'; end if;
    end if;
    return 'refund_noted';
  end if;
  if v_kind = 'refund_reversed' then
    v_sale := private.apm_partner_refunded_sale(v_txn, v_ms);
    delete from private.partner_refunds where transaction_id = v_txn and (v_ms = 0 or purchased_at_ms in (v_ms, 0));
    -- Already taken off at the partner program: it cannot be put back from here, so a person is told.
    update private.partner_reports set notice = 'refund_reversed', notice_told_at = null
     where order_ref = v_sale and reversal_sent_cents > 0;
    return 'refund_reversed';
  end if;

  if v_cents is null and v_hold is null then
    insert into private.partner_free_events (event_id) values (p->>'event_id') on conflict do nothing;
  end if;
  v_ids := private.apm_partner_ids(v_user);
  -- The account where the checkout is already attached to one, so the person's export finds the row.
  v_member := coalesce((select l.user_id from private.billing_checkout_links l where l.checkout_id = v_user), v_user);
  select * into v_tag from private.partner_members m
   where m.user_id = any(v_ids) order by m.first_paid_at nulls last, m.tagged_at limit 1;

  -- A new purchase from a partner's link tags a member who has never paid; the last link wins.
  if (p->>'first_purchase')::boolean and v_code is not null and v_tag.first_paid_at is null
     and not private.apm_partner_paid_before(v_ids, v_at, p->>'event_id') then
    if v_tag.user_id is null then
      insert into private.partner_members (user_id, code) values (v_member, v_code)
      on conflict (user_id) do update set code = excluded.code
      returning * into v_tag;
    else
      update private.partner_members set code = v_code where user_id = v_tag.user_id returning * into v_tag;
    end if;
  end if;
  if v_tag.user_id is null then return 'untagged'; end if;
  if v_cents is null and v_hold is null then return 'nothing_paid'; end if;
  if v_tag.first_paid_at is null then
    update private.partner_members set first_paid_at = v_at where user_id = v_tag.user_id returning * into v_tag;
  end if;
  -- 365 days from the first paid website purchase. 24-hour days: the same line Boss OS draws.
  if v_at >= v_tag.first_paid_at + interval '8760 hours' then return 'past_window'; end if;

  insert into private.partner_reports (order_ref, transaction_id, user_id, code, amount_cents, occurred_at, sale_state, notice)
  values (v_ref, v_txn, v_tag.user_id, v_tag.code, case when v_hold is null then v_cents end, v_at,
          case when v_hold is null then 'pending' else 'held' end, v_hold)
  on conflict (order_ref) do nothing;
  if not found then return 'replayed'; end if;
  if private.apm_partner_refund_unsure(v_txn, v_ref) then
    update private.partner_reports set notice = 'refund_second_partial', notice_told_at = null where order_ref = v_ref;
  end if;
  -- A refund that arrived first and names this transaction id at a time no stored payment has.
  if exists (select 1 from private.partner_refunds f where f.transaction_id = v_txn and f.purchased_at_ms > 0
              and private.apm_partner_refunded_sale(f.transaction_id, f.purchased_at_ms) is null) then
    update private.partner_reports set notice = 'refund_unmatched', notice_told_at = null where order_ref = v_ref;
  end if;
  return case when v_hold is null then 'queued' else 'held' end;
end;
$$;

-- What is owed to the partner program now: unsent sales, and refunds of sent ones.
create or replace function private.apm_partner_due(p_now timestamptz, p_limit integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  r record;
  v_ids uuid[];
  v_out jsonb := '[]'::jsonb;
  v_refunded bigint;
begin
  for r in
    select x.*, m.first_paid_at, f.n > 0 as has_refund, f.cents as refund
      from private.partner_reports x
      left join private.partner_members m on m.user_id = x.user_id
      cross join lateral (
        select count(*) as n, case when bool_or(y.refunded_cents is null) then null else max(y.refunded_cents) end as cents
          from private.partner_refunds y
         where y.transaction_id = x.transaction_id
           and x.order_ref = private.apm_partner_refunded_sale(y.transaction_id, y.purchased_at_ms)
      ) f
     where (x.sale_state = 'pending'
        or (x.sale_state = 'sent' and f.n > 0 and least(x.amount_cents, coalesce(f.cents, x.amount_cents)) > x.reversal_sent_cents))
       and not private.apm_partner_refund_unsure(x.transaction_id, x.order_ref)
     order by x.attempts, x.occurred_at
  loop
    exit when jsonb_array_length(v_out) >= least(greatest(coalesce(p_limit, 20), 1), 50);
    v_refunded := case when r.has_refund then least(r.amount_cents, coalesce(r.refund, r.amount_cents)) else 0 end;
    if r.sale_state = 'pending' then
      v_ids := private.apm_partner_ids(r.user_id);
      -- A pay-first purchase may turn out to belong to someone who had paid before: never re-tagged.
      if private.apm_partner_paid_before(v_ids, r.first_paid_at, null) then
        delete from private.partner_reports where user_id = r.user_id and sale_state in ('pending','held');
        delete from private.partner_members where user_id = r.user_id;
        continue;
      end if;
      if v_refunded >= r.amount_cents then
        update private.partner_reports set sale_state = 'cancelled' where order_ref = r.order_ref;
        continue;
      end if;
      -- Wait up to 7 days for a pay-first purchase to get its account, so the check above can see it.
      if not exists (select 1 from auth.users u where u.id = any(v_ids)) and r.occurred_at > p_now - interval '7 days' then
        continue;
      end if;
    end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'order_ref', r.order_ref, 'kind', case when r.sale_state = 'pending' then 'sale' else 'reversal' end,
      'code', r.code, 'amount_cents', r.amount_cents, 'refunded_cents', v_refunded,
      'occurred_at', floor(extract(epoch from r.occurred_at) * 1000)));
  end loop;
  return v_out;
end;
$$;

-- p_outcome: sent | rejected | failed. Returns true once, when a report has failed for 7 days.
create or replace function private.apm_partner_result(p_order_ref text, p_outcome text, p_reversed_cents bigint, p_error text, p_now timestamptz)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare v private.partner_reports; v_stuck boolean;
begin
  select * into v from private.partner_reports where order_ref = p_order_ref for update;
  if v.order_ref is null then return false; end if;
  if p_outcome = 'sent' then
    update private.partner_reports set sale_state = 'sent', reversal_sent_cents = greatest(reversal_sent_cents, coalesce(p_reversed_cents, 0)),
           attempts = 0, first_tried_at = null, alerted_at = null, last_error = null
     where order_ref = p_order_ref;
    return false;
  end if;
  if p_outcome = 'rejected' then
    update private.partner_reports set sale_state = 'rejected', last_error = left(p_error, 200) where order_ref = p_order_ref;
    return false;
  end if;
  v_stuck := v.alerted_at is null and p_now - coalesce(v.first_tried_at, p_now) >= interval '7 days';
  update private.partner_reports set attempts = attempts + 1, first_tried_at = coalesce(first_tried_at, p_now),
         alerted_at = case when v_stuck then p_now else alerted_at end, last_error = left(p_error, 200)
   where order_ref = p_order_ref;
  return v_stuck;
end;
$$;

-- Payments the owner has to be told about (not reported, or a refund undone), and marking them told.
create or replace function private.apm_partner_notices()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('order_ref', order_ref, 'payment_id', coalesce(transaction_id, order_ref), 'notice', notice) order by order_ref), '[]'::jsonb)
    from (select order_ref, transaction_id, notice from private.partner_reports
           where notice is not null and notice_told_at is null and sale_state <> 'settled'
           order by occurred_at limit 200) n;
$$;

create or replace function private.apm_partner_told(p_order_refs text[])
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update private.partner_reports set notice_told_at = now() where order_ref = any(p_order_refs);
$$;

-- Account deletion: the code, and everything kept with it, goes with the account. BEFORE DELETE, so
-- the checkout links (which the same delete cascades away) can still be followed.
create or replace function private.apm_partner_forget()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_ids uuid[];
begin
  v_ids := array(select old.id union select l.checkout_id from private.billing_checkout_links l where l.user_id = old.id);
  delete from private.partner_reports where user_id = any(v_ids);
  delete from private.partner_members where user_id = any(v_ids);
  return old;
end;
$$;
drop trigger if exists apm_partner_forget on auth.users;
create trigger apm_partner_forget before delete on auth.users for each row execute function private.apm_partner_forget();

create or replace function public.apm_service_partner_record(p jsonb)
returns text language sql volatile security invoker set search_path = ''
as $$ select private.apm_partner_record(p); $$;
create or replace function public.apm_service_partner_due(p_now timestamptz, p_limit integer)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select private.apm_partner_due(p_now, p_limit); $$;
create or replace function public.apm_service_partner_result(p_order_ref text, p_outcome text, p_reversed_cents bigint, p_error text, p_now timestamptz)
returns boolean language sql volatile security invoker set search_path = ''
as $$ select private.apm_partner_result(p_order_ref, p_outcome, p_reversed_cents, p_error, p_now); $$;
create or replace function public.apm_service_partner_notices()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.apm_partner_notices(); $$;
create or replace function public.apm_service_partner_told(p_order_refs text[])
returns void language sql volatile security invoker set search_path = ''
as $$ select private.apm_partner_told(p_order_refs); $$;

revoke all on function private.apm_partner_ids(uuid), private.apm_partner_paid_before(uuid[], timestamptz, text),
  private.apm_partner_refunded_sale(text, bigint), private.apm_partner_refund_unsure(text, text),
  private.apm_partner_record(jsonb), private.apm_partner_due(timestamptz, integer),
  private.apm_partner_result(text, text, bigint, text, timestamptz), private.apm_partner_notices(),
  private.apm_partner_told(text[]), private.apm_partner_forget(),
  public.apm_service_partner_record(jsonb), public.apm_service_partner_due(timestamptz, integer),
  public.apm_service_partner_result(text, text, bigint, text, timestamptz), public.apm_service_partner_notices(),
  public.apm_service_partner_told(text[])
  from public, anon, authenticated;
grant execute on function private.apm_partner_record(jsonb), private.apm_partner_due(timestamptz, integer),
  private.apm_partner_result(text, text, bigint, text, timestamptz), private.apm_partner_notices(),
  private.apm_partner_told(text[]),
  public.apm_service_partner_record(jsonb), public.apm_service_partner_due(timestamptz, integer),
  public.apm_service_partner_result(text, text, bigint, text, timestamptz), public.apm_service_partner_notices(),
  public.apm_service_partner_told(text[])
  to service_role;
