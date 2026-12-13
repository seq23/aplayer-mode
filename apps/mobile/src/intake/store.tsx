import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import {
  DRAFT_STORAGE_KEY,
  INTAKE_DRAFT_MAX_AGE_MS,
  calendarDateInTimezone,
  emptyDraft,
  mergeDrafts,
  parseDraft,
  patchDraft,
  setDraftAnswer,
  setDraftCursor,
  toInstallPayload,
  type AnswerValue,
  type IntakeDraft,
} from '@apm/planning';
import { fetchIntakeDraft, isApmApiConfigured, saveIntakeDraft, trackEvent } from '../api/apmApi';
import { useSession } from '../state/session';
import { useLifeGraph } from '../state/lifeGraph';
import { readSync, removeSync, writeSync } from './storage';
import { errorStatus } from '../api/errors';

/**
 * The one IntakeDraft store (docs/34 §6). Screens read answers from here and write every
 * tap here; the store writes the device copy synchronously, then the server copy (debounced
 * 500 ms, and at once when the app goes to the background). Unmounting a screen, Back,
 * killing the app or reinstalling never loses an answer.
 */
export type SyncState = 'saved' | 'saving' | 'local';

interface IntakeContextValue {
  draft: IntakeDraft;
  sync: SyncState;
  flush: () => Promise<void>;
  answer: (id: string, value: AnswerValue | undefined) => void;
  patch: (values: Record<string, AnswerValue>) => void;
  setCursor: (cursor: string) => void;
  /** Install from the draft: one call, idempotent by the draft version. */
  install: (displayName?: string) => Promise<'installed' | 'queued'>;
  installing: boolean;
  pendingInstall: boolean;
  /** Ids and timings only (docs/34 §6.1). */
  track: (event: string, properties?: Record<string, string | number | boolean | null>) => void;
  reset: () => void;
  /** Pull and push again (after the 18+ confirmation opens the account routes). */
  resync: () => void;
}

const IntakeContext = createContext<IntakeContextValue | null>(null);
const PENDING_INSTALL_KEY = 'apm.intake.pendingInstall.v1';

function loadLocal(): IntakeDraft {
  const raw = readSync(DRAFT_STORAGE_KEY);
  try { return parseDraft(raw ? JSON.parse(raw) : null, Date.now()); } catch { return emptyDraft(Date.now()); }
}

