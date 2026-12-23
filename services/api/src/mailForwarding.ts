// Gmail by forwarding, hand-forward only (docs/42-GMAIL-BY-FORWARDING.md). Off unless MAIL_FORWARDING_INGEST === 'true'.
// Every message is hostile until the sender is proven. Raw mail, subjects and senders are never stored or logged:
// logs carry an outcome or an error name, nothing from the message.
import { NoEligibleModelRouteError } from '@apm/ai';
import PostalMime, { addressParser } from 'postal-mime';
import headerParser from 'mailauth/lib/parse-dkim-headers';
import { z } from 'zod';
import { SuiteMailStop } from './aiGateway';
import { extractForwarded, htmlToText, persistSignals, sanitizeSignals, type ExtractedSignal, type SourceMessage } from './connectors/email';
import { decryptConnectorCredential, encryptConnectorCredential } from './crypto';
import { restErrorMessage, SERVICE_ROLE_TOKEN, serviceRpc, supabaseRest } from './db';
import type { ApiEnv } from './env';
import { sensitiveReason } from './mailForwardingSafety';
import { entitlementFromRow } from './platformRepository';
import { suiteEntitled } from './proposalProducers';

export const FORWARDING_DOMAIN = 'in.aplayermode.com';
const ADDRESS = /^me\+([a-z2-7]{26})@in\.aplayermode\.com$/;
/** One refusal for off, unknown, paused and not allowed: a guesser learns nothing. */
const REFUSAL = 'This address does not accept mail.';
export const MAX_RAW_BYTES = 1024 * 1024;
const MAX_TEXT_CHARS = 16_000;
const AUTHSERV_ID = 'mx.cloudflare.net';

export interface ForwardedMessage {
  readonly to: string;
  readonly raw: ReadableStream<Uint8Array>;
  readonly rawSize: number;
  setReject(reason: string): void;
}

export class MailForwardingError extends Error {
  constructor(public readonly code: 'mail_forwarding_off' | 'mail_forwarding_plan_required' | 'mail_forwarding_email_unconfirmed', public readonly status: 403 | 409) {
    super(code);
  }
}

const enabled = (env: ApiEnv) => env.MAIL_FORWARDING_INGEST === 'true';
const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');

/** Keyed hash under a key derived from the connector key, so a database copy cannot be searched for an address. */
async function hasher(env: ApiEnv): Promise<(value: string) => Promise<string>> {
  if (!env.CONNECTOR_CREDENTIAL_KEY) throw new Error('mail_forwarding_key_missing');
  const raw = Uint8Array.from(atob(env.CONNECTOR_CREDENTIAL_KEY), (char) => char.charCodeAt(0));
  if (raw.byteLength !== 32) throw new Error('mail_forwarding_key_invalid');
  const encode = (value: string) => new TextEncoder().encode(value);
  const base = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: encode('apm-mail-forwarding-v1') },
    base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']);
  return async (value) => hex(await crypto.subtle.sign('HMAC', key, encode(value)));
}

/** Google ignores dots in a gmail.com local part, so both spellings are one mailbox. Nothing else is folded. */
export function normalizeMailbox(address: string): string {
  const [local = '', domain = ''] = address.trim().toLowerCase().split('@');
  return domain === 'gmail.com' || domain === 'googlemail.com' ? `${local.replaceAll('.', '')}@gmail.com` : `${local}@${domain}`;
}

function newToken(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz234567';
  let value = 0n;
  for (const byte of crypto.getRandomValues(new Uint8Array(16))) value = (value << 8n) | BigInt(byte);
  return Array.from({ length: 26 }, (_, index) => alphabet[Number((value >> BigInt(index * 5)) & 31n)]).join('');
}

async function entitled(env: ApiEnv, userId: string): Promise<boolean> {
  const rows = await supabaseRest<any[]>(env, SERVICE_ROLE_TOKEN, `/rest/v1/subscription_entitlements?user_id=eq.${encodeURIComponent(userId)}&select=*`);
  return suiteEntitled(rows[0] ? entitlementFromRow(userId, rows[0]) : undefined);
}

/** Reads at most MAX_RAW_BYTES; null when the message is larger than it claimed. */
async function readBounded(stream: ReadableStream<Uint8Array>): Promise<Uint8Array | null> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_RAW_BYTES) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) { out.set(chunk, at); at += chunk.byteLength; }
  return out;
}

type Parsed = Awaited<ReturnType<typeof PostalMime.parse>>;

