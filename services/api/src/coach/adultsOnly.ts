// A writer who says they are under 18 (ai-chat-laws decision 3). Pure: the API and the app's
// preview server compose the same turn.
import { COACH_ADULTS_ONLY_MISTAKE_LINE, COACH_ADULTS_ONLY_REPLY } from '@apm/policy';
import type { CoachTurn } from './machine';
import { crisisResources, CRISIS_SENTENCE } from './safety';

/**
 * Coaching ends with the approved age words, and the crisis line stays on the screen: with no
 * model reading a flagged account's words, there is no telling which message needs it.
 */
export function adultsOnlyTurn(decided: CoachTurn, safetyStopped: boolean, timezone?: string): CoachTurn {
  const ageWords = `${COACH_ADULTS_ONLY_REPLY}\n${COACH_ADULTS_ONLY_MISTAKE_LINE}`;
  // A safety stop keeps its own words, prompt and screen; the age words follow them.
  if (decided.safety || safetyStopped) return { ...decided, adultsOnly: true, reply: `${decided.reply}\n${ageWords}` };
  const { modelSlot: _slot, boundaryNote: _note, morningSequence: _sequence, nextMove: _move, ...rest } = decided;
  return {
    ...rest,
    step: 'adults_only',
    adultsOnly: true,
    reply: `${ageWords}\n${CRISIS_SENTENCE}`,
    prompt: { kind: 'question', text: '', options: [] },
    safety: { level: 'crisis', signals: [], resources: crisisResources(timezone) },
    // 'safety_stop', not 'closed': the app already installed shows the call and text buttons on that phase only.
    session: { ...decided.session, phase: 'safety_stop' },
    trackChallenges: [],
    closeSession: true,
  };
}
