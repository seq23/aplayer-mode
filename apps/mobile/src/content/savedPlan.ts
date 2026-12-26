// The dates on the saved plan (src/components/SavedToday.tsx). Pure, so apps/mobile/test runs it in Node.

/** YYYY-MM-DD at `now` in her time zone; the phone's own zone when none is known. */
export function dayIn(now: number, timeZone?: string): string {
  const parts = (zone?: string) => new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', ...(zone ? { timeZone: zone } : {}) }).format(new Date(now));
  try { return parts(timeZone); } catch { return parts(); }
}

/** "Monday 22 December" (in her locale) for a plan's YYYY-MM-DD day. */
export function savedDayWords(day: string, locale?: string): string {
  const date = new Date(`${day}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? 'an earlier day' : date.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
}

/** When the copy was taken, on the phone's own clock: the clock she is reading. */
export function savedWhenWords(savedAt: string, locale?: string): string {
  return new Date(savedAt).toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}