/**
 * The raw header block, read strictly: every line is a header with a plain name directly before its colon
 * (or a folded continuation), with no stray CR or NUL, one kind of line ending, and exactly one of them
 * is From. Anything else is refused, never repaired, because two mail tools may not read it alike.
 */
function plainHeadersWithOneFrom(raw: Uint8Array): boolean {
  const message = new TextDecoder().decode(raw);
  // Checked up to the first empty CRLF line, so a line feed further down in the body does not matter.
  const strict = message.indexOf('\r\n\r\n');
  const head = strict < 0 ? message : message.slice(0, strict + 2);
  if (head.includes('\r\n') && /(?<!\r)\n/.test(head)) return false;
  const end = message.search(/\n\r?\n/);
  let from = 0;
  for (const [index, ended] of (end < 0 ? message : message.slice(0, end)).split('\n').entries()) {
    const line = ended.endsWith('\r') ? ended.slice(0, -1) : ended;
    if (line.includes('\r') || line.includes('\0')) return false;
    if (index > 0 && (line.startsWith(' ') || line.startsWith('\t'))) continue;
    if (!/^[!-9;-~]+:/.test(line)) return false;
    if (/^from:/i.test(line)) from += 1;
  }
  return from === 1;
}

/**
 * The visible From, only when Cloudflare's own stamp says DMARC passed for its domain. Only the FIRST
 * Authentication-Results field in the raw message counts (RFC 8601): later ones are the sender's words.
 */
export function provenSender(email: Parsed, raw: Uint8Array): string | null {
  if (!plainHeadersWithOneFrom(raw)) return null;
  const stamp = email.headerLines.find((header) => header.key === 'authentication-results')?.line;
  // Two dmarc results cannot both be trusted (the parser keeps the last). policy.dmarc= is not a result.
  if (!stamp || (stamp.match(/(?<![.\w-])dmarc\s*=/gi)?.length ?? 0) !== 1) return null;
  const from = email.headers.find((header) => header.key === 'from');
  if (!from) return null;
  const addresses = addressParser(from.value);
  const address = addresses.length === 1 ? (addresses[0] as { address?: string }).address?.toLowerCase() : undefined;
  if (!address || address.split('@').length !== 2) return null;
  let result: any;
  try { result = headerParser(stamp).parsed; } catch { return null; }
  const [authserv, version = '1', ...rest] = String(result?.value ?? '').trim().toLowerCase().split(/\s+/);
  if (authserv !== AUTHSERV_ID || version !== '1' || rest.length) return null;
  if (result.dmarc?.value !== 'pass' || String(result.dmarc?.header?.from ?? '').toLowerCase() !== address.split('@')[1]) return null;
  return address;
}

const loose = (value: string) => value.normalize('NFKC').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, ' ').trim().toLowerCase();
const LINK = /https?:\/\/|www\.|\S@\S|\b[\w-]+\.(com|net|org|io|co|app|xyz|info|biz|ru|top|ly|me)\b|\+?\d[\d ().-]{8,}\d/i;
const subscription = z.object({
  service: z.string().trim().min(1).max(100).regex(/^[^\x00-\x1f\x7f<>@/]+$/),
  amount: z.number().finite().min(0).max(1_000_000),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/),
  date: z.iso.date(),
  cadence: z.enum(['weekly', 'monthly', 'quarterly', 'yearly', 'unknown']),
  finding: z.enum(['price_rise', 'unused', 'none']),
  quote: z.string(),
  confidence: z.number().min(0).max(1),
});
type Subscription = z.infer<typeof subscription>;

/** A stop on money asks that does not rest on the model's own flag. A wrong hit only costs one list item. */
const MONEY_ASK = /(?<![\p{L}\d])(?:pay(?:s|ing)?(?! attention)|payments?|remit(?:tance)?|gift[- ]?cards?|bitcoin|usdt|zelle|venmo|cash ?app|paypal|western union|moneygram|iban|acct|swift code|routing (?:number|no)|bank (?:account|details|transfer)|account number|wire transfer|pagar|transferencia|virement|überweisung|(?:send|wire|transfer|deposit|release)(?!\p{L})[^.\n]{0,40}?(?:[$€£]\s?\d|(?<!\p{L})(?:funds|money)))(?!\p{L})/iu;
const asksToPay = (item: any) => MONEY_ASK.test(`${item.summary}\n${item.quote}`.normalize('NFKC'));

