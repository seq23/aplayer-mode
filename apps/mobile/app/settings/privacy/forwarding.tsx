import { useCallback, useEffect, useState } from 'react';
import { MAIL_FORWARDING_CONSENT_BUTTON, MAIL_FORWARDING_CONSENT_TITLE, MAIL_FORWARDING_CONSENT_VERSION, mailForwardingConsentLines } from '@apm/planning';
import { deleteForwardedSubscription, fetchMailForwarding, turnOffMailForwarding, turnOnMailForwarding, type MailForwarding } from '../../../src/api/apmApi';
import { plainError } from '../../../src/api/errors';
import { HeldBackNotice } from '../../../src/components/HeldBackNotice';
import { Body, Button, Card, CardTitle, ErrorState, Label, Muted, Pill, Screen, SectionTitle } from '../../../src/components/ui';
import { legalPageUrl, openExternal } from '../../../src/links/external';
import { useSession } from '../../../src/state/session';
import { TryAgain, useTryAgain } from '../../../src/components/tryAgain';

/** Settings → Privacy → Forward email: the words first, then the member's private address. */
export default function ForwardingScreen() {
  const { accessToken, user } = useSession();
  const [state, setState] = useState<MailForwarding>();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const [confirm, setConfirm] = useState<'off' | 'new'>();
  const retry = useTryAgain(Boolean(state));

  const load = useCallback(async () => {
    setError(undefined);
    try {
      setState(await fetchMailForwarding(accessToken ?? ''));
    } catch (caught) {
      setState(undefined);
      setError(plainError(caught, 'That did not work. Try again.'));
    }
  }, [accessToken]);
  useEffect(() => { void load(); }, [load]);

  const act = async (name: string, work: () => Promise<unknown>) => {
    setBusy(name);
    setError(undefined);
    try {
      await work();
      setConfirm(undefined);
      setState(await fetchMailForwarding(accessToken ?? ''));
    } catch (caught) {
      setError(plainError(caught, 'That did not work. Try again.'));
    } finally {
      setBusy(undefined);
    }
  };
  const turnOn = (name: string, input: { consentVersion?: string; newAddress?: boolean }) => act(name, () => turnOnMailForwarding(input, accessToken ?? ''));

  const mailbox = state?.mailbox ?? user?.email ?? 'the email address you sign in with';
  const words = mailForwardingConsentLines(mailbox);
  const ready = state?.available && state.on && state.consented;

  return (
    <Screen title={MAIL_FORWARDING_CONSENT_TITLE} subtitle="On Executive Suite and Autopilot. You choose each email; APM never opens your inbox.">
      {error ? <ErrorState message={error} action={state ? undefined : <TryAgain retry={retry} variant="secondary" icon="refresh-cw" onPress={load} />} /> : null}
      {!state && !error ? <Muted>Checking whether forwarding is on…</Muted> : null}

      {state && !state.available ? (
        <Card tone="muted">
          <Pill>Not switched on</Pill>
          <Body>{state.on ? 'Forwarding is switched off right now. Mail you forward is turned away unread.' : 'Forwarding email to APM is not switched on yet. There is no address to send to, and no email is read this way.'}</Body>
        </Card>
      ) : null}

      {state?.available && !(state.on && state.consented) ? (
        <Card>
          <CardTitle>Before you agree</CardTitle>
          {words.map((line) => <Body key={line}>{line}</Body>)}
          <Button label={MAIL_FORWARDING_CONSENT_BUTTON} busy={busy === 'agree'} onPress={() => void turnOn('agree', { consentVersion: MAIL_FORWARDING_CONSENT_VERSION })} />
        </Card>
      ) : null}

      {state?.on ? <HeldBackNotice count={state.heldBackLast7Days} /> : null}

      {ready ? (
        <>
          <Card tone="accent">
            <Pill tone={state.paused ? 'warning' : 'success'}>{state.paused ? 'Paused' : 'On'}</Pill>
            {state.paused ? <Body>Too many messages in an hour could not be accepted, so this address is paused. Get a new address to start again.</Body> : null}
            <Label>Your private address</Label>
            <Body strong>{state.address}</Body>
            <Muted>Keep it to yourself. Only mail sent from {mailbox} is accepted.</Muted>
          </Card>
          <SectionTitle>How to forward one email</SectionTitle>
          <Card>
            <Body>1. Open the email in Gmail or your mail app.</Body>
            <Body>2. Tap Forward.</Body>
            <Body>3. Paste your private address in To, and send it from {mailbox}.</Body>
            <Muted>Forward each one yourself. Automatic forwarding and Gmail filters are not accepted. What APM finds appears in your Radar.</Muted>
          </Card>
          {state.unreadLast30Days > 0 ? (
            <Card tone="warning">
              <Body>{state.unreadLast30Days === 1 ? '1 forwarded email was' : `${state.unreadLast30Days} forwarded emails were`} not read in the last 30 days.</Body>
              <Muted>That happens when a message is too large, comes from another address, is a sign-in code or security alert, or cannot be read in time.</Muted>
            </Card>
          ) : null}
        </>
      ) : null}

      {state?.subscriptions.length ? (
        <>
          <SectionTitle>Subscriptions found in forwarded mail</SectionTitle>
          {state.subscriptions.map((item) => (
            <Card key={item.id}>
              <CardTitle>{item.service}</CardTitle>
              <Muted>{`${item.amount.toFixed(2)} ${item.currency}${item.cadence === 'unknown' ? '' : `, ${item.cadence}`}, ${item.date}`}</Muted>
              <Button label="Delete" accessibilityLabel={`Delete ${item.service}`} variant="secondary" busy={busy === item.id} onPress={() => void act(item.id, () => deleteForwardedSubscription(item.id, accessToken ?? ''))} />
            </Card>
          ))}
        </>
      ) : null}

      {state?.on ? (
        <Card>
          {ready ? (confirm === 'new' ? (
            <>
              <Body>Get a new address? The one above stops working at once.</Body>
              <Button label="Yes, new address" busy={busy === 'new'} onPress={() => void turnOn('new', { newAddress: true })} />
              <Button label="Keep this one" variant="secondary" onPress={() => setConfirm(undefined)} />
            </>
          ) : <Button label="Get a new address" variant="secondary" onPress={() => setConfirm('new')} />) : null}
          {confirm === 'off' ? (
            <>
              <Body>Turn forwarding off? The address stops working at once and items found from forwarded mail are removed. Tasks already on your list stay.</Body>
              <Button label="Yes, turn off" variant="danger" busy={busy === 'off'} onPress={() => void act('off', () => turnOffMailForwarding(accessToken ?? ''))} />
              <Button label="Leave it on" variant="secondary" onPress={() => setConfirm(undefined)} />
            </>
          ) : <Button label="Turn forwarding off" variant="danger" onPress={() => setConfirm('off')} />}
        </Card>
      ) : null}

      {ready ? (
        <>
          <SectionTitle>What you agreed to</SectionTitle>
          <Card tone="muted">
            {words.map((line) => <Muted key={line}>{line}</Muted>)}
          </Card>
        </>
      ) : null}
      <Button label="Privacy Policy" variant="secondary" onPress={() => void openExternal({ kind: 'web', url: legalPageUrl('privacy') })} />
    </Screen>
  );
}
