import { TIMEOUT_MESSAGE } from '../net/timedFetch';
// Which "Continue with …" sign-in buttons the app shows, and the plain words for an auth failure.
// Pure (no React Native imports) so the tests can load it directly.

/**
 * Google sign-in is hidden until the Google provider is switched on in the Supabase project
 * (owner call 14 Nov 2026: Apple on, Google hidden). The code path stays; turning it back on is
 * this one line. This is account sign-in only: the Google calendar/email *connect* buttons in
 * Settings go through APM's own OAuth (src/integrations/oauth.ts), not Supabase's provider.
 */
export const GOOGLE_SIGN_IN_ENABLED = false;

export type SignInOption = 'apple' | 'google' | 'email';

/** The buttons on every account panel (sign-in, welcome back, save your plan), in order. */
export function signInOptions(platform: string, googleEnabled: boolean = GOOGLE_SIGN_IN_ENABLED): SignInOption[] {
  return [
    ...(platform === 'ios' ? (['apple'] as const) : []),
    ...(googleEnabled ? (['google'] as const) : []),
    'email',
  ];
}

const PROVIDER_NAME: Record<'apple' | 'google', string> = { apple: 'Apple', google: 'Google' };

/** One email code per address in this many seconds (the service's "minimum interval per user"). The one place the app keeps it. */
export const EMAIL_CODE_WAIT_SECONDS = 60;

export type MailLimit = { kind: 'too-soon'; seconds: number } | { kind: 'hourly' } | { kind: 'unnamed' };

/**
 * The service refused to mail a code. Its code (over_email_send_rate_limit) says only that much:
 * "too soon for this address" and "the hourly limit for everyone" share it (supabase/auth
 * internal/api/mail.go, read 24 Dec 2026). Inside that one code its two fixed sentences tell them
 * apart; any other sentence is `unnamed`, and nothing is claimed about why.
 */
export function mailLimit(error: unknown): MailLimit | undefined {
  const { code, message = '' } = (error ?? {}) as { code?: string; message?: string };
  if (code !== 'over_email_send_rate_limit') return undefined;
  const wait = /only request this after (\d+) second/i.exec(message);
  if (wait) return { kind: 'too-soon', seconds: Math.max(1, Number(wait[1])) };
  return /^email rate limit exceeded$/i.test(message) ? { kind: 'hourly' } : { kind: 'unnamed' };
}

/** The other sign-in buttons this device really has, besides the email code. */
export function otherSignInOptions(platform: string): Exclude<SignInOption, 'email'>[] {
  return signInOptions(platform).filter((o): o is Exclude<SignInOption, 'email'> => o !== 'email');
}

/** Supabase answers "Unsupported provider: provider is not enabled" (code provider_disabled). */
function providerNotEnabled(error: unknown): boolean {
  const { message = '', code = '' } = (error && typeof error === 'object' ? error : { message: String(error ?? '') }) as { message?: string; code?: string };
  return code === 'provider_disabled' || /provider is not enabled|unsupported provider/i.test(message);
}

/** Plain errors only: no vendor names, no codes (detail goes to logs). An unknown failure names no cause. */
export function friendlyAuthError(error: unknown, provider?: 'apple' | 'google', platform = ''): string {
  if (providerNotEnabled(error)) {
    return provider ? `${PROVIDER_NAME[provider]} sign-in isn't available yet. Use your email instead.` : 'That sign-in isn\'t available yet. Use your email instead.';
  }
  const message = error instanceof Error ? error.message : String((error as { message?: string } | null)?.message ?? error ?? '');
  if (/took too long|timed? ?out|aborted/i.test(message)) return TIMEOUT_MESSAGE;
  const { code, status } = (error ?? {}) as { code?: string; status?: number };
  // A failed Apple or Google sheet always leaves the email code; otherwise say "another way" only where there is one.
  const another = provider !== undefined || otherSignInOptions(platform).length > 0;
  const limit = mailLimit(error);
  if (limit?.kind === 'too-soon') return `A code was just sent to this address. You can ask for a new one in ${limit.seconds} ${limit.seconds === 1 ? 'second' : 'seconds'}.`;
  if (limit?.kind === 'hourly') return `We've sent all the codes we can right now. Try again in about an hour${another ? ', or use another way to sign in' : ''}.`;
  if (limit) return 'We couldn\'t send a code just now. Try again in a little while.';
  if (code === 'over_request_rate_limit') return 'Too many tries from this network. Wait a few minutes and try again.';
  if (code === 'otp_expired' || /token.*(expired|invalid)|code did(n't| not) match/i.test(message)) return 'That code didn\'t match. Try again or resend.';
  if (status === 429) return 'Too many tries. Wait a little and try again.';
  // Offline only when the request never got an answer: a server failure that mentions a fetch is not that.
  if (!status && /network request failed|failed to fetch|load failed|networkerror/i.test(message)) return 'You seem to be offline. Your answers are saved on this phone.';
  if (/configuration|not configured/i.test(message)) return 'Setup isn\'t finished on this build.';
  return another ? 'That didn\'t work. Try again, or use another way to save.' : 'That didn\'t work. Try again.';
}
