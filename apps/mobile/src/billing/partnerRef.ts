// The partner code from a partner's link (`?ref=APM-XXXXXX`), kept in this browser for 30 days and put
// on the card checkout link so the sale can be traced (docs/43-PARTNER-TRACE.md). The last link opened
// wins. Website only: app store purchases never carry it, and it is never sent to our analytics or coach.
// The server checks the shape again (services/api/src/partner.ts), since a link can be edited.

const PARTNER_CODE = /^APM-[A-HJKMNP-Z2-9]{6}$/;
const KEY = 'apm.partnerRef';
const KEPT_MS = 30 * 24 * 60 * 60 * 1000;

type Store = { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void };
function storage(): Store | undefined {
  try { return (globalThis as { localStorage?: Store }).localStorage; } catch { return undefined; }
}

/** Keeps the code from a page address's query string. Anything but the exact shape changes nothing. */
export function capturePartnerRef(search?: string, nowMs: number = Date.now()): void {
  try {
    const query = search ?? (globalThis as { location?: { search?: string } }).location?.search;
    const code = query ? new URLSearchParams(query).get('ref') : null;
    if (code && PARTNER_CODE.test(code)) storage()?.setItem(KEY, JSON.stringify({ code, at: nowMs }));
  } catch { /* A browser that will not keep it simply buys without it. */ }
}

export function storedPartnerRef(nowMs: number = Date.now()): string | undefined {
  try {
    const raw = storage()?.getItem(KEY);
    if (!raw) return undefined;
    const kept = JSON.parse(raw) as { code?: unknown; at?: unknown };
    if (typeof kept.code !== 'string' || !PARTNER_CODE.test(kept.code) || typeof kept.at !== 'number' || nowMs - kept.at >= KEPT_MS) return undefined;
    return kept.code;
  } catch { return undefined; }
}

export function forgetPartnerRef(): void {
  try { storage()?.removeItem(KEY); } catch { /* Nothing was kept. */ }
}
