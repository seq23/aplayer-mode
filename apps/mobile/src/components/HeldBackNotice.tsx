import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { fetchMailForwarding } from '../api/apmApi';
import { useSession } from '../state/session';
import { Body, Card, Muted } from './ui';

/** docs/42: something APM read in a forwarded email and did not keep is never silent. */
export function HeldBackNotice({ count }: { count: number }) {
  if (!(count > 0)) return null;
  return (
    <Card tone="warning">
      <Body>{count === 1 ? 'APM left out 1 item it found in your forwarded email in the last 7 days.' : `APM left out ${count} items it found in your forwarded email in the last 7 days.`}</Body>
      <Muted>That can happen when an item asks for money, includes a link or phone number, or APM could not be sure of it. Open the email and check it yourself.</Muted>
    </Card>
  );
}

/** The same notice on Radar, where forwarded mail shows up. Nothing when forwarding is off for this member. */
export function ForwardedHeldBack() {
  const { accessToken } = useSession();
  const [count, setCount] = useState(0);
  useFocusEffect(useCallback(() => {
    let live = true;
    if (accessToken) {
      fetchMailForwarding(accessToken)
        .then((state) => { if (live) setCount(state.on ? state.heldBackLast7Days : 0); })
        .catch(() => { if (live) setCount(0); });
    }
    return () => { live = false; };
  }, [accessToken]));
  return <HeldBackNotice count={count} />;
}
