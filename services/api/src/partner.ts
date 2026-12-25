/**
 * Partner trace, website purchases only (docs/43-PARTNER-TRACE.md).
 *
 * A buyer who came through a partner's link carries the partner's code on the RevenueCat web purchase
 * link (`metadata[partner_code]`, https://www.revenuecat.com/docs/web/custom-metadata). The webhook
 * (https://www.revenuecat.com/docs/integrations/webhooks/event-types-and-fields) queues the code,
 * payment id, amount and time; the cron sends them to the partner program. Sending is OFF while there
 * is no APM_REFERRAL_TOKEN. Nothing here touches billing or access: it runs after the webhook has
 * answered, and every failure ends in a NAMED STOP log line.
 */
import { billingProductFor, CHIEF_OF_STAFF_INTRO_OFFERS } from '@apm/policy';
import { billingProductFor, CHIEF_OF_STAFF_INTRO_OFFERS } from '@apm/policy';
import { runtimeEnvironment } from './auth';
import { serviceRpc } from './db';
import type { ApiEnv } from './env';
import { REMINDER_FROM } from './renewalReminders';

export const PARTNER_CODE = /^APM-[A-HJKMNP-Z2-9]{6}$/;
export const PARTNER_REFERRALS_URL = 'https://boss.sequoiataylor.com/api/boss/outreach/referrals';
/** The owner's developer address (her ruling, 14 Dec 2026: it may be in a repo), as voiceCapAlert.ts. */
export const PARTNER_NOTICE_TO = 'seq.taylor@gmail.com';
const PURCHASES = new Set(['INITIAL_PURCHASE', 'RENEWAL', 'NON_RENEWING_PURCHASE']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Hold = 'non_usd' | 'no_price' | 'no_payment_id' | 'unknown_plan' | 'above_price' | 'below_price' | 'tax_included';

/**
 * Where RevenueCat's web checkout adds tax on top of the price. Everywhere else the price already
 * includes it (https://www.revenuecat.com/docs/web/web-billing/tax).
 */
const TAX_ON_TOP = new Set(['US', 'CA']);
/** Further above the plan's price than this, something other than tax is going on. */
const CEILING_PERCENT = 15;
/** The daily email about held payments goes on the first cron tick of this UTC hour. */
export const PARTNER_NOTICE_HOUR_UTC = 14;

const amount = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
/** Whole cents, rounded DOWN (9.99 stays 999 despite floating point). */
const toCents = (value: number): number => Math.floor(Math.round(value * 1_000_000) / 10_000);

/** The plan's own USD price before tax, from the one price list (packages/policy). Null: not a web plan. */
function planCents(event: Record<string, unknown>): number | null {
  const product = billingProductFor(String(event.product_id));
  if (!product || product.store !== 'web') return null;
  if (event.period_type === 'INTRO' && product.plan === 'chief_of_staff' && product.period === 'monthly') {
    return CHIEF_OF_STAFF_INTRO_OFFERS.introductory.monthlyUsdCents;
  }
  return product.usdCents;
}

/**
 * THE amount rule (owner's ruling, docs/43-PARTNER-TRACE.md). Never more than the plan's price.
 * USD only. At or up to 15% above the plan's price: the plan's price (the rest can only be tax).
 * Below it: only with no tax at all. Where the price includes tax: only with no tax at all.
 * null: no money was paid (a trial or a free grant).
 */
export function reportableAmount(event: Record<string, unknown>): { cents: number } | { hold: Hold } | null {
  if (event.period_type === 'TRIAL' || event.period_type === 'PROMOTIONAL') return null;
  const local = amount(event.price_in_purchased_currency);
  const usd = amount(event.price);
  if (local === null && usd === null) return { hold: 'no_price' };
  if ((local ?? usd)! <= 0) return null;
  if (event.currency !== 'USD') return { hold: 'non_usd' };
  if (local === null || toCents(local) <= 0) return { hold: 'no_price' };
  const plan = planCents(event);
  if (plan === null) return { hold: 'unknown_plan' };
  const paid = toCents(local);
  if (paid * 100 > plan * (100 + CEILING_PERCENT)) return { hold: 'above_price' };
  if (amount(event.tax_percentage) === 0) return { cents: Math.min(paid, plan) };
  if (!TAX_ON_TOP.has(String(event.country_code))) return { hold: 'tax_included' };
  if (paid < plan) return { hold: 'below_price' };
  return { cents: plan };
}

export interface PartnerFact {
  kind: 'purchase' | 'refund' | 'refund_reversed';
  event_id: string;
  user_id: string | null;
  /** The name stored with the sale and sent to the partner program. Null: a refund, which looks it up. */
  order_ref: string | null;
  transaction_id: string | null;
  at_ms: number;
  first_purchase: boolean;
  code: string | null;
  cents: number | null;
  hold: Hold | null;
}

const refSafe = (value: string): string => value.replace(/[^A-Za-z0-9_-]/g, '_');

/**
 * The partner program drops a payment name it already holds, and RevenueCat publishes no promise that a
 * renewal gets a new transaction id, so the name is the transaction id AND the purchase time.
 */
function orderRef(transaction: string, atMs: number): string {
  const suffix = `-${atMs}`;
  return `${refSafe(transaction).slice(0, 200 - suffix.length)}${suffix}`;
}

/** What one webhook body means for partners. null: nothing (app stores, sandbox, other events). */
export function partnerFact(body: unknown): PartnerFact | null {
  const event = (body as { event?: unknown } | null)?.event as Record<string, unknown> | undefined;
  if (!event || typeof event !== 'object') return null;
  if (event.store !== 'RC_BILLING' || event.environment !== 'PRODUCTION') return null;
  const type = String(event.type);
  const eventId = typeof event.id === 'string' ? event.id : '';
  const transaction = typeof event.transaction_id === 'string' && event.transaction_id.length > 0 && event.transaction_id.length <= 200
    ? event.transaction_id : null;
  const bought = amount(event.purchased_at_ms);
  const base = { event_id: eventId, user_id: null, order_ref: null, transaction_id: transaction, first_purchase: false, code: null, cents: null, hold: null, at_ms: Math.floor(bought ?? 0) } as const;

  if (type === 'REFUND' || (type === 'CANCELLATION' && event.cancel_reason === 'CUSTOMER_SUPPORT')) {
    if (!transaction) return null;
    // RevenueCat sends a refund as a negative price. No usable figure means the whole payment, and so
    // does any other currency: its USD figure moves with the exchange rate and would leave cents behind.
    const value = event.currency === 'USD' ? amount(event.price_in_purchased_currency) : null;
    return { ...base, kind: 'refund', cents: value !== null && value < 0 ? toCents(-value) : null };
  }
  if (type === 'REFUND_REVERSED') return transaction ? { ...base, kind: 'refund_reversed' } : null;
  if (!PURCHASES.has(type)) return null;

  const user = typeof event.app_user_id === 'string' && UUID.test(event.app_user_id) ? event.app_user_id : null;
  const stamp = bought ?? amount(event.event_timestamp_ms);
  const at = stamp === null ? null : Math.floor(stamp);
  if (!user || at === null || !eventId) return null;
  const code = (event.metadata as Record<string, unknown> | null | undefined)?.partner_code;
  const money = reportableAmount(event);
  return {
    kind: 'purchase', event_id: eventId, user_id: user, at_ms: at,
    order_ref: transaction ? orderRef(transaction, at) : `event-${refSafe(eventId)}`.slice(0, 200),
    transaction_id: transaction,
    first_purchase: type !== 'RENEWAL',
    // The link can be edited by anyone, so the shape is checked again here.
    code: typeof code === 'string' && PARTNER_CODE.test(code) ? code : null,
    cents: money && 'cents' in money && transaction ? money.cents : null,
    hold: money && 'hold' in money ? money.hold : money && !transaction ? 'no_payment_id' : null,
  };
}

const why = (error: unknown): string => (error instanceof Error ? error.message : String(error)).slice(0, 200);

async function tellOwner(env: ApiEnv, key: string, subject: string, text: string, fetcher: typeof fetch): Promise<boolean> {
  if (!env.RESEND_API_KEY || runtimeEnvironment() !== 'production') {
    console.error('NAMED STOP [PARTNER_NOTICE_NOT_SENT]', { reason: env.RESEND_API_KEY ? 'not_production' : 'no_email_key' });
    return false;
  }
  try {
    // https://resend.com/docs/api-reference/emails/send-email
    const response = await fetcher('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json', 'idempotency-key': key.slice(0, 256) },
      body: JSON.stringify({ from: REMINDER_FROM, to: [PARTNER_NOTICE_TO], subject, text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) return true;
    console.error('NAMED STOP [PARTNER_NOTICE_NOT_SENT]', { status: response.status });
  } catch (error) {
    console.error('NAMED STOP [PARTNER_NOTICE_NOT_SENT]', { message: why(error) });
  }
  return false;
}

/** Called after the webhook has applied the event. Never throws; safe to run again for a replay. */
export async function recordPartnerEvent(env: ApiEnv, body: unknown, fetcher: typeof fetch = fetch): Promise<void> {
  let ref: string | null = null;
  try {
    const fact = partnerFact(body);
    if (!fact) return;
    ref = fact.transaction_id ?? fact.order_ref;
    const outcome = await serviceRpc<string>(env, 'apm_service_partner_record', { p: fact });
    if (outcome === 'held') console.error('NAMED STOP [PARTNER_SALE_HELD]', { order_ref: ref, reason: fact.hold });
  } catch (error) {
    console.error('NAMED STOP [PARTNER_SALE_NOT_QUEUED]', { order_ref: ref, message: why(error) });
    if (env.APM_REFERRAL_TOKEN) {
      await tellOwner(env, `partner-not-queued/${new Date().toISOString().slice(0, 10)}`, 'A Player Mode: a partner sale or refund was not noted',
        `Payment ID: ${ref ?? 'unknown'}\nThe purchase itself is fine. To note it (and any other from today), resend the events from RevenueCat's dashboard.`, fetcher);
    }
  }
}

interface Due {
  order_ref: string;
  kind: 'sale' | 'reversal';
  code: string;
  amount_cents: number;
  refunded_cents: number;
  occurred_at: number;
}

export interface PartnerRunResult { status: 'off' | 'ran' | 'failed'; sent: number; failed: number; told: number }

/**
 * One short email a day at most, payment ids only, and none when nothing new is held. A held sale stays
 * in private.partner_reports (sale_state 'held') until a person settles it.
 */
async function mailHeld(env: ApiEnv, fetcher: typeof fetch, now: Date): Promise<number> {
  if (now.getUTCHours() !== PARTNER_NOTICE_HOUR_UTC || now.getUTCMinutes() >= 15) return 0;
  const notices = await serviceRpc<{ order_ref: string; payment_id: string }[]>(env, 'apm_service_partner_notices', {});
  if (notices.length === 0) return 0;
  const refs = notices.map((n) => n.order_ref);
  const payments = [...new Set(notices.map((n) => n.payment_id))];
  const sent = await tellOwner(env, `partner-held/${now.toISOString().slice(0, 10)}`,
    `A Player Mode: ${payments.length} partner payment(s) for you to check`,
    `Check each in Stripe (the partner code is on the customer's record there) and settle it by hand.\n\n${payments.join('\n')}`, fetcher);
  if (!sent) return 0;
  await serviceRpc(env, 'apm_service_partner_told', { p_order_refs: refs });
  return refs.length;
}

/** Cron (every 15 minutes, src/entry.ts). */
export async function runPartnerReports(env: ApiEnv, fetcher: typeof fetch = fetch, now = Date.now()): Promise<PartnerRunResult> {
  const result: PartnerRunResult = { status: 'off', sent: 0, failed: 0, told: 0 };
  const token = env.APM_REFERRAL_TOKEN;
  // Outside production a sale never reaches the real program: it needs a stand-in named on purpose.
  const base = env.BOSS_REFERRAL_URL || (runtimeEnvironment() === 'production' ? PARTNER_REFERRALS_URL : '');
  if (!token || !base) return result;
  result.status = 'ran';
  try {
    const due = await serviceRpc<Due[]>(env, 'apm_service_partner_due', { p_now: new Date(now).toISOString(), p_limit: 20 });
    for (const row of due) {
      const sale = row.kind === 'sale';
      let outcome: 'sent' | 'rejected' | 'failed' = 'failed';
      let failure: string | null = null;
      try {
        const response = await fetcher(`${base}/${sale ? 'conversions' : 'reversals'}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
          body: JSON.stringify(sale
            ? { code: row.code, order_ref: row.order_ref, amount_cents: row.amount_cents, occurred_at: row.occurred_at }
            : { code: row.code, order_ref: row.order_ref, refunded_cents: row.refunded_cents, occurred_at: now }),
          signal: AbortSignal.timeout(10_000),
        });
        if (response.ok) outcome = 'sent';
        else if (sale && response.status === 400 && (await response.text()).includes('No partner holds the code')) outcome = 'rejected';
        else failure = `HTTP ${response.status}`;
      } catch (error) {
        failure = why(error);
      }
      const stuck = await serviceRpc<boolean>(env, 'apm_service_partner_result', {
        p_order_ref: row.order_ref, p_outcome: outcome, p_reversed_cents: sale ? 0 : row.refunded_cents,
        p_error: failure, p_now: new Date(now).toISOString(),
      });
      if (outcome === 'sent') result.sent += 1;
      else if (outcome === 'failed') result.failed += 1;
      else console.log('APM partner code unknown', { order_ref: row.order_ref });
      if (stuck) console.error('NAMED STOP [PARTNER_REPORT_STUCK]', { order_ref: row.order_ref, kind: row.kind, message: failure });
    }
    result.told = await mailHeld(env, fetcher, new Date(now));
  } catch (error) {
    console.error('NAMED STOP [PARTNER_REPORT_RUN_FAILED]', { message: why(error) });
    result.status = 'failed';
  }
  return result;
}
