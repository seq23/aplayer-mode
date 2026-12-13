import type { CoachingInterviewContext } from '@apm/domain';
import { SECTIONS } from './bank.js';
import { chosenGoal } from './engine.js';
import type { IntakeAnswers } from './types.js';

export const INTERVIEW_FIELD_LIMIT = 160;
export const INTERVIEW_FIELDS = ['offer', 'buyers', 'outcome', 'constraint', 'time', 'boundary'] as const;
export type InterviewField = typeof INTERVIEW_FIELDS[number];
export const interviewValueKey = (field: InterviewField) => `_ci_${field}`;
export const interviewStateKey = (field: InterviewField) => `_ci_state_${field}`;

export function interviewQuestions(answers: IntakeAnswers, business: boolean): Array<{
  id: InterviewField; label: string; question: string; followUp: string;
}> {
  const games = Array.isArray(answers.games) ? answers.games : [];
  const area = games.includes('operator') ? 'at work'
    : games.includes('parent') ? 'at home'
    : games.includes('student') ? 'in your studies'
    : games.includes('athlete') ? 'in your training'
    : games.includes('creator') ? 'in your creative work' : 'in this part of your life';
  const questions: ReturnType<typeof interviewQuestions> = [
    { id: 'offer', label: 'What you sell', question: 'What do you sell?', followUp: 'What would a buyer pay you to deliver?' },
    { id: 'buyers', label: 'Who buys', question: 'Who usually buys it?', followUp: 'What type of buyer has the problem you solve?' },
    { id: 'outcome', label: '90-day outcome', question: `What would make the next 90 days successful ${business ? 'for your business' : area}?`, followUp: 'What is one change you could point to in 90 days?' },
    { id: 'constraint', label: 'Main constraint', question: 'What’s making that harder right now?', followUp: 'What is one thing that could get in the way this week?' },
    { id: 'time', label: 'Time you can protect', question: 'How much time can you realistically protect for this?', followUp: 'How many minutes or hours could you set aside on a normal day or week?' },
    { id: 'boundary', label: 'Boundary', question: 'What time or commitment should I help you protect?', followUp: 'Is there a day, time or routine this goal needs to fit around?' },
  ];
  return business ? questions : questions.slice(2);
}

export function isBusinessInterview(answers: IntakeAnswers): boolean {
  return answers.equity === true || (Array.isArray(answers.games) && answers.games.includes('founder'));
}

export function interviewValueProblem(value: string): 'private' | 'unclear' | undefined {
  const text = value.trim();
  if (text.length > INTERVIEW_FIELD_LIMIT || /@|https?:\/\/|www\.|(?:\d[\s().+-]*){7}|[\r\n]/i.test(text)) return 'private';
  if (text.length < 3 || /^(?:maybe|unclear|something|stuff|not sure|idk|i don.t know|tbd)[.!?]?$/i.test(text)) return 'unclear';
}

export function interviewValue(answers: IntakeAnswers, field: InterviewField): string | undefined {
  const state = answers[interviewStateKey(field)];
  if (state === 'skipped') return undefined;
  const raw = answers[interviewValueKey(field)];
  if (state === 'answered') return typeof raw === 'string' && !interviewValueProblem(raw) ? raw.trim() : undefined;
  if (state) return undefined;
  // Reuse precise, structured answers on older drafts. They are visible and editable at read-back.
  if (field === 'outcome' && answers.target === '90') return chosenGoal(answers)?.label;
  if (field === 'time' && typeof answers.minutes === 'number') return `${answers.minutes} minutes on a normal day`;
  if (field === 'boundary' && Array.isArray(answers.games) && answers.games.includes('parent') && Array.isArray(answers.protected)) {
    const question = SECTIONS.flatMap((section) => section.questions ?? []).find(({ id }) => id === 'protected');
    const choices = question?.options;
    const labels = typeof choices !== 'string' ? choices?.filter(([id]) => (answers.protected as string[]).includes(id)).map(([, label]) => label) : undefined;
    return labels?.length ? labels.join(', ') : undefined;
  }
}

export function interviewFieldResolved(answers: IntakeAnswers, field: InterviewField): boolean {
  return answers[interviewStateKey(field)] === 'skipped' || Boolean(interviewValue(answers, field));
}

export function interviewReadback(answers: IntakeAnswers, business: boolean): CoachingInterviewContext {
  return { business, fields: Object.fromEntries(interviewQuestions(answers, business).flatMap(({ id }) => {
    const value = interviewValue(answers, id);
    return value ? [[id, value]] : [];
  })) };
}

/** Confirm the visible snapshot. An edit or a merged answer invalidates that confirmation. */
export function interviewConfirmation(answers: IntakeAnswers, business: boolean): string {
  return JSON.stringify(interviewQuestions(answers, business).map(({ id }) => [
    id, answers[interviewStateKey(id)] ?? '', interviewValue(answers, id) ?? '',
  ]));
}

export function confirmedInterview(answers: IntakeAnswers): CoachingInterviewContext | undefined {
  const business = isBusinessInterview(answers);
  if (answers._ci_confirmed !== interviewConfirmation(answers, business)) return undefined;
  if (!interviewQuestions(answers, business).every(({ id }) => interviewFieldResolved(answers, id))) return undefined;
  return interviewReadback(answers, business);
}
