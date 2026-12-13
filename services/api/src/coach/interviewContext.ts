import type { CoachingInterviewContext, OperatingModeKey } from '@apm/domain';
import { interviewValueProblem, type InterviewField } from '@apm/planning';
import type { CoachTurn } from './machine';
import { assessSafety } from './safety';

/**
 * Interview facts are read for this turn only. This slice is for the member's text
 * screen, outside the scripted reply, model task, transcript and audio.
 */
export function interviewContextForTurn(
  context: CoachingInterviewContext | undefined,
  mode: OperatingModeKey,
  turn: Pick<CoachTurn, 'step' | 'boundaryNote' | 'modeRequest'>,
  message = '',
): Array<{ field: InterviewField; value: string }> {
  if (!context || turn.boundaryNote || turn.modeRequest || !['opening', 'ask', 'synthesize'].includes(turn.step)) return [];
  const fields: InterviewField[] = mode === 'recovery' ? ['boundary', 'time']
    : mode === 'high_pressure' ? ['constraint', 'time']
    : mode === 'sprint' ? ['outcome', 'time']
    : mode === 'standard' && context.business && /\b(sell|sales|buyers?|customers?|offers?|pricing)\b/i.test(message) ? ['offer', 'buyers']
    : mode === 'standard' ? ['outcome', turn.step === 'ask' ? 'constraint' : 'boundary', 'time']
    : [];
  return fields.flatMap((field) => {
    const value = context.fields[field];
    return value && !interviewValueProblem(value) && assessSafety(value).level === 'none' ? [{ field, value }] : [];
  }).slice(0, 2);
}

export function applyInterviewOpening(turn: CoachTurn, mode: OperatingModeKey, context: ReturnType<typeof interviewContextForTurn>): CoachTurn {
  if (turn.step !== 'opening') return turn;
  const has = (field: InterviewField) => context.some((entry) => entry.field === field);
  const text = mode === 'recovery' && has('boundary') ? 'What is one small move that leaves your protected time intact?'
    : mode === 'high_pressure' && has('constraint') ? 'Given the constraint you named, what is one move you can control today?'
    : mode === 'sprint' && has('time') ? 'What can you finish in the time you have protected?'
    : mode === 'standard' && has('outcome') ? 'What decision would move your 90-day outcome forward?'
    : undefined;
  return text ? { ...turn, prompt: { ...turn.prompt, text } } : turn;
}
