import { useEffect, useState } from 'react';
import { EMAIL_CODE_WAIT_SECONDS, type MailLimit } from './signInOptions';

/**
 * The Resend button's wait, for both screens that have one. It counts to a clock time, not ticks:
 * timers stop while the person is over in Mail reading the code, and the wait must not.
 *
 * `refusal` keeps what the service last said about mail: `stale` is a "too soon" sentence whose
 * wait is over (take it off the screen), `hourly` means offer the other ways to sign in.
 */
export function useResendWait() {
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [refusal, setRefusal] = useState<{ kind: MailLimit['kind']; words: string }>();
  const seconds = Math.max(0, Math.ceil((until - now) / 1000));

  useEffect(() => {
    if (seconds <= 0) return undefined;
    const t = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(t);
  }, [seconds, now]);

  const lock = (wait: number) => { const at = Date.now(); setNow(at); setUntil(at + wait * 1000); };

  return {
    locked: seconds > 0,
    label: seconds > 0 ? `Resend in ${seconds} s` : 'Resend the code',
    hourly: refusal?.kind === 'hourly',
    stale: refusal?.kind === 'too-soon' && seconds === 0 ? refusal.words : undefined,
    /** A code is on its way: the service takes no other for this address until the wait is over. */
    sent: () => { setRefusal(undefined); lock(EMAIL_CODE_WAIT_SECONDS); },
    /** A new try starts: forget what the last one was told. */
    clear: () => setRefusal(undefined),
    refused: (cause: unknown) => {
      const limit = (cause as { mailLimit?: MailLimit } | undefined)?.mailLimit;
      if (!limit) return;
      setRefusal({ kind: limit.kind, words: (cause as Error).message });
      if (limit.kind === 'too-soon') lock(limit.seconds);
    },
  };
}
