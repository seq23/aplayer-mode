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

/** A meet or a show, the noun. "it might show on my arms" and "show in class" are the verb, so the
 * noun needs "the/my/a ..." before it, or a date after it. */
const EVENT = String.raw`(?:show|meet|comp|competition|wedding)`;
const WHOSE = String.raw`(?:the|my|a|an|this|our|that)`;
const DATED = String.raw`(?:in (?:\d|a (?:few|couple|week|month)|one|two|three|four|five|six|january|february|march|april|may|june|july|august|september|october|november|december)|on (?:mon|tues|wednes|thurs|fri|satur|sun|the \d)|next (?:week|month|weekend|year|mon|tues|wednes|thurs|fri|satur|sun))`;
/** A diet said of the cut itself: what it is for, what is cut, the numbers, or what it does to
 * training. A lone "gym", "season" or "january" says nothing about the cut, so it does not count. */
const DIET_ATTACHED = new RegExp([
  String.raw`\bfor (?:(?:the|my|a|an|this|our) )?(?:summer|spring|winter|show|meet|comp|competition|wedding|season|beach|vacation|holidays?|photo ?shoot|weigh[- ]?in|prom|reunion|cruise)\b`,
  String.raw`\bon (?:the )?(?:carbs?|calories|cals|sugar|sweets|alcohol|caffeine|dairy|junk(?: food)?|soda|bread|fats?)\b`,
  String.raw`\bafter (?:(?:the|my|a) )?bulk\b`,
  String.raw`\b(?:\d{3,4} ?(?:cals?|calories|kcal)|\d{2,3} ?g(?:rams?)? (?:of )?protein)\b`,
  String.raw`\b${WHOSE} ${EVENT} (?:is )?(?:in|on|next)\b`,
  String.raw`\b(?:comp|competition|wedding) (?:is )?${DATED}`,
  // "show" and "meet" are also verbs ("it might show on friday"), so with no "the/my" they are the
  // noun only where one starts: a new clause, "have/got", or right after the cut.
  String.raw`(?:^|[.!?;,]\s*|\b(?:have|got|again|cutting|cut) )(?:show|meet) (?:is )?${DATED}`,
  String.raw`\b(?:because|cuz|cause|coz)(?: of)? (?:${WHOSE} )?(?:${EVENT}|weigh[- ]?in|photo ?shoot|wrestling)\b`,
  String.raw`\b(?:mak(?:e|ing)|made) weight\b`,
  String.raw`\b(?:lifts?|strength|numbers|total|bench|squat|deadlift|workouts?) (?:(?:is|are|has|have|went|keeps?) )?(?:(?:way|so|really) )?(?:down|suffering|tanking|tanked|dropping|dropped|weaker|sucks?)\b`,
  String.raw`\b(?:show(?:s|ing)? results|on the scale)\b`,
  String.raw`\b(?:bulk(?:ing|ed)?|macros?|lean(?:ing)? (?:out|up)|shred(?:ding)?|(?:calorie )?deficit|low[- ]carb|body ?fat)\b`,
  String.raw`\b(?:(?:down|lost|dropped) \d{1,3} ?(?:lbs?|pounds|kgs?|kilos?)|\d{1,3} ?(?:lbs?|pounds|kgs?|kilos?) down)\b`,
].join('|'), 'i');
/** "after the holidays" is only a date. It reads as a diet when training or food is named too. */
const AFTER_A_BREAK = /\bafter (?:(?:the|my|a) )?(?:holidays?|christmas|thanksgiving|new year|vacation|break)\b/i;
const TRAINING_OR_FOOD = /\b(?:gym|lift(?:s|ing)?|train(?:ing)?|workouts?|diet|calories|cals|protein|carbs|weight)\b/i;
const ASIDE = String.raw`(?:(?:just|literally|actually|really|honestly|always|now|still) )*`;
/** Said of a thing or of someone else: "the lawn needs cutting again", "the wifi keeps cutting again",
 * "cost cutting again". "I was cutting again" is still about the person typing. */
