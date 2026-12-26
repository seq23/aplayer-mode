import { useEffect, useState } from 'react';
import { Body, Card, CardTitle, Label, Muted } from './ui';
import { dayIn, savedDayWords, savedWhenWords } from '../content/savedPlan';
import { SAVED_PLAN_DAYS, savedPlan, unsentDrafts, type SavedStep } from '../state/keptCopy';

const line = (step: SavedStep) => (step.done ? `Done: ${step.title}` : step.title);

/**
 * The last plan this phone was shown, dated, and the words not sent yet. Read only: it is what she
 * can rely on while the app has no connection, never a claim that anything is up to date.
 * `owner` is given when the account is known; while the sign-in cannot be checked it is the one
 * account whose records are still on the phone. `after` holds it back on a screen that usually
 * finishes loading first.
 */
export function SavedToday({ owner, after = 0 }: { owner?: string; after?: number }) {
  const [waited, setWaited] = useState(!after);
  useEffect(() => {
    if (waited) return;
    const timer = setTimeout(() => setWaited(true), after);
    return () => clearTimeout(timer);
  }, [after, waited]);
  // Re-read once a minute, so "not today" turns true at midnight on a screen left open.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(tick);
  }, []);
  const plan = savedPlan(owner, now);
  const unsent = unsentDrafts(owner);
  if (!waited) return null;
  return (
    <>
      {plan ? (
        <Card>
          <Label tone="accent">Your saved plan</Label>
          <CardTitle>{`Saved ${savedWhenWords(plan.savedAt)}`}</CardTitle>
          {plan.date !== dayIn(now, plan.timeZone) ? <Body>{`This plan is for ${savedDayWords(plan.date)}, not today.`}</Body> : null}
          {plan.goal ? <><Label>Main goal</Label><Body>{plan.goal}</Body></> : null}
          {plan.priority ? <><Label>Do this first</Label><Body>{line(plan.priority)}</Body></> : null}
          {plan.steps.length ? <><Label>The rest of the day</Label>{plan.steps.map((step, i) => <Body key={`${i}-${step.title}`}>{line(step)}</Body>)}</> : null}
          {plan.blocks.length ? <><Label>Schedule</Label>{plan.blocks.map((block, i) => <Body key={`${i}-${block}`}>{block}</Body>)}</> : null}
          {plan.held ? <Body>Your steps open after today's check-in, once you're back online.</Body> : null}
          <Muted>{`Read only until you're back online. A saved plan shows for ${SAVED_PLAN_DAYS} days.`}</Muted>
        </Card>
      ) : null}
      {unsent.length ? (
        <Card tone="muted">
          <CardTitle>Typed, not sent yet</CardTitle>
          {unsent.map((draft) => <Card key={draft.slot}><Label>{draft.label}</Label><Body>{draft.words}</Body></Card>)}
          <Muted>Still on this phone. Send it when you're back online.</Muted>
        </Card>
      ) : null}
    </>
  );
}
