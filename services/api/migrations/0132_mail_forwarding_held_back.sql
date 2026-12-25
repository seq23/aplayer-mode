-- Gmail by forwarding (docs/42): how many items one read found and did not keep, so the member is told.
-- A number only, never the items. Additive; goes with the receipt row (30 days, export, account deletion).
alter table public.mail_forwarding_receipts
  add column if not exists held_back integer not null default 0 check (held_back >= 0);