/** Code's side of "mail text is untrusted": quote really there, no link, never a request to pay. */
export function checkExtraction(raw: unknown, sourceText: string): { signals: ExtractedSignal[]; subscriptions: Subscription[] } {
  const source = loose(sourceText);
  const quoted = (quote: unknown) => typeof quote === 'string' && loose(quote).length >= 8 && source.includes(loose(quote));
  const list = (key: string): any[] => (Array.isArray((raw as any)?.[key]) ? (raw as any)[key] : []);
  const signals = sanitizeSignals({ signals: list('signals').filter((item) => quoted(item?.quote) && item.asksForMoney === false
    && typeof item.summary === 'string' && !LINK.test(item.summary) && !asksToPay(item)) }).filter((signal) => signal.confidence >= 0.65).slice(0, 12);
  const subscriptions = list('subscriptions').map((item) => subscription.safeParse(item)).flatMap((parsed) => (
    parsed.success && parsed.data.confidence >= 0.65 && quoted(parsed.data.quote) && !/:\/\/|www\./i.test(parsed.data.service)
      && source.includes(loose(parsed.data.service)) ? [parsed.data] : [])).slice(0, 6);
  return { signals, subscriptions };
}

async function persist(env: ApiEnv, userId: string, message: SourceMessage, found: ReturnType<typeof checkExtraction>): Promise<void> {
  const signals = [...found.signals];
  if (found.subscriptions.length) {
    const prior = await supabaseRest<Array<{ source_ref: string; service: string; amount: number | string; currency: string; cadence: string; charged_on: string }>>(env, SERVICE_ROLE_TOKEN,
      `/rest/v1/mail_forwarding_subscription_facts?user_id=eq.${encodeURIComponent(userId)}&select=source_ref,service,amount,currency,cadence,charged_on&order=charged_on.desc&limit=500`);
    for (const item of found.subscriptions) {
      // A rise the email does not announce is arithmetic: the same service, currency and cadence cost less before.
      const before = prior.find((fact) => fact.source_ref !== message.externalMessageId && fact.service.toLowerCase() === item.service.toLowerCase()
        && fact.currency === item.currency && fact.cadence === item.cadence && fact.charged_on < item.date);
      const rose = item.cadence !== 'unknown' && before !== undefined && item.amount > Number(before.amount);
      const finding = item.finding !== 'none' ? item.finding : rose ? 'price_rise' : null;
      if (finding) signals.push({ type: `subscription_${finding}`, summary: item.service, owner: 'user', dueAt: new Date(Date.now() + 14 * 86_400_000).toISOString(), confidence: item.confidence });
    }
    await supabaseRest(env, SERVICE_ROLE_TOKEN, '/rest/v1/mail_forwarding_subscription_facts?on_conflict=user_id,source_ref,service', {
      method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify(found.subscriptions.map((item) => ({ user_id: userId, source_ref: message.externalMessageId, service: item.service, amount: item.amount, currency: item.currency, cadence: item.cadence, charged_on: item.date }))),
    });
  }
  await persistSignals({ env, accessToken: SERVICE_ROLE_TOKEN, userId, connectionId: null, message, signals });
}

