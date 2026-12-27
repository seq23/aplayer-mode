// A long coach conversation says it is AI again every 3 hours (AI-label panel M2, 26 Dec 2026). The
// count lives in memory with the chat itself and nothing about it is sent to the server.
import { useEffect, useRef, useState } from 'react';

export const AI_REMINDER_LINE = 'A reminder: you’re talking with an AI, not a person.';
const EVERY_MS = 3 * 60 * 60 * 1000;
const CHECK_MS = 30 * 1000;

/**
 * The turn counts after which a reminder is due. Only time that moved forward is counted, so a clock set
 * back adds nothing and a jump ahead (or a long stay in the background) gives one reminder, not a pile.
 * An empty chat starts over; a closed one stops counting.
 */
export function useAiReminders(turnCount: number, continuing: boolean): number[] {
  const clock = useRef<{ elapsed: number; seen: number } | null>(null);
  const [after, setAfter] = useState<number[]>([]);
  useEffect(() => {
    if (!turnCount) {
      clock.current = null;
      setAfter([]);
      return;
    }
    if (!continuing) return;
    const check = () => {
      const now = Date.now();
      const before = clock.current;
      const elapsed = before ? before.elapsed + Math.max(0, now - before.seen) : 0;
      const due = elapsed >= EVERY_MS;
      clock.current = { elapsed: due ? 0 : elapsed, seen: now };
      if (due) setAfter((current) => (current.includes(turnCount) ? current : [...current, turnCount]));
    };
    check();
    const timer = setInterval(check, CHECK_MS);
    return () => clearInterval(timer);
  }, [turnCount, continuing]);
  return after;
}
