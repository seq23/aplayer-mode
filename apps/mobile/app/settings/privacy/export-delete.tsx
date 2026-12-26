import { useState } from 'react';
import { Platform, Share } from 'react-native';
import {
  Body,
  Button,
  Card,
  CardTitle,
  ErrorState,
  Screen,
  SectionTitle,
  Toast,
} from '../../../src/components/ui';
import { exportMyData, requestDeletion } from '../../../src/api/apmApi';
import { forgetPartnerRef } from '../../../src/billing/partnerRef';
import { clearKept } from '../../../src/state/keptCopy';
import { router } from 'expo-router';
import { useSession } from '../../../src/state/session';
import { plainError } from '../../../src/api/errors';
import { browserDownload, exportMessage, handOverExport } from '../../../src/integrations/exportFile';

const NO_ACCOUNT_YET = 'Nothing is set up on this device yet, so there is no data to export or delete. Start APM or sign in first.';

export default function ExportDeleteScreen() {
  const { accessToken, signOut } = useSession();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState<'export' | 'delete'>();
  const [message, setMessage] = useState<string>();
  const [error, setError] = useState<string>();

  const runExport = async () => {
    if (busy) return;
    // No session yet (nothing set up on this device): say so, never a tap that does nothing (tap-through, 22 Nov 2026).
    if (!accessToken) { setMessage(undefined); setError(NO_ACCOUNT_YET); return; }
    setBusy('export'); setError(undefined); setMessage(undefined);
    try {
      const result = await exportMyData(accessToken);
      const handoff = await handOverExport({
        web: Platform.OS === 'web',
        download: browserDownload,
        share: (name, text) => Share.share({ title: name, message: text }),
      }, result.export, result.export.generatedAt);
      setMessage(exportMessage(handoff, result.export.generatedAt));
    } catch (cause) {
      setError(plainError(cause, 'The export did not finish. Try again.'));
    } finally { setBusy(undefined); }
  };

  const queueDeletion = async () => {
    if (busy) return;
    if (!accessToken) { setMessage(undefined); setError(NO_ACCOUNT_YET); return; }
    setBusy('delete'); setError(undefined); setMessage(undefined);
    try {
      await requestDeletion(accessToken);
      forgetPartnerRef();
      clearKept();
      await signOut().catch(() => undefined);
      router.replace({ pathname: '/welcome', params: { deleted: '1' } });
    } catch (cause) {
      setError(plainError(cause, 'Deletion was not requested. Check your connection and try again.'));
    } finally { setBusy(undefined); }
  };

  return (
    <Screen
      title="Your data should not be trapped."
      subtitle="Take a copy of everything APM holds, or delete your account and all of it."
    >
      {error ? <ErrorState message={error} /> : null}
      <Toast tone="success" message={message} />

      <SectionTitle>Export</SectionTitle>
      <Card>
        <CardTitle>Export my APM data</CardTitle>
        <Body muted>Everything APM knows about you and everything it did, made on the spot as one file you download or share. No support ticket.</Body>
        <Button label={busy === 'export' ? 'Generating…' : 'Generate export'} variant="secondary" onPress={() => void runExport()} />
      </Card>

      <SectionTitle>Connections</SectionTitle>
      <Card>
        <CardTitle>Disconnect without deleting your account</CardTitle>
        <Body muted>You can disconnect a calendar or inbox from Privacy & AI → Connections and keep your account.</Body>
      </Card>

      <SectionTitle>Delete</SectionTitle>
      <Card tone="danger">
        <CardTitle>Delete my APM account and data</CardTitle>
        {!confirmDelete ? (
          <>
            <Body>Your account, your OS, your history and your connections are erased within 24 hours, and you are signed out.</Body>
            <Button label="Delete my account" variant="danger" onPress={() => setConfirmDelete(true)} />
          </>
        ) : (
          <>
            <Body>Delete everything? This cannot be undone. Deleting does not cancel a subscription: cancel it first under Settings → Plan → Manage subscription.</Body>
            <Button label={busy === 'delete' ? 'Deleting…' : 'Delete everything'} variant="danger" onPress={() => void queueDeletion()} />
            <Button label="Keep my account" variant="secondary" onPress={() => setConfirmDelete(false)} />
          </>
        )}
      </Card>
    </Screen>
  );
}
