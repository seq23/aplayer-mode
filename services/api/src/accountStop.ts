/**
 * The account stop (migration 0138, decided 1 Jan 2027). A Player Mode is for adults: a store
 * answer under 18, a parent using "For parents", or the person saying in chat they are under 18
 * stops the whole account on every device.
 *
 * Every signed-in route reads the stop fresh, never from a cache, and refuses with 403
 * `account_stopped` unless it is in STOP_OPEN_ROUTES. A read that fails refuses too: an account
 * nobody could check is never treated as open. The age itself goes nowhere but the database:
 * not into logs, audit rows, analytics or the purchase SDK.
 */
import { COACH_ADULTS_ONLY_MISTAKE_LINE, COACH_ADULTS_ONLY_REPLY } from '@apm/policy';
import type { ApiEnv } from './env';
import { serviceRpc, supabaseRest } from './db';

export type StoreName = 'apple' | 'google';
export interface AccountStop { stopped: boolean; reason: 'parent' | 'store' | 'chat' | null; store: StoreName | null }

/**
 * What a stopped person can still do (method and route): read the stop, send the store's answer
 * to "Check again", see and withdraw consents, export, delete, stop notifications, disconnect mail
 * and calendars, cancel a web plan, sign in (the merge carries the stop), and hang up a call. App store plans are cancelled
 * in the store itself. Crisis lines are answered before sign-in is checked (coach/safetyFirst.ts).
 */
export const STOP_OPEN_ROUTES: ReadonlySet<string> = new Set([
  'GET /v1/account/stop',
  'POST /v1/account/age-signal',
  'POST /v1/account/parent-off',
  'GET /v1/consents',
  'POST /v1/consents/health-data',
  'POST /v1/privacy/export',
  'POST /v1/privacy/delete',
  'POST /v1/push/unregister',
  'DELETE /v1/mail-forwarding',
  'POST /v1/connections/:id/disconnect',
  'POST /v1/calendar/device/clear',
  'GET /v1/billing/web/portal',
  'POST /v1/intake/draft/merge',
  'POST /v1/apm/coach/live/:callId/end',
]);

/**
 * When the only reason is the chat mark, the coach still answers: with the age words and the
 * call and text buttons, every time, and no model reads the words (coach/adultsOnly.ts). With no
 * model reading them there is no telling which message needs the help lines.
 */
export const STOP_CHAT_OPEN_ROUTES: ReadonlySet<string> = new Set(['POST /v1/apm/coach']);

export function stopAllows(stop: AccountStop, route: string): boolean {
  return !stop.stopped || STOP_OPEN_ROUTES.has(route) || (stop.reason === 'chat' && STOP_CHAT_OPEN_ROUTES.has(route));
}

/** The words the stop screen shows; an app too old to have that screen shows them as its error. */
export function accountStoppedBody(stop: AccountStop) {
  const store = stop.store === 'google' ? 'Google' : 'Apple';
  const message = stop.reason === 'parent'
    ? 'This account was turned off from the For parents screen.'
    : stop.reason === 'chat'
      ? `${COACH_ADULTS_ONLY_REPLY}\n${COACH_ADULTS_ONLY_MISTAKE_LINE}`
      : `Your ${store} account shows an age under 18, so this account is stopped.\n${COACH_ADULTS_ONLY_MISTAKE_LINE}`;
  return { error: 'account_stopped', reason: stop.reason, store: stop.store, message } as const;
}

/** What the app is told about its own account: the same words whether it asks or is refused. */
export function accountStopView(stop: AccountStop) {
  if (!stop.stopped) return { stopped: false, reason: null, store: null } as const;
  const { error: _error, ...shown } = accountStoppedBody(stop);
  return { stopped: true, ...shown } as const;
}

export const STOP_UNKNOWN_BODY = {
  error: 'account_check_unavailable',
  message: 'We could not check your account just now. Please try again.',
} as const;

