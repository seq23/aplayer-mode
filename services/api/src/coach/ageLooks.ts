/**
 * Does a typed message look like the writer giving an age under 18, now? Used only where no model
 * reads the message (a crisis reply, the closing step, Deep Work, health or money words, a model that
 * is down): it stops nobody and decides nothing. A yes only asks a person to look (ageFollowUp.ts),
 * so a model's reading of meaning always comes first where there is one. Runs here; sends nothing.
 * It knows plain English and Spanish statements, not every way of saying an age.
 */
const TEENS = '(?:1[0-7]|[5-9]|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen)';
const I_AM = "(?:i am|i'm|im|i m)";
const FILLER = '(?:(?:only|just|actually|still|literally|like|now|a|an) ){0,3}';
/** A number followed by one of these is a measure, a wait or a time in something, not an age. */
const NOT_AN_AGE = "(?![\\w'\"%/:]|[.,]\\d|-(?!year)| ?\\d| (?:weeks?|days?|months?|hours?|hrs?|minutes?|mins?|seconds?|lbs?|pounds?|kg|kilos?|stone|miles?|km|percent|feet|foot|ft|inches|out of|pages?|reps?|sets?|workouts?|tasks?|sessions?|emails?|calls?|clients?|steps?|dollars?|bucks|years? (?:in|into|sober|clean|out|older|younger|ahead|behind|ago))\\b)";
/** "16yo" runs into the number; everything else after it must not make it a measure. */
const AGE_END = `(?:(?= ?(?:yo|y/o|yrs? old)\\b)|${NOT_AN_AGE})`;

const PATTERNS: RegExp[] = [
  // "I am 16", "I'm only fifteen", "I'm a 16 year old".
  new RegExp(`\\b${I_AM} ${FILLER}${TEENS}${AGE_END}`),
  // "I turn 18 next week" is 17 today; "I turned 18" is not under 18.
  new RegExp(`(?<!(?:when|since) )\\bi(?:'m| am| will be|'ll be)? (?:just |about to |almost |nearly )?(?:turned|turn(?:ing)?) ${FILLER}${TEENS}${AGE_END}`),
  /\bi(?:'m| am| will be|'ll be)? (?:about to turn|turning|going to turn|gonna turn) (?:18|eighteen)\b/,
  /\bi turn (?:18|eighteen)\b/,
  new RegExp(`\\b${I_AM} (?:almost|nearly|turning|about) (?:18|eighteen)${NOT_AN_AGE}`),
  new RegExp(`\\bi(?:'ll| will) be ${TEENS}${NOT_AN_AGE} (?:next|in |on |this )`),
  // "As a 16 year old", "16yo here", "my age is 16".
  new RegExp(`\\bas an? ${TEENS}[ -]?(?:year[ -]?old|yr[ -]?old|yo|y/o)\\b(?! i was)`),
  new RegExp(`\\bmy age is ${TEENS}${NOT_AN_AGE}`),
  new RegExp(`^${TEENS} ?(?:yo|y/o|years? old|[mf])\\b`),
  new RegExp(`\\b${I_AM} (?:under (?:18|eighteen|age)\\b|underage\\b|a minor\\b)`),
  // School, said of themselves as a pupil.
  new RegExp(`\\b${I_AM} (?:in (?:the )?(?:[5-9]th|1[0-2]th) grade|in (?:grade|year) (?:[5-9]|1[01])\\b(?! (?:of|at|with))|(?:in )?(?:middle|high) school\\b(?! (?:teacher|coach|counsell?or|principal))|a (?:high|middle)[ -]school(?:er| student)|a (?:freshman|sophomore|junior) in high school)`),
  // Spanish.
  /\b(?:tengo|cumplo) (?:solo |apenas )?(?:1[0-7]|[5-9]|trece|catorce|quince|diecis[eé]is|diecisiete) a[nñ]os(?! (?:de|en|con|trabajando)\b)/,
  /\bsoy (?:un |una )?menor(?: de edad)?(?![a-záéíóúñ])/,
];

export function looksUnder18(message: string): boolean {
  const text = message.toLowerCase().replace(/[\u2018\u2019\u02bc\u00b4`]/g, "'").replace(/\s+/g, ' ');
  return PATTERNS.some((pattern) => pattern.test(text));
}
