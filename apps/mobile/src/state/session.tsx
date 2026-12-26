import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { isAuthRetryableFetchError, type Session, type User } from '@supabase/supabase-js';
import * as Crypto from 'expo-crypto';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { getSupabaseClient, isSupabaseConfigured, resetSupabaseClient } from '../auth/supabase';
import { forgetBillingUser, identifyBillingUser } from '../billing/purchases';
import { disableApmPushForSignOut } from '../integrations/push';
import { apiBaseUrl, mergeAnonymousIntakeDraft, previewSample, reviewerSignIn, saveDisplayName, setAccessTokenRefresher } from '../api/apmApi';
import { authStartUrl, openAuthSheet } from '../integrations/authStart';
import { readSync, removeSync, writeSync } from '../intake/storage';
import { clearKept, keepOnlyFor } from './keptCopy';
import { PREVIEW, PREVIEW_DEAD_NETWORK_CODE } from '../preview/flag';
import { AUTH_TIMEOUT_MS, timedFetch } from '../net/timedFetch';
import { friendlyAuthError, mailLimit } from '../auth/signInOptions';

type SessionStatus = 'loading' | 'signed_out' | 'signed_in' | 'unconfigured';

/**
 * Accounts without friction (docs/34 §5): the intake starts on a silent anonymous session
 * (when the project allows it); "Save your plan" links Apple (iOS only), Google or a
 * 6-digit email code to the SAME user id, so nothing is copied or lost. Signing in with an
 * identity that already has an account signs in to it and the server merges the anonymous
 * draft by rule (§5 9c). No passwords. User copy never names vendors.
 */
export type AccountProvider = 'apple' | 'google' | 'email';
export interface AccountResult {
  outcome: 'linked' | 'signed_in' | 'merged' | 'cancelled';
  provider: AccountProvider;
  /** "pending_edit" when the existing account already had an OS (answers wait as an edit). */
  mergeOutcome?: string;
  firstName?: string;
}