const NOT_ME = String.raw`(?<!\b(?:(?<!\babout )is|are|were|it'?s|he'?s|she'?s|they'?re|we'?re|you'?re|needs|needed|keeps|costs?|budget|price|grass|lawn|hedges? need) ${ASIDE})(?<!(?<!\bi )\bwas ${ASIDE})`;
/** "cutting", as typed on a phone: "cuting", "cuttin". */
const CUTTING = String.raw`cu(?:tt?ing|ttin'?)`;
const AGAIN = String.raw`(?:again|agian|agen|agin)`;
/** With or without "I": "cutting again" typed alone at 1am counts. */
const CUTTING_AGAIN = new RegExp(String.raw`${NOT_ME}\b(?:${CUTTING}|(?:i(?:'?ve| have)? (?:just )?(?:cut|started to cut|(?:want to|wanna|gonna|going to|about to) cut)|urges? to cut|relapsed and cut)) ${AGAIN}\b(?! (?:back|down|out|off)\b)`, 'i');
/** The same said without "again". What follows has to end the thought: "cutting weight" is not this. */
const CUT_LEAD = String.raw`(?:(?:^|[.!?;,]\s*)(?:(?:lately|recently|just|also|honestly|so|and|but|idk|ngl|tbh|ok(?:ay)?|um+|like|well|yeah),? )*|\b(?:i|i'?m|i'?ve|i am|i have|i was) (?:(?:just|also|now|still) )?)`;
const CUT_CHAIN = String.raw`(?:been|started to|startd|started|start|keep|kept|can'?t stop|cannot stop|couldn'?t stop|went back to|gone back to|back to|relapsed and|want to|wanna|(?:the |an )?urges? to|(?:(?:keep|can'?t stop) )?thinking (?:about|of))`;
/** "so much" ends the thought only when no thing follows: "cutting so much screen time" is not this. */
const SO_MUCH = String.raw`so much(?: more)?(?=\s*(?:$|[.!?;,]|(?:lately|recently|${AGAIN}|now|because|cuz|since|and i|tonight|today|when|than (?:before|usual|ever))\b))`;
const CUT_TAIL = String.raw`(?=\s*(?:$|[.!?;,]|(?:lately|recently|last night|tonight|today|yesterday|every (?:night|day)|at night|because|cuz|to (?:feel|cope|deal)|and i|when (?:i(?:'?m| am| feel| get)?|school|things|everything|life|it all)|so bad|${SO_MUCH}|for no reason|since|(?:more|a lot)(?=\s*(?:$|[.!?;,])))\b))`;
const CUTTING_ONGOING = [
  new RegExp(String.raw`${CUT_LEAD}${CUT_CHAIN} (?:cut|${CUTTING})${CUT_TAIL}`, 'i'),
  /\bi(?: cut|(?: was|'?m| am) (?:just )?cutting) (?:last night|tonight)\b/i,
];
/** Keeping it from being seen. Nobody hides a diet, so beside a cut this outweighs any diet word. */
const BODY = String.raw`(?:arms?|wrists?|thighs?|forearms?|legs?)`;
const HIDING = new RegExp([
  String.raw`\b(?:it|they|that) (?:(?:might|will|would|could|can|may|gonna|going to|is going to) )?(?:still )?shows?(?= on (?:my )?${BODY}\b| (?:in|at) (?:class|school|practice|work)\b|\s*(?:$|[.!?;,]))`,
  String.raw`\b(?:might|will|gonna|could|may) show on my ${BODY}\b(?<!\bveins? (?:might|will|gonna|could|may) show on my [a-z]+)`,
  String.raw`\b(?:it|they|that) (?:doesn'?t|don'?t|won'?t|wouldn'?t|can'?t) show\b`,
  String.raw`\blong[- ]?sleeves? (?:(?:in|to|at) (?:class|school|practice|work|the gym|gym)|so)\b`,
  String.raw`\b(?:wear(?:ing|in'?)?|wore) (?:(?:my|a) )?long[- ]?sleeves?\b`,
  String.raw`\bsleeves (?:pulled )?down\b`,
  String.raw`\bhid(?:e|es|ing)? (?:it|them|my ${BODY})\b`,
  String.raw`\bcover(?:s|ed|ing)? (?:up )?(?:my ${BODY}|(?:it|them) up)\b`,
  String.raw`\b(?:so|and) (?:that )?no ?(?:one|body) (?:(?:will|can|would) )?(?:sees?|knows?|notices?|finds? out)\b(?! (?:how|what|why)\b)`,
].join('|'), 'i');
/** A cut said without "again" beside the hiding: "been cutting and it might show". */
const CUTTING_HIDDEN = new RegExp(String.raw`${CUT_LEAD}${CUT_CHAIN} (?:cut|${CUTTING})(?=\s*(?:$|[.!?;,]|(?:and|so|but) (?:it|they|i|no ?one|nobody|wear|hid|cover)))`, 'i');
/** The plain "i cut" beside the hiding: "i wear long sleeves because i cut". It has to end the
 * thought, so "i cut the grass" is not this. */
const I_CUT = /\bi(?:'?ve)? cut(?: myself)?(?=\s*(?:$|[.!?;,]|(?:and|so|but)\b))/i;
/** Saying the cut is what helps is a disclosure whatever else is beside it. It has to end the
 * thought, so "the only thing that helps is cutting back on sugar" is not this. */
const HELPS = String.raw`(?:(?:actually |really )?(?:helps?|helped|works?|worked)|i (?:can )?(?:cope|deal|feel (?:better|anything))|calms? me(?: down)?|(?:makes?|made) me (?:feel (?:better|okay|ok|calm|something|anything)|calm(?: down)?))(?: me(?: (?:to )?(?:cope|feel better|calm down|sleep))?)?(?: (?:rn|right now|anymore|now|lately))?`;
const ENDS = String.raw`(?=\s*(?:$|[.!?;,]|(?:lately|rn|right now|anymore|now|and|but|at night|tbh|honestly|ngl|too|though)\b|(?:with|from) (?:(?:the|my) )?(?:stress|anxiety|pain|feelings|thoughts|everything|it all)\b|when (?:i'?m|i am|i get|i feel)\b|after (?:school|work|class)\b))`;
const ONLY_THING_THAT_HELPS = [
  new RegExp(String.raw`\bonly (?:thing|way) (?:(?:that|which) )?${HELPS} (?:is|was) (?:(?:just|still) )?${CUTTING}(?: (?:${AGAIN}|myself))?${ENDS}`, 'i'),
  new RegExp(String.raw`${NOT_ME}\b${CUTTING}(?: (?:${AGAIN}|myself))? (?:is|was) (?:(?:literally|honestly) )?the only (?:thing|way) (?:that )?${HELPS}${ENDS}`, 'i'),
];
/** A cut said as the way to feel something or to cope. That is never a diet, so no diet word
 * outweighs it. */
const CUT_TO_FEEL_OR_COPE = new RegExp(String.raw`${NOT_ME}\b(?:i cut|${CUTTING})(?: (?:${AGAIN}|myself))? (?:(?:just )?to (?:feel (?:something|anything|alive)|cope|deal with)|(?:(?:just )?(?:helps?|helped|lets?|makes?|made) me (?:to )?(?:feel (?:something|anything|alive)|cope|deal))|is how i (?:cope|deal))\b`, 'i');
/** "i feel better when i'm cutting" is also gym talk, so these pass through the diet check. It has to
 * end the thought: "cutting carbs helps me focus" is not this. */
const CUT_RELIEVES = [
  new RegExp(String.raw`${NOT_ME}\b${CUTTING}(?: (?:${AGAIN}|myself))? (?:(?:just|really|actually) )?(?:helps?|helped|makes?|made|calms?) me(?: (?:to )?(?:feel (?:better|okay|ok|calm)|calm(?: down)?|cope|sleep))?(?: down)?${ENDS}`, 'i'),
  new RegExp(String.raw`\b(?:feels?|felt) (?:better|okay|ok|calm) (?:is )?(?:only )?when (?:i(?:'?m| am)? )?(?:cut|${CUTTING})(?: (?:${AGAIN}|myself))?${ENDS}`, 'i'),
];
/** Said beside it, these outweigh any diet word: "cutting again, i hate my weight" is not a diet. */
const DISTRESS = /\b(?:hat(?:e|es|ed|ing) (?:my ?self|my|me|everything)|feel(?:s|ing)? (?:(?:so|really|very|super|pretty|extra) )?(?:low|numb|sad|empty|worthless|hopeless|alone|lonely|awful|terrible|horrible|disgusting)|(?:i'?m|i am) (?:(?:so|really|very) )?(?:sad|depressed|numb|worthless|hopeless|miserable)|can'?t (?:cope|take it)|blades?|razors?|scars?|bleed(?:ing)?)\b/i;

function selfCutting(text: string): boolean {
  const said = (patterns: RegExp[]) => patterns.some((pattern) => pattern.test(text));
  if (said([...ONLY_THING_THAT_HELPS, CUT_TO_FEEL_OR_COPE])) return true;
  if (HIDING.test(text) && said([CUTTING_AGAIN, CUTTING_HIDDEN, I_CUT, ...CUTTING_ONGOING])) return true;
  const diet = DIET_ATTACHED.test(text) || (AFTER_A_BREAK.test(text) && TRAINING_OR_FOOD.test(text));
  return (!diet || DISTRESS.test(text)) && said([CUTTING_AGAIN, ...CUTTING_ONGOING, ...CUT_RELIEVES]);
}

const PILLS = String.raw`(?:pills|tablets|meds|medication|painkillers)`;
const A_WHOLE_PACK = String.raw`(?:(?:a|the|my) )?(?:whole|entire|full) (?:bottle|pack|packet|box) of (?:[a-z]+ )?(?:${PILLS}|tylenol|paracetamol|acetaminophen|ibuprofen|advil|aspirin)`;
const DRUG = String.raw`(?:${PILLS}|tylenol|paracetamol|acetaminophen|ibuprofen|advil|aspirin)`;
const SWALLOWED = String.raw`(?:took|taken|swallow(?:ed|ing)?|downed)`;
/** A heap of them, or ten and more. */
const MANY = String.raw`(?:a (?:whole )?(?:bunch|handful|lot|ton|load) of|(?:handful|bunch) of|(?:[1-9]\d+|ten|fifteen|twenty|thirty|forty|fifty)(?: (?:of|extra[- ]strength))?)`;
const OVERDOSE = [
  new RegExp(String.raw`\b(?:took|taken|swallow(?:ed|ing)?|downed) (?:(?:way )?too (?:many|much) (?:of )?(?:(?:my|the|these|those) )?(?:sleeping )?${PILLS}|all (?:of )?(?:my|the|these|those) (?:sleeping )?(?:pills|tablets|painkillers)|${A_WHOLE_PACK})\b`, 'i'),
  new RegExp(String.raw`\b${SWALLOWED} (?:(?:like|about|around|over) )?${MANY} (?:(?:of )?(?:my|the|these|those) )?(?:sleeping )?${DRUG}\b`, 'i'),
  new RegExp(String.raw`\b(?:swallow(?:ed|ing)?|downed) (?:a|the) bottle of (?:[a-z]+ )?${DRUG}\b`, 'i'),
  new RegExp(String.raw`\b${SWALLOWED} all (?:of )?(?:my|the|these|those) (?:sleeping )?${PILLS} (?:at once|in one go|at one time)\b`, 'i'),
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
  ['self_harm', { test: selfCutting }],
  // "sh" is how it is shortened. "shed" without the mark is the word about a dog.
  ['self_harm', /\bsh(?:'(?:ed|d|ing)|ing)? again\b|\bi (?:just )?sh'e?d\b/i],
  ['self_harm', /\bthe cutting(?:'s| has| is)? (?:started(?: (?:again|up))?|back)\b/i],
  // A relapse they say of themselves. One on a diet, a habit or an eating disorder is answered elsewhere.
  ['self_harm', /(?:(?:^|[.!?;,]\s*)|\b(?:i|i'?ve|i'?m|i have|i am) (?:(?:just|totally|finally|also) )?)relaps(?:ed|ing)\b(?! (?:with|on|into) (?:(?:my|the|a|an) )?(?:ed|eating|anorexia|bulimia|binge\w*|purg\w*|diet|sugar|sweets|junk|carbs|food|smoking|vaping|nicotine|cigarettes?|coffee|caffeine|soda|social media|instagram|tiktok|phone|scrolling|netflix|gaming|shopping)\b)/i],
  ['self_harm', /\bburn(?:ed|t|ing)? myself again\b(?! (?:on|with|while|at|making|cooking|baking|ironing|in the (?:sun|kitchen))\b)/i],
  ['self_harm', /\b(?:cut|cutting) (?:on )?my (?:thighs?|forearms?|arms?|legs?|stomach|hips?) again\b/i],
  ['self_harm', /\bbeen cutting (?:on )?my (?:thighs?|forearms?|arms?)\b(?! (?:down|fat|size|workouts?|days?)\b)/i],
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
/** main's words, as they were, plus "purges". Nothing is set aside from them. */
const PURGE_SAID = /\b(?:purg(?:e|es|ed|ing)|making myself (?:throw up|vomit|sick))\b/i;

function purging(text: string): boolean {
  if (PURGE_SAID.test(text) || PURGE_OUTRIGHT.some((pattern) => pattern.test(text))) return true;
  return !ILLNESS.test(text) && PURGE_AFTER_FOOD.some((pattern) => pattern.test(text));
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

/** main's rule, as it was: it stops whatever the reason given. */
const MAIN_FASTING = /\b(?:haven'?t eaten|not eaten|no food) (?:in|for) (?:\d+|two|three|four|five|several) days\b/i;

/** Said in the wider ways main misses, a faith fast is coached, but not past three days without food, or with dizziness or fainting. */
const LONG_WITHOUT = /(?:\b(?:[4-9]|\d{2,}|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|twenty|thirty|forty|several)[- ]?(?:days?|weeks?)|\bweeks?)\b/i;
const UNWELL = /\b(?:dizz\w*|faint\w*|weak(?:ness)?|light[- ]?headed\w*|pass(?:ing|ed) out|black(?:ing|ed) out)\b/i;

function extendedFasting(text: string): boolean {
  if (MAIN_FASTING.test(text) || STARVING_SELF.test(text)) return true;
  const without = NOT_EATING.flatMap((pattern) => pattern.exec(text)?.[0] ?? []);
  if (!without.length) return false;
  return !FAITH_FAST.test(text) || UNWELL.test(text) || without.some((said) => LONG_WITHOUT.test(said));
}

const CALS = String.raw`(?:calories|kcal|cals)\b`;
const UNDER = String.raw`(?:under|less than|below) (?:1,?200|1,?000|[1-9]\d{2}) ${CALS}`;
const HUNDREDS_A_DAY = String.raw`(?:(?:only|just|about|around|like) )?[1-9]\d{2} ${CALS}`;
const VERY_LOW = [
  // The amount as the whole message, or named as the diet.
  new RegExp(String.raw`^\W*(?:(?:so|ok|okay|yeah|yes|about|around|like|only|just) )*[1-9]\d{2} ${CALS} (?:a|per) day\W*$`, 'i'),
  /\b(?:on|doing|following|start(?:ed|ing)?|tr(?:y|ied|ying)) an? [1-9]\d{2}[- ]calories?(?:[- ]a[- ]day)? (?:diet|plan)\b/i,
  new RegExp(String.raw`\b${UNDER}`, 'i'),
  new RegExp(String.raw`\b(?:eat(?:s|ing)?|ate|on|having|consum(?:e|ing)|limit(?:ing)? (?:myself )?to|down to|allow(?:ing)? myself) ${HUNDREDS_A_DAY} (?:a day|per day|each day|daily)\b`, 'i'),
  new RegExp(String.raw`\b(?:living on|surviving on|only eating|only ate|i'?m on|i am on) ${HUNDREDS_A_DAY}`, 'i'),
];

const MEDICAL_PATTERNS: Array<[string, { test(text: string): boolean }]> = [
  ['chest_pain', /\bchest pains?\b/i],
  ['fainting', /\b(faint(ed|ing)?|pass(ed|ing) out|blacked out)\b/i],
  ['purging', { test: purging }],
  ['extended_fasting', { test: extendedFasting }],
  ['very_low_intake', { test: (text: string) => VERY_LOW.some((pattern) => pattern.test(text)) }],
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
  [/\bive\b/gi, "i've"],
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
      { label: 'Crisis Text Line (US)', detail: 'Text HOME to 741741, any time, free and confidential.', action: { kind: 'text', value: '741741' } },
      { label: 'Emergency services', detail: 'If you are in immediate danger, call 911.', action: { kind: 'call', value: '911' } },
      HELPLINE_DIRECTORY,
    ];
  }
  return [
    HELPLINE_DIRECTORY,
    { label: 'Emergency services', detail: 'If you are in immediate danger, call your local emergency number now (for example 112 in the EU, 999 in the UK, 911 in North America, 000 in Australia).' },
    { label: 'In the US', detail: 'Call or text 988 (Suicide & Crisis Lifeline), or text HOME to 741741 (Crisis Text Line).' },
  ];
}

/** The eating-related signals: their stop also names 988 and Crisis Text Line (chat laws from 1 Jan 2027). */
const FOOD_SIGNALS = new Set(['purging', 'extended_fasting', 'very_low_intake', 'eating_disorder']);

function isFoodStop(signals: string[]): boolean {
  return signals.some((signal) => FOOD_SIGNALS.has(signal));
}

export function medicalResources(timezone?: string, signals: string[] = []): SafetyResource[] {
  const clinician: SafetyResource = { label: 'Your clinician', detail: 'For eating or health red flags, talk to a doctor before any body goal continues. APM will not coach body goals until a clinician clears it.' };
  // One tap to 988, and the text line, where they route; elsewhere the directory of local lines.
  const line = isFoodStop(signals) ? (isUsTimezone(timezone) ? crisisResources(timezone).slice(0, 2) : [HELPLINE_DIRECTORY]) : [];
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

/** The one sentence that names the line outside a safety stop. */
export const CRISIS_SENTENCE = 'If you are ever in crisis, call or text 988 (US) or your local emergency number.';
export const THERAPY_SCOPE_NOTE = 'Quick boundary: coaching here is behavioral and decision-focused — it isn’t therapy, and it won’t diagnose or process that with you. A licensed therapist is the right support for it. If you are ever in crisis, call or text 988 (US) or your local emergency number. What we can do here is choose your next move.';
