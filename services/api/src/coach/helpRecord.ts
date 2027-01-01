/**
 * The record that help lines were shown to a person (AI chat laws, 1 Jan 2027). Levels and
 * pattern ids only, never words. Migration 0135 counts every such record into a nameless
 * yearly total and keeps one per `helpKey`, so a retry never counts twice.
 */
import { recordAudit } from '../audit';
import type { ApiEnv } from '../env';

export type HelpKind = 'crisis' | 'medical' | 'therapy_scope' | 'adults_only';

/** How long a person's reply may wait for the write; it carries on after the reply. */
export const HELP_RECORD_WAIT_MS = 1000;

export type Defer = (work: Promise<unknown>) => void;

/** Keeps a write running after the reply is sent. */
export function deferOn(c: { executionCtx: { waitUntil(work: Promise<unknown>): void } }): Defer {
  return (work) => { try { c.executionCtx.waitUntil(work); } catch { /* no execution context outside a Worker */ } };
}

/**
 * Never throws and, with `defer`, never holds a reply for long: help shows whether or not it
 * can be written down. Without `defer` (no person waiting) it waits and says if it failed.
 */
export async function recordHelpShown(
  env: ApiEnv,
  userId: string,
  shown: { level: string; signals?: string[] },
  object: { type: string; id?: string },
  options: { helpKey?: string; defer?: Defer } = {},
): Promise<boolean> {
  const helpKey = options.helpKey ?? crypto.randomUUID();
  const write = async () => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        await recordAudit(env, userId, { actor: 'system', type: 'coaching.safety_stop' }, { level: shown.level, signals: shown.signals ?? [], helpKey }, object.type, object.id);
        return true;
      } catch (error) {
        if (attempt === 2) {
          console.error('HELP_SHOWN_UNRECORDED', { at: object.type, message: error instanceof Error ? error.message : String(error) });
          return false;
        }
      }
    }
  };
  const work = write();
  if (!options.defer) return work;
  options.defer(work);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), HELP_RECORD_WAIT_MS); });
  const written = await Promise.race([work, late]);
  clearTimeout(timer);
  return written;
}

/** Help lines as spoken by a coach: the numbers themselves, or the services by name. */
const SPOKEN_HELP = /(?<![\d$.,])(?:988|911)(?![\d]|[.,]\d)|\b9[\s.-]8[\s.-]8\b|\b9[\s.-]1[\s.-]1\b|nine[\s-]+eight[\s-]+eight|nine[\s-]+one[\s-]+one|crisis (?:line|lifeline)|emergency services/i;

/**
 * Did the coach say a help line in a live call? Only coach turns after the person first spoke
 * count, so the opening greeting (which names 988) is not a referral. Read in memory, never kept.
 */
export function coachSpokeHelp(turns: unknown): boolean {
  if (!Array.isArray(turns)) return false;
  let personSpoke = false;
  for (const turn of turns as Array<{ role?: unknown; content?: unknown; message?: unknown } | null>) {
    if (turn?.role === 'user') { personSpoke = true; continue; }
    if (!personSpoke || (turn?.role !== 'assistant' && turn?.role !== 'agent')) continue;
    const words = typeof turn.content === 'string' ? turn.content : typeof turn.message === 'string' ? turn.message : '';
    if (SPOKEN_HELP.test(words)) return true;
  }
  return false;
}
