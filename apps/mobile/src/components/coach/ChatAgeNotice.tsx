import { useEffect, useState } from 'react';
import { COACH_CHAT_AGE_NOTICE, COACH_CHAT_AGE_NOTICE_VERSION } from '@apm/policy';
import { acceptChatNotice, fetchChatNotice } from '../../api/apmApi';
import { plainError } from '../../api/errors';
import { showChatNotice } from '../../content/coachEngine';
import { Body, Button, Card, CardTitle, Muted } from '../ui';

/**
 * Shown once, before the chat, while a model may read a typed message for age. It blocks nothing:
 * until the member taps it, the server reads none of their messages.
 */
export function ChatAgeNotice({ accessToken }: { accessToken: string | undefined }) {
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string>();

  useEffect(() => {
    if (!accessToken) { setShow(false); return; }
    let active = true;
    // Unread means no card now; the server still reads nothing without a stored tap.
    void fetchChatNotice(accessToken).then((res) => { if (active) setShow(showChatNotice(res)); }).catch(() => {});
    return () => { active = false; };
  }, [accessToken]);

  if (!show || !accessToken) return null;
  const accept = async () => {
    setSaving(true);
    setFailed(undefined);
    try {
      await acceptChatNotice(COACH_CHAT_AGE_NOTICE_VERSION, accessToken);
      setShow(false);
    } catch (error) {
      setFailed(plainError(error, 'That did not save. Try again.'));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Card>
      <CardTitle>{COACH_CHAT_AGE_NOTICE.title}</CardTitle>
      <Body>{COACH_CHAT_AGE_NOTICE.body}</Body>
      {failed ? <Muted>{failed}</Muted> : null}
      <Button label={COACH_CHAT_AGE_NOTICE.acceptLabel} variant="secondary" busy={saving} onPress={() => void accept()} />
    </Card>
  );
}
