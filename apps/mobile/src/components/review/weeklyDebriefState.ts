/**
 * Pure client-side state helpers for Weekly Debrief Parts 2B + 2D.
 * Kept free of React Native imports so unit tests can exercise validation,
 * explicit-zero minute parsing, and single-flight double-tap protection directly in Node.
 */

export const DATE_INPUT_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Parses an optional private minutes-saved text input:
 * - empty string -> `{ ok: true, value: null }` (clears estimate / leaves unrated)
 * - `'0'` -> `{ ok: true, value: 0 }` (explicit zero counts as estimated)
 * - integer `0..600` -> `{ ok: true, value: n }`
 * - anything else -> `{ ok: false, message }`
 */
export function parseMinutesEstimate(raw: string):
  | { ok: true; value: number | null }
  | { ok: false; message: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, message: 'Enter whole minutes from 0 to 600, or leave blank to clear.' };
  }
  const n = Number(trimmed);
  if (!Number.isInteger(n) || n < 0 || n > 600) {
    return { ok: false, message: 'Enter whole minutes from 0 to 600.' };
  }
  return { ok: true, value: n };
}

export function validateManualPromiseInput(input: {
  title: string;
  recipientLabel: string;
  dueDate: string;
}): string | undefined {
  const title = input.title.trim();
  const recipient = input.recipientLabel.trim();
  const due = input.dueDate.trim();
  if (!title) return 'Write what you promised.';
  if (!recipient) return 'Name who you promised (a role or alias like "school office" works).';
  if (due && !DATE_INPUT_RE.test(due)) return 'Use YYYY-MM-DD for a due date, or leave it blank if unknown.';
  return undefined;
}

export function validateRenegotiateInput(input: {
  revisedDueDate: string;
  repairNote: string;
  confirmedRepair: boolean;
}): string | undefined {
  const due = input.revisedDueDate.trim();
  const note = input.repairNote.trim();
  if (due && !DATE_INPUT_RE.test(due)) return 'Use YYYY-MM-DD for the revised date, or leave it blank.';
  if (!due && !note) return 'Add a revised date or a short repair note first.';
  if (!input.confirmedRepair) return 'Confirm this repair before saving. APM never contacts anyone for you.';
  return undefined;
}

export function formatMinutesEstimateLabel(minutes: number | null): string {
  if (minutes === null) return 'Not estimated';
  return `${minutes} min · your estimate`;
}

/** Single-flight lock that ignores double taps while an async save is in progress. */
export function createDebriefSaveGuard() {
  let active = false;
  return {
    get busy() { return active; },
    async run<T>(task: () => Promise<T>): Promise<T | undefined> {
      if (active) return undefined;
      active = true;
      try { return await task(); }
      finally { active = false; }
    },
  };
}
