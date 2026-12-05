-- 0117: the Autopilot + Virtual AI Coach bundle renews every 6 months; there is no yearly bundle.
--
-- Her ruling 5 Dec 2026 (a-player-mode brain, Settled decisions): the bundle is $149.99 a month or
-- $749.99 every 6 months (pay 5 months, get 6); the coach alone is $99.99 a month or $899.99 a year.
-- The stores already sell exactly that (App Store apm_autopilot_coach_six_month, Google Play
-- apm_autopilot_coach:six-month, RevenueCat package autopilot_coach_six_month).
--
-- Additive only:
--   * the billing period checks on the catalogue and on the entitlement row also accept
--     'six_month' (every value they accepted before is still accepted);
--   * the three 6-month bundle products are added to the server catalogue, which mirrors
--     COACH_BILLING_PRODUCTS in packages/policy (pinned by services/api/test/billing-db.test.mjs).
-- The yearly bundle rows from 0110 stay (RETIRED_COACH_BILLING_PRODUCTS in packages/policy): the
-- stores no longer sell them, and an event for one still applies, so no holder loses access.
-- Annual renewal reminders (0110) stay annual only: a 6-month plan is not "a year or longer".
-- No function body, grant or entitlement row changes.

alter table private.billing_products
  drop constraint if exists billing_products_billing_period_check;
alter table private.billing_products
  add constraint billing_products_billing_period_check
  check (billing_period in ('monthly','annual','six_month'));

alter table public.subscription_entitlements
  drop constraint if exists subscription_entitlements_billing_period_check;
alter table public.subscription_entitlements
  add constraint subscription_entitlements_billing_period_check
  check (billing_period is null or billing_period in ('monthly','annual','six_month'));

insert into private.billing_products (product_id, store, plan, billing_period, offer, entitlement_scope) values
  ('apm_autopilot_coach_six_month', 'app_store', 'autopilot_coach', 'six_month', 'standard', 'os_tier'),
  ('apm_autopilot_coach:six-month', 'google_play', 'autopilot_coach', 'six_month', 'standard', 'os_tier'),
  ('apm_web_autopilot_coach_six_month', 'web', 'autopilot_coach', 'six_month', 'standard', 'os_tier')
on conflict (product_id) do nothing;
