// React wiring for CoachCallController: one controller per call screen, the AppState hang-up,
// and a hang-up when the screen goes away mid-call (navigation, sign-out, tab change).
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { CoachPersonaId, LiveCallPurpose } from '@apm/policy';
import { CoachCallController, type CallView, type CoachCallMode } from './avatarSession';

export function useCoachCall(input: { mode: CoachCallMode; personaId?: CoachPersonaId; purpose?: LiveCallPurpose; accessToken: string; onBalance?: (seconds: number) => void }) {
  const onBalanceRef = useRef(input.onBalance);
  onBalanceRef.current = input.onBalance;
  const [controller] = useState(
    () => new CoachCallController({ mode: input.mode, personaId: input.personaId, ...(input.purpose ? { purpose: input.purpose } : {}), accessToken: input.accessToken, onBalance: (s) => onBalanceRef.current?.(s) }),
  );
  const [view, setView] = useState<CallView>(controller.current);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const unsubscribe = controller.subscribe(setView);
    const appState = AppState.addEventListener('change', (state) => controller.onAppStateChange(state));
    return () => {
      unsubscribe();
      appState.remove();
      if (controller.isOpen()) void controller.hangUp('closed');
    };
  }, [controller]);

  useEffect(() => {
    if (view.phase !== 'live') return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [view.phase]);

  const elapsedSeconds = view.phase === 'live' && view.liveSince ? Math.max(0, Math.floor((now - view.liveSince) / 1000)) : 0;
  return { view, controller, elapsedSeconds };
}
