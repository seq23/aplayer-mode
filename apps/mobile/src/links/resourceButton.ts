import { CRISIS_LINE_NUMBER } from '@apm/policy';
import type { ExternalTarget } from './external';

/** Crisis Text Line (US): the message to send is HOME, so the button says it. */
export const CRISIS_TEXT_LINE_NUMBER = '741741';

/**
 * The button for a safety resource's action, on a screen that already shows `CrisisLineButtons`
 * (Call 988, Text 988), so 988 gets no second button here.
 */
export function resourceButton(action: { kind: 'call' | 'text' | 'url'; value: string }): { label: string; target: ExternalTarget } | undefined {
  if (action.kind === 'url') return { label: 'Open helpline directory', target: { kind: 'web', url: action.value } };
  if (action.value === CRISIS_LINE_NUMBER) return undefined;
  if (action.kind === 'text' && action.value === CRISIS_TEXT_LINE_NUMBER) return { label: `Text HOME to ${action.value}`, target: { kind: 'text', number: action.value } };
  return { label: `${action.kind === 'text' ? 'Text' : 'Call'} ${action.value}`, target: { kind: action.kind, number: action.value } };
}
