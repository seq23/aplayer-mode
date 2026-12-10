/**
 * Every network call the app makes outside apmApi gives up after a set time, so no screen can
 * sit on "Sending…" or "Checking…" forever on a dead network (her ruling 10 Dec 2026: "a timeout
 * on those 3 calls ... and every other screen"). apmApi.ts already has its own 20 s ceiling.
 */
export const AUTH_TIMEOUT_MS = 15_000;
export const MEDIA_TIMEOUT_MS = 30_000;

/** The words a timed-out call carries; friendlyAuthError and plainError turn them into the person's sentence. */
export const TIMEOUT_MESSAGE = 'That took too long. Check your connection and try again.';

export class NetworkTimeoutError extends Error {
  constructor() { super(TIMEOUT_MESSAGE); this.name = 'NetworkTimeoutError'; }
}

/** fetch with a ceiling; a caller's own abort still works. Throws NetworkTimeoutError on the ceiling. */
export async function timedFetch(input: RequestInfo | URL, init: RequestInit = {}, ms: number = AUTH_TIMEOUT_MS, doFetch: typeof fetch = fetch): Promise<Response> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, ms);
  const outer = init.signal;
  const onOuterAbort = () => controller.abort();
  if (outer) { if (outer.aborted) controller.abort(); else outer.addEventListener('abort', onOuterAbort); }
  try {
    return await doFetch(input, { ...init, signal: controller.signal });
  } catch (cause) {
    if (timedOut) throw new NetworkTimeoutError();
    throw cause;
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onOuterAbort);
  }
}
