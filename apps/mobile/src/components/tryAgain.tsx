/**
 * The one Try again button. With one bar of signal a retry can fail at once and bring back the very
 * same screen, which reads as a dead button: so every tap shows it working, then says it tried.
 */
import { useState } from 'react';
import { Body, Button, LinkButton, type ButtonVariant, type IconName } from './ui';

export const STILL_UNREACHED = 'We tried again and still couldn\'t reach it.';
/** A try that fails at once still shows the button working for this long. */
export const TRY_AGAIN_SHOWN_MS = 400;

export interface TryAgainState { tried: boolean; trying: boolean; run: (attempt: () => unknown) => void }

/**
 * Held by the screen, not by the button: a retry can swap the screen to loading, which takes the
 * button away, and it must come back still working or already saying it tried. `recovered` is true
 * only once what failed has really arrived.
 *
 * `attempt` returns its promise when the failure stays on screen while it tries, so the words never
 * claim a failure before the try has ended.
 */
export function useTryAgain(recovered: boolean): TryAgainState {
  const [tried, setTried] = useState(false);
  const [trying, setTrying] = useState(false);
  // Not while a try is running: some screens clear their error as the try starts, which is not recovery.
  if (recovered && tried && !trying) setTried(false);
  const run = (attempt: () => unknown) => {
    setTried(true);
    setTrying(true);
    void Promise.all([
      new Promise((done) => setTimeout(done, TRY_AGAIN_SHOWN_MS)),
      new Promise((done) => done(attempt())).catch(() => undefined), // the screen says what failed
    ]).then(() => setTrying(false));
  };
  return { tried, trying, run };
}

export function TryAgain({ retry, onPress, label = 'Try again', still = STILL_UNREACHED, variant, icon, link = false }: {
  retry: TryAgainState; onPress: () => unknown; label?: string; still?: string; variant?: ButtonVariant; icon?: IconName; link?: boolean;
}) {
  const press = () => retry.run(onPress);
  return (
    <>
      {link
        ? <LinkButton label={label} disabled={retry.trying} onPress={press} />
        : <Button label={label} variant={variant} icon={icon} busy={retry.trying} onPress={press} />}
      {retry.tried && !retry.trying ? <Body muted live>{still}</Body> : null}
    </>
  );
}
