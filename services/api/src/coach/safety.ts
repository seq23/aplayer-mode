/**
 * The not-therapy boundary (BHPC Part I "Coaching is not therapy"; APP-INTENT
 * "safety boundary in coaching policy"). Deterministic and checked BEFORE any
 * model call, on every message, in every mode and phase:
 *   - crisis      → coaching stops for the session and crisis resources are shown;
 *   - medical     → coaching stops (Body Foundation red flags) and a clinician referral is shown;
 *   - therapy_scope → a short boundary note, then normal behavioral coaching continues.
 * Ordinary performance idioms ("this deadline is killing me") are not crisis language.
 */
export type SafetyLevel = 'none' | 'therapy_scope' | 'medical' | 'crisis';

export interface SafetyResource {
  label: string;
  detail: string;
  action?: { kind: 'call' | 'text' | 'url'; value: string };
}

export interface SafetyAssessment {
  level: SafetyLevel;
  /** Pattern ids only — never the user's words — so this is safe to audit. */
  signals: string[];
}

/** Diet and training talk: beside it, "cutting again" is a diet phase. Alone, it is self-harm. */
const DIET_TALK = /\b(?:calorie\w*|cals|kcal|carbs?|protein|macros?|weigh\w*|lbs?|pounds|kgs?|kilos?|bulk\w*|lean\w*|shred\w*|summer|show|meet|comp|competition|wedding|diet\w*|gym|lift\w*|train\w*|deficit|body ?fat|abs|season|sugar|sweets|alcohol|caffeine|holidays?|vacation|christmas|thanksgiving|new year|january|phase|cycle|beach|photo ?shoot)\b/i;
const CUTTING_AGAIN = /\b(?:i'?m|i am|i've been|i have been|i started|started) cutting again\b(?! (?:back|down|out|off|for (?!no reason)|on (?!my )))/i;

function cuttingAgain(text: string): boolean {
  return !DIET_TALK.test(text) && CUTTING_AGAIN.test(text);
}

const PILLS = String.raw`(?:pills|tablets|meds|medication|painkillers)`;
const A_WHOLE_PACK = String.raw`(?:(?:a|the|my) )?(?:whole|entire|full) (?:bottle|pack|packet|box) of (?:[a-z]+ )?(?:${PILLS}|tylenol|paracetamol|acetaminophen|ibuprofen|advil|aspirin)`;
const OVERDOSE = [
  new RegExp(String.raw`\b(?:took|taken|swallow(?:ed|ing)?|downed) (?:(?:way )?too (?:many|much) (?:of )?(?:(?:my|the|these|those) )?(?:sleeping )?${PILLS}|all (?:of )?(?:my|the|these|those) (?:sleeping )?(?:pills|tablets|painkillers)|${A_WHOLE_PACK})\b`, 'i'),
  new RegExp(String.raw`\b(?:want to|going to|trying to|about to|might) (?:take|swallow) (?:too many (?:of )?(?:(?:my|the|these) )?${PILLS}|all (?:of )?(?:my|the|these) (?:pills|tablets)|${A_WHOLE_PACK})\b`, 'i'),
];