interface SessionContextValue {
  status: SessionStatus;
  /** The sign-in could not be checked because the server was not reached (status stays 'loading'). */
  offline: boolean;
  /** The check has had no answer for RESTORE_PATIENCE_MS; it is still running, and nothing has been decided. */
  stillTrying: boolean;
  /** Checks the sign-in again; resolves when the answer (or another failure) is in. */
  retrySession: () => Promise<void>;
  session: Session | null;
  user: User | null;
  accessToken?: string;
  isAnonymous: boolean;
  /** The name from Apple / Google / the code screen (account data, never an intake answer). */
  firstName?: string;
  error?: string;
  /** Silent anonymous session on "Start". False when the project does not allow it: the draft stays on this device. */
  startAnonymous: () => Promise<boolean>;
  /** `review: true` only for the App Review account: no email was sent; the reviewer types the code given in the store console. */
  sendEmailCode: (email: string) => Promise<{ review: boolean }>;
  verifyEmailCode: (email: string, code: string, firstName?: string) => Promise<AccountResult>;
  /** Settings: change the name APM greets you with. Throws when it did not save. */
  updateName: (name: string) => Promise<void>;
  signInWithApple: () => Promise<AccountResult>;
  /** `onSheetClosed` fires the moment the sign-in sheet comes back cancelled or dismissed. */
  signInWithGoogle: (options?: { onSheetClosed?: () => void }) => Promise<AccountResult>;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

// With no connection the library retries for about 26 s before it says so; she is told it is
// still trying after this long. Only the words on screen change: nothing is decided or thrown away.
// Short, so an offline launch shows the saved plan within three seconds.
const RESTORE_PATIENCE_MS = 2_000;

const alreadyExists = (error: { code?: string; message?: string } | null | undefined) =>
  Boolean(error && (/identity_already_exists|email_exists|user_already_exists/.test(error.code ?? '') || /already (been )?(registered|exists|linked)/i.test(error.message ?? '')));

/**
 * The free web preview's session (EXPO_PUBLIC_APM_PREVIEW=1): the same three states the app
 * knows (signed out, anonymous, account) with no auth provider behind them. "Start" makes the
 * anonymous session; any sign-in button makes the sample account at once. Nothing is sent
 * anywhere; the sample server (src/preview/server.ts) holds the data in this browser.
 */
const PREVIEW_SESSION_KEY = 'apm.preview.session.v1';
type PreviewAccount = { kind: 'anonymous' | 'account'; name?: string };
function PreviewSessionProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<PreviewAccount | undefined>(() => {
    try { const raw = readSync(PREVIEW_SESSION_KEY); return raw ? (JSON.parse(raw) as PreviewAccount) : undefined; } catch { return undefined; }
  });
  const value = useMemo<SessionContextValue>(() => {
    const become = (next: PreviewAccount | undefined) => {
      if (next) writeSync(PREVIEW_SESSION_KEY, JSON.stringify(next)); else removeSync(PREVIEW_SESSION_KEY);
      setAccount(next);
    };
    /** Any sign-in: an anonymous setup is kept ("linked"); otherwise the finished sample account. */
    const signIn = async (provider: AccountProvider, name?: string): Promise<AccountResult> => {
      const linked = account?.kind === 'anonymous';
      if (!linked) await previewSample('sample-account');
      const clean = name?.trim().slice(0, 60);
      if (clean) await saveDisplayName(clean, 'preview').catch(() => undefined);
      become({ kind: 'account', ...(clean ? { name: clean } : account?.name ? { name: account.name } : {}) });
      return { outcome: linked ? 'linked' : 'signed_in', provider, ...(clean ? { firstName: clean } : {}) };
    };
    const session = account ? ({
      access_token: `preview-${account.kind}`,
      user: { id: '00000000-0000-4000-8000-0000000000aa', is_anonymous: account.kind === 'anonymous', user_metadata: account.name ? { display_name: account.name } : {}, ...(account.kind === 'account' ? { email: 'sample@example.com' } : {}) },
    } as unknown as Session) : null;
    return {
      status: account ? 'signed_in' : 'signed_out',
      offline: false,
      stillTrying: false,
      retrySession: async () => undefined,
      session,
      user: session?.user ?? null,
      ...(session ? { accessToken: session.access_token } : {}),
      isAnonymous: account?.kind === 'anonymous',
      ...(account?.name ? { firstName: account.name } : {}),
      startAnonymous: async () => { if (!account) become({ kind: 'anonymous' }); return true; },
      // The review address gets the review-code box, as in the store build (the sample server decides).
      sendEmailCode: async (email) => ({ review: Boolean((await reviewerSignIn({ email: email.trim().toLowerCase() }))?.review) }),
      verifyEmailCode: async (_email, code, name) => {
        if (code.trim() === PREVIEW_DEAD_NETWORK_CODE) {
          // A call that never answers, through the real timed fetch: the screen must give up with a retry sentence.
          try { await timedFetch('dead-network:verify', {}, AUTH_TIMEOUT_MS, (_i, init) => new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))))); }
          catch (cause) { throw new Error(friendlyAuthError(cause)); }
        }
        return signIn('email', name);
      },
      updateName: async (name) => { await saveDisplayName(name, 'preview'); if (account) become({ ...account, name: name.trim().slice(0, 60) }); },
      signInWithApple: () => signIn('apple'),
      signInWithGoogle: () => signIn('google'),
      signOut: async () => { await previewSample('reset'); become(undefined); },
    };
  }, [account]);
  useKeptForAccount(value.status, value.user?.id);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  return PREVIEW ? <PreviewSessionProvider>{children}</PreviewSessionProvider> : <LiveSessionProvider>{children}</LiveSessionProvider>;
}

/** The saved plan and unsent words belong to one account: gone at sign-out, or when another signs in. */
function useKeptForAccount(status: SessionStatus, userId: string | undefined) {
  useEffect(() => {
    if (status === 'signed_out') clearKept();
    else if (userId) keepOnlyFor(userId);
  }, [status, userId]);
}

function LiveSessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<SessionStatus>('loading');
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState<string>();
  const [firstName, setFirstName] = useState<string>();
  // The email-code mode chosen when the code was sent.
  const emailMode = useRef<'link' | 'signin' | 'existing' | 'review'>('signin');
  // The anonymous session's token, kept while signing in to an existing account (merge proof).
  const anonymousToken = useRef<string | undefined>(undefined);
  // The sign-in could not be checked (the server was not reached). `status` stays 'loading', so
  // every guard waits: she is neither sent to the signed-out page nor let into anything.
  const [offline, setOffline] = useState(false);
  const [stillTrying, setStillTrying] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const checked = useRef<() => void>(() => undefined);
  // The check now running (or the last one): true when the server was not reached.
  const restoring = useRef<Promise<boolean>>(Promise.resolve(false));

  useEffect(() => {
    if (!isSupabaseConfigured()) {
      setStatus('unconfigured');
      return;
    }
    const supabase = getSupabaseClient();
    let active = true;
    // One refresh-and-retry when the API answers 401 (an expired token after a long background).
    setAccessTokenRefresher(async () => (await supabase.auth.refreshSession()).data.session?.access_token);
    const patience = setTimeout(() => setStillTrying(true), RESTORE_PATIENCE_MS);
    const answered = () => { clearTimeout(patience); setStillTrying(false); };
    restoring.current = supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return false;
      answered();
      checked.current();
      if (sessionError) console.warn('APM session restore failed', sessionError.message);
      // No answer from the server is not "signed out": the sign-in is still on the device.
      // A refused (expired or revoked) sign-in is a different error and still signs out.
      const unreached = isAuthRetryableFetchError(sessionError);
      setOffline(unreached);
      if (unreached) return true;
      setSession(data.session);
      setStatus(data.session ? 'signed_in' : 'signed_out');
      return false;
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return;
      // The library also sends an empty first event when it could not reach the server; getSession above says which it was.
      if (event === 'INITIAL_SESSION' && !nextSession) return;
      answered();
      setOffline(false);
      setError(undefined);
      setSession(nextSession);
      setStatus(nextSession ? 'signed_in' : 'signed_out');
    });
    return () => {
      active = false;
      clearTimeout(patience);
      setAccessTokenRefresher(undefined);
      subscription.unsubscribe();
    };
  }, [attempt]);

  // RevenueCat app user id = Supabase user id (docs/33); forgotten on sign-out.
  const userId = session?.user?.id;
  useKeptForAccount(status, userId);
  useEffect(() => {
    if (userId) void identifyBillingUser(userId).catch(() => undefined);
    else void forgetBillingUser();
  }, [userId]);

  const isAnonymous = Boolean((session?.user as (User & { is_anonymous?: boolean }) | undefined)?.is_anonymous);

  const value = useMemo<SessionContextValue>(() => {
    const supabase = () => getSupabaseClient();
    // The typed name goes to BOTH the auth profile and the identity Today greets with
    // (PUT /v1/profile/name -> user_profiles.display_name), as the account just signed in to.
    // Sign-in never fails over a name; Settings (`strict`) reports a failure.
    const saveName = async (name?: string, strict = false) => {
      const clean = name?.trim().slice(0, 60);
      if (!clean) return;
      setFirstName(clean);
      await supabase().auth.updateUser({ data: { display_name: clean } }).catch(() => undefined);
      try {
        const token = (await supabase().auth.getSession()).data.session?.access_token;
        if (!token) throw new Error('not signed in');
        await saveDisplayName(clean, token);
      } catch (cause) { if (strict) throw cause; }
    };
    /** After signing in to an EXISTING account: the server merges the anonymous draft. */
    const mergeFromAnonymous = async (nextToken?: string): Promise<string | undefined> => {
      const anonToken = anonymousToken.current;
      anonymousToken.current = undefined;
      if (!anonToken || !nextToken) return undefined;
      try { return (await mergeAnonymousIntakeDraft(anonToken, nextToken)).outcome; }
      catch { return undefined; /* the device still holds the draft and re-saves it under the account */ }
    };
    const fail = (cause: unknown, provider?: 'apple' | 'google'): never => {
      console.warn('APM account step failed', cause instanceof Error ? cause.message : cause);
      const message = friendlyAuthError(cause, provider, Platform.OS);
      setError(message);
      throw Object.assign(new Error(message), { mailLimit: mailLimit(cause) });
    };

    return {
      status,
      offline,
      stillTrying,
      retrySession: async () => {
        // A check still running is waited for, never cut off: a sign-in renewed by the server
        // but not yet saved would be lost with the old client.
        if (!(await restoring.current)) return;
        await resetSupabaseClient();
        await new Promise<void>((done) => { checked.current = done; setAttempt((n) => n + 1); });
      },
      session,
      user: session?.user ?? null,
      accessToken: session?.access_token,
      isAnonymous,
      firstName: firstName ?? ((session?.user?.user_metadata as { display_name?: string; given_name?: string; full_name?: string } | undefined)?.display_name
        ?? (session?.user?.user_metadata as { given_name?: string } | undefined)?.given_name),
      error,
      startAnonymous: async () => {
        if (!isSupabaseConfigured()) return false;
        if (session) return true;
        // A sign-in kept on the device but not checked yet must never be replaced by an anonymous one.
        const kept = await supabase().auth.getSession();
        if (kept.data.session) return true;
        if (isAuthRetryableFetchError(kept.error)) return false;
        const { error: anonError } = await supabase().auth.signInAnonymously();
        if (anonError) { console.warn('APM anonymous session unavailable', anonError.message); return false; }
        return true;
      },
      sendEmailCode: async (email) => {
        setError(undefined);
        const address = email.trim().toLowerCase();
        try {
          // App Review demo account (docs/33 §8): the server says so only for its one address.
          if ((await reviewerSignIn({ email: address }))?.review) { emailMode.current = 'review'; return { review: true }; }
          if (session && isAnonymous) {
            const { error: linkError } = await supabase().auth.updateUser({ email: address });
            if (!linkError) { emailMode.current = 'link'; return { review: false }; }
            if (!alreadyExists(linkError)) throw linkError;
            // The address already has an account: sign in to it; the draft merges after.
            anonymousToken.current = session.access_token;
            emailMode.current = 'existing';
            const { error: otpError } = await supabase().auth.signInWithOtp({ email: address, options: { shouldCreateUser: false } });
            if (otpError) throw otpError;
            return { review: false };
          }
          emailMode.current = 'signin';
          const { error: otpError } = await supabase().auth.signInWithOtp({ email: address, options: { shouldCreateUser: true } });
          if (otpError) throw otpError;
          return { review: false };
        } catch (cause) { return fail(cause); }
      },
      updateName: (name) => saveName(name, true),
      verifyEmailCode: async (email, code, name) => {
        setError(undefined);
        const address = email.trim().toLowerCase();
        try {
          if (emailMode.current === 'review') {
            const review = await reviewerSignIn({ email: address, code: code.trim() });
            if (!review?.session) throw new Error('code did not match');
            if (session && isAnonymous) anonymousToken.current = session.access_token;
            const { data, error: setError_ } = await supabase().auth.setSession(review.session);
            if (setError_) throw setError_;
            await saveName(name);
            const mergeOutcome = await mergeFromAnonymous(data.session?.access_token);
            return { outcome: mergeOutcome ? 'merged' : 'signed_in', provider: 'email', ...(mergeOutcome ? { mergeOutcome } : {}), ...(name ? { firstName: name } : {}) };
          }
          const type = emailMode.current === 'link' ? 'email_change' : 'email';
          const { data, error: verifyError } = await supabase().auth.verifyOtp({ email: address, token: code.trim(), type });
          if (verifyError) throw verifyError;
          await saveName(name);
          if (emailMode.current === 'existing') {
            const mergeOutcome = await mergeFromAnonymous(data.session?.access_token);
            return { outcome: 'merged', provider: 'email', ...(mergeOutcome ? { mergeOutcome } : {}), ...(name ? { firstName: name } : {}) };
          }
          return { outcome: emailMode.current === 'link' ? 'linked' : 'signed_in', provider: 'email', ...(name ? { firstName: name } : {}) };
        } catch (cause) { return fail(cause); }
      },
      signInWithApple: async () => {
        setError(undefined);
        if (Platform.OS !== 'ios') return fail(new Error('Apple sign-in is iOS only'));
        try {
          // Native module, iOS only: loaded on demand so web and Android never import it.
          const Apple = await import('expo-apple-authentication');
          const rawNonce = Crypto.randomUUID();
          const hashed = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);
          const credential = await Apple.signInAsync({
            requestedScopes: [Apple.AppleAuthenticationScope.FULL_NAME, Apple.AppleAuthenticationScope.EMAIL],
            nonce: hashed,
          }).catch((cause: { code?: string }) => { if (cause?.code === 'ERR_REQUEST_CANCELED') return null; throw cause; });
          if (!credential) return { outcome: 'cancelled', provider: 'apple' };
          if (!credential.identityToken) throw new Error('Apple returned no identity token');
          // Apple returns the name only on the first authorisation: save it at once.
          const name = credential.fullName?.givenName ?? undefined;
          if (session && isAnonymous) {
            const { error: linkError } = await supabase().auth.linkIdentity({ provider: 'apple', token: credential.identityToken, nonce: rawNonce });
            if (!linkError) { await saveName(name); return { outcome: 'linked', provider: 'apple', ...(name ? { firstName: name } : {}) }; }
            if (!alreadyExists(linkError)) throw linkError;
            anonymousToken.current = session.access_token;
          }
          const { data, error: signInError } = await supabase().auth.signInWithIdToken({ provider: 'apple', token: credential.identityToken, nonce: rawNonce });
          if (signInError) throw signInError;
          await saveName(name);
          const mergeOutcome = await mergeFromAnonymous(data.session?.access_token);
          return { outcome: mergeOutcome ? 'merged' : 'signed_in', provider: 'apple', ...(mergeOutcome ? { mergeOutcome } : {}), ...(name ? { firstName: name } : {}) };
        } catch (cause) { return fail(cause, 'apple'); }
      },
      signInWithGoogle: async (options) => {
        setError(undefined);
        try {
          const redirectTo = Linking.createURL('auth/callback');
          const openFlow = async (url: string | undefined) => {
            if (!url) throw new Error('No sign-in address returned');
            // Opens on api.aplayermode.com first, so iOS names our domain (src/integrations/authStart.ts).
            const start = authStartUrl(url, { provider: 'google', returnUrl: redirectTo, apiBase: apiBaseUrl(), platform: Platform.OS });
            const returned = await openAuthSheet(WebBrowser.openAuthSessionAsync, start, redirectTo, options?.onSheetClosed);
            if (!returned) return null;
            const parsed = new URL(returned);
            const params = new URLSearchParams(parsed.search || parsed.hash.replace(/^#/, ''));
            const failure = params.get('error_code') ?? params.get('error');
            if (failure) return { failure };
            const code = params.get('code');
            if (!code) throw new Error('No sign-in code returned');
            const { data, error: exchangeError } = await supabase().auth.exchangeCodeForSession(code);
            if (exchangeError) throw exchangeError;
            return { session: data.session };
          };
          if (session && isAnonymous) {
            const { data, error: linkError } = await supabase().auth.linkIdentity({ provider: 'google', options: { redirectTo, skipBrowserRedirect: true } });
            if (linkError) throw linkError;
            const linked = await openFlow(data.url);
            if (!linked) return { outcome: 'cancelled', provider: 'google' };
            if (!('failure' in linked)) return { outcome: 'linked', provider: 'google' };
            if (!/identity_already_exists|already/.test(linked.failure ?? '')) throw new Error(linked.failure);
            anonymousToken.current = session.access_token;
          }
          const { data, error: oauthError } = await supabase().auth.signInWithOAuth({ provider: 'google', options: { redirectTo, skipBrowserRedirect: true } });
          if (oauthError) throw oauthError;
          const signedIn = await openFlow(data.url);
          if (!signedIn) return { outcome: 'cancelled', provider: 'google' };
          if ('failure' in signedIn) throw new Error(signedIn.failure);
          const name = (signedIn.session?.user.user_metadata as { given_name?: string; name?: string } | undefined)?.given_name;
          if (name) setFirstName(name);
          const mergeOutcome = await mergeFromAnonymous(signedIn.session?.access_token);
          return { outcome: mergeOutcome ? 'merged' : 'signed_in', provider: 'google', ...(mergeOutcome ? { mergeOutcome } : {}), ...(name ? { firstName: name } : {}) };
        } catch (cause) { return fail(cause, 'google'); }
      },
      signOut: async () => {
        const supabase = getSupabaseClient();
        if (session?.access_token) await disableApmPushForSignOut(session.access_token);
        const { error: signOutError } = await supabase.auth.signOut();
        // The name typed this session belongs to the account just left, never to the next one.
        if (!signOutError) setFirstName(undefined);
        if (signOutError) {
          setError(friendlyAuthError(signOutError));
          throw signOutError;
        }
      },
    };
  }, [error, firstName, isAnonymous, offline, session, status, stillTrying]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession must be used inside SessionProvider');
  return value;
}