/** The Worker's email() handler. A thrown error is a temporary refusal: the sender's server tries again. */
export async function handleForwardedEmail(message: ForwardedMessage, env: ApiEnv): Promise<void> {
  if (!enabled(env)) return message.setReject(REFUSAL);
  const token = ADDRESS.exec(message.to.trim().toLowerCase())?.[1];
  if (!token) return message.setReject(REFUSAL);
  let receiptId: string | undefined;
  let attempt: 'new' | 'last' | undefined;
  const finish = async (outcome: string) => {
    console.log('APM mail forwarding', { outcome });
    await serviceRpc(env, 'apm_service_mail_forwarding_finish', { p_receipt_id: receiptId, p_outcome: outcome });
  };
  const refuse = async (outcome: string) => { await finish(outcome); message.setReject(REFUSAL); };
  try {
    const hash = await hasher(env);
    const admitted = await serviceRpc<{ outcome: string; userId?: string; receiptId?: string }>(env, 'apm_service_mail_forwarding_admit',
      { p_lookup_hash: await hash(`address:${token}`), p_raw_size: message.rawSize });
    receiptId = admitted?.receiptId;
    if (admitted?.outcome === 'refused_size') return await refuse('refused_size');
    if (admitted?.outcome !== 'admitted' || !admitted.userId || !receiptId) {
      console.log('APM mail forwarding', { outcome: admitted?.outcome ?? 'unknown' });
      return message.setReject(REFUSAL);
    }
    const userId = admitted.userId;
    if (!(await entitled(env, userId))) return await refuse('refused_plan');

    const raw = await readBounded(message.raw);
    if (!raw) return await refuse('refused_size');
    let email: Parsed;
    try {
      // Attached messages stay attachments, and attachments are never opened.
      email = await PostalMime.parse(raw, { maxNestingDepth: 20, maxHeadersSize: 64 * 1024, maxPartCount: 100, forceRfc822Attachments: true });
    } catch {
      return await refuse('refused_format');
    }
    const sender = provenSender(email, raw);
    if (!sender) return await refuse('refused_sender');
    const mailbox = await hash(`mailbox:${normalizeMailbox(sender)}`);
    const confirmed = await supabaseRest<unknown[]>(env, SERVICE_ROLE_TOKEN,
      `/rest/v1/mail_forwarding_mailboxes?user_id=eq.${encodeURIComponent(userId)}&mailbox_hash=eq.${mailbox}&select=user_id`);
    if (!confirmed.length) return await refuse('refused_sender');
    if (!email.messageId) return await refuse('refused_format');

    const messageHash = await hash(`message:${userId}:${email.messageId}`);
    const claim = await serviceRpc<string>(env, 'apm_service_mail_forwarding_claim', { p_receipt_id: receiptId, p_message_hash: messageHash });
    if (claim !== 'new' && claim !== 'last') { console.log('APM mail forwarding', { outcome: 'duplicate' }); return; }
    attempt = claim;

    // Both bodies and the raw HTML (its link targets) are checked, before truncation, storage or any model.
    const fromHtml = email.html ? await htmlToText(email.html) : '';
    const unsafe = sensitiveReason([email.subject ?? '', email.text ?? '', fromHtml, email.html ?? '']);
    if (unsafe) return await finish('dropped_safety');
    const body = (email.text?.trim() ? email.text : fromHtml).trim();
    if (!body) return await finish('dropped_empty');

    const written = email.headers.find((header) => header.key === 'date')?.value;
    const source: SourceMessage = {
      provider: 'google',
      externalMessageId: `fwd:${messageHash}`,
      subject: (email.subject ?? '').slice(0, 500),
      // The member's own Date header keeps their UTC offset, so "Friday" means their Friday.
      receivedAt: written && Number.isFinite(Date.parse(written)) ? written : new Date().toISOString(),
      body: body.slice(0, MAX_TEXT_CHARS),
    };
    const answer = await extractForwarded({ env, accessToken: SERVICE_ROLE_TOKEN, userId, message: source });
    await persist(env, userId, source, checkExtraction(answer, `${source.subject}\n${source.body}`));
    await finish('done');
  } catch (error) {
    const reason = error instanceof Error ? error.name : 'unknown';
    const noRoute = error instanceof NoEligibleModelRouteError || (error instanceof SuiteMailStop && error.message === 'SUITE_MAIL_ROUTE_NOT_APPROVED');
    console.error(noRoute ? 'NAMED STOP [MAIL_FORWARDING_NO_ROUTE]' : 'APM mail forwarding failed', { reason });
    if (attempt === 'last') return await refuse('dropped_failed');
    if (attempt === 'new') await finish('retry').catch(() => undefined);
    // Never the caught error: its message may quote a row or a model answer.
    throw new Error('mail_forwarding_temporary');
  }
}

