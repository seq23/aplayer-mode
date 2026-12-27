import { useEffect, useState } from 'react';
import { dropSent, keepDraft, readDraft } from './keptCopy';
import { useSession } from './session';

/** A field that is written to the phone as it is typed, and is still there after the app is closed. */
export function useDraft<T>(slot: string, empty: T, label: string, words: (value: T) => string) {
  const owner = useSession().user?.id;
  const [value, setValue] = useState<T>(() => readDraft<T>(owner, slot) ?? empty);
  // The account can arrive after the screen (a link opened cold): bring the draft back then.
  useEffect(() => {
    const kept = readDraft<T>(owner, slot);
    if (kept !== undefined) setValue(kept);
  }, [owner, slot]);
  const keep = (next: T) => keepDraft(owner, slot, words(next).trim() ? next : undefined, { label, words: words(next) });
  /** What she typed or said: on screen and on the phone in the same step. */
  const type = (next: T) => { setValue(next); keep(next); };
  /** Words handed back to the box (a send that failed) are kept again, with anything typed since. */
  const update = (change: (now: T) => T) => setValue((now) => { const next = change(now); keep(next); return next; });
  /** The screen's own changes (emptying the box to send it) leave the kept copy alone. */
  const sent = (what: T, fields?: (keyof T)[]) => {
    if (fields === undefined) {
      dropSent(owner, slot, what);
      return;
    }
    const clearSent = (current: T): T => {
      const remaining = { ...current };
      for (const field of fields) {
        if (current[field] === what[field]) remaining[field] = empty[field];
      }
      return remaining;
    };
    const kept = readDraft<T>(owner, slot);
    if (kept !== undefined) keep(clearSent(kept));
    setValue(clearSent);
  };
  return { value, type, update, show: setValue, sent };
}

/**
 * The same for a form of several boxes that adds a new record or edits a saved one. An edit's kept
 * copy is restored only while the saved record still reads as it did when the typing started.
 */
export function useFormDraft<T extends object>(kind: string, empty: T, label: string, words: (form: T) => string) {
  const owner = useSession().user?.id;
  const slot = (id?: string) => `${kind}:${id ?? 'new'}`;
  const blank = (): { id?: string; base?: T; form: T } => ({ form: readDraft<T>(owner, slot()) ?? empty });
  const [state, setState] = useState(blank);
  useEffect(() => {
    const kept = readDraft<T>(owner, slot());
    if (kept) setState((now) => (now.id ? now : { form: kept }));
  }, [owner, kind]);
  const drop = (id?: string) => keepDraft(owner, slot(id), undefined, { label, words: '' });
  return {
    form: state.form,
    editingId: state.id,
    type: (patch: Partial<T>) => setState((now) => {
      const form = { ...now.form, ...patch };
      keepDraft(owner, slot(now.id), form, { label, words: words(form), base: now.base });
      return { ...now, form };
    }),
    edit: (id: string, saved: T) => setState({ id, base: saved, form: readDraft<T>(owner, slot(id), saved) ?? saved }),
    /** Saved, or thrown away with Cancel: the copy goes, and the boxes show whatever new record is still half typed. */
    close: () => { drop(state.id); setState(blank()); },
  };
}
