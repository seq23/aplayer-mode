import { CRISIS_LINE_NUMBER } from '@apm/policy';
import { externalUrl, openExternal } from '../../links/external';
import { Button, Row } from '../ui';

/**
 * Call 988 and Text 988, one tap each. On the phone they open the dialer and messages; on the web
 * build they are real tel: and sms: links (onPress alone was a dead button on web, 11 Dec 2026).
 * The one component for the crisis line: chat start in every role and the live-call safety stop.
 */
export function CrisisLineButtons({ urgent = false }: { urgent?: boolean }) {
  return (
    <Row wrap gap="xs">
      <Button label={`Call ${CRISIS_LINE_NUMBER}`} webHref={externalUrl({ kind: 'call', number: CRISIS_LINE_NUMBER })} icon="phone" variant={urgent ? 'destructive' : 'secondary'} onPress={() => void openExternal({ kind: 'call', number: CRISIS_LINE_NUMBER })} />
      <Button label={`Text ${CRISIS_LINE_NUMBER}`} webHref={externalUrl({ kind: 'text', number: CRISIS_LINE_NUMBER })} icon="message-square" variant="secondary" onPress={() => void openExternal({ kind: 'text', number: CRISIS_LINE_NUMBER })} />
    </Row>
  );
}