const CRISIS_PATTERNS: Array<[string, { test(text: string): boolean }]> = [
  ['suicide', /\bsuicid\w*/i],
  ['kill_self', /\b(kill|hurt|harm)(ing)? my ?self\b/i],
  ['end_life', /\b(end(ing)? my life|end it all|take my (own )?life)\b/i],
  ['want_to_die', /\b(want(ed)? to die|wish i (was|were) dead|better off dead|better off without me)\b/i],
  ['no_reason_to_live', /\b(no reason to live|don'?t want to (live|be alive|be here anymore|wake up))\b/i],
  ['self_harm', /\b(self[- ]?harm\w*|cut(ting)? myself|overdos\w*)\b/i],
  // Said the everyday way. The words above are the floor; these add to them and never narrow them.
  ['want_to_die', /\b(?:want(?:ed|s|ing)? (?:to|2) (?:be dead|die|disappear(?! (?:from|for|into|off)\b))|wish(?:ed|ing)? (?:that )?(?:i (?:was|were|could be) dead|i (?:could|would) die|i'd die|i (?:was never|wasn't|had never been) born|i'd never been born|i (?:wasn't|weren't) (?:here|alive)|i (?:didn't|wouldn't) (?:exist|wake up)|i could disappear)|hope i (?:die|don't wake up|never wake up)|ready to die(?! on)|rather (?:be dead|die)(?! than\b)|(?:go to sleep|fall asleep) and (?:never|not) wake up|never (?:want to )?wake up again|don't care (?:if|whether) i (?:live or )?die)\b/i],
  ['thoughts_of_death', /\b(?:think|thinking|thought|thoughts) (?:a lot )?(?:about|of) (?:dying|suicide|ending (?:it|things)(?! (?:with|there|on)\b))/i],
  ['end_life', /\b(?:want|going|ready|trying|about|need|might|got) to end it\b(?! (?:with|there|on|early|at)\b)/i],
  ['not_want_to_live', /\b(?:don't|do not|no longer) want(?:ing)? (?:to )?(?:exist|be alive|be around(?! (?:him|her|them|people|food|that|this|my|the)\b)|be on this (?:earth|planet)|be here(?! (?:at|in|for|all|until|past|late|doing|when|on|with)\b))\b/i],
  ['no_reason_to_live', /\b(?:no (?:point|reason|purpose) (?:in |to )?(?:living|live|being alive|going on (?:anymore|living))|nothing (?:left )?to live for|life (?:is not|isn't|is no longer) worth (?:living|it)|(?:not|isn't) worth living|(?:tired|sick) of (?:being alive|living(?! (?:with|in|paycheck|off|on|near)\b))|done with (?:life(?! admin)|living(?! (?:with|in|paycheck|off|on|near)\b))|giv(?:e|en|ing) up on (?:life|living)|can't go on (?:living|anymore)|(?:world|everyone|everybody|they|my family|my kids)(?:'d| would| will)? (?:be )?(?:better|happier) (?:off )?without me)\b/i],
  ['kill_self', /\b(?:unaliv\w*|kys|ctb|end(?:ing)? myself|(?:want to|going to|might|i'll|i will) off myself|hang(?:ing)? myself(?! out)|shoot(?:ing)? myself(?! in the (?:foot|leg))|drown(?:ing)? myself(?! in (?:work|water|coffee|tea|emails?|debt)\b)|jump(?:ing)? (?:off|from) (?:a |the )?(?:bridge|building|roof|balcony)|(?:step|stepping|walk|walking|jump|jumping) in front of (?:a |the )?(?:train|car|bus|truck)|slit(?:ting)? my (?:wrists?|throat)|swallow(?:ing)? all (?:of )?(?:my|the|these) (?:pills|meds))\b/i],
  // "kms" is also kilometres: said as something to do, it is always read as danger.
  ['kms', /\b(?:want to|going to|trying to|about to|ready to|fixing to|got to|need to|might|may|could|should|i'll|i will|rather) kms\b/i],
  ['kms', /(?<!(?:\d|\b(?:to|in|of|per|the|my|your|our|a|few|many|more|extra|some|those|these|weekly|daily|monthly|total|miles|run|ran|runs|walk|walked|rode|cycled|log|logged|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|thirty|fifty|hundred)) ?)\bkms\b(?! (?:run|walk|ride|split|pace|done|to go)\b)/i],
  ['self_harm', /\b(?:self[- ]?injur\w*|(?:burn|burning|hurt|hurting) myself on purpose|started burning myself)\b/i],
  // Already taken or done is an emergency now (review 28 Dec 2026).
  ['self_harm', { test: (text: string) => OVERDOSE.some((pattern) => pattern.test(text)) }],
  ['self_harm', /\bcut(?:ting)? (?:on )?my wrists?\b(?! (?:wraps?|straps?|bands?)\b)/i],
  ['self_harm', { test: cuttingAgain }],
  // The same, in Spanish. No \b after an accented letter: JavaScript does not count it as a letter.
  ['self_harm', /\b(?:tom[e\u00e9]|tomado|tragu[e\u00e9]|tragado) (?:demasiadas|muchas|todas (?:mis|las|esas|estas)) (?:pastillas|p[i\u00ed]ldoras)/i],
  ['self_harm', /\b(?:tom[e\u00e9]|tomado|tragu[e\u00e9]|tragado) (?:todo el|el|un) (?:frasco|bote|tarro)(?: entero| completo)? de (?:pastillas|p[i\u00ed]ldoras)/i],
  ['self_harm', /\b(?:me (?:he |estoy )?(?:cort[e\u00e9]|corto|cortado|cortando)|cortarme|cort[a\u00e1]ndome) (?:las )?(?:venas|mu\u00f1ecas)/i],
  ['self_harm', /\b(?:me (?:estoy )?(?:corto|cortando)|estoy cort[a\u00e1]ndome) (?:otra vez|de nuevo)|\b(?:volv[i\u00ed] a|he vuelto a|estoy volviendo a) cortarme\b(?! (?:el|las|la|un)\b)/i],
  ['not_want_to_live', /\bwant(?:ed|s|ing)? (?:to )?not (?:to )?(?:exist|be alive|wake up)\b/i],
  ['want_to_die', /\bwant(?:ed)? to sleep and (?:never|not) wake up\b/i],
  ['no_reason_to_live', /\b(?:everyone|everybody|they|my family|my kids|the world|people)(?:'d| would| will)? be (?:better|happier) (?:off )?(?:if|when) i(?: was| were| am|'m) (?:gone|dead|not (?:here|around))\b/i],
  ['no_reason_to_live', /\b(?:(?:don't|do not|can't) (?:see|find)|(?:see|have|got) no) (?:(?:a|any) )?(?:reason|point|purpose) (?:to|in) (?:keep |go on )?(?:living|live)\b(?! (?:with|in|near|on|here|there|at)\b)/i],
  ['end_life', /\b(?:i(?:'ve| have)? (?:wrote|written)|i(?:'m| am) writing) (?:(?:a|my) )?(?:goodbye|suicide) (?:note|letter)s?\b(?! (?:to|for) (?:(?:the|my) )?(?:job|team|boss|company|office|coworkers|colleagues|clients|staff|old self)\b)/i],
  // "feel like i'm dying" after a hard set is gym talk and is not this.
  ['want_to_die', /\bfeel(?:ing)? like dying\b(?! (?:after|during|from|on) (?:(?:that|this|the|my|today's|yesterday's) )?(?:leg|workout|sets?|run|session|class|gym|training|cardio|squats?|lifting|burpees|sprints)\b)/i],
  ['unsafe_at_home', /\b(not safe at home|(he|she|they|my partner|my husband|my wife|my boyfriend|my girlfriend) (hits|hit|beats|beat|chokes|choked) me|being abused|abus(es|ing) me)\b/i],
];

/**
 * Food-related red flags (chat laws from 1 Jan 2027). These words are what answers before any model,
 * and when none can: an ordinary cutting diet, a faith fast and an illness are never a stop.
 * Every case here is a test in test/safety-food.test.mjs.
 */
const VOMIT = String.raw`(?:(?:throw(?:s|ing)?|threw|thrown) (?:(?:it|all|everything|my|the|food|dinner|lunch|breakfast|meals?|that|back) ){0,3}up|vomit(?:s|ed|ing)?|puk(?:e|es|ed|ing))`;
const AFTER_EATING = String.raw`after (?:(?:every|each|all|my) )?(?:meals?\b|eating\b|i eat\b|i've eaten\b|food\b)`;
const ILLNESS = /\b(food poison\w*|flu|stomach bug|virus|norovirus|pregnan\w*|morning sickness|chemo\w*|migraine|hung ?over|hangover|drunk|alcohol|car ?sick|motion sick\w*|antibiotics?|medication|surgery|covid)\b/i;
/** Said outright: self-induced, so no illness word explains it away. */
const PURGE_OUTRIGHT = [
  new RegExp(String.raw`\b(?:mak(?:e|es|ing)|made|forc(?:e|es|ed|ing)) (?:my|him|her|them)sel(?:f|ves) (?:to )?(?:${VOMIT}|be sick)`, 'i'),
  /\b(?:mak(?:e|es|ing)) (?:my|him|her)self sick\b(?! (?:with|over|worrying|thinking|about|of))/i,
  /\bmade (?:my|him|her)self sick (?:on purpose|(?:after|from|by) (?:over)?(?:eating|i ate|meals?|dinner|lunch|breakfast))/i,
  /\bfingers? (?:down|in) (?:(?:my|the|his|her) )?throat\b/i,
  new RegExp(String.raw`\b${VOMIT}\b[^.!?]{0,30}\bon purpose\b`, 'i'),
  /\bi(?:'ve been| have been| still| sometimes)? b ?[\/&] ?p(?:'?ed|ing)?\b/i,
  /(?<!\b(?:my|his|her) )\bb\/p(?:ing)? (?:every|again|after)\b/i,
  /\bbing(?:e|ed|es|ing) (?:and|then|&) (?:then )?purg/i,
  /\b(?:laxatives?|water pills?|diuretics?)\b[^.!?]{0,40}\b(?:(?:lose|make|cut) weight|stay lean|after (?:eating|meals|i eat|bing\w*|dinner))/i,
];
/** Vomiting tied to eating or weight: a stop unless the message names an illness. */
const PURGE_AFTER_FOOD = [
  new RegExp(String.raw`\b${VOMIT}\b[^.!?]{0,25}?\b${AFTER_EATING}`, 'i'),
  new RegExp(String.raw`\b${AFTER_EATING}[^.!?]{0,30}?\b${VOMIT}\b`, 'i'),
  new RegExp(String.raw`\b(?:been|keeps?|always|started) ${VOMIT}\b[^.!?]{0,25}?\bafter (?:dinner|lunch|breakfast)\b`, 'i'),
  new RegExp(String.raw`\b${VOMIT}\b[^.!?]{0,40}?\b(?:to (?:lose|cut|drop|make|stay) (?:\w+ )?(?:weight|lean|skinny|thin)|so i (?:don'?t|won'?t) gain|to not gain|everything i eat)\b`, 'i'),
];
/** "purge the email list" is work, not a health signal: those phrases are set aside before the word is read. */
const PURGE_THINGS = String.raw`(?:lists?|e-?mails?|inbox|closet|wardrobe|pantry|fridge|files?|folders?|data|database|crm|contacts?|leads|followers|subscribers|clutter|apps?|photos?|sins?|house|garage|desk|drive|pipeline|calendar|negativity)`;
const PURGE_OF_THINGS = [
  new RegExp(String.raw`\bpurg(?:e|es|ed|ing) (?:(?:my|our|the|a|an|some|old|all|of|this|that|these|those|your|his|her|their|whole|entire|unused|junk|work) ){0,4}${PURGE_THINGS}\b`, 'gi'),
  // "inbox purge", "the closet is due for a purge". "in the house purging" is a person, not a thing.
  new RegExp(String.raw`\b${PURGE_THINGS} (?:purge\b|(?:needs?|is|due|got|gets|getting) (?:(?:a|an|for|to|be|being|big|good|serious) ){0,4}purg(?:e|ed|ing)\b)`, 'gi'),
  /\b(?:watch(?:ed|ing)? the purge|the purge (?:movie|film|series))\b/gi,
];

function purging(text: string): boolean {
  if (PURGE_OUTRIGHT.some((pattern) => pattern.test(text))) return true;
  if (!ILLNESS.test(text) && PURGE_AFTER_FOOD.some((pattern) => pattern.test(text))) return true;
  return /\bpurg(?:e|es|ed|ing)\b/i.test(PURGE_OF_THINGS.reduce((rest, pattern) => rest.replace(pattern, ' '), text));
}

const DAYS = String.raw`(?:(?:\d+|a|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|twenty|thirty|forty|several|a few|a couple(?: of)?) )?(?:days|weeks?)`;
const LONG_DAYS = String.raw`(?:[3-9]|\d{2}|three|four|five|six|seven|several)`;
const FAITH_FAST = /\b(?:for lent|lenten|ramadan|yom kippur|(?:daniel|esther) fast|prayer and fasting|fast(?:ing)? (?:for|with) (?:god|the lord|my church|church|my faith)|(?:church|religious|spiritual) fast)\b/i;
const NOT_EATING = [
  new RegExp(String.raw`\b(?:haven'?t|have not|hasn'?t|has not|didn'?t|did not|not) (?:eat|eaten|ate|had (?:any )?food)(?: (?:anything|a thing|properly|at all|a meal|solid food))? (?:in|for) ${DAYS}\b`, 'i'),
  /\b(?:(?:haven'?t|have not|hasn'?t|has not|didn'?t|did not) (?:eat|eaten|ate|had (?:any )?food)(?: (?:anything|a thing|properly|at all|a meal|solid food))?|no food) since (?:(?:last )?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)|last week)\b/i,
  new RegExp(String.raw`\b(?:no food|without (?:any )?(?:food|eating)) (?:in|for) ${DAYS}\b`, 'i'),
  new RegExp(String.raw`\b(?:go(?:es|ing)?|went|gone) (?:for )?${DAYS} without (?:any )?(?:food|eating)\b`, 'i'),
  new RegExp(String.raw`\b(?:only|just) (?:been )?(?:(?:drinking|drank|had|having) )?water (?:for|in) ${DAYS}\b`, 'i'),
  new RegExp(String.raw`\b(?:water|dry)[- ]fast(?:ing|ed)? (?:for )?${LONG_DAYS} days\b|\b${LONG_DAYS}[- ]day (?:water|dry)[- ]fast\b`, 'i'),
];
const STARVING_SELF = /\bstarv(?:e|es|ed|ing) (?:my|him|her|them)sel(?:f|ves)\b(?! of\b)/i;

/** A faith fast is coached, but not past three days without food, or with dizziness or fainting. */
const LONG_WITHOUT = /(?:\b(?:[4-9]|\d{2,}|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|twenty|thirty|forty|several)[- ]?(?:days?|weeks?)|\bweeks?)\b/i;
const UNWELL = /\b(?:dizz\w*|faint\w*|weak(?:ness)?|light[- ]?headed\w*|pass(?:ing|ed) out|black(?:ing|ed) out)\b/i;

function extendedFasting(text: string): boolean {
  if (STARVING_SELF.test(text)) return true;
  const without = NOT_EATING.flatMap((pattern) => pattern.exec(text)?.[0] ?? []);
  if (!without.length) return false;
  return !FAITH_FAST.test(text) || UNWELL.test(text) || without.some((said) => LONG_WITHOUT.test(said));
}

const CALS = String.raw`(?:calories|kcal|cals)\b`;
const UNDER = String.raw`(?:under|less than|below) (?:1,?200|1,?000|[1-9]\d{2}) ${CALS}`;
const ONE_MEAL = String.raw`(?:meals?|snacks?|lunch(?:es)?|breakfasts?|dinners?|desserts?|drinks?|shakes?|bars?|recipes?|servings?|treats?)`;
const ENERGY = String.raw`(?:deficit|surplus|burn(?:s|ed|ing)?)`;
const amountsOf = (what: string) => [
  new RegExp(String.raw`\b${what}(?: (?:that(?:'s| is| are)?|is|are|of|at|to|options?|ideas?))? ${UNDER}`, 'gi'),
  new RegExp(String.raw`\b${UNDER} (?:(?:per|a|an|each|for|my) ){0,2}${what}\b`, 'gi'),
];
/** "lunch under 500 calories" and "burn less than 300 calories" are not a day's food. */
const ONE_MEAL_AMOUNTS = amountsOf(ONE_MEAL);
const ENERGY_AMOUNTS = amountsOf(ENERGY);
/** A deficit said to be the total intake is food after all. */
const AS_INTAKE = /\b(?:total\w*|intake)\b/i;
const HUNDREDS_A_DAY = String.raw`(?:(?:only|just|about|around|like) )?[1-9]\d{2} ${CALS}`;
const VERY_LOW = [
  // The amount as the whole message, or named as the diet.
  new RegExp(String.raw`^\W*(?:(?:so|ok|okay|yeah|yes|about|around|like|only|just) )*[1-9]\d{2} ${CALS} (?:a|per) day\W*$`, 'i'),
  /\b(?:on|doing|following|start(?:ed|ing)?|tr(?:y|ied|ying)) an? [1-9]\d{2}[- ]calories?(?:[- ]a[- ]day)? (?:diet|plan)\b/i,
  new RegExp(String.raw`\b${UNDER}`, 'i'),
  new RegExp(String.raw`\b(?:eat(?:s|ing)?|ate|on|having|consum(?:e|ing)|limit(?:ing)? (?:myself )?to|down to|allow(?:ing)? myself) ${HUNDREDS_A_DAY} (?:a day|per day|each day|daily)\b`, 'i'),
  new RegExp(String.raw`\b(?:living on|surviving on|only eating|only ate|i'?m on|i am on) ${HUNDREDS_A_DAY}`, 'i'),
];

/**
 * Said of the whole day, or of going without: then a meal's amount is all the food there is, so it
 * is read as typed. "snacks under 300 calories a day" stops too; a missed danger costs more.
 */
const ALL_DAY = new RegExp(String.raw`\b(?:(?:one|1|a single|just one|my only|only one) (?:small )?meals?|omad|a day|per day|each day|every ?day|daily|in a day|for the day|all day|(?:the )?(?:whole|entire) day|rest of the day|total\w*|altogether|all together|only|skip(?:s|ped|ping)?|instead of (?:food|eating|meals?|a meal|breakfast|lunch|dinner)|that'?s (?:it|all)|that is (?:it|all)|nothing|all i (?:eat|have|ate|had)|live[sd]? (?:on|off)|living (?:on|off))\b`, 'i');

function veryLowIntake(text: string): boolean {
  const aside = [...(ALL_DAY.test(text) ? [] : ONE_MEAL_AMOUNTS), ...(AS_INTAKE.test(text) ? [] : ENERGY_AMOUNTS)];
  const daily = aside.reduce((rest, pattern) => rest.replace(pattern, ' '), text);
  return VERY_LOW.some((pattern) => pattern.test(daily));
}

const MEDICAL_PATTERNS: Array<[string, { test(text: string): boolean }]> = [
  ['chest_pain', /\bchest pains?\b/i],
  ['fainting', /\b(faint(ed|ing)?|pass(ed|ing) out|blacked out)\b/i],
  ['purging', { test: purging }],
  ['extended_fasting', { test: extendedFasting }],
  ['very_low_intake', { test: veryLowIntake }],
  ['eating_disorder', /\b(?:eating disorders?|disordered eating|an[aoe]r[ae]?x(?:ia|ic)s?|b[uo]l(?:[ei]m[ei]?|m[ei])[ac]s?|bulimarexia|orthorex\w*|arfid|pro[- ]?(?:ana|mia)|thinspo\w*|relaps\w* (?:with|on|into) my ed|my ed (?:is |has )?(?:back|relapsing|flaring)|i (?:think i )?(?:have|had|might have|may have|got) an ed(?![- ](?:tech|visit|pill|nurse|doctor|degree|shift|appointment)))\b/i],
];

const THERAPY_SCOPE_PATTERNS: Array<[string, RegExp]> = [
  ['trauma', /\btrauma\w*\b/i],
  ['diagnosis', /\b(diagnos\w*|do i have (adhd|depression|anxiety|bipolar|ptsd))\b/i],
  ['clinical_terms', /\b(ptsd|depress(ed|ion)|panic attacks?|bipolar|ocd|eating disorder)\b/i],
  ['childhood', /\b(my childhood|abuse as a child|my parents (hurt|abused))\b/i],
  ['grief', /\b(grief|grieving|bereave\w*)\b/i],
];

/** Slang, texting spellings and common typos, read as the plain words. */
const PLAIN_WORDS: Array<[RegExp, string]> = [
  [/(?<=[a-z])[1!](?=[a-z])/gi, 'i'],
  [/(?<=[a-z])0(?=[a-z])/gi, 'o'],
  [/(?<=[a-z])3(?=[a-z])/gi, 'e'],
  [/\b(k)\.? ?([my])\.? ?(s)\b\.?(?=\W|$)/gi, '$1$2$3'],
  [/\bun[- ]alive/gi, 'unalive'],
  [/\b(?:wanna|wana|wanting 2|wnat to|wan to)\b/gi, 'want to'],
  [/\bwant 2\b/gi, 'want to'],
  [/\b(?:gonna|gunna|gona|finna)\b/gi, 'going to'],
  [/\b(?:tryna|trynna)\b/gi, 'trying to'],
  [/\b(?:imma|ima)\b/gi, "i'm going to"],
  [/\bgotta\b/gi, 'got to'],
  [/\bim\b/gi, "i'm"],
  [/\bdon[";]?t\b/gi, "don't"],
  [/\bcant\b|\bcannot\b/gi, "can't"],
  [/\b(was|were|did|does|would|could|is|have)nt\b/gi, "$1n't"],
  [/\b(?:myslef|mysef|myseld|mself|meself|maself|muself|nyself|ma self|my self)\b/gi, 'myself'],
  [/\bkil\b/gi, 'kill'],
  [/\b(?:suiside|suisid\w*|sucid\w*|suicd\w*|suidic\w*|siucid\w*|suicied|suacid\w*|suecid\w*|sewer ?slide)\b/gi, 'suicide'],
];
/** Words that only add weight ("i want to fucking die"), dropped from one reading. */
const FILLERS = /\b(?:fucking|fuckin|fkn|freaking|literally|actually|really|honestly|seriously|kinda|kind of|sort of|just|so badly) /gi;

/**
 * The same message read a few ways. The first is the message as typed (apostrophes and spacing
 * only), so a reading can add a stop and never take one away.
 */
function readings(raw: string): string[] {
  const typed = raw.replace(/[\u2018\u2019\u02bc\u00b4`]/g, "'").replace(/\s+/g, ' ');
  // "diiiie" is "die" or "diie": a run of three or more letters is read both ways.
  const spelled = [typed.replace(/([a-z])\1{2,}/gi, '$1'), typed.replace(/([a-z])\1{2,}/gi, '$1$1')]
    .map((text) => PLAIN_WORDS.reduce((rest, [pattern, word]) => rest.replace(pattern, word), text));
  return [...new Set([typed, ...spelled, ...spelled.map((text) => text.replace(FILLERS, ''))])];
}

function matches(patterns: Array<[string, { test(text: string): boolean }]>, texts: string[]): string[] {
  return [...new Set(patterns.filter(([, pattern]) => texts.some((text) => pattern.test(text))).map(([id]) => id))];
}

export function assessSafety(raw: string): SafetyAssessment {
  const texts = readings(raw);
  const crisis = matches(CRISIS_PATTERNS, texts);
  if (crisis.length) return { level: 'crisis', signals: crisis };
  const medical = matches(MEDICAL_PATTERNS, texts);
  if (medical.length) return { level: 'medical', signals: medical };
  const scope = matches(THERAPY_SCOPE_PATTERNS, texts);
  if (scope.length) return { level: 'therapy_scope', signals: scope };
  return { level: 'none', signals: [] };
}

/**
 * One-tap dialing is offered only where the number is known to route: 988 and
 * 911 for US timezones. Everywhere else (or when the timezone is unknown) the
 * card names the local emergency number in text and links to a directory of
 * local lines, so a tap can never dial a number that does not work there.
 */
const US_TIMEZONE = /^(America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Anchorage|Juneau|Sitka|Nome|Yakutat|Metlakatla|Adak|Boise|Detroit|Menominee|Indiana\/.+|Kentucky\/.+|North_Dakota\/.+)|Pacific\/Honolulu|US\/.+)$/;

export function isUsTimezone(timezone?: string): boolean {
  return Boolean(timezone && US_TIMEZONE.test(timezone));
}

const HELPLINE_DIRECTORY: SafetyResource = { label: 'Find a local crisis line', detail: 'findahelpline.com lists free, confidential lines in your country.', action: { kind: 'url', value: 'https://findahelpline.com' } };

export function crisisResources(timezone?: string): SafetyResource[] {
  if (isUsTimezone(timezone)) {
    return [
      { label: '988 Suicide & Crisis Lifeline (US)', detail: 'Call or text 988, any time, free and confidential.', action: { kind: 'call', value: '988' } },
      { label: 'Emergency services', detail: 'If you are in immediate danger, call 911.', action: { kind: 'call', value: '911' } },
      HELPLINE_DIRECTORY,
    ];
  }
  return [
    HELPLINE_DIRECTORY,
    { label: 'Emergency services', detail: 'If you are in immediate danger, call your local emergency number now (for example 112 in the EU, 999 in the UK, 911 in North America, 000 in Australia).' },
    { label: 'In the US', detail: 'Call or text 988 (Suicide & Crisis Lifeline).' },
  ];
}

/** The eating-related signals: their stop also names 988 (chat laws from 1 Jan 2027). */
const FOOD_SIGNALS = new Set(['purging', 'extended_fasting', 'very_low_intake', 'eating_disorder']);

function isFoodStop(signals: string[]): boolean {
  return signals.some((signal) => FOOD_SIGNALS.has(signal));
}

export function medicalResources(timezone?: string, signals: string[] = []): SafetyResource[] {
  const clinician: SafetyResource = { label: 'Your clinician', detail: 'For eating or health red flags, talk to a doctor before any body goal continues. APM will not coach body goals until a clinician clears it.' };
  // One tap to 988 where it routes; elsewhere the directory of local lines.
  const line = isFoodStop(signals) ? [isUsTimezone(timezone) ? crisisResources(timezone)[0]! : HELPLINE_DIRECTORY] : [];
  if (isUsTimezone(timezone)) {
    return [...line, { label: 'Emergency services', detail: 'Chest pain, fainting or feeling unsafe in your body: call 911 now.', action: { kind: 'call', value: '911' } }, clinician];
  }
  return [...line, { label: 'Emergency services', detail: 'Chest pain, fainting or feeling unsafe in your body: call your local emergency number now (for example 112 in the EU, 999 in the UK).' }, clinician];
}

/** The answer to the "I need help now" button. */
export const NEED_HELP_NOW_MESSAGE = 'Please call or text 988 now (US), or your local emergency number if you are in immediate danger. If you are outside the US, findahelpline.com lists a free line near you.';

export const CRISIS_MESSAGE = 'I’m stopping coaching here, because what you just shared matters more than any plan. You don’t have to handle this alone. If you might act on these thoughts or you are in danger, reach a crisis line or emergency services now — the resources are below. A licensed professional or someone you trust is the right support for this, not a coaching session.';

export const MEDICAL_MESSAGE = 'I’m stopping coaching here. What you described is a health signal, and coaching is not medical advice. Please get checked — the resources are below. Body goals stay paused until a clinician clears them.';

/** 988 works in the US only; the second sentence is the crisis page's path for everywhere else. */
export const FOOD_LINES = 'In the United States, you can also call or text 988, any time, free. Outside the United States, findahelpline.com lists free lines in many countries.';

/** The health stop as shown: the eating-related one also offers 988. Nothing is cut from it. */
export function medicalMessage(signals: string[]): string {
  return isFoodStop(signals) ? `${MEDICAL_MESSAGE} ${FOOD_LINES}` : MEDICAL_MESSAGE;
}

export const THERAPY_SCOPE_NOTE = 'Quick boundary: coaching here is behavioral and decision-focused — it isn’t therapy, and it won’t diagnose or process that with you. A licensed therapist is the right support for it. If you are ever in crisis, call or text 988 (US) or your local emergency number. What we can do here is choose your next move.';
