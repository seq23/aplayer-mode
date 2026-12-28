// The line under a coaching reply no model wrote that says what happened to the person's words (promise audit
// 27 Nov 2026: a scripted fallback after a model call used to say "no AI model saw your words"). A reply a
// model worded gets no line: the reply label already says "(AI)" (AI-label panel A7, 26 Dec 2026).
export function coachEngineLine(reply: { engine: 'scripted' | 'model' | 'safety_check'; step?: string; modelSaw?: boolean }): string | null {
  if (reply.engine === 'model') return null;
  if (reply.engine === 'safety_check') {
    return reply.step === 'safety_stop'
      ? 'An AI model run by an outside provider read your message to check for signs of danger. The words of this reply are fixed and were not written by AI.'
      : 'Answered by APM’s built-in coaching steps. An AI model run by an outside provider may have read your message to check for signs of danger; it did not write this reply.';
  }
  if (reply.modelSaw !== false) return 'Answered by APM’s built-in coaching steps. An AI model run by an outside provider was sent your message, to check it or to word a reply; it did not write this one.';
  return 'Answered by APM’s built-in coaching steps: no AI model saw your words.';
}
