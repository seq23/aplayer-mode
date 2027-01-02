/**
 * The chat age notice shows only when the server says a reader is on, this member has not tapped it,
 * and it is the notice this app carries: a tap on a replaced one is refused, so it is not offered.
 * Nothing is read until the current notice is tapped.
 */
export function showChatNotice(notice: { required: boolean; accepted: boolean; noticeVersion: string }, carried: string): boolean {
  return notice.required === true && notice.accepted !== true && notice.noticeVersion === carried;
}

// The line under a scripted coaching reply that says what happened to the person's words (promise audit
// 27 Nov 2026: a scripted fallback after a model call used to say "no AI model saw your words"). A reply a
// model worded gets no line: the reply label already says "(AI)" (AI-label panel A7, 26 Dec 2026).
export function coachEngineLine(reply: { engine: 'scripted' | 'model' | 'safety_check'; modelSaw?: boolean; ageCheck?: boolean }): string | null {
  if (reply.engine === 'model') return null;
  // 'safety_check': a check read the words, never the model that words replies. The under-18 line is
  // true only when the server says that check was the age one; any other check gets no line, as before.
  if (reply.engine === 'safety_check') return reply.ageCheck ? 'Answered by APM’s built-in coaching steps. An AI model may have read your message to check whether you said you are under 18.' : null;
  if (reply.modelSaw !== false) return 'Answered by APM’s built-in coaching steps. A privacy-approved AI model was asked to word it, but its answer was not used.';
  return 'Answered by APM’s built-in coaching steps: no AI model saw your words.';
}