export class AccountStopped extends Error {
  constructor(readonly stop: AccountStop) { super('account_stopped'); this.name = 'AccountStopped'; }
}

export class AccountStopUnknown extends Error {
  constructor() { super('account_check_unavailable'); this.name = 'AccountStopUnknown'; }
}

interface StopRow { parent_off: boolean; apple_stopped: boolean; google_stopped: boolean; chat_said_minor: boolean }

function toStop(row: unknown): AccountStop {
  const value = row as Partial<StopRow> | null;
  if (!value || [value.parent_off, value.apple_stopped, value.google_stopped, value.chat_said_minor].some((flag) => typeof flag !== 'boolean')) {
    throw new AccountStopUnknown();
  }
  if (value.parent_off) return { stopped: true, reason: 'parent', store: null };
  if (value.apple_stopped) return { stopped: true, reason: 'store', store: 'apple' };
  if (value.google_stopped) return { stopped: true, reason: 'store', store: 'google' };
  if (value.chat_said_minor) return { stopped: true, reason: 'chat', store: null };
  return { stopped: false, reason: null, store: null };
}

/** The read functions answer a list: empty means there is no row, so not stopped. */
function fromRows(rows: unknown): AccountStop {
  if (!Array.isArray(rows)) throw new AccountStopUnknown();
  return rows.length ? toStop(rows[0]) : { stopped: false, reason: null, store: null };
}

async function read(call: () => Promise<unknown>): Promise<AccountStop> {
  let rows: unknown;
  try { rows = await call(); } catch { throw new AccountStopUnknown(); }
  return fromRows(rows);
}

/** The signed-in person's own stop. */
export function myAccountStop(env: ApiEnv, accessToken: string): Promise<AccountStop> {
  return read(() => supabaseRest<unknown>(env, accessToken, '/rest/v1/rpc/apm_my_account_stop', { method: 'POST', body: '{}' }));
}

/** For the Worker's own jobs: nothing is prepared, sent or read for a stopped account. */
export async function accountIsStopped(env: ApiEnv, userId: string): Promise<boolean> {
  return (await read(() => serviceRpc<unknown>(env, 'apm_service_account_stop', { p_user_id: userId }))).stopped;
}

export interface AccountStopWrite { stop: AccountStop; liveCallIds: string[] }

/** A write or carry that fails is the same "could not check": the app tries again. */
async function call<T>(env: ApiEnv, fn: string, args: Record<string, unknown>): Promise<T> {
  try { return await serviceRpc<T>(env, fn, args); } catch { throw new AccountStopUnknown(); }
}

async function write(env: ApiEnv, fn: string, args: Record<string, unknown>): Promise<AccountStopWrite> {
  const state = await call<{ live_call_ids?: unknown }>(env, fn, args);
  const ids = state?.live_call_ids;
  return { stop: toStop(state), liveCallIds: Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [] };
}

/** `userId` is always the verified session's, never a value the client sent. */
export function recordAgeSignal(env: ApiEnv, userId: string, signal: { answer: 'under_18' | 'adult'; store: StoreName; checkAgain?: boolean }): Promise<AccountStopWrite> {
  return write(env, 'apm_service_age_signal', { p_user_id: userId, p_answer: signal.answer, p_store: signal.store, p_check_again: signal.checkAgain === true });
}

export function recordParentOff(env: ApiEnv, userId: string): Promise<AccountStopWrite> {
  return write(env, 'apm_service_parent_off', { p_user_id: userId });
}

/** The stop with the calls still open, for a stop written elsewhere (the chat mark). */
export function accountStopCalls(env: ApiEnv, userId: string): Promise<AccountStopWrite> {
  return write(env, 'apm_service_account_stop_state', { p_user_id: userId });
}

/** Service role, after both sessions are proven: the account takes the anonymous session's stops. */
export async function carryAccountStop(env: ApiEnv, fromUserId: string, toUserId: string): Promise<void> {
  await call(env, 'apm_service_carry_account_stop', { p_from: fromUserId, p_to: toUserId });
}