export async function getForwarding(env: ApiEnv, userId: string) {
  const own = `user_id=eq.${encodeURIComponent(userId)}`;
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const read = <T>(path: string) => supabaseRest<T[]>(env, SERVICE_ROLE_TOKEN, `/rest/v1/${path}`);
  const [addresses, mailboxes, receipts, facts] = await Promise.all([
    read<{ address_ciphertext: string; address_iv: string; paused_at: string | null }>(`mail_forwarding_addresses?${own}&select=address_ciphertext,address_iv,paused_at`),
    read<{ address_ciphertext: string; address_iv: string }>(`mail_forwarding_mailboxes?${own}&select=address_ciphertext,address_iv`),
    read<{ outcome: string }>(`mail_forwarding_receipts?${own}&created_at=gte.${encodeURIComponent(since)}&outcome=in.(refused_size,refused_limit,refused_format,refused_sender,refused_plan,dropped_safety,dropped_empty,dropped_failed)&select=outcome&limit=2000`),
    read<{ id: string; service: string; amount: number | string; currency: string; cadence: string; charged_on: string }>(`mail_forwarding_subscription_facts?${own}&select=id,service,amount,currency,cadence,charged_on&order=charged_on.desc&limit=500`),
  ]);
  const show = (row?: { address_ciphertext: string; address_iv: string }) => (row ? decryptConnectorCredential<string>(env, row.address_ciphertext, row.address_iv) : null);
  return {
    available: enabled(env),
    on: addresses.length > 0,
    address: await show(addresses[0]),
    mailbox: await show(mailboxes[0]),
    paused: Boolean(addresses[0]?.paused_at),
    unreadLast30Days: receipts.length,
    subscriptions: facts.map((fact) => ({ id: fact.id, service: fact.service, amount: Number(fact.amount), currency: fact.currency, cadence: fact.cadence, date: fact.charged_on })),
  };
}

/** Turn on (keeps an existing address) or, with newAddress, replace it so the old one is dead at once. */
export async function turnOnForwarding(env: ApiEnv, user: { id: string; email?: string }, newAddress: boolean) {
  if (!enabled(env)) throw new MailForwardingError('mail_forwarding_off', 409);
  if (!(await entitled(env, user.id))) throw new MailForwardingError('mail_forwarding_plan_required', 403);
  if (!user.email) throw new MailForwardingError('mail_forwarding_email_unconfirmed', 409);
  const hash = await hasher(env);
  const token = newToken();
  const address = await encryptConnectorCredential(env, `me+${token}@${FORWARDING_DOMAIN}`);
  const mailbox = await encryptConnectorCredential(env, user.email.trim().toLowerCase());
  try {
    await serviceRpc(env, 'apm_service_mail_forwarding_on', {
      p_user_id: user.id, p_lookup_hash: await hash(`address:${token}`), p_ciphertext: address.ciphertext, p_iv: address.iv,
      p_mailbox_hash: await hash(`mailbox:${normalizeMailbox(user.email)}`), p_mailbox_ciphertext: mailbox.ciphertext, p_mailbox_iv: mailbox.iv, p_new: newAddress,
    });
  } catch (error) {
    if (restErrorMessage(error) === 'mail_forwarding_email_unconfirmed') throw new MailForwardingError('mail_forwarding_email_unconfirmed', 409);
    throw error;
  }
  return getForwarding(env, user.id);
}

/** Works with the switch off too: leaving is never blocked. */
export async function turnOffForwarding(env: ApiEnv, userId: string): Promise<void> {
  await serviceRpc(env, 'apm_service_mail_forwarding_off', { p_user_id: userId });
}

export async function deleteForwardedSubscription(env: ApiEnv, userId: string, id: string): Promise<boolean> {
  const own = `user_id=eq.${encodeURIComponent(userId)}`;
  const [fact] = await supabaseRest<Array<{ source_ref: string; service: string }>>(env, SERVICE_ROLE_TOKEN,
    `/rest/v1/mail_forwarding_subscription_facts?${own}&id=eq.${encodeURIComponent(id)}&select=source_ref,service`);
  if (!fact) return false;
  await supabaseRest(env, SERVICE_ROLE_TOKEN, `/rest/v1/message_signals?${own}&provider=eq.google&connection_id=is.null&external_message_id=eq.${encodeURIComponent(fact.source_ref)}&summary=eq.${encodeURIComponent(fact.service)}&signal_type=in.(subscription_price_rise,subscription_unused)`,
    { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
  await supabaseRest(env, SERVICE_ROLE_TOKEN, `/rest/v1/mail_forwarding_subscription_facts?${own}&id=eq.${encodeURIComponent(id)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
  return true;
}

/** Cron: retention every tick (switch on or off), and the alarms while it is on. */
export async function sweepForwarding(env: ApiEnv): Promise<void> {
  const hour = await serviceRpc<{ arrived: number; processed: number; refused: number; failed: number }>(env, 'apm_service_mail_forwarding_sweep', {});
  if (!enabled(env) || !hour) return;
  if (hour.failed >= 3 && hour.processed === 0) console.error('NAMED STOP [MAIL_FORWARDING_STALLED]', hour);
  if (hour.refused >= 20 && hour.refused * 2 > hour.arrived) console.error('NAMED STOP [MAIL_FORWARDING_REFUSALS_HIGH]', hour);
}