export function IntakeProvider({ children }: { children: ReactNode }) {
  const { status, accessToken, user } = useSession();
  const { completeMethodologyIntake } = useLifeGraph();
  const [draft, setDraft] = useState<IntakeDraft>(loadLocal);
  const [sync, setSync] = useState<SyncState>('local');
  const [installing, setInstalling] = useState(false);
  const [pendingInstall, setPendingInstall] = useState(() => draft.version > 0 && Boolean(readSync(PENDING_INSTALL_KEY)));
  const latest = useRef(draft);
  const currentToken = useRef(accessToken);
  currentToken.current = accessToken;
  const currentOwner = useRef(user?.id);
  currentOwner.current = user?.id;
  const installingNow = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pulledFor = useRef<string | undefined>(undefined);
  const [syncNonce, setSyncNonce] = useState(0);
  const queue = useRef<Array<{ event: string; properties: Record<string, string | number | boolean | null> }>>([]);

  const commit = useCallback((next: IntakeDraft) => {
    latest.current = next;
    writeSync(DRAFT_STORAGE_KEY, JSON.stringify(next)); // on disk before anything else happens
    setDraft(next);
  }, []);

  const pushNow = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = undefined; }
    if (!accessToken || !isApmApiConfigured()) { setSync('local'); return; }
    const snapshot = latest.current;
    if (snapshot.updatedAt <= Date.now() - INTAKE_DRAFT_MAX_AGE_MS || snapshot.version === 0) return;
    setSync('saving');
    try {
      const server = await saveIntakeDraft({ ...snapshot }, accessToken);
      if (currentToken.current !== accessToken) return;
      // The server merged per question; fold its copy back in (a second device may have added answers).
      const merged = server ? mergeDrafts(latest.current, parseDraft(server, Date.now())) : latest.current;
      if (JSON.stringify(merged.answers) !== JSON.stringify(latest.current.answers)) commit({ ...merged, cursor: latest.current.cursor });
      setSync('saved');
    } catch {
      if (currentToken.current === accessToken) setSync('local'); // retried on the next change, the next foreground and the next sign-in
    }
  }, [accessToken, commit]);

  const schedule = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void pushNow(); }, 500);
  }, [pushNow]);

  // On sign-in (or a token for a newly linked account): pull the server draft once, merge, push.
  useEffect(() => {
    if (status !== 'signed_in' || !accessToken || !isApmApiConfigured()) return;
    const key = accessToken.slice(-24);
    if (pulledFor.current === key) return;
    pulledFor.current = key;
    void (async () => {
      try {
        const server = await fetchIntakeDraft(accessToken);
        if (server && currentToken.current === accessToken) commit(mergeDrafts(latest.current, parseDraft(server, Date.now())));
      } catch { /* offline: the device copy stands */ }
      if (currentToken.current !== accessToken) return;
      await pushNow();
      if (currentToken.current !== accessToken) return;
      for (const item of queue.current.splice(0)) void trackEvent(item.event, item.properties, accessToken).catch(() => undefined);
    })();
  }, [accessToken, commit, pushNow, status, syncNonce]);

  // Sign-out clears the device copy; the server draft stays with the account (docs/34 §6 rule 8).
  const previousStatus = useRef(status);
  useEffect(() => {
    if (previousStatus.current === 'signed_in' && status === 'signed_out') {
      if (timer.current) clearTimeout(timer.current);
      pulledFor.current = undefined;
      queue.current = [];
      removeSync(DRAFT_STORAGE_KEY);
      removeSync(PENDING_INSTALL_KEY);
      commit(emptyDraft(Date.now()));
      setPendingInstall(false);
    }
    previousStatus.current = status;
  }, [commit, status]);

  // Straight to the server when the app goes to the background.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (latest.current.updatedAt <= Date.now() - INTAKE_DRAFT_MAX_AGE_MS) {
        removeSync(PENDING_INSTALL_KEY);
        setPendingInstall(false);
        commit(emptyDraft(Date.now()));
      } else if (state !== 'active') void pushNow();
    });
    return () => sub.remove();
  }, [commit, pushNow]);

  const track = useCallback((event: string, properties: Record<string, string | number | boolean | null> = {}) => {
    if (accessToken && isApmApiConfigured()) void trackEvent(event, properties, accessToken).catch(() => undefined);
    else if (queue.current.length < 50) queue.current.push({ event, properties });
  }, [accessToken]);

  const install = useCallback(async (displayName?: string): Promise<'installed' | 'queued'> => {
    if (installingNow.current) return 'queued';
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const snapshot = latest.current;
    const previousVersion = Number(readSync(PENDING_INSTALL_KEY));
    const installVersion = previousVersion > 1 ? previousVersion : snapshot.version;
    const payload = toInstallPayload(snapshot.answers, {
      startDate: calendarDateInTimezone(new Date(), timezone),
      timezone,
      ...(displayName ? { displayName } : {}),
      draftVersion: installVersion,
    });
    // Persist the exact key before the request so a timeout or the move to Plan
    // Choice cannot turn the same install into a new operation.
    installingNow.current = true;
    writeSync(PENDING_INSTALL_KEY, String(installVersion));
    setInstalling(true);
    try {
      await pushNow();
      if (currentOwner.current !== user?.id) return 'queued';
      await completeMethodologyIntake(payload);
      if (currentOwner.current !== user?.id) return 'installed';
      commit({ ...latest.current, installedVersion: installVersion });
      removeSync(PENDING_INSTALL_KEY);
      setPendingInstall(false);
      return 'installed';
    } catch (error) {
      // A refusal (4xx other than "already installing") is shown, never queued as "offline":
      // queuing it would promise "we'll finish when you're online" forever (docs/35 E13).
      if (currentOwner.current !== user?.id) return 'queued';
      const status = errorStatus(error);
      if (status !== undefined && status >= 400 && status < 500 && status !== 409) {
        removeSync(PENDING_INSTALL_KEY);
        setPendingInstall(false);
        throw error;
      }
      // Offline or the API is down: the draft is safe; install retries with the same key.
      setPendingInstall(true);
      return 'queued';
    } finally {
      installingNow.current = false;
      setInstalling(false);
    }
  }, [commit, completeMethodologyIntake, pushNow, user?.id]);

  // A queued install retries when a session is back.
  useEffect(() => {
    if (pendingInstall && status === 'signed_in' && accessToken && !installing) void install().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken, pendingInstall, status, syncNonce]);

  const value = useMemo<IntakeContextValue>(() => ({
    draft,
    sync,
    flush: pushNow,
    installing,
    pendingInstall,
    answer: (id, answerValue) => { commit(setDraftAnswer(latest.current, id, answerValue, Date.now())); schedule(); },
    patch: (values) => { commit(patchDraft(latest.current, values, Date.now())); schedule(); },
    setCursor: (cursor) => { commit(setDraftCursor(latest.current, cursor, Date.now())); schedule(); },
    install,
    track,
    reset: () => { removeSync(DRAFT_STORAGE_KEY); commit(emptyDraft(Date.now())); },
    resync: () => { pulledFor.current = undefined; setSyncNonce((n) => n + 1); },
  }), [commit, draft, install, installing, pendingInstall, pushNow, schedule, sync, track]);

  return <IntakeContext.Provider value={value}>{children}</IntakeContext.Provider>;
}

export function useIntake(): IntakeContextValue {
  const value = useContext(IntakeContext);
  if (!value) throw new Error('useIntake must be used inside IntakeProvider');
  return value;
}
