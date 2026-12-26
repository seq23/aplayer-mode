// What stays on this device for one account so a dead network loses nothing: the last Today she was
// shown, and words typed but not sent yet. Every record names its account. Sign-out, account
// deletion and a different account signing in remove it (useKeptForAccount in session.tsx).
// Nothing here ever says "saved" to the person before the server has answered.
import type { TodayState } from '../api/apmApi';
import { readSync, removeSync, writeSync } from '../intake/storage';

export const KEPT_TODAY_KEY = 'apm.kept.today.v1';
export const KEPT_DRAFTS_KEY = 'apm.kept.drafts.v1';
/** A saved plan is shown for this long. After that the app needs a connection. */
export const SAVED_PLAN_DAYS = 7;
const DAY_MS = 86_400_000;

export interface SavedStep { title: string; done: boolean }
export interface SavedPlan {
  owner: string;
  savedAt: string;
  /** The day the plan is for (YYYY-MM-DD in her time zone). */
  date: string;
  timeZone?: string;
  goal?: string;
  priority?: SavedStep;
  steps: SavedStep[];
  blocks: string[];
  /** The day has not been started (or the plan is held back), so no steps were on screen. */
  held: boolean;
}

interface Draft { value: unknown; base: string; label: string; words: string }
interface Drafts { owner: string; slots: Record<string, Draft> }

function read<T>(key: string): T | undefined {
  try {
    const raw = readSync(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch { return undefined; }
}

export function keepToday(owner: string, state: TodayState): void {
  const { graph, plan, today } = state;
  if (!graph.personalOS) { removeSync(KEPT_TODAY_KEY); return; }
  const held = (today?.dayStart === 'hard' && !today.checkedIn) || Boolean(today?.redacted);
  const agenda = held ? undefined : today?.agenda;
  const step = (item: { title: string; status?: string }): SavedStep => ({ title: item.title, done: item.status === 'done' });
  const first = agenda?.firstHour.priority ?? (held ? undefined : plan.numberOneMove);
  const saved: SavedPlan = {
    owner,
    savedAt: new Date().toISOString(),
    date: today?.date ?? plan.date,
    timeZone: graph.identity.timezone,
    goal: agenda?.foregroundPriority?.label ?? (graph.goals.find((goal) => goal.priority === 1) ?? graph.goals[0])?.title,
    ...(first ? { priority: step(first) } : {}),
    steps: agenda?.dailyStack.map(step) ?? [],
    blocks: held ? [] : plan.blocks.map((block) => block.title),
    held,
  };
  writeSync(KEPT_TODAY_KEY, JSON.stringify(saved));
}

/** The kept plan, while it is young enough to show. `owner` is given when the account is known. */
export function savedPlan(owner?: string, now = Date.now()): SavedPlan | undefined {
  const saved = read<SavedPlan>(KEPT_TODAY_KEY);
  if (!saved || !Array.isArray(saved.steps) || !Array.isArray(saved.blocks)) return undefined;
  if (owner && saved.owner !== owner) return undefined;
  const age = now - Date.parse(saved.savedAt);
  // A day of slack for a phone clock that was put right; an unreadable date is never "fresh".
  return age <= SAVED_PLAN_DAYS * DAY_MS && age >= -DAY_MS ? saved : undefined;
}

function drafts(owner: string): Drafts {
  const held = read<Drafts>(KEPT_DRAFTS_KEY);
  return held && held.owner === owner && held.slots ? held : { owner, slots: {} };
}

/**
 * Keep what is typed, as it is typed. `value` undefined means there is nothing left to keep.
 * `base` is the server text the typing started from, so an old draft never covers newer text.
 */
export function keepDraft(owner: string | undefined, slot: string, value: unknown, about: { label: string; words: string; base?: unknown }): void {
  if (!owner) return;
  const held = drafts(owner);
  if (value === undefined) delete held.slots[slot];
  else held.slots[slot] = { value, base: JSON.stringify(about.base ?? null), label: about.label, words: about.words };
  if (Object.keys(held.slots).length) writeSync(KEPT_DRAFTS_KEY, JSON.stringify(held));
  else removeSync(KEPT_DRAFTS_KEY);
}

export function readDraft<T>(owner: string | undefined, slot: string, base?: unknown): T | undefined {
  if (!owner) return undefined;
  const draft = drafts(owner).slots[slot];
  return draft && draft.base === JSON.stringify(base ?? null) ? (draft.value as T) : undefined;
}

/** The server has `sent`: forget the kept copy, unless she has typed something newer since. */
export function dropSent(owner: string | undefined, slot: string, sent: unknown): void {
  if (!owner || JSON.stringify(drafts(owner).slots[slot]?.value) !== JSON.stringify(sent)) return;
  keepDraft(owner, slot, undefined, { label: '', words: '' });
}

/** The words still waiting to be sent, for the screens shown while there is no connection. */
export function unsentDrafts(owner?: string): Array<{ slot: string; label: string; words: string }> {
  const held = read<Drafts>(KEPT_DRAFTS_KEY);
  if (!held?.slots || (owner && held.owner !== owner)) return [];
  return Object.entries(held.slots)
    .filter(([, draft]) => draft.words.trim())
    .map(([slot, draft]) => ({ slot, label: draft.label, words: draft.words }));
}

export function clearKept(): void {
  removeSync(KEPT_TODAY_KEY);
  removeSync(KEPT_DRAFTS_KEY);
}

/** Another account signed in on this phone: what the last one left is removed, not shown. */
export function keepOnlyFor(owner: string): void {
  for (const key of [KEPT_TODAY_KEY, KEPT_DRAFTS_KEY]) {
    if (read<{ owner?: string }>(key)?.owner !== owner) removeSync(key);
  }
}
