// What a store picture may not show, checked on the text visible on the screen at the moment of capture:
// demo marks ("sample"), a calendar date (the picture looks old the next week), a price (stores show their own)
// and the app's offer lines. These are fixed text shapes, not a reading of what anything means. capture.mjs stops
// on the first hit. One picture may show dates: the finished year plan prints the days of the member's own four
// quarters (month and day, no year), and they are what that picture is.
const MONTH = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?|JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEPT?|OCT|NOV|DEC)';
const RULES = [
  ['DEMO_TEXT', /\bsample\b/i],
  ['DATE', new RegExp(`\\b${MONTH}\\.? \\d{1,2}(?!\\d|:)|\\b\\d{1,2} ${MONTH}\\b|\\b\\d{4}-\\d{2}-\\d{2}\\b|\\b\\d{1,2}/\\d{1,2}/\\d{2,4}\\b`)],
  ['PRICE', /[$€£]\s?\d/],
  ['OFFER', /\b(intro offer|free trial|your price|before you pay)\b/i],
];
// The picture that sells easy taps may not be filled by the crisis card. The app keeps the card wherever it shows
// it, so capture.mjs takes that one picture on a screen without it; a live call may still show the number.
const CRISIS_CARD = ['CRISIS_CARD', /\b988\b/];

/** The first thing on the screen a store picture may not show, or null. `texts` are the visible text pieces. */
export function shotProblem(texts, { noCrisisCard = false, planDates = false } = {}) {
  const kept = planDates ? RULES.filter(([code]) => code !== 'DATE') : RULES;
  const rules = noCrisisCard ? [...kept, CRISIS_CARD] : kept;
  for (const text of texts) {
    for (const [code, shape] of rules) if (shape.test(text)) return { code, text: text.trim().slice(0, 120) };
  }
  return null;
}
