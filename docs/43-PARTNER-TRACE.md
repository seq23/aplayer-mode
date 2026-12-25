# Partner trace (website purchases only)

**Code:** `services/api/src/partner.ts`, `services/api/migrations/0131_partner_trace.sql`, `apps/mobile/src/billing/partnerRef.ts`.
**Switched off** until the Worker secret `APM_REFERRAL_TOKEN` exists: codes and payments are noted in the database, nothing is sent and no email goes out about held payments.

## How it works

1. A partner's link is `https://app.aplayermode.com/join?ref=APM-XXXXXX` (`APM-` and six of `ABCDEFGHJKMNPQRSTUVWXYZ23456789`). Anything else in `?ref=` is ignored. The last link opened wins and counts for 30 days in that browser.
2. The card checkout link carries it as `metadata[partner_code]` ([RevenueCat custom metadata](https://www.revenuecat.com/docs/web/custom-metadata)), so it also reaches RevenueCat and Stripe (the customer record).
3. The webhook ([event fields](https://www.revenuecat.com/docs/integrations/webhooks/event-types-and-fields)) checks the shape again and tags the member on their first purchase. Someone who has already paid, in any store, is never tagged or re-tagged. Only the first purchase events carry metadata; renewals use the stored tag.
4. Every website payment for 365 days (24-hour days) from the first paid website purchase is queued with the code, payment ID, amount and time. A trial reports nothing until money is paid. App Store and Google Play purchases never report.
5. The 15-minute cron sends them to the partner program. It runs after the webhook has answered: no failure here can change a purchase or access.

## The amount reported

Plan prices come only from `packages/policy` (`BILLING_PRODUCTS`; an `INTRO` period of the Executive Roundtable monthly uses the intro price). RevenueCat adds tax on top for US and Canada buyers and includes it elsewhere ([web tax](https://www.revenuecat.com/docs/web/web-billing/tax)). The webhook's `country_code` is RevenueCat's last seen location, not the billing address.

| USD web payment | Reported |
|---|---|
| Tax exactly 0, at or below the plan's price | what was paid |
| Tax exactly 0, up to 15% above | the plan's price |
| US or Canada, equal to the plan's price or up to 15% above | the plan's price |
| US or Canada, below the plan's price, tax not 0 or unknown | held |
| Any other country (or none), tax not 0 or unknown | held |
| More than 15% above, unknown product, no price, no payment ID, not USD | held |

The figure is never more than the plan's price. It rests on our price list and RevenueCat's event, and is **checked against Stripe before anyone is paid**.

The amount is stored with the sale, so a later price change does not re-price it. Change `PLAN_PRICES` together with the RevenueCat dashboard. A member still renewing at an older, lower price is held unless the tax is 0.

## What a payment is called

The partner program drops a payment name it already holds, and RevenueCat publishes no format or uniqueness promise for web billing transaction IDs. So the name (`order_ref`) is the transaction ID plus the purchase time in milliseconds, letters, digits, `_` and `-` only, 200 characters at most. It is stored with the sale. Two renewals under one transaction ID are two sales; one webhook delivered twice is one. A trial or free grant is kept as an event ID only (`private.partner_free_events`), so it never counts as having paid.

## Refunds

A refund event carries the payment's `transaction_id` and `purchased_at_ms` ([sample events](https://www.revenuecat.com/docs/integrations/webhooks/sample-events)). The refund is taken off the stored sale with both, using the name stored with it. With no purchase time, the latest stored sale under that transaction ID. A time that matches no stored sale takes nothing off and is emailed for a person to check.

A refund takes off what it refunds, never more than was reported for that payment. A full refund takes off exactly what was reported. A refund that is not in USD takes off the whole reported amount. A refund that arrives before its sale still counts.

Two separate part refunds on one payment go to a person: RevenueCat's docs do not say whether the second reports the running total or only its own part ([event fields](https://www.revenuecat.com/docs/integrations/webhooks/event-types-and-fields), [refunding payments](https://www.revenuecat.com/docs/web/web-billing/refunding-payments), [changelog](https://www.revenuecat.com/changelog/release/refund-a-specific-web-billing-subscription-payment-2026-09-04)). Nothing more is taken off for that payment, and if it was not sent yet it is not sent. It is emailed once. The same event delivered twice is one refund. A whole refund still goes through.

| Route | Caught? |
|---|---|
| Refund from the RevenueCat dashboard (the support route) | Yes, by `CANCELLATION` with `CUSTOMER_SUPPORT`, or `REFUND` |
| Refund made in Stripe directly | Only if RevenueCat picks it up and sends that event. [Its docs](https://www.revenuecat.com/docs/subscription-guidance/refunds) say it detects Stripe refunds, but not after the billing cycle has ended. Not proven for RevenueCat Billing |
| Refund of an earlier billing period, partial refunds, chargebacks | Not guaranteed |
| Refund after the member deleted their account | No: the record is gone |
| A refund that is undone after it was taken off | Emailed for a person |

Before paying a partner, check each payment in Stripe.

## Held payments

One email a day at most (14:00 UTC), listing payment (transaction) IDs only: newly held payments, second part refunds, refunds that match no stored payment, and refunds undone after they were taken off. None when there is nothing new. An ID that starts `event-` is a webhook event with no payment ID. The list, until settled:

```sql
select order_ref, transaction_id, notice, code, occurred_at from private.partner_reports
 where sale_state = 'held' or (notice is not null and sale_state <> 'settled')
 order by occurred_at;

-- after it has been dealt with by hand:
update private.partner_reports set sale_state = 'settled' where order_ref = '<order_ref from the list>';
```

## Privacy

The code is a partner's code, nothing about the buyer. It never enters the coach's prompts or analytics. Deleting the account deletes the tag and the queued payments (trigger `apm_partner_forget`). It does not remove the payment records the partner program already received, or the copy RevenueCat and Stripe keep (Stripe: on the customer record). Teen accounts work the same.

## Going live

Set `APM_REFERRAL_TOKEN` on the production Worker (the key the partner program issues for this product). Without a test purchase, these stay unproven on live events: the metadata, the tax figure, the country and the payment ID.
