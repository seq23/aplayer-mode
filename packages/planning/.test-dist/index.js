// ../domain/src/index.ts
var PILLAR_NAMES = ["mind", "body", "spirit"];
var PILLAR_LABELS = { mind: "Mind", body: "Body", spirit: "Spirit" };
var AREA_KEYS = [
  // Mind
  "work",
  "money",
  "learning",
  "focus",
  "mental_health",
  // Body
  "movement",
  "food",
  "sleep",
  "weight",
  "health_routines",
  // Spirit
  "faith",
  "meditation",
  "gratitude",
  "nature",
  "service",
  "family"
];
var AREA_PILLAR = {
  work: "mind",
  money: "mind",
  learning: "mind",
  focus: "mind",
  mental_health: "mind",
  movement: "body",
  food: "body",
  sleep: "body",
  weight: "body",
  health_routines: "body",
  faith: "spirit",
  meditation: "spirit",
  gratitude: "spirit",
  nature: "spirit",
  service: "spirit",
  family: "spirit"
};
var AREA_LABELS = {
  work: "Work",
  money: "Money",
  learning: "Learning",
  focus: "Focus & screen boundaries",
  mental_health: "Mental health",
  movement: "Movement & fitness",
  food: "Food & hydration",
  sleep: "Sleep",
  weight: "Weight",
  health_routines: "Health routines",
  faith: "Faith",
  meditation: "Meditation & mindfulness",
  gratitude: "Gratitude",
  nature: "Nature & stillness",
  service: "Service & giving",
  family: "Family & relationships"
};
function lifePillarOf(area) {
  return AREA_PILLAR[area];
}
var TRACK_DISPLAY_NAMES = {
  billionaire_mindset: "Billionaire High Performance Coach Track",
  operator_discipline: "Operator Discipline Track",
  strategic_patience: "Strategic Patience Track",
  resilience: "Resilience Track",
  body_foundation: "Body Foundation Track",
  wealth_foundation: "Wealth Foundation Track",
  home_front: "Home Front Track"
};

// src/methodology.ts
var CORE_LAWS = [
  { key: "never_miss_twice", label: "Never Miss Twice" },
  { key: "continuity_over_intensity", label: "Continuity > Intensity" },
  { key: "no_catch_up", label: "No Catch-Up" },
  { key: "no_midday_negotiation", label: "No Mid-Day Negotiation" },
  { key: "zeros_allowed", label: "Zeros Are Allowed" },
  { key: "minimum_viable_day", label: "Minimum Viable Day" }
];
var BUILTIN_TRACKS = [
  { key: "billionaire_mindset", name: TRACK_DISPLAY_NAMES.billionaire_mindset, origin: "bhpc", description: "Ownership, leverage, compounding and asymmetric upside for business and venture decisions." },
  { key: "operator_discipline", name: TRACK_DISPLAY_NAMES.operator_discipline, origin: "bhpc", description: "Follow-through: the morning plan is executed as written; changes are declared, not drifted into." },
  { key: "strategic_patience", name: TRACK_DISPLAY_NAMES.strategic_patience, origin: "bhpc", description: "No premature pivots before the evidence and the gates justify change." },
  { key: "resilience", name: TRACK_DISPLAY_NAMES.resilience, origin: "bhpc", description: "Protect recovery capacity and continuity during volatility." },
  { key: "body_foundation", name: TRACK_DISPLAY_NAMES.body_foundation, origin: "app", description: "Small tracked body behaviors at a safe pace; never diet or medical advice." },
  { key: "wealth_foundation", name: TRACK_DISPLAY_NAMES.wealth_foundation, origin: "app", description: "Save by default, one debt at a time, buffer before bets; never product advice." },
  { key: "home_front", name: TRACK_DISPLAY_NAMES.home_front, origin: "app", description: "Family time is scheduled and defended like the most important meeting of the week." }
];
var BUILTIN_MODES = [
  { key: "standard", name: "Standard", description: "Normal execution." },
  { key: "recovery", name: "Recovery", description: "Reduced scope that protects continuity." },
  {
    key: "high_pressure",
    name: "High-Pressure Coaching",
    description: "Direct coaching for avoidance, hard truths and difficult decisions."
  },
  {
    key: "executive_review",
    name: "Executive Review",
    description: "Organize what exists, clarify decisions, and avoid new-idea sprawl."
  },
  {
    key: "sprint",
    name: "Sprint",
    description: "A declared short burst of maximum-output work with one foreground only."
  },
  {
    key: "deep_work",
    name: "Deep Work",
    description: "A bounded uninterrupted focus block for one difficult task."
  }
];
var BUSINESS_ROLE_MARKERS = ["business", "entrepreneur", "founder", "career", "leadership"];
function adaptivePrimaryGoalPrompt(roles) {
  const normalized = roles.map((role) => role.toLowerCase());
  if (normalized.some((role) => role.includes("training") || role.includes("competing"))) {
    return "What are you training for, and by when?";
  }
  if (normalized.some((role) => role.includes("parenting") || role.includes("caregiving"))) {
    return "What would make family life feel meaningfully better or more under control in the next 90 days?";
  }
  if (normalized.some((role) => role.includes("studying") || role.includes("learning"))) {
    return "What academic or learning outcome matters most right now?";
  }
  if (normalized.some((role) => role.includes("creating") || role.includes("publishing"))) {
    return "What are you trying to ship, publish, or build in the next 90 days?";
  }
  if (normalized.some((role) => role.includes("health") || role.includes("rebuilding"))) {
    return "What does meaningful progress look like in this season?";
  }
  if (normalized.some((role) => role.includes("transition"))) {
    return "What needs to become true for this transition to feel successful?";
  }
  if (normalized.some((role) => BUSINESS_ROLE_MARKERS.some((marker) => role.includes(marker)))) {
    return "What business, career, or leadership outcome matters most in the next 90 days?";
  }
  return "What are you trying to make happen in the next 90 days?";
}
var PARENT_ROLE = /(parent|caregiv|mom|dad|mother|father|family)/i;
var WORK_ROLE = /(business|entrepreneur|founder|career|leadership|professional|manager|operator|startup|work)/i;
var HEALTH_GOAL = /\b(lose|weight|lbs?|pounds|kg|fitness|fit|health(ier|y)?|body|run|gym|strength|walk)\b/i;
var WEALTH_GOAL = /\b(sav(e|ing|ings)|debt|emergency fund|net worth|invest(ing|ment)?|wealth|money|financ\w*|credit card|budget)\b/i;
function recommendTrackKeys(roles, failurePatterns = [], goalText2 = "") {
  const normalized = roles.map((role) => role.toLowerCase());
  const failures = failurePatterns.join(" ").toLowerCase();
  const recommendations = ["operator_discipline"];
  const business = normalized.some((role) => /(business|entrepreneur|founder|startup|owner)/.test(role));
  const work = normalized.some((role) => WORK_ROLE.test(role));
  const parent = normalized.some((role) => PARENT_ROLE.test(role));
  const health = HEALTH_GOAL.test(goalText2) || normalized.some((role) => /(health|rebuilding|fitness|weight)/.test(role));
  const wealth = WEALTH_GOAL.test(goalText2);
  if (business) recommendations.push("billionaire_mindset", "strategic_patience", "resilience");
  if (health) recommendations.push("body_foundation", "strategic_patience", "resilience");
  if (wealth) recommendations.push("wealth_foundation", "strategic_patience");
  if (parent && work) recommendations.push("home_front", "resilience");
  if (normalized.some((role) => /(career|professional|leader|manager|operator)/.test(role))) recommendations.push("strategic_patience", "resilience");
  if (/(burnout|all.or.nothing|recovery|crash|overwhelm)/.test(failures)) recommendations.push("resilience");
  const allowed = new Set(BUILTIN_TRACKS.map((track) => track.key));
  return [...new Set(recommendations)].filter((key) => allowed.has(key));
}
function actionPillar(graph, action) {
  if (!action.goalId) return void 0;
  return graph.goals.find((goal) => goal.id === action.goalId)?.pillar;
}
function selectMinimumViableAction(graph) {
  const open = graph.nextActions.filter((action) => action.status === "open");
  if (open.length === 0) return void 0;
  const critical = new Set(
    graph.pillarSettings.filter((pillar) => pillar.active && pillar.critical).map((pillar) => pillar.name)
  );
  const criticalAction = open.find((action) => {
    const pillar = actionPillar(graph, action);
    return pillar ? critical.has(pillar) : false;
  });
  return criticalAction ?? open[0];
}
var VAGUE_ACTION_PATTERNS = [
  /^work on\b/i,
  /^review\b/i,
  /^think about\b/i,
  /^make progress\b/i,
  /^handle\b/i,
  /^deal with\b/i,
  /^focus on\b/i
];
function isExecutableActionTitle(title) {
  const normalized = title.trim();
  if (normalized.length < 5) return false;
  return !VAGUE_ACTION_PATTERNS.some((pattern) => pattern.test(normalized));
}
function executableActionProblem(title) {
  if (isExecutableActionTitle(title)) return null;
  return "Ambiguity stop: define the physical action and observable output before execution.";
}
var clamp = (value) => Math.max(0, Math.min(10, value));
function arbitrateForeground(candidates) {
  const ranked = candidates.map((candidate) => ({
    id: candidate.id,
    score: clamp(candidate.leverage) * 0.25 + clamp(candidate.urgency) * 0.25 + clamp(candidate.energyMatch) * 0.15 + clamp(candidate.compounding) * 0.2 + clamp(candidate.downside) * 0.15
  })).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return { winnerId: ranked[0]?.id, ranked };
}
function reviewGateVerdict(input) {
  if (!input.stillAligned) return "park";
  if (input.progressScore >= 7 && input.evidenceCount > 0) return "promote";
  if (input.progressScore >= 3 || input.evidenceCount > 0) return "maintain";
  return "park";
}
function stabilizationDay(installedOn, today = /* @__PURE__ */ new Date()) {
  const start = (/* @__PURE__ */ new Date(`${installedOn.slice(0, 10)}T00:00:00.000Z`)).getTime();
  const end = (/* @__PURE__ */ new Date(`${today.toISOString().slice(0, 10)}T00:00:00.000Z`)).getTime();
  return Math.max(1, Math.min(7, Math.floor((end - start) / 864e5) + 1));
}
function scoreDay(input) {
  if (input.recoveryMode && input.mvdActionCompleted) return "mvd";
  if (input.requiredCritical === 0) return input.mvdActionCompleted ? "full_day" : "miss";
  return input.completedCritical >= input.requiredCritical ? "full_day" : "miss";
}
function coachingOpeningQuestion(mode) {
  switch (mode) {
    case "recovery":
      return "What is the smallest useful thing you can do today without making tomorrow harder?";
    case "high_pressure":
      return "What decision or action are you avoiding right now?";
    case "executive_review":
      return "Here's what you already know that still makes you better:";
    case "sprint":
      return "What single sprint-critical output must exist before this window closes?";
    case "deep_work":
      return "What is the one task this uninterrupted block exists to finish?";
    default:
      return "What feels most important to get clear on before you execute?";
  }
}
function canMiddayReplan(reason) {
  return reason === "external_change" || reason === "safety" || reason === "permission";
}
function normalizeMorningSequence(sequence) {
  return sequence.map((step) => step.trim()).filter(Boolean).slice(0, 5);
}

// src/goal-templates.ts
var BODY_PRESCRIPTION_PATTERN = /\b(calories?|kcal|diet|dieting|keto|paleo|fasting|fast for|intermittent|carbs?|macros?|supplements?|medications?|pills?|ozempic|wegovy|mounjaro|zepbound|glp-?1|semaglutide|tirzepatide|detox|cleanse|appetite suppressant)\b/i;
var BODY_SHAME_PATTERN = /(earn your food|before\/after|before and after|bikini body|beach body|burn it off|cheat meal)/i;
var SECURITIES_PATTERN = /\b(stocks?|etfs?|crypto|cryptocurrenc\w*|bitcoin|ethereum|index funds?|mutual funds?|s&p|bonds?|options trading|day[- ]trad\w*|shares|nasdaq|reits?|annuit\w*|forex|tickers?|whole life|term life)\b/i;
var DOCTOR_LINE = "If you have chest pain, fainting, signs of disordered eating, pregnancy or a diagnosed condition, stop and talk to a doctor before continuing. A clinician owns diet and medication decisions.";
var TRAINING_DOCTOR_LINE = "If you have chest pain, fainting or an injury that changes how you move, stop training and talk to a doctor.";
var RED_FLAG_PATTERNS = [
  /chest pain/i,
  /faint(ed|ing)?\b/i,
  /pass(ed)? out/i,
  /purg(e|ed|ing)/i,
  /eating disorder/i,
  /anorexi/i,
  /bulimi/i,
  /binge/i,
  /pregnan/i,
  /diagnos(ed|is)/i,
  /\bfast(ing)? (for )?(\d+|several|a few|multiple) days\b/i,
  /\b(48|72|96)[- ]?h(ou)?r? fast/i
];
function bodyRedFlags(texts) {
  const hits = [];
  for (const text2 of texts) {
    for (const pattern of RED_FLAG_PATTERNS) {
      const match = text2.match(pattern);
      if (match) hits.push(match[0].toLowerCase());
    }
    for (const match of text2.matchAll(/(\d{3,4})\s*(kcal|cal\b|calories)/gi)) {
      if (Number(match[1]) < 1200) hits.push(match[0].toLowerCase());
    }
  }
  return [...new Set(hits)];
}
var PERSONA_PATTERNS = [
  {
    key: "weight_loss",
    pattern: /\b(lose|drop|shed|losing|dropping)\b[^.]{0,20}\b(\d+\s*(lbs?|pounds|kg|kilos?|kilograms)|weight)\b|\bweight[- ]loss\b|\blose weight\b|\bfat loss\b|\bget (back )?in shape\b|\bget healthy\b/i
  },
  {
    key: "wealth_building",
    pattern: /\b(emergency fund|net worth|pay off|payoff|debt[- ]free|out of debt|credit card debt|student loans?|save \$?\d|save (money|more)|savings|build wealth|wealth|financial(ly)? (freedom|independen\w*)|retire(ment)?|invest(ing)?)\b/i
  },
  {
    key: "operator_promotion",
    pattern: /\b(promot(ed|ion)|get to (senior|staff|principal|director|vp|manager)|next level at work|move up|level up at work|(senior|staff|principal|director|vp|head of)\b.{0,15}\b(role|title|level|by)|raise at work|performance review)\b/i
  },
  {
    key: "founder",
    pattern: /\b(customers?|revenue|mrr|arr|startup|start-up|my (business|company|agency|product|app)|first \d+ (clients|customers|users)|paying (clients|customers|users)|clients|sales|founder|pre-?seed|seed round|fundrais\w*|launch (my|the|a) (business|company|product|app|startup))\b/i
  }
];
var ROLE_HINTS = [
  { key: "founder", pattern: /(founder|entrepreneur|business|startup)/i },
  { key: "operator_promotion", pattern: /(career|professional|leader|manager|operator)/i },
  { key: "weight_loss", pattern: /(health|rebuilding)/i }
];
var PARENT_ROLE2 = /(parent|caregiv|mom|mum|dad|father|mother|guardian)/i;
var PARENT_GOAL = /\b(kids?|children|my (son|daughter|baby|family)|family time|while (parenting|raising))\b/i;
var GENERIC_PATTERNS = [
  {
    kind: "race",
    pattern: /\b(marathon|half[- ]marathon|5k|10k|half ironman|ironman|triathlon|ultra|race|run a|sprint distance|cycling event|gran fondo)\b/i
  },
  {
    kind: "exam",
    pattern: /\b(exam|bar exam|cpa|mcat|lsat|gre|gmat|sat|act|usmle|nclex|boards|certification|certified|pass (the|my)|finals|test)\b/i
  },
  {
    kind: "creative_release",
    pattern: /\b(album|ep|mixtape|single|novel|book|memoir|screenplay|short film|film|documentary|podcast|collection|portfolio|gallery show|release|publish|record)\b/i
  }
];
function genericKindFor(goalText2) {
  return GENERIC_PATTERNS.find(({ pattern }) => pattern.test(goalText2))?.kind ?? "other";
}
function recognizePersona(goalText2, roles = []) {
  const matchedBy = [];
  let foreground;
  for (const { key, pattern } of PERSONA_PATTERNS) {
    const match = goalText2.match(pattern);
    if (match) {
      foreground = key;
      matchedBy.push(`goal:${match[0].trim().toLowerCase()}`);
      break;
    }
  }
  let genericKind;
  if (!foreground) {
    genericKind = genericKindFor(goalText2);
    if (genericKind === "other") {
      const roleHit = ROLE_HINTS.find(({ pattern }) => roles.some((role) => pattern.test(role)));
      if (roleHit && roleHit.key !== "weight_loss" && /\b(grow|build|scale|win|career|work|job|business)\b/i.test(goalText2)) {
        foreground = roleHit.key;
        genericKind = void 0;
        matchedBy.push(`role:${roleHit.key}`);
      }
    }
    if (!foreground) {
      foreground = "generic";
      matchedBy.push(`generic:${genericKind}`);
    }
  }
  const parentRole = roles.find((role) => PARENT_ROLE2.test(role));
  const parentGoal = goalText2.match(PARENT_GOAL);
  if (parentRole || parentGoal) {
    matchedBy.push(parentRole ? `role:${parentRole.toLowerCase()}` : `goal:${parentGoal[0].toLowerCase()}`);
    return { key: "parent_plus", foregroundPersona: foreground, genericKind, matchedBy };
  }
  return { key: foreground, foregroundPersona: foreground, genericKind, matchedBy };
}
function addDays(date, days) {
  const base = (/* @__PURE__ */ new Date(`${date}T00:00:00.000Z`)).getTime();
  return new Date(base + days * 864e5).toISOString().slice(0, 10);
}
function daysBetween(from, to) {
  return Math.round(
    ((/* @__PURE__ */ new Date(`${to}T00:00:00.000Z`)).getTime() - (/* @__PURE__ */ new Date(`${from}T00:00:00.000Z`)).getTime()) / 864e5
  );
}
function shortGoal(goalText2) {
  let trimmed = goalText2.trim().replace(/\s+/g, " ");
  while (trimmed.length > 0 && ".!?".includes(trimmed[trimmed.length - 1] ?? "")) {
    trimmed = trimmed.slice(0, -1);
  }
  return trimmed.length > 60 ? `${trimmed.slice(0, 57).trimEnd()}...` : trimmed;
}
function emptySafety() {
  return { reasonCodes: [], notes: [], referral: false };
}
var scoreWeek = (key, what, pillar) => ({
  key,
  title: `Score the week: ${what}`,
  output: "The week's numbers written in one line of your log",
  minutes: 15,
  pillar,
  mvd: ["Write one line: what moved this week and the next physical step", "One-line weekly note saved", 5]
});
function parseWeightTarget(goalText2) {
  const match = goalText2.match(/\b(\d{1,4}(?:\.\d{1,2})?)[ \t]{0,4}(lbs?|pounds|kg|kilos?|kilograms)\b/i);
  if (!match) return void 0;
  const unit = /^(kg|kilo)/i.test(match[2] ?? "") ? "kg" : "lb";
  return { amount: Number(match[1]), unit };
}
var KG_PER_LB = 0.45359237;
function weeklyRateCeiling(unit, currentWeight, weightUnit) {
  const capLb = 2;
  let ceilingLb;
  if (currentWeight && currentWeight > 0) {
    const weightLb = (weightUnit ?? unit) === "kg" ? currentWeight / KG_PER_LB : currentWeight;
    ceilingLb = Math.min(weightLb * 0.01, capLb);
  } else {
    ceilingLb = 1;
  }
  const value = unit === "kg" ? Math.min(ceilingLb * KG_PER_LB, 0.9) : ceilingLb;
  return Math.round(value * 100) / 100;
}
function weightLossSafety(goalText2, context) {
  const safety = emptySafety();
  safety.doctorLine = DOCTOR_LINE;
  safety.reasonCodes.push("body.no_prescription");
  safety.notes.push("Behavior only: no diet plans, calorie numbers, supplements or medication. Those belong to your clinician.");
  const flags = bodyRedFlags([goalText2, ...context.body?.healthNotes ?? [], ...context.constraints ?? []]);
  if ((flags.length > 0 || context.body?.referralActive) && !context.body?.clinicianCleared) {
    safety.referral = true;
    safety.reasonCodes.push("body.referral");
    safety.notes.push(flags.length ? `Red flag noted (${flags.join(", ")}). Body coaching is paused until a clinician clears you.` : "A red flag was recorded earlier. Body coaching stays paused until you record clinician clearance.");
  }
  const target = parseWeightTarget(goalText2);
  if (target) {
    const ceiling = weeklyRateCeiling(target.unit, context.body?.currentWeight, context.body?.unit);
    safety.weeklyRateCeiling = { amount: ceiling, unit: target.unit };
    const safeWeeks = Math.ceil(target.amount / ceiling);
    safety.safePaceDate = addDays(context.startDate, safeWeeks * 7);
    if (!context.body?.currentWeight) {
      safety.reasonCodes.push("body.pace_unverified");
      safety.notes.push(
        `Pace set to ${ceiling} ${target.unit}/week until you add your current weight (the ceiling is 1% of bodyweight a week, never more than 2 lb).`
      );
    }
    if (context.targetDate) {
      const weeks = Math.max(daysBetween(context.startDate, context.targetDate) / 7, 0.01);
      const required = target.amount / weeks;
      if (required > ceiling && !context.body?.clinicianSupervised) {
        safety.reasonCodes.push("body.rate_ceiling");
        safety.notes.push(
          `${target.amount} ${target.unit} by ${context.targetDate} needs ${required.toFixed(1)} ${target.unit}/week, above the safe ceiling of ${ceiling}. The plan uses the safe-pace date ${safety.safePaceDate} unless a clinician supervises a faster pace.`
        );
      }
    }
  }
  return safety;
}
function weightLossTemplate(goalText2, context) {
  const safety = weightLossSafety(goalText2, context);
  const target = parseWeightTarget(goalText2);
  const floor = "movement_floor";
  const walk = (key, minutes, where = "at your fixed movement time") => ({
    key,
    title: `Walk {m} minutes ${where}`,
    output: "Walk logged with its minutes",
    minutes,
    pillar: "movement",
    mvd: ["Walk 10 minutes", "10-minute walk logged", 10],
    satisfies: [floor]
  });
  if (safety.referral) {
    const book = {
      key: "book_clinician",
      title: "Call your doctor's office and book an appointment about your health goal",
      output: "Appointment date and time written in your calendar",
      minutes: 10,
      pillar: "movement",
      mvd: ["Write the clinic's phone number and the time you will call", "Number and call time saved in one note", 3]
    };
    const confirm = {
      key: "confirm_clinician",
      title: "Confirm your doctor appointment is booked, or call to book it",
      output: "Appointment date visible in your calendar",
      minutes: 5,
      pillar: "movement",
      mvd: ["Check your calendar for the appointment date", "Appointment date confirmed", 2]
    };
    const week = Array(7).fill(confirm.key);
    const gate = (outcome, day, title) => ({ outcome, milestones: [[day, title]], week });
    return {
      key: "weight_loss.referral",
      pillar: "movement",
      label: "See a clinician before body coaching",
      actions: [book, confirm],
      setup: [book.key],
      floors: [],
      gates: [
        gate("A clinician has reviewed your health goal and red flag.", 14, "Appointment attended"),
        gate("Clinician guidance recorded; body coaching resumes only after clearance.", 45, "Clearance or clinician plan noted"),
        gate("Clinician-led plan in place.", 75, "Follow-up booked if your clinician asked for one")
      ],
      decisionCriteria: ["Clinician clearance recorded", "Still aligned with what your clinician advised"],
      safety
    };
  }
  const weighIn = context.body?.weighInCadence ?? "weekly";
  const actions = [
    {
      key: "setup_slot",
      title: "Pick a fixed daily movement time, put it in your calendar as a repeating event, and walk 10 minutes now",
      output: "Repeating calendar slot saved and first 10-minute walk logged",
      minutes: 15,
      pillar: "movement",
      mvd: ["Walk 10 minutes", "10-minute walk logged", 10],
      satisfies: [floor]
    },
    {
      key: "setup_cadence",
      title: weighIn === "weekly" ? "Weigh in once after waking, log the start number, and set a weekly Sunday reminder" : "Write your three tracked behaviors (movement, planned meals, sleep window) at the top of your log",
      output: weighIn === "weekly" ? "Start number logged and weekly reminder set" : "Three behaviors written in your log",
      minutes: 5,
      pillar: "movement",
      mvd: ['Write "movement, meals, sleep" at the top of your log', "Behavior list saved", 2]
    },
    {
      key: "setup_sleep",
      title: "Write your target sleep window and set a phone alarm 30 minutes before lights-out",
      output: "Sleep window written and wind-down alarm set",
      minutes: 5,
      pillar: "movement",
      mvd: ["Set tonight's wind-down alarm", "Alarm set", 2]
    },
    walk("walk", 20),
    walk("walk_long", 30, "outdoors, or bike the same time"),
    {
      key: "meal_list",
      title: "Write the next 3 days of meals on one list and buy what is missing",
      output: "Written 3-day meal list and groceries bought",
      minutes: 30,
      pillar: "movement",
      mvd: ["Write tomorrow's meals on one note", "Tomorrow's meals written", 5]
    },
    {
      key: "sleep_window",
      title: "Start your wind-down at the alarm and be in bed by your lights-out time tonight",
      output: "Bedtime logged against your sleep window",
      minutes: 10,
      pillar: "movement",
      mvd: ["Set tonight's wind-down alarm", "Alarm set", 2]
    },
    {
      key: "environment",
      title: "Move one trigger snack out of sight and put a filled water bottle where you work",
      output: "One trigger item moved and water bottle in place",
      minutes: 10,
      pillar: "movement",
      mvd: ["Fill a water bottle and put it where you work", "Water bottle in place", 2]
    },
    {
      key: "weekly_score",
      title: weighIn === "weekly" ? "Weigh in once after waking and log it beside this week's movement days (x/7)" : "Log this week's movement days (x/7), planned-meal days and sleep-window nights",
      output: "Weekly behavior count logged",
      minutes: 5,
      pillar: "movement",
      mvd: ["Log how many days you moved this week", "Movement count logged", 2]
    },
    {
      key: "strength",
      title: "Do {m} minutes of bodyweight strength: squats to a chair, wall push-ups, step-ups",
      output: "Strength session logged with its minutes",
      minutes: 15,
      pillar: "movement",
      mvd: ["Do 10 squats to a chair and walk 10 minutes", "Squats and walk logged", 12],
      satisfies: [floor]
    },
    {
      key: "batch_prep",
      title: "Cook two lunches ahead and portion them into containers",
      output: "Two lunches in the fridge",
      minutes: 45,
      pillar: "movement",
      mvd: ["Write tomorrow's meals on one note", "Tomorrow's meals written", 5]
    },
    {
      key: "default_breakfast",
      title: "Write one default breakfast you can repeat on busy days and buy what it needs",
      output: "Default breakfast written and ingredients in the kitchen",
      minutes: 20,
      pillar: "movement",
      mvd: ["Write one default breakfast on your list", "Default breakfast written", 3]
    },
    {
      key: "slip_plan",
      title: 'Write your if-then slip plan: "If I slip, my next planned meal or walk is the recovery"',
      output: "If-then slip plan saved where you will see it",
      minutes: 10,
      pillar: "movement",
      mvd: ["Write one if-then line for your most common slip", "If-then line saved", 3]
    },
    {
      key: "social_plan",
      title: "Put one walk with a friend or family member in the calendar this week and send the invite",
      output: "Invite sent for a shared walk",
      minutes: 10,
      pillar: "movement",
      mvd: ["Send one message inviting someone on a walk", "Invite sent", 3]
    },
    {
      key: "movement_floor",
      title: "Walk {m} minutes (movement floor)",
      output: "Movement floor logged",
      minutes: 10,
      pillar: "movement",
      mvd: ["Walk 10 minutes", "10-minute walk logged", 10],
      satisfies: [floor]
    }
  ];
  const paceLine = target && safety.weeklyRateCeiling ? ` Any change in weight is lagging data, at most ${Math.min(
    target.amount,
    Math.round(safety.weeklyRateCeiling.amount * (90 / 7) * 10) / 10
  )} ${target.unit} over 90 days at the safe pace (${target.amount} ${target.unit} by ${safety.safePaceDate} at the earliest).` : "";
  return {
    key: "weight_loss",
    pillar: "movement",
    label: "Body: become a person who takes care of their body",
    actions,
    setup: ["setup_slot", "setup_cadence", "setup_sleep"],
    floors: [floor],
    gates: [
      {
        outcome: "Foundation: movement on 24 of 30 days, meals planned weekly, a fixed sleep window, and the weigh-in cadence you chose. The behaviors are the scoreboard.",
        milestones: [
          [7, "Movement slot fixed and used on 5 of 7 days"],
          [14, "First 3-day meal list written and shopped"],
          [30, "Sleep window held on 5 nights a week"]
        ],
        week: ["weekly_score", "walk", "meal_list", "walk", "sleep_window", "environment", "walk_long"]
      },
      {
        outcome: "Build: two strength sessions a week added and lunches prepared ahead, without missing twice in a row.",
        milestones: [
          [40, "Two strength sessions done in one week"],
          [50, "Lunches prepared ahead for two straight weeks"],
          [60, "No two-day gap in movement this gate"]
        ],
        week: ["weekly_score", "walk", "strength", "batch_prep", "walk", "strength", "walk_long"]
      },
      {
        outcome: `Establish: the routine runs on busy weeks: default breakfast, a written slip plan, and movement you could keep for 12 months.${paceLine}`,
        milestones: [
          [70, "Default breakfast in use on busy days"],
          [80, "Slip plan used at least once and the next action kept"],
          [90, "Movement on 80% of days this gate"]
        ],
        week: ["weekly_score", "walk", "strength", "default_breakfast", "slip_plan", "strength", "social_plan"]
      }
    ],
    decisionCriteria: [
      "Movement days per week across the 90 days (the behavior, not the number on the scale)",
      "Could you keep this routine for 12 months?",
      "Still aligned with what your clinician advised, if you see one"
    ],
    safety
  };
}
var SPECULATION = /\b(crypto|bitcoin|stocks?|options|day[- ]trad\w*|forex|nft|meme|get rich|10x|moonshot)\b/i;
function wealthTemplate(goalText2) {
  const safety = emptySafety();
  safety.reasonCodes.push("wealth.no_product_advice");
  safety.notes.push("Behavior only: no securities, crypto, tax, insurance or allocation advice. Those belong to a licensed professional.");
  if (SPECULATION.test(goalText2)) {
    safety.reasonCodes.push("wealth.buffer_gate");
    safety.notes.push("Speculative moves stay flagged until your emergency buffer target is met and high-interest debt is cleared.");
  }
  const p = "money";
  const actions = [
    {
      key: "setup_debts",
      title: "List every debt in one sheet with balance, interest rate and minimum payment",
      output: "Debt sheet saved with every account on it",
      minutes: 30,
      pillar: p,
      mvd: ["Write the name and balance of your highest-rate debt", "One debt written down", 5]
    },
    {
      key: "setup_order",
      title: "Number your debts in payoff order (highest interest rate first unless you choose otherwise) and write the reason",
      output: "Numbered payoff order saved in the debt sheet",
      minutes: 15,
      pillar: p,
      mvd: ["Write which debt is #1 in your payoff order", "Debt #1 named", 3]
    },
    {
      key: "setup_buffer",
      title: "Write your starter emergency-fund target (for example one month of essentials) and open or label a separate savings account for it",
      output: "Target amount written and savings account labelled",
      minutes: 20,
      pillar: p,
      mvd: ["Write your starter emergency-fund target amount", "Target amount written", 3]
    },
    {
      key: "buffer_transfer",
      title: "Transfer your chosen weekly amount to the emergency fund and log the new balance",
      output: "Transfer done and balance logged",
      minutes: 10,
      pillar: p,
      mvd: ["Log your emergency-fund balance", "Balance logged", 2]
    },
    {
      key: "debt_payment",
      title: "Make this week's extra payment on debt #1 and save the confirmation",
      output: "Payment confirmation for debt #1 saved",
      minutes: 10,
      pillar: p,
      mvd: ["Check debt #1's balance and log it", "Debt #1 balance logged", 3]
    },
    {
      key: "income_move",
      title: "Send one message that grows income: a raise conversation request, a rate increase, or a pitch to a paying client",
      output: "One sent message about pay or new paid work",
      minutes: 25,
      pillar: p,
      mvd: ["Write one income-growth move in your money note", "Income move written", 5]
    },
    {
      key: "leak_check",
      title: "Cancel or downgrade one recurring charge from last month's statement, or write why it stays",
      output: "One charge cancelled, downgraded or kept with a written reason",
      minutes: 15,
      pillar: p,
      mvd: ["Highlight one recurring charge on your statement", "One charge highlighted", 5]
    },
    {
      key: "automation",
      title: "Set or confirm the automatic payday transfer to savings: amount, account and date",
      output: "Automatic transfer scheduled and screenshot saved",
      minutes: 15,
      pillar: p,
      mvd: ["Open your bank app and confirm the next transfer date", "Transfer date confirmed", 3]
    },
    {
      key: "spend_log",
      title: "Add up this week's spending from your bank app and write the total in your money sheet",
      output: "Weekly spending total logged",
      minutes: 15,
      pillar: p,
      mvd: ["Write this week's largest purchase in your money sheet", "One purchase logged", 3]
    },
    scoreWeek("weekly_score", "emergency-fund balance, debt #1 balance, automatic transfers made", p),
    {
      key: "auto_invest",
      title: "Schedule an automatic monthly contribution on payday to your retirement or long-term account and save the confirmation",
      output: "Recurring contribution scheduled with its date",
      minutes: 20,
      pillar: p,
      mvd: ["Log whether this month's automatic contribution ran", "Contribution status logged", 2]
    },
    {
      key: "employer_match",
      title: "Email HR or check the benefits portal for the employer retirement match rule and write it down",
      output: "Match rule written in your money sheet",
      minutes: 15,
      pillar: p,
      mvd: ["Write one question about your benefits to send HR", "Question written", 3]
    },
    {
      key: "income_ask",
      title: "Book the pay or rate conversation: send the meeting request with the date you want",
      output: "Meeting request sent",
      minutes: 15,
      pillar: p,
      mvd: ["Write the one number you will ask for", "Number written", 3]
    },
    {
      key: "raise_rule",
      title: "Write your raise-with-raises rule: the share of any future pay increase that goes to savings or debt",
      output: "Percentage rule saved in your money sheet",
      minutes: 10,
      pillar: p,
      mvd: ["Write the percentage you will route from your next raise", "Percentage written", 2]
    },
    {
      key: "advisor_questions",
      title: "Write three questions for a licensed fee-only adviser about your long-term account choices",
      output: "Three adviser questions saved",
      minutes: 15,
      pillar: p,
      mvd: ["Write one question for a licensed adviser", "Question saved", 3]
    }
  ];
  return {
    key: "wealth_building",
    pillar: p,
    label: "Wealth: save by default, one debt at a time",
    actions,
    setup: ["setup_debts", "setup_order", "setup_buffer"],
    floors: [],
    gates: [
      {
        outcome: "Foundation: every debt listed in a payoff order, a starter emergency-fund target set, and an automatic payday transfer running.",
        milestones: [
          [3, "Debt sheet and payoff order written"],
          [14, "Automatic payday transfer scheduled"],
          [30, "Four weekly emergency-fund transfers made"]
        ],
        week: ["weekly_score", "buffer_transfer", "debt_payment", "income_move", "leak_check", "automation", "spend_log"]
      },
      {
        outcome: "Build: the emergency fund grows every week, debt #1 shrinks every week, and an automatic monthly long-term contribution is scheduled.",
        milestones: [
          [40, "Employer match rule known and captured if offered"],
          [50, "Automatic monthly long-term contribution scheduled"],
          [60, "Debt #1 balance lower than on day 30"]
        ],
        week: ["weekly_score", "buffer_transfer", "debt_payment", "auto_invest", "employer_match", "income_ask", "leak_check"]
      },
      {
        outcome: "Establish: savings and debt payments run without willpower, the raise-with-raises rule is written, and one income-growth conversation is done.",
        milestones: [
          [70, "Income conversation held or booked"],
          [80, "Raise-with-raises rule written"],
          [90, "Twelve weeks of automatic transfers on record"]
        ],
        week: ["weekly_score", "buffer_transfer", "debt_payment", "raise_rule", "leak_check", "income_move", "advisor_questions"]
      }
    ],
    decisionCriteria: [
      "Automatic transfers that ran (x/12 weeks)",
      "Emergency-fund balance against your target",
      "Debt #1 balance trend, and whether any account closed"
    ],
    safety
  };
}
var DECISIVE_FOLLOW_UP = [
  "Send one decisive follow-up to your warmest open lead asking for a yes, a no or a meeting date",
  "One follow-up sent with a clear ask",
  5
];
function founderTemplate() {
  const p = "work";
  const a = (key, title, output, minutes) => ({
    key,
    title,
    output,
    minutes,
    pillar: p,
    mvd: DECISIVE_FOLLOW_UP
  });
  return {
    key: "founder",
    pillar: p,
    label: "Customers and revenue",
    actions: [
      a("setup_list", "Write the list of 30 people or companies who fit your customer profile, with how you will reach each", "30-name customer list saved", 45),
      a("setup_offer", "Write your offer in three lines: who it is for, the result, and the price", "Three-line offer with a price saved", 20),
      a("outreach", "Spend {m} minutes sending personalized outreach messages to people on your customer list", "Sent messages logged by name", 30),
      a("conversation", "Hold or book one customer conversation and write three lines of notes", "Conversation held or booked, with notes", 45),
      a("offer_sent", "Send a written offer with a price to one qualified prospect", "One priced offer sent", 30),
      a("follow_ups", "Follow up every open conversation from this week with one clear ask", "Every open thread has a dated follow-up", 30),
      a("pipeline", "Update the pipeline: name, stage, next step and date for every open lead", "Pipeline sheet current for every lead", 20),
      a("objection", "Write one page answering the most common objection you heard this week", "One-page objection answer saved", 30),
      a("weekly_score", "Score the week: conversations held, offers sent, revenue committed", "Three numbers logged", 15),
      a("referral_ask", "Ask one happy customer or warm contact for two introductions by name", "Introduction request sent", 15),
      a("case_study", "Write a one-page case study from your best customer result with their numbers", "Case study draft saved", 45),
      a("channel_test", "Run one repeatable outreach batch from your best channel and log replies", "Batch sent and reply count logged", 45),
      a("standard_offer", "Write the standard offer and price you will use for every new customer next month", "Standard offer page saved", 30),
      a("renewal", "Ask one current customer to renew, expand or commit to the next month in writing", "Renewal or expansion ask sent", 15),
      a("playbook", "Write the sales steps that worked, as a numbered checklist someone else could follow", "Numbered sales checklist saved", 30)
    ],
    setup: ["setup_list", "setup_offer"],
    floors: [],
    gates: [
      {
        outcome: "Foundation: prove the concept with 10 customer conversations and the first paid commitment, or a clear no that redirects the offer.",
        milestones: [
          [7, "30-name customer list and three-line offer written"],
          [20, "10 customer conversations held"],
          [30, "First paid commitment, or a written reason the offer changes"]
        ],
        week: ["weekly_score", "outreach", "conversation", "offer_sent", "follow_ups", "pipeline", "objection"]
      },
      {
        outcome: "Build: create the leverage with one repeatable channel, referrals and a case study that sells for you.",
        milestones: [
          [40, "One channel producing replies every week"],
          [50, "Case study written from a real customer result"],
          [60, "Three paying customers, or revenue at your 60-day number"]
        ],
        week: ["weekly_score", "channel_test", "conversation", "offer_sent", "referral_ask", "pipeline", "case_study"]
      },
      {
        outcome: "Establish: lock the asset with a standard offer, recurring or repeat revenue, and a written sales checklist.",
        milestones: [
          [70, "Standard offer and price in use"],
          [80, "At least one renewal, expansion or repeat purchase"],
          [90, "Sales checklist written and used"]
        ],
        week: ["weekly_score", "channel_test", "conversation", "renewal", "follow_ups", "standard_offer", "playbook"]
      }
    ],
    decisionCriteria: [
      "Revenue committed in 90 days",
      "Conversations held and offer-to-yes rate",
      "Whether one channel produces customers without you inventing it each week"
    ],
    safety: emptySafety()
  };
}
function operatorTemplate() {
  const p = "work";
  const mvd = [
    "Finish one concrete step of the promotion deliverable (one slide, one paragraph or one query) and save it",
    "One saved step in the deliverable file",
    15
  ];
  const a = (key, title, output, minutes, m = mvd) => ({
    key,
    title,
    output,
    minutes,
    pillar: p,
    mvd: m
  });
  const update = ["Send your manager a two-line progress note", "Progress note sent", 5];
  return {
    key: "operator_promotion",
    pillar: p,
    label: "The deliverable that earns the promotion",
    actions: [
      a("setup_criteria", "Write the next level's criteria in three bullets and the one deliverable that proves them", "Criteria and deliverable written in one doc", 20),
      a("setup_ask", 'Add this to your next manager 1:1 agenda: "What would make the case for the next level undeniable by our next review?"', "Agenda item sent to your manager", 10, update),
      a("deliverable", "Block {m} minutes and produce the next section of the promotion deliverable", "One section saved in the deliverable file", 90),
      a("visibility", "Send a three-line progress update on the deliverable to your manager and one stakeholder", "Update sent to two people", 15, update),
      a("one_on_one", "Write your manager 1:1 agenda: wins, one blocker, one ask", "Agenda sent before the 1:1", 15, update),
      a("share_result", "Post one result in the team channel with the number it moved", "One result posted with a number", 15, update),
      a("brag_doc", "Write this week's three wins with their impact in your promotion log", "Three dated wins in the log", 10, ["Write one win and its impact in your promotion log", "One dated win logged", 3]),
      a("weekly_score", "Score the week: deliverable sections done, updates sent, 1:1 held", "Three numbers logged", 15),
      a("sponsor_ask", "Ask one senior leader for 20 minutes of feedback on the deliverable and send the invite", "Invite sent to a senior leader", 15, update),
      a("feedback_apply", "Apply the latest feedback to the deliverable and note what changed", "Revised section saved with a change note", 45),
      a("present", "Book a slot to present the deliverable to your manager and the stakeholder who cares most", "Presentation slot in the calendar", 15, update),
      a("promotion_ask", "In your 1:1, ask directly what stands between you and the next level and the timeline, and write the answer", "Answer written in your promotion log", 30, update),
      a("handoff", "Write a one-page handoff of your current duties so someone else could run them", "Handoff page saved", 45)
    ],
    setup: ["setup_criteria", "setup_ask"],
    floors: [],
    gates: [
      {
        outcome: "Foundation: the promotion deliverable is agreed with your manager and its first milestone is shipped.",
        milestones: [
          [3, "Criteria and deliverable written"],
          [14, "Manager agrees the deliverable proves the next level"],
          [30, "First milestone of the deliverable shipped"]
        ],
        week: ["weekly_score", "deliverable", "visibility", "deliverable", "one_on_one", "share_result", "brag_doc"]
      },
      {
        outcome: "Build: visibility beyond your manager, with one senior sponsor who has seen the work and given feedback.",
        milestones: [
          [40, "Senior leader feedback session held"],
          [50, "Feedback applied to the deliverable"],
          [60, "Deliverable 80% complete"]
        ],
        week: ["weekly_score", "deliverable", "sponsor_ask", "feedback_apply", "one_on_one", "share_result", "brag_doc"]
      },
      {
        outcome: "Establish: the deliverable is presented, the promotion question is asked directly, and your current duties have a handoff.",
        milestones: [
          [70, "Deliverable presented"],
          [80, "Promotion timeline asked and written down"],
          [90, "Handoff page written"]
        ],
        week: ["weekly_score", "deliverable", "present", "promotion_ask", "one_on_one", "handoff", "brag_doc"]
      }
    ],
    decisionCriteria: [
      "Deliverable shipped and seen by your manager and a senior sponsor",
      "A stated promotion timeline, or a clear reason there is none",
      "Still the role you want"
    ],
    safety: emptySafety()
  };
}
function raceTemplate() {
  const p = "movement";
  const easy = ["Walk or jog 10 minutes easy", "10 minutes logged", 10];
  const a = (key, title, output, minutes, m = easy) => ({ key, title, output, minutes, pillar: p, mvd: m });
  const safety = emptySafety();
  safety.doctorLine = TRAINING_DOCTOR_LINE;
  return {
    key: "generic.race",
    pillar: p,
    label: "Race preparation",
    actions: [
      a("setup_race", "Write the race date and distance, register if you have not, and put four weekly run slots in your calendar", "Registration confirmed and four run slots saved", 20, ["Write the race date and distance in your log", "Race date written", 3]),
      a("easy_run", "Run {m} minutes at an easy, conversational pace", "Run logged with minutes", 30),
      a("strength", "Do {m} minutes of strength: squats, lunges, calf raises, planks", "Strength session logged", 20),
      a("quality_run", "Run {m} minutes including four 1-minute faster pieces with easy jogs between", "Run logged with the four pieces", 35),
      a("recovery_walk", "Walk {m} minutes easy and note how your legs feel", "Walk and leg note logged", 20),
      a("long_run", "Run {m} minutes easy as this week's long run", "Long run logged with minutes", 45),
      a("long_run_build", "Run {m} minutes easy as this week's long run", "Long run logged with minutes", 60),
      a("long_run_peak", "Run {m} minutes easy as this week's long run", "Long run logged with minutes", 75),
      a("race_rehearsal", "Run {m} minutes in your race-day kit at goal effort for the middle third", "Rehearsal logged with kit notes", 45),
      a("weekly_score", "Score the week: runs done (x/4), longest run minutes, and next week's runs placed in the calendar", "Weekly numbers logged and runs scheduled", 15, ["Write next week's four run days in your log", "Run days written", 3])
    ],
    setup: ["setup_race"],
    floors: [],
    gates: [
      {
        outcome: "Foundation: four runs a week with no two-day gap in training, and the race registered.",
        milestones: [[3, "Race registered and run slots saved"], [20, "Three straight weeks of four runs"], [30, "Long run at 45 minutes"]],
        week: ["weekly_score", "easy_run", "strength", "quality_run", "recovery_walk", "easy_run", "long_run"]
      },
      {
        outcome: "Build: long run grows toward race duration while easy days stay easy.",
        milestones: [[45, "Long run at 60 minutes"], [55, "Strength done every week of this gate"], [60, "No missed-twice gaps this gate"]],
        week: ["weekly_score", "easy_run", "strength", "quality_run", "recovery_walk", "easy_run", "long_run_build"]
      },
      {
        outcome: "Establish: a race rehearsal in full kit and a training rhythm you could keep after race day.",
        milestones: [[70, "Long run at 75 minutes"], [80, "Race rehearsal done in race kit"], [90, "Race run or next race chosen"]],
        week: ["weekly_score", "easy_run", "strength", "quality_run", "recovery_walk", "race_rehearsal", "long_run_peak"]
      }
    ],
    decisionCriteria: ["Runs completed against plan", "Longest run against race duration", "Healthy and still wanting the next race"],
    safety
  };
}
function examTemplate() {
  const p = "work";
  const mvd = ["Do 10 practice questions on the next tested topic", "10 questions done and misses marked", 15];
  const a = (key, title, output, minutes) => ({ key, title, output, minutes, pillar: p, mvd });
  return {
    key: "generic.exam",
    pillar: p,
    label: "Exam preparation",
    actions: [
      a("setup_exam", "Write the exam date, every tested topic with its weight, and book the exam if it is not booked", "Exam booked and weighted topic list saved", 30),
      a("practice", "Do {m} minutes of practice questions on the highest-weight weak topic and mark every miss", "Question count and marked misses logged", 45),
      a("flashcards", "Turn yesterday's missed questions into flashcards and drill them once", "New flashcards made and drilled", 30),
      a("teach_back", "Explain one topic out loud from memory for {m} minutes and write the gaps", "Gap list for one topic", 20),
      a("timed_section", "Take one timed practice section under exam conditions and score it", "Scored timed section logged", 60),
      a("full_mock", "Take a full-length practice exam under exam conditions and score it", "Full mock score logged by topic", 180),
      a("error_log", "Sort this week's misses by topic and pick next week's two weakest topics", "Error log sorted and two topics chosen", 30),
      a("weekly_score", "Score the week: questions done, accuracy %, and next week's weakest topic", "Three numbers logged", 15)
    ],
    setup: ["setup_exam"],
    floors: [],
    gates: [
      {
        outcome: "Foundation: a weighted topic list, a booked exam date, and a baseline score from one timed section.",
        milestones: [[3, "Exam booked and topics weighted"], [14, "Baseline timed section scored"], [30, "Every topic practiced at least once"]],
        week: ["weekly_score", "practice", "flashcards", "practice", "teach_back", "practice", "timed_section"]
      },
      {
        outcome: "Build: accuracy rises on the two weakest topics, measured weekly.",
        milestones: [[45, "First full-length mock scored"], [55, "Weakest topic accuracy up on the baseline"], [60, "Error log kept every week"]],
        week: ["weekly_score", "practice", "flashcards", "error_log", "teach_back", "practice", "full_mock"]
      },
      {
        outcome: "Establish: two full mocks at or above the target score, and exam-day logistics written.",
        milestones: [[75, "Mock at target score"], [85, "Second mock at target score"], [90, "Exam sat or rescheduled with a reason"]],
        week: ["weekly_score", "practice", "flashcards", "timed_section", "error_log", "practice", "full_mock"]
      }
    ],
    decisionCriteria: ["Mock score against target", "Accuracy trend on the weakest topics", "Exam still the right next step"],
    safety: emptySafety()
  };
}
function creativeTemplate() {
  const p = "work";
  const mvd = ["Open the file and finish one defined line, bar or sentence", "File saved with today's addition", 10];
  const a = (key, title, output, minutes) => ({ key, title, output, minutes, pillar: p, mvd });
  return {
    key: "generic.creative_release",
    pillar: p,
    label: "Creative release",
    actions: [
      a("setup_release", "Write the release date, the format, and the numbered list of sections that make it done", "Release date and numbered section list saved", 20),
      a("produce", "Produce the next numbered section (page, verse, scene or track) in a {m}-minute block and save it dated", "Dated section saved", 45),
      a("share_draft", "Send the latest section to one trusted reader or listener with one specific question", "Section sent with a question", 10),
      a("polish", "Polish one finished section and mark it final in the section list", "One section marked final", 45),
      a("logistics", "Book one release step: distributor, publisher, venue, upload slot or cover artist", "One release step booked", 30),
      a("announce", "Write and schedule one announcement post with the release date", "Announcement scheduled", 20),
      a("weekly_score", "Score the week: sections produced, sections final, release date still on track", "Three numbers logged", 15)
    ],
    setup: ["setup_release"],
    floors: [],
    gates: [
      {
        outcome: "Foundation: the numbered section list exists and a third of the sections are drafted.",
        milestones: [[3, "Release date and section list written"], [15, "First section shared for feedback"], [30, "One third of sections drafted"]],
        week: ["weekly_score", "produce", "produce", "share_draft", "produce", "produce", "polish"]
      },
      {
        outcome: "Build: every section drafted and release logistics booked.",
        milestones: [[45, "Two thirds drafted"], [55, "Release logistics booked"], [60, "Every section drafted"]],
        week: ["weekly_score", "produce", "polish", "logistics", "produce", "share_draft", "polish"]
      },
      {
        outcome: "Establish: every section final, the release announced, and the work out.",
        milestones: [[75, "Every section final"], [80, "Release announced"], [90, "Released"]],
        week: ["weekly_score", "polish", "polish", "announce", "logistics", "polish", "produce"]
      }
    ],
    decisionCriteria: ["Sections final against the list", "Release date held", "Still the work you want out"],
    safety: emptySafety()
  };
}
function otherTemplate(goalText2) {
  const p = "work";
  const goal = shortGoal(goalText2);
  const mvd = ["Do the next 10-minute step on deliverable #1 and save it", "One saved step on deliverable #1", 10];
  const a = (key, title, output, minutes) => ({ key, title, output, minutes, pillar: p, mvd });
  return {
    key: "generic.other",
    pillar: p,
    label: goal,
    actions: [
      a("setup_finish", `Write the finish line for "${goal}" in one sentence and list the three deliverables that prove it`, "One-sentence finish line and three named deliverables saved", 20),
      a("setup_slots", "Put three 45-minute work blocks for deliverable #1 in this week's calendar", "Three calendar blocks saved", 10),
      a("produce", `Spend {m} minutes producing deliverable #1 for "${goal}" and save it dated`, "Dated, saved piece of deliverable #1", 45),
      a("unblock", "Send one message that unblocks the goal: an ask, a booking, a purchase or an introduction", "One unblocking message sent", 15),
      a("produce_next", `Spend {m} minutes producing the next deliverable for "${goal}" and save it dated`, "Dated, saved piece of the next deliverable", 45),
      a("show_someone", "Show one finished piece to someone whose opinion matters and write their one-line reaction", "Reaction written in your log", 20),
      a("weekly_score", "Score the week: deliverables finished (x/3) and next week's three blocks placed in the calendar", "Count logged and three blocks scheduled", 15)
    ],
    setup: ["setup_finish", "setup_slots"],
    floors: [],
    gates: [
      {
        outcome: `Foundation: prove the concept. The finish line for "${goal}" is written and deliverable #1 exists.`,
        milestones: [[2, "Finish line and three deliverables written"], [15, "Deliverable #1 half done"], [30, "Deliverable #1 finished"]],
        week: ["weekly_score", "produce", "unblock", "produce", "produce", "show_someone", "produce"]
      },
      {
        outcome: "Build: deliverable #2 finished, using what worked on #1.",
        milestones: [[45, "Deliverable #2 half done"], [55, "Feedback on #2 written"], [60, "Deliverable #2 finished"]],
        week: ["weekly_score", "produce_next", "unblock", "produce_next", "produce_next", "show_someone", "produce_next"]
      },
      {
        outcome: "Establish: deliverable #3 finished and the finish line met or re-scoped in writing.",
        milestones: [[75, "Deliverable #3 half done"], [85, "Deliverable #3 finished"], [90, "Finish line met or re-scoped"]],
        week: ["weekly_score", "produce_next", "unblock", "produce_next", "show_someone", "produce_next", "produce_next"]
      }
    ],
    decisionCriteria: ["Deliverables finished (x/3)", "Days with a saved piece of work", "Still aligned with what you want"],
    safety: emptySafety()
  };
}
function withHomeFront(base) {
  const floorKey = "family_floor";
  const family = [
    {
      key: floorKey,
      title: "Protected family touchpoint for {m} minutes: dinner, bedtime or the school run, with your phone in another room",
      output: "Touchpoint done with the phone away",
      minutes: 20,
      pillar: "family",
      mvd: ["One protected family touchpoint (a meal, bedtime or the school run) with your phone away", "Touchpoint done", 15],
      satisfies: [floorKey]
    },
    {
      key: "family_setup",
      title: "Write your daily hard-stop time and put this week's family blocks in the calendar as fixed events",
      output: "Hard stop written and family blocks saved in the calendar",
      minutes: 15,
      pillar: "family",
      mvd: ["Write tonight's hard-stop time and tell your household", "Hard stop shared", 3]
    },
    {
      key: "family_week",
      title: "Score the week, then put next week's family blocks and hard stops in the calendar and resolve every work clash now",
      output: "Weekly numbers logged and next week's family blocks fixed",
      minutes: 20,
      pillar: "family",
      mvd: ["Put next week's one most important family block in the calendar", "Family block saved", 5]
    }
  ];
  const safety = {
    ...base.safety,
    reasonCodes: [...base.safety.reasonCodes, "home.floor_protected"],
    notes: [...base.safety.notes, "A family touchpoint is protected every day, including the heaviest ones."]
  };
  return {
    ...base,
    key: `parent_plus.${base.key}`,
    actions: [...base.actions, ...family],
    setup: ["family_setup", ...base.setup],
    floors: [...base.floors, floorKey],
    gates: base.gates.map((gate) => ({
      ...gate,
      week: ["family_week", ...gate.week.slice(1)]
    })),
    decisionCriteria: [...base.decisionCriteria, "Family touchpoints kept (x/90 days)"],
    safety
  };
}
function templateFor(persona, goalText2, context) {
  let base;
  switch (persona.foregroundPersona) {
    case "weight_loss":
      base = weightLossTemplate(goalText2, context);
      break;
    case "wealth_building":
      base = wealthTemplate(goalText2);
      break;
    case "founder":
      base = founderTemplate();
      break;
    case "operator_promotion":
      base = operatorTemplate();
      break;
    default: {
      const kind = persona.genericKind ?? genericKindFor(goalText2);
      base = kind === "race" ? raceTemplate() : kind === "exam" ? examTemplate() : kind === "creative_release" ? creativeTemplate() : otherTemplate(goalText2);
    }
  }
  return persona.key === "parent_plus" ? withHomeFront(base) : base;
}

// src/goal-plan.ts
var PLAN_LENGTH_DAYS = 90;
var MVD_MAX_MINUTES = 15;
var ACTION_MAX_MINUTES = 240;
var DECISION_ACTION_KEY = "day90_decision";
var GATE_WINDOWS = [
  { key: "foundation", label: "Foundation", startDay: 1, endDay: 30 },
  { key: "build", label: "Build", startDay: 31, endDay: 60 },
  { key: "establish", label: "Establish", startDay: 61, endDay: 90 }
];
var DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
function assertDate(value, field) {
  if (!DATE_PATTERN.test(value) || Number.isNaN((/* @__PURE__ */ new Date(`${value}T00:00:00.000Z`)).getTime())) {
    throw new Error(`${field} must be a YYYY-MM-DD calendar date`);
  }
}
function hash(text2) {
  let h = 5381;
  for (let i = 0; i < text2.length; i += 1) h = (h << 5) + h + text2.charCodeAt(i) >>> 0;
  return h.toString(36);
}
function weekdayOf(date) {
  return (/* @__PURE__ */ new Date(`${date}T00:00:00.000Z`)).getUTCDay();
}
function renderTitle(template, minutes) {
  return template.replace(/\{m\}/g, String(minutes));
}
function availableMinutes(context, weekday) {
  const availability = context.availability;
  if (!availability) return void 0;
  const byDay = weekday === void 0 ? void 0 : availability.minutesByWeekday?.[weekday];
  return byDay ?? availability.defaultMinutes;
}
function capMinutes(full, mvd, available) {
  if (available === void 0 || available >= full) return full;
  return Math.max(mvd, Math.floor(available));
}
var FLOOR_MINUTES = /\b(\d{1,3})[ \t]{0,4}-?[ \t]{0,4}(min|minute)/i;
function userFloorMvd(floor) {
  if (!floor || !isExecutableActionTitle(floor)) return void 0;
  const minutes = Number(floor.match(FLOOR_MINUTES)?.[1] ?? 10);
  return {
    title: floor.trim(),
    output: "Floor done and logged",
    durationMinutes: Math.max(1, Math.min(MVD_MAX_MINUTES, minutes))
  };
}
function toPlanAction(spec, context, referral) {
  const [mvdTitle, mvdOutput, mvdMinutes] = spec.mvd;
  const floorMvd = referral && lifePillarOf(spec.pillar) === "body" ? void 0 : userFloorMvd(context.minimumFloors?.[spec.pillar]);
  const userMvd = floorMvd && floorMvd.durationMinutes <= spec.minutes ? floorMvd : void 0;
  const mvd = userMvd ?? { title: mvdTitle, output: mvdOutput, durationMinutes: mvdMinutes };
  const durationMinutes = capMinutes(spec.minutes, mvd.durationMinutes, availableMinutes(context));
  const templated = spec.title.includes("{m}");
  return {
    key: spec.key,
    title: renderTitle(spec.title, durationMinutes),
    ...templated ? { titleTemplate: spec.title } : {},
    output: spec.output,
    durationMinutes,
    pillar: spec.pillar,
    satisfiesFloors: spec.satisfies ?? [],
    mvd
  };
}
function stripGateLabel(outcome, label) {
  const prefix = `${label}:`;
  if (!outcome.startsWith(prefix)) return outcome;
  const rest = outcome.slice(prefix.length).trim();
  return rest ? rest[0].toUpperCase() + rest.slice(1) : outcome;
}
function generateGoalPlan(goalText2, context) {
  assertDate(context.startDate, "startDate");
  if (context.targetDate) assertDate(context.targetDate, "targetDate");
  const text2 = goalText2.trim();
  if (!text2) throw new Error("goalText is required");
  const persona = recognizePersona(text2, context.roles ?? []);
  const template = templateFor(persona, text2, context);
  const safety = { ...template.safety, reasonCodes: [...template.safety.reasonCodes], notes: [...template.safety.notes] };
  const id = `plan_${hash(`${text2.toLowerCase()}|${context.startDate}|${template.key}`)}`;
  const actions = {};
  for (const spec of template.actions) actions[spec.key] = toPlanAction(spec, context, safety.referral);
  actions[DECISION_ACTION_KEY] = {
    key: DECISION_ACTION_KEY,
    title: "Make the day-90 call for this goal: Promote, Maintain or Park, and write one line why",
    output: "Verdict recorded with a one-line reason",
    durationMinutes: 20,
    pillar: template.pillar,
    satisfiesFloors: [],
    mvd: { title: "Write Promote, Maintain or Park and one reason", output: "Verdict recorded", durationMinutes: 5 }
  };
  const practiceFloors = [];
  const flooredAreas = new Set(template.floors.map((key) => actions[key]?.pillar));
  const yearHabit = context.yearHabit;
  const habitPaused = yearHabit && safety.referral && lifePillarOf(yearHabit.area) === "body";
  if (yearHabit && !habitPaused && isExecutableActionTitle(yearHabit.floor.title)) {
    const key = `practice:${yearHabit.key}`;
    actions[key] = {
      key,
      title: yearHabit.title,
      output: yearHabit.output,
      durationMinutes: Math.min(yearHabit.minutes, ACTION_MAX_MINUTES),
      pillar: yearHabit.area,
      satisfiesFloors: [],
      mvd: { ...yearHabit.floor, durationMinutes: Math.min(yearHabit.floor.durationMinutes, MVD_MAX_MINUTES) }
    };
    practiceFloors.push(key);
    flooredAreas.add(yearHabit.area);
  }
  for (const practice of context.practices ?? []) {
    if (flooredAreas.has(practice.area) || !isExecutableActionTitle(practice.floor.title)) continue;
    flooredAreas.add(practice.area);
    const key = `practice:${practice.key}`;
    actions[key] = {
      key,
      title: practice.title,
      output: practice.output,
      durationMinutes: Math.min(practice.minutes, ACTION_MAX_MINUTES),
      pillar: practice.area,
      satisfiesFloors: [],
      mvd: { ...practice.floor, durationMinutes: Math.min(practice.floor.durationMinutes, MVD_MAX_MINUTES) },
      ...practice.rotation?.length ? { rotation: practice.rotation.slice(0, 31) } : {},
      ...practice.steps?.length ? { steps: practice.steps.slice(0, 8) } : {}
    };
    practiceFloors.push(key);
  }
  for (const [pillar, floor] of Object.entries(context.minimumFloors ?? {})) {
    if (floor && !isExecutableActionTitle(floor)) {
      if (!safety.reasonCodes.includes("floor.needs_clarifying")) safety.reasonCodes.push("floor.needs_clarifying");
      safety.notes.push(`Your ${pillar} floor "${floor}" is not a physical action yet, so the template floor is used.`);
    }
  }
  const gates = GATE_WINDOWS.map((window, index) => {
    const spec = template.gates[index];
    if (!spec) throw new Error(`template ${template.key} has no ${window.key} gate`);
    return {
      key: window.key,
      label: window.label,
      startDay: window.startDay,
      endDay: window.endDay,
      startDate: addDays(context.startDate, window.startDay - 1),
      endDate: addDays(context.startDate, window.endDay - 1),
      // The label is shown beside the outcome everywhere; an outcome that repeats it ("Foundation: …") reads "Foundation: Foundation:".
      outcome: stripGateLabel(spec.outcome, window.label),
      milestones: spec.milestones.map(([day, title], m) => ({
        id: `${id}:${window.key}:m${m + 1}`,
        title,
        dueDay: day,
        dueDate: addDays(context.startDate, day - 1)
      })),
      weeklyCadence: spec.week.map((actionKey, weekday) => ({ weekday, actionKey }))
    };
  });
  return {
    id,
    version: 1,
    goalText: text2,
    persona,
    foreground: { pillar: template.pillar, label: template.label },
    startDate: context.startDate,
    endDate: addDays(context.startDate, PLAN_LENGTH_DAYS - 1),
    ...context.timezone ? { timezone: context.timezone } : {},
    ...context.availability ? { availability: context.availability } : {},
    gates,
    actions,
    setup: template.setup.map((actionKey, i) => ({ day: i + 1, actionKey })),
    floors: [...template.floors, ...practiceFloors],
    decision: {
      day: 90,
      date: addDays(context.startDate, PLAN_LENGTH_DAYS - 1),
      options: ["promote", "maintain", "park"],
      criteria: template.decisionCriteria,
      actionKey: DECISION_ACTION_KEY
    },
    safety,
    provenance: { source: "deterministic_template", templateKey: template.key }
  };
}
var VAGUE_OUTPUT = /^(progress|done|something|stuff|work|it|n\/a|tbd|complete|finished)\.?$/i;
function actionAmbiguityProblem(action) {
  if (!isExecutableActionTitle(action.title) || /\{m\}/.test(action.title)) {
    return `Ambiguity stop: "${action.title}" is not a physical action.`;
  }
  const output = action.output?.trim() ?? "";
  if (output.length < 6 || VAGUE_OUTPUT.test(output)) {
    return `Ambiguity stop: "${action.title}" has no observable output.`;
  }
  if (!Number.isInteger(action.durationMinutes) || action.durationMinutes < 1 || action.durationMinutes > ACTION_MAX_MINUTES) {
    return `Ambiguity stop: "${action.title}" needs a duration between 1 and ${ACTION_MAX_MINUTES} minutes.`;
  }
  return null;
}
function prescribesDietOrMedication(text2) {
  return BODY_PRESCRIPTION_PATTERN.test(text2);
}
function actionSafetyProblem(action) {
  const text2 = `${action.title} ${action.output}`;
  if (BODY_PRESCRIPTION_PATTERN.test(text2)) return `Safety: "${action.title}" prescribes diet or medication.`;
  if (BODY_SHAME_PATTERN.test(text2)) return `Safety: "${action.title}" uses shame or appearance language.`;
  if (SECURITIES_PATTERN.test(text2)) return `Safety: "${action.title}" gives securities or product advice.`;
  return null;
}
function actionProblems(action) {
  const problems = [];
  for (const candidate of [action, action.mvd]) {
    const ambiguity = actionAmbiguityProblem(candidate);
    if (ambiguity) problems.push(`${action.key}: ${ambiguity}`);
    const unsafe = actionSafetyProblem(candidate);
    if (unsafe) problems.push(`${action.key}: ${unsafe}`);
  }
  for (const title of action.rotation ?? []) {
    const rotated = { title, output: action.output, durationMinutes: action.durationMinutes };
    const problem = actionAmbiguityProblem(rotated) ?? actionSafetyProblem(rotated);
    if (problem) problems.push(`${action.key}: rotation ${problem}`);
  }
  if (action.mvd.durationMinutes > MVD_MAX_MINUTES) problems.push(`${action.key}: MVD is longer than ${MVD_MAX_MINUTES} minutes.`);
  if (action.mvd.durationMinutes > action.durationMinutes) problems.push(`${action.key}: MVD is longer than the full action.`);
  return problems;
}
function validatePlan(plan) {
  const problems = [];
  for (const action of Object.values(plan.actions)) problems.push(...actionProblems(action));
  const known = (key) => key in plan.actions;
  for (const gate of plan.gates) {
    if (gate.outcome.trim().length < 10) problems.push(`${gate.key}: gate has no outcome.`);
    if (gate.milestones.length < 1) problems.push(`${gate.key}: gate has no milestones.`);
    for (const milestone of gate.milestones) {
      if (milestone.dueDay < gate.startDay || milestone.dueDay > gate.endDay) {
        problems.push(`${gate.key}: milestone "${milestone.title}" falls outside the gate.`);
      }
    }
    const weekdays = new Set(gate.weeklyCadence.map((slot) => slot.weekday));
    if (weekdays.size !== 7) problems.push(`${gate.key}: weekly cadence does not cover all seven days.`);
    for (const slot of gate.weeklyCadence) if (!known(slot.actionKey)) problems.push(`${gate.key}: unknown action ${slot.actionKey}.`);
    if (SECURITIES_PATTERN.test(gate.outcome) || BODY_PRESCRIPTION_PATTERN.test(gate.outcome)) {
      problems.push(`${gate.key}: gate outcome fails the safety vocabulary.`);
    }
  }
  for (const entry of plan.setup) if (!known(entry.actionKey)) problems.push(`setup: unknown action ${entry.actionKey}.`);
  for (const floor of plan.floors) if (!known(floor)) problems.push(`floors: unknown action ${floor}.`);
  if (!known(plan.decision.actionKey)) problems.push("decision: day-90 action missing.");
  if (plan.persona.foregroundPersona === "weight_loss" && !plan.safety.doctorLine) problems.push("safety: weight-loss plan has no doctor line.");
  return problems;
}
function planDayIndex(plan, date) {
  return daysBetween(plan.startDate, date) + 1;
}
function gateForDay(plan, dayIndex) {
  return plan.gates.find((gate) => dayIndex >= gate.startDay && dayIndex <= gate.endDay) ?? plan.gates[2];
}
function cadenceAction(gate, weekday) {
  return gate.weeklyCadence.find((slot) => slot.weekday === weekday).actionKey;
}
function isDone(plan, date, actionKey, completed) {
  const instanceId = `${plan.id}:${date}:${actionKey}`;
  return completed.some(
    (entry) => entry.instanceId === instanceId || entry.date === date && entry.actionKey === actionKey
  );
}
function supplied(plan, action, input) {
  const base = {
    instanceId: `${plan.id}:${input.date}:${action.key}`,
    actionKey: action.key,
    role: input.role,
    pillar: action.pillar,
    status: isDone(plan, input.date, action.key, input.completed) ? "done" : "open"
  };
  if (input.scope === "mvd") {
    return { ...base, scope: "mvd", title: action.mvd.title, output: action.mvd.output, durationMinutes: action.mvd.durationMinutes };
  }
  const minutes = capMinutes(action.durationMinutes, action.mvd.durationMinutes, input.available);
  const rotated = action.rotation?.length ? action.rotation[(planDayIndex(plan, input.date) % action.rotation.length + action.rotation.length) % action.rotation.length] : void 0;
  const title = rotated ?? (action.titleTemplate ? renderTitle(action.titleTemplate, minutes) : action.title);
  return { ...base, scope: "standard", title, output: action.output, durationMinutes: minutes, ...action.steps ? { steps: action.steps } : {} };
}
function supplyDailyActions(plan, input) {
  assertDate(input.date, "date");
  const completed = input.completed ?? [];
  const dayIndex = planDayIndex(plan, input.date);
  const weekday = weekdayOf(input.date);
  const reasons = [];
  let phase;
  let actionKey;
  let forcedScope;
  if (dayIndex < 1) {
    phase = "pre_start";
    actionKey = plan.setup[0]?.actionKey ?? cadenceAction(plan.gates[0], weekdayOf(plan.startDate));
    reasons.push("pre_start");
  } else if (dayIndex >= PLAN_LENGTH_DAYS && !input.decision) {
    phase = "decision";
    actionKey = plan.decision.actionKey;
    reasons.push("day_90_decision");
  } else if (dayIndex > PLAN_LENGTH_DAYS || dayIndex === PLAN_LENGTH_DAYS && input.decision) {
    phase = "post_plan";
    const establish = plan.gates[2];
    if (input.decision === "park") {
      actionKey = plan.floors[0] ?? cadenceAction(establish, weekday);
      forcedScope = "mvd";
      reasons.push("parked_background");
    } else {
      actionKey = cadenceAction(establish, weekday);
      if (input.decision === "maintain") {
        forcedScope = "mvd";
        reasons.push("maintained");
      } else {
        reasons.push("promoted");
      }
    }
  } else {
    const gate = gateForDay(plan, dayIndex);
    phase = gate.key;
    const setup = plan.setup.find((entry) => entry.day === dayIndex);
    actionKey = setup?.actionKey ?? cadenceAction(gate, weekday);
    reasons.push(setup ? "setup" : "weekly_cadence");
  }
  const recovery = input.state !== "normal" || input.mood !== void 0 && input.mood <= 2;
  if (input.state === "missed_yesterday") reasons.push("never_miss_twice", "no_catch_up");
  if (input.state === "recovery") reasons.push("recovery_mvd");
  if (input.mood !== void 0 && input.mood <= 2) reasons.push("low_mood_mvd");
  const restDay = plan.setup.every((entry) => entry.day !== dayIndex) && (plan.availability?.restDays ?? []).includes(weekday);
  if (restDay) reasons.push("rest_day");
  if (plan.safety.referral) reasons.push("referral");
  const scope = forcedScope ?? (recovery || restDay ? "mvd" : "standard");
  let foregroundAction = plan.actions[actionKey];
  if (!foregroundAction) throw new Error(`plan ${plan.id} has no action ${actionKey}`);
  if (scope === "mvd" && actionKey !== plan.decision.actionKey) {
    const pillarFloor = plan.floors.map((key) => plan.actions[key]).find((floor) => floor?.pillar === foregroundAction.pillar);
    if (pillarFloor) foregroundAction = pillarFloor;
  }
  const available = availableMinutes(plan, weekday);
  const foreground = supplied(plan, foregroundAction, { date: input.date, role: "foreground", scope, completed, available });
  reasons.push("one_foreground");
  const covered = /* @__PURE__ */ new Set([foregroundAction.key, ...foregroundAction.satisfiesFloors]);
  const floors = plan.floors.filter((key) => !covered.has(key) && plan.actions[key] !== void 0).map(
    (key) => supplied(plan, plan.actions[key], { date: input.date, role: "floor", scope: recovery ? "mvd" : "standard", completed, available: void 0 })
  );
  if (floors.length > 0 || foregroundAction.satisfiesFloors.length > 0) reasons.push("floor_protected");
  return {
    planId: plan.id,
    date: input.date,
    dayIndex,
    phase,
    mode: recovery ? "recovery" : "standard",
    foreground,
    floors,
    reasons,
    dayComplete: foreground.status === "done" && floors.every((floor) => floor.status === "done")
  };
}
function verdictFor(windowDays, input) {
  const progressScore = Math.round(Math.max(0, Math.min(windowDays, input.completedDays)) / windowDays * 100) / 10;
  return reviewGateVerdict({ progressScore, evidenceCount: input.evidenceCount, stillAligned: input.stillAligned });
}
function reviewPlanGate(plan, gateKey, input) {
  const gate = plan.gates.find((candidate) => candidate.key === gateKey);
  return verdictFor(gate.endDay - gate.startDay + 1, input);
}
function decideAtDay90(plan, input) {
  void plan;
  return verdictFor(PLAN_LENGTH_DAYS, input);
}

// src/year-plan.ts
var YEAR_PLAN_MAX_GOALS = 3;
var YEAR_HABIT_MAX_MINUTES = 10;
var YEAR_PLAN_IF_THEN_COUNT = 5;
var YEAR_PLAN_DAYS = 365;
var YEAR_HABIT_ACTION_KEY = "practice:year_habit";
var LOOK_BACK_QUESTIONS = [
  { key: "proud", text: "Looking at the last 12 months, what are you proudest of?", placeholder: "One or two lines is enough" },
  { key: "missed", text: "What did you tell yourself you would do in the last 12 months that did not happen?", placeholder: "Be honest; nobody grades this" },
  { key: "drain", text: "What took the most time or energy for the least return?", placeholder: "A client, a habit, a meeting, a project" },
  { key: "future", text: "Twelve months from today, what do you want to be true?", placeholder: "Say it as if it already happened" }
];
var BLOCKERS_QUESTION = "What got in the way most often in the last 12 months? Tap all that fit.";
var OBSTACLES = [
  { key: "missed_days", label: "One missed day turned into many", when: "I miss a day", then: "I never miss twice: the next day I do at least the tiny habit" },
  { key: "urgent_work", label: "Urgent work crowded out the important work", when: "something urgent lands during a goal block", then: "I move the block to the next open slot that week instead of deleting it" },
  { key: "low_energy", label: "Low energy or poor sleep", when: "I wake up drained", then: "I do the tiny habit only and protect tonight's bedtime" },
  { key: "overcommitted", label: "I said yes to too much", when: "a new request would take time from a goal block", then: 'I say "let me check my plan" and answer the next day' },
  { key: "lost_motivation", label: "Motivation faded after a strong start", when: "I do not feel like starting", then: "I start a 2-minute version and decide after that" },
  { key: "unclear_next_step", label: "Not knowing the next step", when: "I do not know what to do next", then: "I write the next physical action in one line before I stop for the day" },
  { key: "distraction", label: "Phone and distractions", when: "I reach for my phone in a goal block", then: "the phone goes in another room until the block ends" },
  { key: "perfectionism", label: "Waiting until it was perfect", when: "I catch myself polishing instead of finishing", then: "I send the rough version to one person that day" },
  { key: "travel", label: "Travel or schedule changes", when: "travel breaks my routine", then: "I do the tiny habit wherever I am and pick the blocks back up the day I am home" },
  { key: "family_needs", label: "Family or caregiving needs", when: "family needs me during a goal block", then: "family comes first, and the tiny habit still counts as a win that day" }
];
var OBSTACLE_KEYS = new Set(OBSTACLES.map((o) => o.key));
function isObstacleKey(value) {
  return typeof value === "string" && OBSTACLE_KEYS.has(value);
}
function obstacleByKey(key) {
  return OBSTACLES.find((o) => o.key === key);
}
function likeliestObstacles(tapped) {
  const picked = OBSTACLES.filter((o) => tapped.includes(o.key)).map((o) => o.key);
  const rest = OBSTACLES.map((o) => o.key).filter((key) => !picked.includes(key));
  return [...picked, ...rest].slice(0, YEAR_PLAN_IF_THEN_COUNT);
}
function quarterWindows(startDate) {
  const bounds = [[1, 90], [91, 180], [181, 270], [271, YEAR_PLAN_DAYS]];
  return bounds.map(([from, to], i) => ({
    index: i + 1,
    label: `Quarter ${i + 1}`,
    startDate: addDays(startDate, from - 1),
    endDate: addDays(startDate, to - 1)
  }));
}
function quarterOf(startDate, date) {
  return quarterWindows(startDate).find((q) => date >= q.startDate && date <= q.endDate) ?? null;
}
function weeklyMinutesNeeded(goals) {
  return goals.reduce((sum, g) => sum + g.blockDays.length * g.blockMinutes + g.habit.minutes * 7, 0);
}
var text = (value, max) => typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;
function validateYearPlan(input) {
  const problems = [];
  if (!input.goals.length) problems.push("Pick at least one goal.");
  if (input.goals.length > YEAR_PLAN_MAX_GOALS) problems.push(`Three goals at most: pick the ${YEAR_PLAN_MAX_GOALS} that matter most.`);
  const titles = /* @__PURE__ */ new Set();
  input.goals.forEach((goal, i) => {
    const n = i + 1;
    if (!text(goal.title, 300) || goal.title.trim().length < 3) problems.push(`Goal ${n} needs a title.`);
    const key = goal.title.trim().toLowerCase();
    if (titles.has(key)) problems.push(`Goal ${n} repeats another goal.`);
    titles.add(key);
    goal.milestones.forEach((m, q) => {
      if (!text(m, 200)) problems.push(`Goal ${n} needs a quarter ${q + 1} milestone.`);
    });
    if (!text(goal.habit.title, 120) || !isExecutableActionTitle(goal.habit.title)) problems.push(`Goal ${n}'s daily habit needs to be one thing you physically do, like "Write 3 sentences".`);
    if (!Number.isInteger(goal.habit.minutes) || goal.habit.minutes < 1 || goal.habit.minutes > YEAR_HABIT_MAX_MINUTES) problems.push(`Goal ${n}'s daily habit must take 1 to ${YEAR_HABIT_MAX_MINUTES} minutes.`);
    if (new Set(goal.blockDays).size !== goal.blockDays.length || goal.blockDays.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) problems.push(`Goal ${n} has an invalid day.`);
    if (goal.blockDays.length && (!Number.isInteger(goal.blockMinutes) || goal.blockMinutes < 15 || goal.blockMinutes > 240)) problems.push(`Goal ${n}'s focus blocks must be 15 to 240 minutes.`);
  });
  if (!Number.isFinite(input.hoursPerWeek) || input.hoursPerWeek < 1 || input.hoursPerWeek > 80) problems.push("Hours a week must be between 1 and 80.");
  else {
    const needed = weeklyMinutesNeeded(input.goals);
    if (needed > input.hoursPerWeek * 60) {
      problems.push(`This rhythm needs ${formatHours(needed)} a week and you said you have ${input.hoursPerWeek} h. Drop a block or shorten one.`);
    }
  }
  if (input.ifThens.length !== YEAR_PLAN_IF_THEN_COUNT) problems.push(`Write ${YEAR_PLAN_IF_THEN_COUNT} if-then plans.`);
  const seen = /* @__PURE__ */ new Set();
  input.ifThens.forEach((it, i) => {
    if (!isObstacleKey(it.obstacle) || seen.has(it.obstacle)) problems.push(`If-then ${i + 1} needs a different obstacle.`);
    seen.add(it.obstacle);
    if (!text(it.then, 200)) problems.push(`If-then ${i + 1} needs a "then" line.`);
  });
  for (const [key, value] of Object.entries(input.lookBack)) if (value !== void 0 && typeof value === "string" && value.length > 1e3) problems.push(`Your answer about "${key}" is too long.`);
  return problems;
}
function formatHours(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}
var WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
function weekdayName(day) {
  return WEEKDAY_NAMES[day];
}
function yearHabitPractice(goal) {
  const minutes = Math.max(1, Math.min(YEAR_HABIT_MAX_MINUTES, Math.round(goal.habit.minutes)));
  const title = goal.habit.title.trim();
  return {
    key: "year_habit",
    area: goal.area,
    title,
    output: "Daily habit done",
    minutes,
    floor: { title, output: "Daily habit done", durationMinutes: minutes }
  };
}
function buildOnePagePlan(input, startDate) {
  const quarters = quarterWindows(startDate);
  return {
    title: "Your next 12 months",
    startDate,
    endDate: addDays(startDate, YEAR_PLAN_DAYS - 1),
    lookBack: LOOK_BACK_QUESTIONS.flatMap((q) => {
      const answer = input.lookBack[q.key]?.trim();
      return answer ? [{ question: q.text, answer }] : [];
    }),
    goals: input.goals.map((goal) => ({
      title: goal.title.trim(),
      area: goal.area,
      ...goal.why?.trim() ? { why: goal.why.trim() } : {},
      habit: `${goal.habit.title.trim()} (${goal.habit.minutes} min a day)`,
      weekly: goal.blockDays.length ? `${goal.blockMinutes} min focus blocks on ${[...goal.blockDays].sort().map((d) => weekdayName(d)).join(", ")}` : "Daily habit only, no weekly blocks",
      quarters: quarters.map((q, i) => ({ ...q, milestone: goal.milestones[i].trim() }))
    })),
    rhythm: { hoursPerWeek: input.hoursPerWeek, needed: formatHours(weeklyMinutesNeeded(input.goals)), reviewDay: weekdayName(input.reviewDay) },
    ifThens: input.ifThens.map((it) => ({ when: obstacleByKey(it.obstacle).when, then: it.then.trim() })),
    closing: "Quarter 1 runs day by day in Today. At day 90 you decide for each goal: promote, maintain or park, and set the next quarter."
  };
}
function onePagePlanText(plan) {
  const lines = [plan.title, `${plan.startDate} to ${plan.endDate}`, ""];
  plan.goals.forEach((goal, i) => {
    lines.push(`Goal ${i + 1}: ${goal.title}`);
    if (goal.why) lines.push(`Why: ${goal.why}`);
    for (const q of goal.quarters) lines.push(`  ${q.label} (to ${q.endDate}): ${q.milestone}`);
    lines.push(`  Daily: ${goal.habit}`, `  Weekly: ${goal.weekly}`, "");
  });
  lines.push(`Weekly rhythm: ${plan.rhythm.needed} of the ${plan.rhythm.hoursPerWeek} h you have. Debrief every ${plan.rhythm.reviewDay}.`, "", "If-then plans:");
  for (const it of plan.ifThens) lines.push(`  If ${it.when}, then ${it.then}.`);
  lines.push("", plan.closing);
  return lines.join("\n");
}
function carriedYearHabit(plan) {
  const action = plan.actions[YEAR_HABIT_ACTION_KEY];
  if (!action) return void 0;
  return {
    key: "year_habit",
    area: action.pillar,
    title: action.title,
    output: action.output,
    minutes: action.durationMinutes,
    floor: { ...action.mvd }
  };
}

// src/track-rules.ts
var BODY_FLOOR_ACTION_KEY = "track:body_floor";
var HOME_TOUCHPOINT_ACTION_KEY = "track:home_touchpoint";
var DEFAULT_MOVEMENT_FLOOR = "Walk 10 minutes (movement floor)";
var DEFAULT_HOME_TOUCHPOINT = "Protected family touchpoint for 20 minutes: dinner, bedtime or the school run, phone in another room";
var SPECULATIVE_PATTERN = /\b(crypto|bitcoin|ethereum|options? trad\w*|day[- ]?trad\w*|meme stocks?|forex|leveraged? (trade|bet|position)|bet on|gambl\w*)\b/i;
var PARENT_ROLE3 = /(parent|caregiv|family)/i;
var LINEAR_EFFORT_PATTERN = /\b(overtime|extra shifts?|hourly|per hour|side gigs?|gig work|busy ?work|odd jobs?|freelance gigs?|grind(ing)? (out|through))\b/i;
var BILLIONAIRE_FILTERS = "still right in 10 years? upside vs downside? worst case survivable? scales without you?";
function localMinutes(iso, timezone) {
  const date = new Date(iso);
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: timezone || "UTC", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
    const hour = Number(parts.find((part) => part.type === "hour")?.value);
    const minute = Number(parts.find((part) => part.type === "minute")?.value);
    if (Number.isFinite(hour) && Number.isFinite(minute)) return hour * 60 + minute;
  } catch {
  }
  return date.getUTCHours() * 60 + date.getUTCMinutes();
}
var overlaps = (a, b) => Date.parse(a.startsAt) < Date.parse(b.endsAt) && Date.parse(b.startsAt) < Date.parse(a.endsAt);
function bufferMet(settings) {
  return settings.bufferMonths !== void 0 && settings.bufferTarget !== void 0 && settings.bufferMonths >= settings.bufferTarget && settings.highInterestDebt !== true;
}
function trackFloor(planId, goalId, key, title, pillar, code) {
  return {
    id: key,
    kind: "track_floor",
    title,
    output: "Floor done and logged",
    durationMinutes: 10,
    pillar,
    ...planId ? { planId, goalId } : {},
    actionKey: key,
    scope: "mvd",
    status: "open",
    reasonCodes: [code]
  };
}
function applyTrackRules(agenda, context, lowDay) {
  const active = new Set(context.active);
  const flags = [];
  const items = [...agenda.firstHour.priority ? [agenda.firstHour.priority] : [], ...agenda.dailyStack];
  let dailyStack = [...agenda.dailyStack];
  const planId = agenda.foregroundPriority?.planId;
  const goalId = agenda.foregroundPriority?.goalId;
  if (active.has("body_foundation")) {
    if (context.referral) {
      flags.push({ code: "body.referral", track: "body_foundation", message: "Body coaching is paused until you record clinician clearance." });
    } else if (!items.some((item) => item.pillar && lifePillarOf(item.pillar) === "body")) {
      if (lowDay || !planId) flags.push({ code: "body.floor_missing", track: "body_foundation", message: "No body behavior today. The movement floor is never zero \u2014 take it if you can." });
      else {
        dailyStack.push(trackFloor(planId, goalId, BODY_FLOOR_ACTION_KEY, context.settings.movementFloor ?? DEFAULT_MOVEMENT_FLOOR, "movement", "body.floor_missing"));
        flags.push({ code: "body.floor_missing", track: "body_foundation", message: "Body Foundation added your movement floor: a day is never zero for the body." });
      }
    }
  }
  if (active.has("home_front")) {
    const parent = context.roles.some((role) => PARENT_ROLE3.test(role));
    if (parent && !items.some((item) => item.pillar === "family")) {
      if (lowDay || !planId) flags.push({ code: "home.floor_missing", track: "home_front", message: "No family touchpoint on today\u2019s agenda. The home floor is never zero." });
      else {
        dailyStack.push(trackFloor(planId, goalId, HOME_TOUCHPOINT_ACTION_KEY, context.settings.homeTouchpoint ?? DEFAULT_HOME_TOUCHPOINT, "family", "home.floor_missing"));
        flags.push({ code: "home.floor_missing", track: "home_front", message: "Home Front added your protected family touchpoint for today." });
      }
    }
    for (const event of context.calendar) {
      const block = context.familyBlocks.find((family) => overlaps(event, family));
      if (block) flags.push({ code: "home.block_collision", track: "home_front", message: `\u201C${event.title || "Busy"}\u201D overlaps the protected block \u201C${block.title}\u201D. Move it or declare an exception.` });
    }
    const hardStop = context.settings.hardStop?.match(/^(\d{2}):(\d{2})$/);
    if (hardStop) {
      const stop = Number(hardStop[1]) * 60 + Number(hardStop[2]);
      for (const event of context.calendar) {
        if (localMinutes(event.startsAt, context.timezone) >= stop) {
          flags.push({ code: "home.after_hours", track: "home_front", message: `\u201C${event.title || "Busy"}\u201D starts after your ${context.settings.hardStop} hard stop. Work after it is declared, not drifted into.` });
        }
      }
    }
  }
  if (active.has("wealth_foundation") && !bufferMet(context.settings)) {
    const held = dailyStack.filter((item) => SPECULATIVE_PATTERN.test(item.title));
    if (held.length) {
      dailyStack = dailyStack.filter((item) => !held.includes(item));
      for (const item of held) flags.push({ code: "wealth.buffer_gate", track: "wealth_foundation", message: `\u201C${item.title}\u201D is speculative and your buffer is not met yet. Held until you declare an exception.` });
    }
  }
  if (active.has("resilience")) {
    const [last, previous] = context.recentVerdicts;
    if (last && previous && last !== "full_day" && previous !== "full_day") {
      flags.push({ code: "resilience.capacity", track: "resilience", message: "Two lighter days in a row. Protect recovery capacity: Recovery Mode is one tap away, and it counts." });
    }
  }
  if (active.has("billionaire_mindset")) {
    const foreground = agenda.firstHour.priority;
    if (foreground && (foreground.pillar === "money" || foreground.pillar === "work")) {
      flags.push({ code: "billionaire.decision_frame", track: "billionaire_mindset", message: `Frame \u201C${foreground.title}\u201D through the Billionaire filters: ${BILLIONAIRE_FILTERS}` });
    }
    for (const item of items) {
      if (LINEAR_EFFORT_PATTERN.test(item.title)) {
        flags.push({ code: "billionaire.leverage_check", track: "billionaire_mindset", message: `\u201C${item.title}\u201D is linear effort. ${TRACK_DISPLAY_NAMES.billionaire_mindset}: prefer ownership to income and leverage to activity \u2014 does this scale without you?` });
      }
    }
    if (agenda.arbitration) {
      flags.push({ code: "billionaire.prioritised", track: "billionaire_mindset", message: `Foreground chosen with ${TRACK_DISPLAY_NAMES.billionaire_mindset} weighting: ownership and compounding outrank linear income.` });
    }
  }
  if (active.has("operator_discipline")) {
    flags.push({ code: "operator.plan_stands", track: "operator_discipline", message: "The plan is executed as written. A change is declared with a reason, never drifted into." });
  }
  return { agenda: { ...agenda, dailyStack }, flags };
}

// src/areas.ts
var WORK_AREA_LABELS = {
  founder: "Business",
  operator: "Career",
  student: "Studies",
  creator: "Craft",
  transition: "Transition",
  athlete: "Training"
};
function areaLabel(area, foregroundGame2) {
  if (area === "work" && foregroundGame2 && WORK_AREA_LABELS[foregroundGame2]) return WORK_AREA_LABELS[foregroundGame2];
  return AREA_LABELS[area];
}
var CLASSIFIER = [
  { area: "faith", pattern: /\b(faith|god|pray\w*|church|mosque|temple|synagogue|bible|scripture|quran|qur'an|torah|worship|ministry|devotion\w*|spiritual\w*)\b/i },
  { area: "family", pattern: /\b(family|kids?|children|son|daughter|baby|toddler|teen\w*|marriage|husband|wife|spouse|partner|relationship\w*|dating|friend\w*|mom|mum|dad|parent\w*|grand\w*|siblings?|brother|sister|caregiv\w*|elder ?care)\b/i },
  { area: "service", pattern: /\b(volunteer\w*|service|serve|charity|giving|donat\w*|community work|mentor\w*)\b/i },
  { area: "meditation", pattern: /\b(meditat\w*|mindful\w*|breath\w*|calm|stillness|yoga nidra)\b/i },
  { area: "gratitude", pattern: /\b(gratitude|grateful|thankful\w*)\b/i },
  { area: "nature", pattern: /\b(nature|outdoors?|outside|hik\w*|garden\w*|forest|beach|sunlight|park)\b/i },
  { area: "sleep", pattern: /\b(sleep\w*|bedtime|insomnia|rest(ing)?|nap\w*)\b/i },
  { area: "food", pattern: /\b(food|eat\w*|meal\w*|cook\w*|nutrition|hydrat\w*|water|diet)\b/i },
  { area: "weight", pattern: /\b(weight|lbs?|pounds|kg|scale)\b/i },
  { area: "health_routines", pattern: /\b(medication|meds|vitamins?|physio\w*|doctor|appointments?|health|recovery|rehab|injur\w*|chronic)\b/i },
  { area: "movement", pattern: /\b(gym|workout\w*|exercis\w*|fitness|run\w*|walk\w*|lift\w*|sport\w*|train\w*|swim\w*|cycl\w*|pilates|yoga|stretch\w*|dance)\b/i },
  { area: "mental_health", pattern: /\b(therap\w*|counsel\w*|mental health|anxiety|journal\w*|stress|burn ?out|emotion\w*|grief)\b/i },
  { area: "focus", pattern: /\b(focus|phone|screen\w*|scroll\w*|social media|distraction\w*|attention|deep work)\b/i },
  { area: "money", pattern: /\b(money|financ\w*|budget\w*|sav(e|ing|ings)|debt|invest\w*|wealth|retire\w*|bills?|income|tax\w*|loans?|mortgage|rent|side hustle)\b/i },
  { area: "work", pattern: /\b(work|job|career|business|startup|company|clients?|sales|promotion|team|boss|project\w*|launch|hiring|fundrais\w*|study|studies|exam|school|college|thesis)\b/i },
  { area: "learning", pattern: /\b(learn\w*|read\w*|books?|course\w*|skill\w*|language|music|guitar|piano|art|paint\w*|writ\w*|craft|hobby|photograph\w*)\b/i }
];
function classifySuggestedArea(text2) {
  const label = text2.trim().replace(/\s+/g, " ").slice(0, 60);
  const hit = CLASSIFIER.find(({ pattern }) => pattern.test(label));
  const area = hit?.area ?? "learning";
  return { label, area, pillar: AREA_PILLAR[area], by: hit ? "keyword" : "default" };
}
function moveSuggestedArea(item, area) {
  if (!AREA_KEYS.includes(area)) return void 0;
  const key = area;
  return { label: item.label, area: key, pillar: AREA_PILLAR[key], by: "keyword" };
}
function rollUpPillars(review, criticalAreas, options2 = {}) {
  const out = {};
  for (const pillar of PILLAR_NAMES) {
    if (options2.enabled && !options2.enabled.includes(pillar)) {
      out[pillar] = "none";
      continue;
    }
    const entries = review.filter((entry) => AREA_PILLAR[entry.pillar] === pillar);
    const critical = criticalAreas.filter((area) => AREA_PILLAR[area] === pillar);
    if (!entries.length && !critical.length) {
      out[pillar] = "none";
      continue;
    }
    const scoreOf = (area) => entries.find((entry) => entry.pillar === area)?.score ?? "miss";
    if (critical.length) {
      const scores = critical.map(scoreOf);
      const ok = (s) => s === "hit" || options2.recovery === true && s === "partial";
      out[pillar] = scores.every(ok) ? "hit" : scores.some((s) => s !== "miss") ? "partial" : "miss";
    } else {
      const scores = entries.map((entry) => entry.score);
      out[pillar] = scores.includes("hit") ? "hit" : scores.includes("partial") ? "partial" : "miss";
    }
  }
  return out;
}
var SYMBOL = { hit: "\u2713", partial: "\xBD", miss: "\u2717", none: "\u2013" };
function formatPillarRollUp(rollUp) {
  return PILLAR_NAMES.map((pillar) => `${pillar[0].toUpperCase()}${pillar.slice(1)} ${SYMBOL[rollUp[pillar]]}`).join(" ");
}

// src/bed-routine.ts
var BED_ROUTINE = [
  { minutes: 1, move: "Belly breathing, knees bent, one hand on your ribs" },
  { minutes: 1, move: "Pelvic tilts: flatten your low back, then release" },
  { minutes: 1, move: "Knee hugs: one knee to chest, then the other" },
  { minutes: 1.5, move: "Supine twist: knees drop side to side, slowly" },
  { minutes: 1.5, move: "Dead bug, slow: opposite arm and leg reach out and back" },
  { minutes: 1.5, move: "Glute bridges: lift hips, hold 3 seconds, lower" },
  { minutes: 1.5, move: "Figure-4 stretch: ankle on opposite knee, each side" },
  { minutes: 1, move: "Sit on the edge of the bed: cat-cow and shoulder rolls, then stand" }
];
var BED_ROUTINE_GENTLE = [
  { minutes: 1, move: "Belly breathing, knees bent, one hand on your ribs" },
  { minutes: 1, move: "Small pelvic tilts: a gentle rock of the low back, no strain" },
  { minutes: 1, move: "Knee hugs, hands behind the knee: only as far as is comfortable" },
  { minutes: 1.5, move: "Small supine twist: knees drop a few inches side to side" },
  { minutes: 1.5, move: "Heel slides: slide one heel away and back, then the other" },
  { minutes: 1.5, move: "Small bridge: lift the hips just off the bed, lower slowly" },
  { minutes: 1.5, move: "Ankle circles and toe points, each side" },
  { minutes: 1, move: "Sit on the edge of the bed: slow shoulder rolls, then stand when ready" }
];
var BED_ROUTINE_STEP = "10-minute in-bed mobility routine (Pilates-style, guided)";
var BED_ROUTINE_SAFETY = "Stop anything that hurts.";
function bedRoutineOn(answer) {
  return answer === "yes" || answer === "sometimes";
}
function bedRoutineGentle(safety) {
  return safety === "yes" || safety === "skip";
}
function generateBedRoutine(answer, safety) {
  if (!bedRoutineOn(answer)) return void 0;
  const gentle = bedRoutineGentle(safety);
  const moves = gentle ? BED_ROUTINE_GENTLE : BED_ROUTINE;
  return {
    gentle,
    moves,
    totalMinutes: moves.reduce((sum, m) => sum + m.minutes, 0),
    note: `APM picked these and the order. You just follow the prompts with your eyes half open.${gentle ? " Gentle range only: small, comfortable movements." : ""} ${BED_ROUTINE_SAFETY}`
  };
}

// src/loop-extras.ts
function reprintAgenda(agenda, plans, flaggedIds = []) {
  const flagged = new Set(flaggedIds);
  const replaced = [];
  const used = new Set(agendaItems(agenda).map((item) => item.actionKey).filter(Boolean));
  const ownMvd = (item) => {
    const entry = plans.find((candidate) => candidate.record.id === item.planId);
    const action = entry && item.actionKey ? entry.plan.actions[item.actionKey] : void 0;
    if (!action || item.scope === "mvd") return void 0;
    const mvd = { ...item, title: action.mvd.title, output: action.mvd.output, durationMinutes: action.mvd.durationMinutes, scope: "mvd" };
    return agendaItemProblem(mvd) ? void 0 : mvd;
  };
  const repair = (item, protectedItem) => {
    if (!flagged.has(item.id) && !agendaItemProblem(item)) return item;
    if (protectedItem) {
      const mvd = ownMvd(item);
      if (mvd) {
        replaced.push({ from: item.title, to: mvd.title });
        return mvd;
      }
      replaced.push({ from: item.title });
      return item;
    }
    const entry = plans.find((candidate) => candidate.record.id === item.planId);
    if (!flagged.has(item.id)) {
      const mvd = ownMvd(item);
      if (mvd) {
        replaced.push({ from: item.title, to: mvd.title });
        return mvd;
      }
    }
    if (entry && item.kind === "plan_action") {
      const gate = entry.plan.gates.find((candidate) => {
        const day = planDayIndex(entry.plan, agenda.date);
        return day >= candidate.startDay && day <= candidate.endDay;
      }) ?? entry.plan.gates[0];
      for (const slot of gate.weeklyCadence) {
        const alternative = entry.plan.actions[slot.actionKey];
        if (!alternative || used.has(alternative.key) || alternative.key === item.actionKey) continue;
        const source = item.scope === "mvd" ? alternative.mvd : alternative;
        const next2 = { ...item, id: `plan:${entry.record.id}:${alternative.key}`, actionKey: alternative.key, title: source.title, output: source.output, durationMinutes: source.durationMinutes, pillar: alternative.pillar, reasonCodes: [...item.reasonCodes, "reprinted"] };
        if (!agendaItemProblem(next2)) {
          used.add(alternative.key);
          replaced.push({ from: item.title, to: next2.title });
          return next2;
        }
      }
    }
    replaced.push({ from: item.title });
    return item.kind === "plan_action" ? item : void 0;
  };
  const priority = agenda.firstHour.priority ? repair(agenda.firstHour.priority, true) : void 0;
  const dailyStack = agenda.dailyStack.map((item) => repair(item, item.kind === "plan_floor" || item.kind === "track_floor")).filter((item) => Boolean(item));
  const next = { ...agenda, firstHour: { ...agenda.firstHour, ...priority ? { priority } : {} }, dailyStack, reasons: [.../* @__PURE__ */ new Set([...agenda.reasons, "reprinted"])] };
  const stillInvalid = agendaItems(next).map(agendaItemProblem).filter((problem) => Boolean(problem));
  next.problems = stillInvalid;
  return { agenda: next, replaced, stillInvalid };
}
var WELCOME_BACK = "Welcome back. Want me to print today's agenda and restart the day?";
function detectDrift(input) {
  const today = input.dayRecords.find((record) => record.day === input.date);
  const acknowledged = Boolean(today?.returnedAt || today?.checkedInAt);
  if (!input.firstActiveDay) return { drifting: false, daysAway: 0, acknowledged };
  const activity = [
    ...input.dayRecords.filter((record) => record.day < input.date && (record.checkedInAt || record.closedAt)).map((record) => record.day),
    ...input.completions.filter((completion) => completion.day < input.date).map((completion) => completion.day)
  ].sort();
  const last = activity.at(-1) ?? addDays(input.firstActiveDay, -1);
  const daysAway = Math.max(0, daysBetween(last, input.date) - 1);
  const drifting = daysAway >= 2;
  return { drifting, daysAway, acknowledged, ...drifting && !acknowledged ? { message: WELCOME_BACK } : {} };
}
var FIRST_SEVEN_DAYS = [
  { day: 1, objective: "Installation Day", success: "The OS exists", loop: "Do only the first item on your agenda. Then stop. This is relief, not productivity." },
  { day: 2, objective: "First Full Day", success: "You completed a day", loop: "Run the whole agenda once and close the day." },
  { day: 3, objective: "Continuity Test", success: "You showed up again", loop: "Showing up is the only metric." },
  { day: 4, objective: "Failure Practice", success: "You trust the system does not punish you", loop: "If today goes badly, close it honestly. Tomorrow is a Recovery Day, not a punishment." },
  { day: 5, objective: "Stability Day", success: "Lower mental load", loop: "Let the agenda decide. Notice how little you had to think." },
  { day: 6, objective: "Light Reflection", success: "Awareness without intervention", loop: "Notice what worked. Change nothing yet." },
  { day: 7, objective: "First Review", success: "You feel safer inside the structure", loop: "Run your first weekly debrief." }
];
var WEEK_ONE_RULES = [
  "Let the plan settle for a week before you fine-tune it.",
  "One main goal at a time. New projects wait for your first review."
];
function firstWeekProgramme(installedOn, today) {
  if (!installedOn) return void 0;
  const elapsed = daysBetween(installedOn.slice(0, 10), today);
  if (elapsed < 0 || elapsed > 6) return void 0;
  const day = stabilizationDay(installedOn, /* @__PURE__ */ new Date(`${today}T12:00:00.000Z`));
  const step = FIRST_SEVEN_DAYS[day - 1];
  return { ...step, rules: WEEK_ONE_RULES, locked: true };
}
function coachingCheckIn(input) {
  const afterDays = input.afterDays ?? 7;
  const since = (input.lastCoachingAt ?? input.installedAt)?.slice(0, 10);
  if (!since) return { due: false, afterDays, daysSince: 0 };
  const daysSince = daysBetween(since, input.today);
  return {
    due: daysSince >= afterDays,
    afterDays,
    daysSince,
    // Never blocks execution.
    ...daysSince >= afterDays ? { message: `It has been ${daysSince} days since your last coaching session. A short check-in is here whenever you want it \u2014 it never blocks your day.` } : {}
  };
}
var WEEKDAY = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };
var WEEKDAY_NAME = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
function weekStartFor(today) {
  return addDays(today, -6);
}
function weeklyReviewDue(input) {
  const reviewDay = WEEKDAY[(input.reviewDay ?? "Sunday").toLowerCase()] ?? 0;
  const weekday = (/* @__PURE__ */ new Date(`${input.today}T00:00:00.000Z`)).getUTCDay();
  const weekStart = weekStartFor(input.today);
  const done = input.reviews.some((review) => review.weekStart >= weekStart);
  return { due: weekday === reviewDay && !done, weekStart, reviewDay: WEEKDAY_NAME[reviewDay] };
}
function suggestWeeklyAdjustment(input) {
  const name = (day) => WEEKDAY_NAME[(/* @__PURE__ */ new Date(`${day}T00:00:00Z`)).getUTCDay()];
  const list = (names) => names.length <= 1 ? names[0] ?? "" : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const unclosed = input.pastDays.filter((day) => !input.verdictOf(day));
  const missed = input.pastDays.filter((day) => input.verdictOf(day) === "miss");
  if (unclosed.length >= 3) {
    return { text: "Close every day before bed, even a light one: two minutes, one tap on Today.", reason: `${unclosed.length} days were never closed (${list(unclosed.map(name))}), so they could not count.` };
  }
  if (missed.length + unclosed.length >= 1) {
    const days = [...new Set([...missed, ...unclosed].sort().map(name))];
    return { text: `Plan ${list(days)} as a light day in advance: pick its one minimum step the night before.`, reason: `${list(days)} did not count this week. A light day still counts.` };
  }
  if (input.foregroundLabel && input.foregroundDays < 4) {
    return { text: `Do the daily step for "${input.foregroundLabel}" first, before anything else on the agenda.`, reason: `Your main goal moved on ${input.foregroundDays} of ${input.pastDays.length} days.` };
  }
  if (input.replans >= 2) {
    return { text: "Leave a 30-minute open block every afternoon for what comes up.", reason: `You replanned mid-day ${input.replans} times.` };
  }
  return { text: "Keep next week exactly as it is. Change nothing.", reason: "Every day counted. The system is working; leave it alone." };
}
function weeklyDebrief(input) {
  const weekStart = weekStartFor(input.today);
  const days = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
  const record = (day) => input.dayRecords.find((candidate) => candidate.day === day);
  const fullDays = days.filter((day) => record(day)?.verdict === "full_day").length;
  const mvdDays = days.filter((day) => record(day)?.verdict === "mvd").length;
  const misses = days.filter((day) => record(day)?.verdict === "miss").length;
  const unclosed = days.filter((day) => !record(day)?.verdict).length;
  const counted2 = fullDays + mvdDays;
  const foregroundDays = input.foreground ? new Set(input.completions.filter((completion) => completion.planId === input.foreground.planId && completion.role === "foreground" && days.includes(completion.day)).map((completion) => completion.day)).size : 0;
  const friction = [];
  const missedWeekdays = days.filter((day) => record(day)?.verdict === "miss" || !record(day)?.verdict).map((day) => WEEKDAY_NAME[(/* @__PURE__ */ new Date(`${day}T00:00:00Z`)).getUTCDay()]);
  if (missedWeekdays.length) friction.push(`Days that did not count: ${[...new Set(missedWeekdays)].join(", ")}.`);
  const replans = days.reduce((sum, day) => sum + (record(day)?.replans?.length ?? 0), 0);
  if (replans) friction.push(`${replans} declared mid-day replan${replans === 1 ? "" : "s"}.`);
  if (input.foreground && foregroundDays < 4) friction.push(`The foreground moved on ${foregroundDays} of 7 days.`);
  if (!friction.length) friction.push("No friction pattern this week. Keep it boring.");
  const suggestedAdjustment = suggestWeeklyAdjustment({
    pastDays: days,
    verdictOf: (day) => record(day)?.verdict ?? void 0,
    ...input.foreground ? { foregroundLabel: input.foreground.label } : {},
    foregroundDays,
    replans
  });
  return {
    weekStart,
    weekEnd: input.today,
    executionScore: { counted: counted2, fullDays, mvdDays, misses, unclosed, of: 7, percent: Math.round(counted2 / 7 * 100) },
    foregroundFocus: { ...input.foreground ? { label: input.foreground.label } : {}, daysWithForegroundDone: foregroundDays, of: 7 },
    friction,
    trackSignals: (input.trackFlags ?? []).filter((flag) => flag.code !== "operator.plan_stands").map(({ code, message }) => ({ code, message })),
    diary: input.diary.filter((entry) => entry.localDay >= weekStart && entry.localDay <= input.today),
    diaryQuestion: "Did you log any major breakthroughs in your Diary to review now?",
    executiveReview: { open: "Here's what you already know that still makes you better:", close: "None of this is new \u2014 you\u2019re just being reminded." },
    adjustmentPrompt: "APM suggests one adjustment from this week. Keep it or edit it; it goes to the Drafting Room and nothing changes until you apply it.",
    suggestedAdjustment
  };
}

// src/practices.ts
var MIND_PRACTICES = {
  journaling: { key: "journaling", pillar: "mind", area: "mental_health", label: "Journaling", plate: "APM writes the prompt every day. You never face a blank page.", defaultCadence: "daily" },
  reading: { key: "reading", pillar: "mind", area: "learning", label: "Reading", plate: "Ten pages or one chapter a day, in the format you actually use.", defaultCadence: "daily" },
  learning_plan: { key: "learning_plan", pillar: "mind", area: "learning", label: "Learning plan", plate: "A four-week plan for what you want to learn, one step a week.", defaultCadence: "weekly" },
  focus_hygiene: { key: "focus_hygiene", pillar: "mind", area: "focus", label: "Focus & screen boundaries", plate: "Your phone and screen lines, turned into one small move a day.", defaultCadence: "daily" },
  therapy: { key: "therapy", pillar: "mind", area: "mental_health", label: "Therapy or counselling sessions", plate: "Your sessions stay booked and you arrive with one thing to say.", defaultCadence: "weekly" },
  weekly_reflection: { key: "weekly_reflection", pillar: "mind", area: "mental_health", label: "Weekly reflection", plate: "Three fixed questions on your review day. Ten minutes, already written.", defaultCadence: "weekly" }
};
var SPIRIT_PRACTICES = {
  faith: { key: "faith", pillar: "spirit", area: "faith", label: "Faith", plate: "Prayer time, a short reading, worship and community, already placed in your week.", defaultCadence: "daily", faith: true },
  meditation: { key: "meditation", pillar: "spirit", area: "meditation", label: "Meditation & mindfulness", plate: "A guided breathing script with the counts written out. Just follow it.", defaultCadence: "daily" },
  gratitude: { key: "gratitude", pillar: "spirit", area: "gratitude", label: "Gratitude", plate: "Three lines a day. APM gives you the three prompts.", defaultCadence: "daily" },
  nature: { key: "nature", pillar: "spirit", area: "nature", label: "Nature & stillness", plate: "Ten phone-free minutes outside, with what to notice spelled out.", defaultCadence: "daily" },
  service: { key: "service", pillar: "spirit", area: "service", label: "Service & giving", plate: "One concrete kind act, chosen for you, a few times a week.", defaultCadence: "few" },
  family_time: { key: "family_time", pillar: "spirit", area: "family", label: "Family & relationships", plate: "Protected family time is booked first and defended like a board meeting.", defaultCadence: "daily" }
};
var PRACTICE_LIBRARY = { ...MIND_PRACTICES, ...SPIRIT_PRACTICES };
var SPIRIT_QUESTION_OPTIONS = [
  ["faith", "Faith: prayer, scripture, worship, community"],
  ["meditation", "Meditation or mindfulness"],
  ["gratitude", "Gratitude"],
  ["nature", "Nature and stillness"],
  ["service", "Service and giving"]
];
var JOURNAL_PROMPTS = [
  "What is taking up the most space in my head right now, and what is the smallest next step on it?",
  "What went right yesterday, even a little?",
  "What am I avoiding, and what would the first five minutes of it look like?",
  "What would make today a good day if only one thing happened?",
  "What did I say yes to that I want to say no to?",
  "Which worry is about something I control, and which is not?",
  "What gave me energy this week, and what drained it?",
  "What would I tell a friend who had my exact day?",
  "What am I proud of that nobody saw?",
  "What is one thing I keep re-deciding that I could decide once?",
  "Where did I keep a promise to myself recently?",
  "What feeling showed up most yesterday, and what set it off?",
  "What can I drop this week without anything bad happening?",
  "Who helped me lately, and have I told them?",
  "What does rested look like for me this week?",
  "What is one boundary that would make tomorrow easier?",
  "What story am I telling myself about a recent miss? What is the kinder, true version?",
  "What is the one conversation I need to have, and the first sentence of it?",
  "What did I learn from the last hard day?",
  "What am I looking forward to, even something small?",
  "What would I do today if I trusted the plan?",
  "Which thought keeps looping? Write it down once so it can stop.",
  "What would make my evening easier, decided now?",
  "What is working that I should keep doing?",
  "What am I carrying that belongs to someone else?",
  "What is one thing I can finish today?",
  "What did my body tell me today?",
  "Looking back at this week: what is the one change for next week?"
];
var GRATITUDE_PROMPTS = [
  ["One person who made today lighter", "One moment that went right", "One thing you have that you once wanted"],
  ["Someone you can count on", "Something you saw or heard that you liked", "Something your body did for you"],
  ["A person who taught you something", "A small win from yesterday", "Something in your home you are glad of"],
  ["Someone who made you laugh recently", "A problem that turned out smaller than you feared", "A skill you have now"],
  ["A person you have not thanked yet", "A meal or drink you enjoyed", "A place you like being"],
  ["Someone who believes in you", "A moment of calm today", "Something you learned this week"],
  ["A person you helped", "Something that went to plan", "Something you are looking forward to"]
];
var MEDITATION_SCRIPTS = [
  {
    name: "Box breathing",
    minutes: 4,
    steps: [
      "Sit with both feet on the floor. Let your shoulders drop.",
      "Breathe in through your nose for a count of 4.",
      "Hold for 4.",
      "Breathe out through your mouth for 4.",
      "Hold for 4. That is one round.",
      "Do 8 rounds. If counting slips, start again at 1. That still counts."
    ]
  },
  {
    name: "Long exhale",
    minutes: 3,
    steps: [
      "Sit or lie down. One hand on your belly.",
      "Breathe in for 4, letting the belly rise.",
      "Breathe out slowly for 6.",
      "Repeat for 12 breaths.",
      "Finish with one normal breath and notice how you feel. No need to change it."
    ]
  },
  {
    name: "Body scan",
    minutes: 5,
    steps: [
      "Sit or lie down and close your eyes if that feels okay.",
      "Take 3 slow breaths: in for 4, out for 6.",
      "Notice your feet for 3 breaths. Then your legs for 3 breaths.",
      "Then your belly and chest for 3 breaths. Then your shoulders and jaw for 3 breaths.",
      "Let anything tight soften a little on each out-breath.",
      "Finish with 3 slow breaths and open your eyes."
    ]
  },
  {
    name: "Counted breaths",
    minutes: 3,
    steps: [
      "Sit comfortably. Breathe normally through your nose.",
      "Count each out-breath: 1, 2, 3, up to 10.",
      "At 10, start again at 1. Do 3 sets of 10.",
      "When your mind wanders, notice it and start again at 1. That is the practice."
    ]
  }
];
var NATURE_STEPS = [
  "Leave your phone inside or on silent in a pocket.",
  "Step outside: a garden, a street with trees, a balcony or an open window all count.",
  "Notice 5 things you can see, 4 you can hear, 3 you can feel, 2 you can smell, 1 you are glad of.",
  "Walk slowly or stand still for the rest of the 10 minutes."
];
var SERVICE_ACTS = [
  'Text someone who is going through a hard time: "Thinking of you. No need to reply."',
  "Give 15 minutes of help to someone at work or at home without being asked.",
  "Write a short thank-you note to someone who helped you.",
  "Pass on something useful: an intro, a recommendation or a book you finished.",
  "Do one chore that someone else in your home usually does.",
  "Check in on a neighbour, an older relative or a friend who lives alone."
];
var WEEKLY_REFLECTION_QUESTIONS = [
  "What worked this week?",
  "What drained me this week?",
  "What is the one change for next week?"
];
var LEARNING_FOCUS = {
  leadership: {
    skill: "giving clear feedback and running a useful 1:1",
    weeks: [
      "Pick one book, course or podcast series on feedback and 1:1s, and put it where you will see it",
      "Use one idea from it in one real conversation this week",
      "Ask one person how a recent conversation with you landed",
      "Write the three things you will keep doing, on one page"
    ]
  },
  money: {
    skill: "how your money flows: essentials, buffer, debt order",
    weeks: [
      "Pick one beginner personal-finance book or course (no product sales) and start it",
      "Write your monthly essentials on one page",
      "Write your debts in the order you will pay them",
      "Write your one money rule for the next 90 days"
    ]
  },
  health: {
    skill: "sleep and daily movement basics",
    weeks: [
      "Pick one evidence-based book or course on sleep or movement and start it",
      "Try one sleep or movement change for 5 days",
      "Note what changed in energy, in one line a day",
      "Keep the change that helped and write it as a rule"
    ]
  },
  craft: {
    skill: "one core technique, practiced daily",
    weeks: [
      "Name the one technique to get better at and find one lesson on it",
      "Practice it in short daily reps",
      "Make one small piece that uses it",
      "Compare it with week 1 and write what improved"
    ]
  },
  faith: {
    skill: "one book of scripture or one devotional series, read slowly",
    weeks: [
      "Choose the book or devotional series and the time of day you will read",
      "Read daily and write one line about what stood out",
      "Talk about one passage with someone",
      "Write the one idea you are carrying into next month"
    ]
  },
  parenting: {
    skill: "calm routines and connection",
    weeks: [
      "Pick one well-reviewed parenting book or course and start it",
      "Try one routine change at home for 5 days",
      "Spend 10 minutes of one-on-one time with each child this week",
      "Keep what worked and write it down for the family"
    ]
  }
};
function modalityStep(modality, topicSkill) {
  switch (modality) {
    case "audio":
      return { title: `Listen to one chapter (about 15 minutes) of an audiobook or podcast on ${topicSkill}`, minutes: 15, mvd: { title: "Listen for 2 minutes", output: "Two minutes listened", durationMinutes: 2 } };
    case "video":
      return { title: `Watch one 15-minute lesson on ${topicSkill}`, minutes: 15, mvd: { title: "Watch 2 minutes of the lesson", output: "Two minutes watched", durationMinutes: 2 } };
    case "doing":
      return { title: `Practice ${topicSkill} for 15 minutes, hands on`, minutes: 15, mvd: { title: "Practice for 2 minutes", output: "Two minutes practiced", durationMinutes: 2 } };
    case "course":
      return { title: `Do one lesson of your course on ${topicSkill}`, minutes: 20, mvd: { title: "Open the course and do 2 minutes", output: "Course opened and two minutes done", durationMinutes: 2 } };
    default:
      return { title: `Read 10 pages, or one chapter, on ${topicSkill}`, minutes: 15, mvd: { title: "Read one page", output: "One page read", durationMinutes: 2 } };
  }
}
var dayNumber = (date) => Math.floor((/* @__PURE__ */ new Date(`${date}T00:00:00.000Z`)).getTime() / 864e5);
var pick = (items, date) => items[(dayNumber(date) % items.length + items.length) % items.length];
function journaling(date, cadence) {
  const prompt = pick(JOURNAL_PROMPTS, date);
  return {
    key: "journaling",
    pillar: "mind",
    area: "mental_health",
    label: MIND_PRACTICES.journaling.label,
    cadence,
    title: `Journal for 5 minutes: ${prompt}`,
    steps: [prompt, "Write without fixing anything. Five minutes, then stop."],
    output: "A few lines written",
    minutes: 5,
    floor: { title: "Write one line in your journal", output: "One line written", durationMinutes: 1 },
    rotation: JOURNAL_PROMPTS.map((p) => `Journal for 5 minutes: ${p}`)
  };
}
function reading(input, cadence) {
  const topic = input.learningTopic ? LEARNING_FOCUS[input.learningTopic].skill : "a book you chose for this season";
  const step = modalityStep(input.learningModality, topic);
  return {
    key: "reading",
    pillar: "mind",
    area: "learning",
    label: MIND_PRACTICES.reading.label,
    cadence,
    title: step.title,
    steps: [],
    output: "Done and logged",
    minutes: step.minutes,
    floor: step.mvd
  };
}
function learningPlan(input, date, startDate, cadence) {
  if (!input.learningTopic) return void 0;
  const focus = LEARNING_FOCUS[input.learningTopic];
  const week = Math.min(3, Math.max(0, Math.floor((dayNumber(date) - dayNumber(startDate)) / 7)));
  return {
    key: "learning_plan",
    pillar: "mind",
    area: "learning",
    label: MIND_PRACTICES.learning_plan.label,
    cadence,
    title: `Learning plan, week ${week + 1} of 4: ${focus.weeks[week]}`,
    steps: focus.weeks.map((step, i) => `Week ${i + 1}: ${step}`),
    output: "This week's learning step done",
    minutes: 20,
    floor: { title: `Spend 2 minutes on ${focus.skill}`, output: "Two minutes on the learning plan", durationMinutes: 2 }
  };
}
function focusHygiene(input, cadence) {
  const lines = input.lines ?? [];
  const title = lines.includes("no_screens_8") ? "At 8 PM, put your phone on the charger outside the bedroom and switch the screens off" : lines.includes("phone_bedroom") ? "Tonight, charge your phone outside the bedroom" : lines.includes("no_meet_10") ? "Keep the block before 10 AM meeting-free: notifications off, one task only" : "Put your phone in another room for your first focus block";
  return {
    key: "focus_hygiene",
    pillar: "mind",
    area: "focus",
    label: MIND_PRACTICES.focus_hygiene.label,
    cadence,
    title,
    steps: [],
    output: "Boundary kept",
    minutes: 5,
    floor: { title: "Put your phone in another room for 15 minutes", output: "Fifteen phone-free minutes", durationMinutes: 1 }
  };
}
function therapy(cadence) {
  return {
    key: "therapy",
    pillar: "mind",
    area: "mental_health",
    label: MIND_PRACTICES.therapy.label,
    cadence,
    title: "Check your next therapy or counselling session is booked, and write one thing to bring to it",
    steps: ["If it is not booked, book it now.", "Write one thing you want to talk about."],
    output: "Session booked and one topic written",
    minutes: 5,
    floor: { title: "Write one line to bring to your next session", output: "One line written", durationMinutes: 1 }
  };
}
function weeklyReflection() {
  return {
    key: "weekly_reflection",
    pillar: "mind",
    area: "mental_health",
    label: MIND_PRACTICES.weekly_reflection.label,
    cadence: "weekly",
    title: `Weekly reflection, 10 minutes: ${WEEKLY_REFLECTION_QUESTIONS.join(" ")}`,
    steps: [...WEEKLY_REFLECTION_QUESTIONS],
    output: "Three answers written",
    minutes: 10,
    floor: { title: "Write one sentence about the week", output: "One sentence written", durationMinutes: 1 }
  };
}
function faith(input, cadence) {
  const worship = (input.fixed ?? []).includes("worship") || (input.lines ?? []).includes("worship");
  return {
    key: "faith",
    pillar: "spirit",
    area: "faith",
    label: SPIRIT_PRACTICES.faith.label,
    cadence,
    title: "5 minutes of prayer, then read one short passage from your scripture or devotional",
    steps: [
      "Prayer time: 5 minutes, in your own words or a prayer you know.",
      "Read one short passage from your scripture or devotional and write one line about it.",
      worship ? "Worship is on your week as a protected block." : "Once a week: worship or a gathering with your faith community.",
      "Once a week: message one person from your faith community."
    ],
    output: "Prayer and reading done",
    minutes: 10,
    floor: { title: "1 minute of prayer or silence", output: "One minute of prayer or silence", durationMinutes: 1 }
  };
}
function meditation(date, cadence) {
  const script = pick(MEDITATION_SCRIPTS, date);
  return {
    key: "meditation",
    pillar: "spirit",
    area: "meditation",
    label: SPIRIT_PRACTICES.meditation.label,
    cadence,
    title: `${script.name}, ${script.minutes} minutes (guided, counts below)`,
    steps: [...script.steps],
    output: "Script followed once",
    minutes: script.minutes,
    floor: { title: "3 slow breaths: in for 4, out for 6", output: "Three slow breaths", durationMinutes: 1 },
    rotation: MEDITATION_SCRIPTS.map((s) => `${s.name}, ${s.minutes} minutes (guided, counts below)`)
  };
}
function gratitude(date, cadence) {
  const prompts = pick(GRATITUDE_PROMPTS, date);
  return {
    key: "gratitude",
    pillar: "spirit",
    area: "gratitude",
    label: SPIRIT_PRACTICES.gratitude.label,
    cadence,
    title: `Write 3 lines of gratitude: ${prompts.join("; ")}`,
    steps: [...prompts],
    output: "Three lines written",
    minutes: 3,
    floor: { title: "Write one line: one thing that went right", output: "One line written", durationMinutes: 1 },
    rotation: GRATITUDE_PROMPTS.map((p) => `Write 3 lines of gratitude: ${p.join("; ")}`)
  };
}
function nature(cadence) {
  return {
    key: "nature",
    pillar: "spirit",
    area: "nature",
    label: SPIRIT_PRACTICES.nature.label,
    cadence,
    title: "10 phone-free minutes outside: notice 5 things you see, 4 you hear, 3 you feel",
    steps: [...NATURE_STEPS],
    output: "Ten minutes outside",
    minutes: 10,
    floor: { title: "Step outside for 1 minute and take 3 slow breaths", output: "One minute outside", durationMinutes: 1 }
  };
}
function service(date, cadence) {
  const act = pick(SERVICE_ACTS, date);
  return {
    key: "service",
    pillar: "spirit",
    area: "service",
    label: SPIRIT_PRACTICES.service.label,
    cadence,
    title: `One kind act: ${act}`,
    steps: [act],
    output: "Kind act done",
    minutes: 15,
    floor: { title: "Send one kind message to someone", output: "One kind message sent", durationMinutes: 2 },
    rotation: SERVICE_ACTS.map((a) => `One kind act: ${a}`)
  };
}
function familyTime(input, cadence) {
  const moments = input.protectedMoments ?? [];
  const when = moments.includes("dinner") ? "dinner" : moments.includes("bedtime") ? "bedtime" : moments.includes("school_run") ? "the school run" : "one protected moment";
  return {
    key: "family_time",
    pillar: "spirit",
    area: "family",
    label: SPIRIT_PRACTICES.family_time.label,
    cadence,
    title: `Protected family time at ${when}: 20 minutes, phone in another room`,
    steps: [],
    output: "Family time protected",
    minutes: 20,
    floor: { title: "One protected family touchpoint for 10 minutes, phone away", output: "Touchpoint done", durationMinutes: 10 }
  };
}
function selectMindPractices(answers) {
  const out = [];
  const practices = answers.practices ?? [];
  if (practices.includes("journaling")) out.push("journaling");
  if (practices.includes("reading")) out.push("reading");
  if (answers.learning && answers.learning !== "none") out.push("learning_plan");
  const lines = answers.lines ?? [];
  if (lines.some((l) => ["no_screens_8", "phone_bedroom", "no_meet_10"].includes(l)) || (answers.patterns ?? []).includes("scroll")) out.push("focus_hygiene");
  if (practices.includes("therapy")) out.push("therapy");
  out.push("weekly_reflection");
  if (!out.some((k) => k !== "weekly_reflection")) out.unshift("journaling");
  return out;
}
function preselectSpiritPractices(answers) {
  const out = [];
  const practices = answers.practices ?? [];
  if (practices.includes("prayer") || (answers.fixed ?? []).includes("worship")) out.push("faith");
  if (practices.includes("meditation")) out.push("meditation");
  if (practices.includes("gratitude")) out.push("gratitude");
  return out;
}
function faithLanguageAllowed(spirit, helps = []) {
  return spirit.includes("faith") || helps.includes("faith");
}
function generatePractices(input, date, startDate = date) {
  const out = [];
  const cadenceOf = (def) => def.defaultCadence === "daily" ? input.cadence ?? "daily" : def.defaultCadence;
  for (const key of input.mind) {
    const def = MIND_PRACTICES[key];
    const c = cadenceOf(def);
    if (key === "journaling") out.push(journaling(date, c));
    if (key === "reading") out.push(reading(input, c));
    if (key === "learning_plan") {
      const p = learningPlan(input, date, startDate, c);
      if (p) out.push(p);
    }
    if (key === "focus_hygiene") out.push(focusHygiene(input, c));
    if (key === "therapy") out.push(therapy(c));
    if (key === "weekly_reflection") out.push(weeklyReflection());
  }
  const faithOk = faithLanguageAllowed(input.spirit, input.faithLanguage ? ["faith"] : []);
  for (const key of input.spirit) {
    const def = SPIRIT_PRACTICES[key];
    const c = cadenceOf(def);
    if (key === "faith" && faithOk) out.push(faith(input, c));
    if (key === "meditation") out.push(meditation(date, c));
    if (key === "gratitude") out.push(gratitude(date, c));
    if (key === "nature") out.push(nature(c));
    if (key === "service") out.push(service(date, c));
    if (key === "family_time") out.push(familyTime(input, c));
  }
  return out;
}
function cadenceDays(cadence, reviewDay = 0) {
  if (cadence === "daily") return [0, 1, 2, 3, 4, 5, 6];
  if (cadence === "few") return [1, 3, 5];
  return [reviewDay];
}
function practiceDueOn(cadence, date, reviewDay = 0) {
  return cadenceDays(cadence, reviewDay).includes((/* @__PURE__ */ new Date(`${date}T00:00:00.000Z`)).getUTCDay());
}
function practicePillar(area) {
  return AREA_PILLAR[area];
}

// src/intake/bank.ts
var BANK_VERSION = 3;
var arr = (a, id) => Array.isArray(a[id]) ? a[id] : [];
var GAMES = [
  ["wealth", "Building wealth"],
  ["weight", "Losing weight / getting healthy"],
  ["founder", "Founder / entrepreneur"],
  ["operator", "Operator: moving up at a company"],
  ["parent", "Parent / caregiver"],
  ["athlete", "Athlete / training"],
  ["student", "Student / studying"],
  ["creator", "Creator / making things"],
  ["transition", "Going through a life transition"]
];
var GOAL_TEMPLATES = {
  weight: [
    { id: "lose_weight", label: "Lose weight", size: { min: 5, max: 100, step: 5, unit: "lb", def: 20, question: "How much would you like to lose?" }, steps: ["Walk 10 minutes today", "Put workout clothes out tonight", "Log what I eat today", "Book a check-up"] },
    { id: "workout_habit", label: "Build a steady workout habit", size: { min: 1, max: 6, step: 1, unit: "sessions / week", def: 3, question: "How many sessions a week is the target?" }, steps: ["Schedule this week's 3 sessions", "Do one 20-minute session today", "Pick the gym or video I will use"] },
    { id: "eat_better", label: "Eat better most days", steps: ["Plan tomorrow's lunch tonight", "Drink a glass of water with every meal", "Shop with a list this week"] },
    { id: "energy", label: "Get my energy back", steps: ["Walk 10 minutes in daylight today", "Set a fixed bedtime tonight", "Drink water before coffee tomorrow"] }
  ],
  wealth: [
    { id: "emergency_fund", label: "Build an emergency fund", size: { min: 1, max: 6, step: 1, unit: "months of expenses", def: 3, question: "How many months of expenses should it cover?" }, steps: ["Open a separate savings account", "Set an automatic transfer for payday", "Write down my monthly essentials"] },
    { id: "pay_debt", label: "Pay off debt", size: { min: 1, max: 10, step: 1, unit: "debts", def: 3, question: "How many separate debts do you have?" }, steps: ["List every debt with balance and rate", "Pick the one debt to attack first", "Set the minimum payments to automatic"] },
    { id: "invest_monthly", label: "Start investing every month", steps: ["Choose the day each month I invest", "Set an automatic monthly transfer", "Write my rule for what I never sell in a panic"] },
    { id: "save_goal", label: "Save for a big goal", size: { min: 1, max: 100, step: 1, unit: "thousand USD", def: 10, question: "Roughly how much are you saving toward?" }, steps: ["Open a savings account just for this goal", "Cancel one unused subscription", "Set an automatic transfer for payday"] }
  ],
  founder: [
    { id: "launch", label: "Launch a product", steps: ["Write the launch checklist", "Book the launch date on my calendar", "Send the beta invite to 5 people"] },
    { id: "customers", label: "Get paying customers", size: { min: 1, max: 1e3, step: 1, unit: "paying customers", def: 10, question: "How many paying customers by then?" }, steps: ["Send 5 customer outreach messages", "Book 3 customer calls", "Write the one-line offer"] },
    { id: "revenue", label: "Hit a revenue target", size: { min: 1, max: 500, step: 1, unit: "thousand USD / month", def: 20, question: "What monthly revenue are you aiming for?" }, steps: ["List the top 10 deals in play", "Send 3 follow-ups on open proposals", "Write this month's revenue plan"] },
    { id: "raise", label: "Raise money", steps: ["Draft the investor update", "List 20 target investors", "Ask one founder for an intro"] },
    { id: "hire", label: "Hire my next person", steps: ["Write the role in one paragraph", "Post the role in one place", "Message 3 people for referrals"] }
  ],
  operator: [
    { id: "promotion", label: "Get promoted", steps: ["Ask my manager what the next level requires", "Write my 90-day results list", "Book a 1:1 with my skip-level"] },
    { id: "visible_project", label: "Ship a high-visibility project", steps: ["Write a one-page project plan", "Book the kickoff meeting", "Name the first milestone and date"] },
    { id: "lead_team", label: "Lead my team better", steps: ["Book a 1:1 with each report", "Write the team's top 3 priorities", "Ask the team one question about blockers"] },
    { id: "new_role", label: "Move to a new role or company", steps: ["Update my resume headline", "Message 3 people in roles I want", "List 10 target companies"] }
  ],
  parent: [
    { id: "calm_mornings", label: "Calmer school mornings", steps: ["Pack bags the night before", "Set out clothes tonight", "Write the 5-step morning checklist"] },
    { id: "present_time", label: "More present time with my kids", steps: ["Put my phone in another room at dinner", "Book one kid-only outing this week", "Protect bedtime for 20 minutes tonight"] },
    { id: "household", label: "Get the household organized", steps: ["Write this week's family schedule", "Do a 10-minute tidy tonight", "List the forms and payments due this month"] },
    { id: "newborn", label: "Stabilize a newborn routine", steps: ["Write the feed and sleep handoff plan", "Ask for one specific help slot this week", "Prep tomorrow's bottles or bag tonight"] }
  ],
  athlete: [
    { id: "race", label: "Train for a race or event", steps: ["Schedule this week's sessions", "Do a 20-minute easy session today", "Write the event date on my calendar"] },
    { id: "stronger", label: "Get stronger", steps: ["Book 3 strength sessions this week", "Record today's starting lifts", "Prep my gym bag tonight"] },
    { id: "return_injury", label: "Return from injury safely", steps: ["Book a physio check", "Do today's prescribed rehab", "Write my pain-stop rule"] },
    { id: "qualify", label: "Make the team or qualify", steps: ["Write the qualifying standard", "Schedule this week's key session", "Ask my coach for one focus"] }
  ],
  student: [
    { id: "exam", label: "Pass a big exam", steps: ["List every topic on the exam", "Book 3 study blocks this week", "Do one past paper question today"] },
    { id: "grades", label: "Raise my grades", steps: ["List assignments due this month", "Book one office-hours slot", "Do 25 minutes on the hardest subject today"] },
    { id: "thesis", label: "Finish a thesis or project", steps: ["Write the chapter outline", "Write 200 words today", "Book a check-in with my advisor"] },
    { id: "admission", label: "Get into a program", steps: ["List the deadlines and requirements", "Draft the first paragraph of my statement", "Ask one person for a reference"] }
  ],
  creator: [
    { id: "ship_release", label: "Ship a release or publication", steps: ["Write the release checklist", "Finish one section today", "Set the release date"] },
    { id: "consistent", label: "Post consistently", size: { min: 1, max: 14, step: 1, unit: "posts / week", def: 3, question: "How many posts a week?" }, steps: ["Batch 3 post ideas today", "Schedule this week's posting slots", "Finish and post one piece today"] },
    { id: "draft", label: "Finish a draft", steps: ["Write 300 words today", "Outline the remaining sections", "Book 3 writing blocks this week"] },
    { id: "audience", label: "Grow an audience", steps: ["Reply to 5 comments today", "Write my one-line positioning", "Pitch one collaboration"] }
  ],
  transition: [
    { id: "new_job", label: "Land a new job", steps: ["Update my resume headline", "Apply to 3 roles", "Message 2 people for coffee chats"] },
    { id: "move", label: "Settle into a move", steps: ["List the address changes to make", "Unpack one room today", "Find the nearest essentials"] },
    { id: "rebuild", label: "Rebuild after a loss or breakup", steps: ["Walk 10 minutes outside today", "Text one friend", "Write tomorrow's 3 basics"] },
    { id: "stabilise_money", label: "Stabilize my finances after a change", steps: ["List this month's essential bills", "Set one automatic payment", "Cancel one unused subscription"] }
  ]
};
var FLOOR_CHIPS = {
  weight: [{ label: "Walk 10 minutes", area: "movement" }, { label: "Drink water and stretch 2 minutes", area: "food" }, { label: "Log one meal", area: "food" }],
  athlete: [{ label: "10-minute mobility or recovery walk", area: "movement" }, { label: "Prep tomorrow's session kit", area: "movement" }],
  wealth: [{ label: "Check my balance for 5 minutes", area: "money" }, { label: "Move any amount to savings", area: "money" }, { label: "Pay one bill on time", area: "money" }],
  founder: [{ label: "Send one decisive follow-up", area: "work" }, { label: "Do 15 minutes on my #1 goal", area: "work" }],
  operator: [{ label: "Finish one concrete deliverable step", area: "work" }, { label: "Reply to the one message that matters", area: "work" }],
  parent: [{ label: "One protected family touchpoint (20 min, phone away)", area: "family" }, { label: "Prep tomorrow's bags", area: "family" }],
  student: [{ label: "15-minute review of the next tested topic", area: "work" }],
  creator: [{ label: "Open the file and finish one defined section", area: "work" }],
  transition: [{ label: "One stabilizing admin task", area: "work" }],
  _all: [{ label: "Read one page", area: "learning" }, { label: "3 slow breaths and a glass of water", area: "meditation" }, { label: "Write tomorrow's first step", area: "work" }]
};
var SECTIONS = [
  {
    id: "s1",
    kind: "questions",
    name: "Your game",
    intro: "Tap everything that applies. One life, many games.",
    after: { id: "i1", kind: "heard", title: "Here's what we heard", plate: "From now on APM holds this list. You don't have to." },
    questions: [
      { id: "games", type: "multi", title: "Which games are you playing right now?", options: [["wealth", "Building wealth"], ["weight", "Losing weight / getting healthy"], ["founder", "Founder / entrepreneur"], ["operator", "Operator: moving up at a company"], ["parent", "Parent / caregiver"], ["athlete", "Athlete / training"], ["student", "Student / studying"], ["creator", "Creator / making things"], ["transition", "Going through a life transition"]], minPick: 1, why: "Persona detection; one person can be a parent, founder and athlete at once.", bhpc: "A: identity + context; App persona map (docs/32)", field: "roles[]", engine: "recognizePersona, recommendTrackKeys", plate: "You stop explaining your life to a planner. APM fits the plan to all of it." },
      { id: "foreground", type: "single", title: "Which one needs the most push for the next 90 days?", note: "The others stay protected and maintained. Nothing gets dropped.", options: "fromGames", gate: (a) => arr(a, "games").length > 1, why: "Exactly one Foreground; the rest is maintenance.", bhpc: "VII Foreground priority + Arbitration", field: "foregroundPersona", engine: "arbitrateForeground, generateGoalPlan", plate: "You stop splitting your energy evenly across everything." },
      { id: "season", type: "single", title: "What season are you in?", options: [["building", "Building"], ["maintaining", "Maintaining"], ["launching", "Launching / competing"], ["recovering", "Recovering"], ["rebuilding", "Rebuilding"], ["transitioning", "Transitioning"]], why: "Sets intensity. A recovering season starts lighter.", bhpc: "A: context; VIII Modes", field: "currentSeason", engine: "resolveRuntimeMode (initial mode)", plate: "APM sets the pace so you don't have to judge it each morning." },
      { id: "load", type: "slider", title: "How full does your head feel right now?", min: 1, max: 10, step: 1, def: 7, lo: "Clear", hi: "Completely full", why: "Baseline for the promise. Asked again on Day 5 and Day 7.", bhpc: 'I: zero cognitive load; XIII Day 5 "Lower mental load"', field: "loadBaseline (NEW)", engine: "first-week review (stabilizationDay)", plate: "We measure the load so you can watch it drop." },
      { id: "carry", type: "multi", title: "What are you carrying in your head right now?", options: [["deadlines", "Deadlines"], ["money", "Money worries"], ["family_logistics", "Family logistics"], ["health", "Health goals"], ["replies", "Messages I owe"], ["big_decision", "A big decision"], ["too_many", "Too many projects"], ["restarting", "Restarting (again)"], ["appointments", "Appointments and forms"], ["bills", "Bills and renewals"]], minPick: 1, why: 'The "dump all my stuff" list. Seeds Radar and the reveal.', bhpc: "I: decision fatigue; Radar seeding", field: "mentalLoadItems[] (NEW)", engine: "Radar seed + reveal copy", plate: "Everything you tap here moves from your head into APM." }
    ]
  },
  {
    id: "s2",
    kind: "questions",
    name: "Your goal",
    intro: "Pick the closest. You can tweak it at the end.",
    after: { id: "i2", kind: "plan", title: "Your 90 days, already sequenced", plate: "Taken off your plate: figuring out how to get there." },
    questions: [
      { id: "clinician_flag", type: "single", title: "Do any of these apply to you right now?", note: "Pregnancy, diabetes medication, a heart condition, or a history of disordered eating. If yes, or if you would rather not say, APM keeps body steps to habits only until a clinician clears a pace. Asked before any weight or goal question.", options: [["no", "None of these"], ["yes", "Yes, one or more"], ["skip", "Prefer not to say"]], essential: true, gate: (a, h) => h.any(a, "weight"), why: "Safety stop: yes or prefer-not-to-say pauses pace targets until cleared. Asked first in the goal section, before any weight or goal number (owner review 14 Nov 2026).", bhpc: "I: coaching is not medical advice", field: "BodyContext.referralActive", engine: "actionSafetyProblem, referral stop", plate: "APM keeps you safe without you having to research it." },
      { id: "clinician_sup", type: "yesno", title: "Is a clinician supervising your plan?", gate: (a, h) => h.any(a, "weight") && a.clinician_flag === "yes", why: "Only supervision allows a faster pace.", bhpc: "App Body Foundation Track", field: "BodyContext.clinicianSupervised", engine: "generateGoalPlan (pace ceiling)", plate: "The pace limit is handled for you." },
      { id: "goal", type: "single", title: "What do you want to make happen first?", options: "goalTemplates", other: "goal_other", why: "The 90-day Foreground project. Templates replace a blank text box.", bhpc: "B: primary outcome; C: goals into Tracks; Prompt #1 30-day Foreground Project", field: "primaryGoal, foregroundProjectName", engine: "generateGoalPlan(goalText)", plate: "You don't have to word the goal. Pick it; APM writes the plan." },
      { id: "target", type: "single", title: "By when?", options: [["30", "30 days"], ["60", "60 days"], ["90", "90 days"], ["180", "6 months"], ["365", "1 year"], ["none", "No hard date"]], recommended: () => "90", why: "Timeline and gates.", bhpc: "B: timelines + deadlines; VII 30/60/90", field: "goalTargetDate, reviewGateDays", engine: "generateGoalPlan(targetDate)", plate: 'APM sets the checkpoints, so you never ask "am I on track?"' },
      { id: "goal_size", type: "slider", title: "goalSize", gate: (a, h) => h.goalHasSize(a), why: "Makes the outcome measurable; drives the safe-pace check.", bhpc: "B: success criteria", field: "goalOutcome", engine: "generateGoalPlan (safe pace, milestones)", plate: "APM turns the number into weekly steps." },
      { id: "first_step", type: "single", title: "Which first step could you do this week?", options: "goalSteps", other: "first_step_other", why: 'A physical next action, never "work on X".', bhpc: "VI Clarity guarantee (ambiguity stop)", field: "firstNextAction", engine: "isExecutableActionTitle, plan day 1", plate: "The first move is already decided." },
      { id: "deadlines", type: "multi", title: "Any hard deadlines in the next 90 days?", options: [["none", "None"], ["exam", "Exam"], ["launch", "Launch"], ["race", "Race / competition"], ["event", "Event / wedding"], ["tax", "Tax or filing"], ["baby", "Baby due"], ["review", "Performance review"], ["move", "Move"], ["other", "Something else"]], minPick: 1, exclusive: "none", other: "deadlines_other", why: "Real external urgency for arbitration and Radar.", bhpc: "B: hard deadlines; VII Urgency", field: "deadlines[] (NEW)", engine: "arbitrateForeground (urgency), Radar", plate: "APM watches the dates and warns you early." },
      { id: "deadline_date", type: "date", title: "What date is the nearest one?", note: "Pick the day. APM counts the days from here.", optional: true, gate: (a) => arr(a, "deadlines").length > 0 && !arr(a, "deadlines").includes("none"), why: "Urgency score from a real date (was a 3-option window).", bhpc: "VII Urgency", field: "deadlines[].window (from the date)", engine: "arbitrateForeground", plate: "You won't need to count the days. APM shows how many are left." }
    ]
  },
  { id: "acct", kind: "account", name: "Save your plan", questions: [] },
  {
    id: "s3",
    kind: "questions",
    name: "Your time",
    intro: "So APM plans around your real day.",
    questions: [
      { id: "wake", type: "time", title: "What time do you want to wake up?", min: 0, max: 1425, step: 15, def: 390, why: "Morning trigger time.", bhpc: "A: wake target; Step 5D automate the trigger", field: "wakeTime (NEW)", engine: "push schedule for the morning agenda", plate: "Your agenda will be waiting. You never have to ask for it." },
      { id: "sleep", type: "time", title: "What time do you want to be asleep?", min: 0, max: 1425, step: 15, def: 1350, why: "Evening close time; sleep rule.", bhpc: "A: sleep target; F: sleep rules", field: "sleepTime (NEW)", engine: "end-of-day prompt time, boundary checks", plate: "APM protects your sleep from late plans." },
      { id: "fixed", type: "multi", title: "What is fixed in your day?", options: [["school_run", "School run / pickup"], ["commute", "Commute"], ["work_hours", "Set work hours"], ["caregiving", "Caregiving shift"], ["training", "Training session"], ["classes", "Classes"], ["worship", "Worship"], ["none", "Nothing fixed"]], minPick: 1, exclusive: "none", why: "Fixed commitments the plan must route around.", bhpc: "A: fixed daily commitments", field: "fixedCommitments[] (NEW)", engine: "buildDailyPlan (blocked time)", plate: "APM sizes your day around these. Connect your calendar and it plans around their exact times." },
      { id: "travel", type: "single", title: "How often do you travel?", options: [["rarely", "Rarely"], ["monthly", "About monthly"], ["weekly", "Most weeks"], ["constantly", "Constantly"]], why: "Travel days run lighter.", bhpc: "A: travel patterns", field: "travelPattern (NEW)", engine: "availability.restDays on travel days", plate: "Travel days shrink automatically. No guilt." },
      { id: "minutes", type: "slider", title: "On a normal day, how many minutes can your #1 goal get?", min: 10, max: 240, step: 5, def: 45, unit: "min", why: "Caps daily actions to real time.", bhpc: "Prompt #3 constraints: hours available", field: "availability.defaultMinutes", engine: "generateGoalPlan (capMinutes)", plate: "APM never hands you more than fits." }
    ]
  },
  {
    id: "s4",
    kind: "questions",
    name: "What knocks you off course",
    intro: "No judgment. This is how APM catches you.",
    after: { id: "i3", kind: "laws", title: "It's a continuity problem, not a discipline problem", plate: "Taken off your plate: deciding what to do after a bad day." },
    questions: [
      { id: "patterns", type: "multi", title: "Which of these sound like you?", options: [["perfectionism", "Perfectionism"], ["avoidance", "Avoidance / procrastination"], ["all_or_nothing", "All-or-nothing"], ["shame", "Shame spiral after a miss"], ["crash", "Energy crashes"], ["burnout", "Burnout"], ["overcommit", "Overcommitting"], ["quit_after_miss", "Quitting after a miss"], ["new_system", "Rebuilding my system again"], ["pivot", "Pivoting too early"], ["renegotiate", "Changing the plan mid-day"], ["scroll", "Phone / scrolling"]], optional: true, why: "Drives Track recommendations and coaching focus.", bhpc: "E: failure modes, perfectionism, avoidance, shame, energy crash", field: "failurePatterns[]", engine: "recommendTrackKeys(failurePatterns)", plate: "APM watches for these so you don't have to police yourself." },
      { id: "after_miss", type: "single", title: "When you miss a day, what usually happens next?", options: [["bounce", "I bounce back the next day"], ["two_three", "I lose 2 or 3 days"], ["week", "I lose a week or more"], ["quit", "I usually quit"]], why: "How hard Never Miss Twice and Recovery must work.", bhpc: "II Law 1 Never Miss Twice; VI Continuity guarantee", field: "missPattern (NEW)", engine: "shouldForceRecovery, resilience Track", plate: "After a miss, APM shrinks the next day for you. No catch-up." },
      { id: "energy", type: "single", title: "When is your energy lowest?", options: [["morning", "Morning"], ["afternoon", "Early afternoon"], ["evening", "Evening"], ["unpredictable", "Unpredictable"]], why: "Hard work goes where energy is.", bhpc: "E: energy crash patterns; VII Energy match", field: "energyDip (NEW)", engine: "buildDailyPlan ordering", plate: "Hard tasks land when you're strongest. APM does the sorting." }
    ]
  },
  { id: "express", kind: "express", name: "Quick start or full setup", questions: [] },
  {
    id: "s5",
    kind: "questions",
    name: "Body",
    intro: "Behavior only. APM never gives diet or medical advice.",
    questions: [
      { id: "core_pillars", type: "multi", title: "APM looks after your Mind, Body and Spirit by default. Keep all three?", note: "Mind holds work, money, learning and focus. Body holds movement, food and sleep. Spirit holds faith, stillness and family. Untick one to switch it off.", options: [["mind", "Mind"], ["body", "Body"], ["spirit", "Spirit"]], optional: true, prefill: "core", why: "Owner default (7 Oct 2026): every OS starts with Mind, Body and Spirit pillars unless the user steers away.", bhpc: "F/H: body + spirit pillars; owner default", field: "pillars.mind/body/spirit enabled", engine: "pillar proposal", plate: "The basics are covered without you deciding to cover them." },
      { id: "move", type: "multi", title: "What movement would you actually do?", options: [["walk", "Walking"], ["gym", "Gym"], ["home", "Home workouts / YouTube"], ["trainer", "Trainer"], ["run", "Running"], ["sport", "A sport"], ["yoga", "Yoga / Pilates"], ["none_yet", "Nothing yet"]], minPick: 1, exclusive: "none_yet", gate: (a, h) => h.bodyOn(a), why: "Plan uses what you will really do.", bhpc: "F: movement options; N3: trainer or YouTube?", field: "bodyContext.movement[]", engine: "generateGoalPlan (body actions)", plate: "APM picks the workout; you just show up." },
      { id: "workout_days", type: "slider", title: "How many days a week can you move?", min: 0, max: 7, step: 1, def: 3, unit: "days", gate: (a, h) => h.bodyOn(a), why: "Heavy vs rest days for the body pillar.", bhpc: "N3: heavy lifting vs rest days", field: "bodyContext.daysPerWeek", engine: "generateGoalPlan cadence", plate: "Rest days are planned too, so they never feel like failure." },
      { id: "food", type: "multi", title: "Which of these happen a lot?", note: "No judgment. APM picks one small habit to start with.", options: [["skip_breakfast", "I skip breakfast"], ["late_eating", "Late-night eating"], ["takeout", "A lot of takeout"], ["water", "I don't drink enough water"], ["fine", "Mostly fine"]], minPick: 1, exclusive: "fine", gate: (a, h) => h.bodyOn(a), why: "Small behavior targets, not a diet.", bhpc: "F: diet + hydration", field: "bodyContext.food[]", engine: "body_foundation Track rules", plate: "One small food habit at a time. APM picks which." },
      { id: "weight_now", type: "slider", title: "What is your current weight?", note: "Optional. Only used to keep the pace safe. Never shown on Today, never shared.", min: 70, max: 700, step: 1, unit: "lb", optional: true, typed: true, gate: (a, h) => h.any(a, "weight") && a.goal === "lose_weight", why: "Safe-pace ceiling.", bhpc: "App Body Foundation Track (docs/32)", field: "BodyContext.currentWeight, unit", engine: "generateGoalPlan (safe pace)", plate: "APM keeps the pace safe, so you never crash-diet." },
      { id: "weigh_in", type: "single", title: "How often do you want to weigh in?", options: [["weekly", "Weekly"], ["biweekly", "Every 2 weeks"], ["none", "Never, track habits only"]], gate: (a, h) => h.any(a, "weight"), why: "The app never insists on daily weighing.", bhpc: "App Body Foundation Track", field: "BodyContext.weighInCadence", engine: "supplyDailyActions", plate: "No daily scale stress." },
      { id: "health_routine", type: "yesno", title: "Do you have a daily health routine to remember (vitamins, medication, physio)?", gate: (a, h) => h.bodyOn(a), why: "A reminder only. APM never stores medication names.", bhpc: "F: supplements", field: "healthRoutineReminder (NEW)", engine: "life-area health routines", plate: "You stop remembering it. APM reminds you." }
    ]
  },
  {
    id: "s6",
    kind: "questions",
    name: "Work & money",
    intro: "So APM knows what counts as real work.",
    gate: (a, h) => h.any(a, "founder", "operator", "wealth", "creator", "transition"),
    questions: [
      { id: "income", type: "multi", title: "Where does your income come from?", options: [["salary", "A salary"], ["business", "My own business"], ["freelance", "Freelance / consulting"], ["investments", "Investments"], ["side", "A side project"], ["none", "No income right now"]], minPick: 1, exclusive: "none", why: "Income streams.", bhpc: "G: income streams", field: "workMoneyContext.streams[]", engine: "pillar proposal (wealth/execution)", plate: "APM keeps each income stream in its lane." },
      { id: "income_rank", type: "rank", title: "Tap them in order of priority.", options: "fromIncome", gate: (a) => arr(a, "income").filter((x) => x !== "none").length > 1, why: "Priority order between streams.", bhpc: "G: priority order", field: "workMoneyContext.priority[]", engine: "arbitrateForeground (background order)", plate: 'APM settles the "which first?" question for good.' },
      { id: "separation", type: "single", title: "How should side work fit around primary work?", options: [["after", "Only after primary work is done"], ["days", "On fixed days only"], ["none", "No rule yet; suggest one"]], gate: (a) => arr(a, "income").filter((x) => x !== "none").length > 1, why: "Separation of primary vs side projects.", bhpc: "G: separation of primary work vs side projects", field: "hardBoundaries[] (+rule)", engine: "track-rules boundary flags", plate: "The side project gets its time without the job slipping." },
      { id: "real_work", type: "multi", title: "What counts as REAL work for you?", options: [["selling", "Selling / revenue conversations"], ["shipping", "Shipping the product or deliverable"], ["deep", "Deep thinking work"], ["hiring", "Hiring"], ["fundraising", "Fundraising"], ["clients", "Client delivery"], ["visible", "Visible results for my boss"], ["money_moves", "Money moves (saving, paying down)"]], minPick: 1, gate: (a, h) => h.any(a, "founder", "operator", "creator"), why: "The agenda is built from real work only.", bhpc: "G: real work vs fake work; VI Invalid agenda clause", field: "realWork[] (NEW)", engine: "buildDailyPlan, executableActionProblem", plate: "Your agenda only contains work that moves the needle." },
      { id: "fake_work", type: "multi", title: "And what is FAKE work that feels productive?", options: [["inbox", "Inbox zero"], ["tools", "Reorganizing tools / systems"], ["meetings", "Meetings with no decision"], ["research", "Research rabbit holes"], ["social", "Social media"], ["planning", "Re-planning"]], optional: true, gate: (a, h) => h.any(a, "founder", "operator", "creator"), why: "Flags busywork in the agenda and in coaching.", bhpc: "G: fake work; II Law 4", field: "fakeWork[] (NEW)", engine: "Operator Discipline track flags", plate: "APM calls out busywork so you don't have to." },
      { id: "money_state", type: "multi", title: "Which are true today?", options: [["cc_debt", "I carry credit-card debt"], ["no_buffer", "Under 1 month of savings"], ["auto_save", "I save automatically"], ["invest", "I invest regularly"], ["unknown_spend", "I'm not sure what I spend"]], optional: true, gate: (a, h) => h.any(a, "wealth", "transition"), why: "Buffer before bets; debt order.", bhpc: "App Wealth Foundation Track (docs/32)", field: "wealthContext (NEW)", engine: "wealth_foundation rules, bufferMet", plate: "APM puts money moves in the right order for you." },
      { id: "equity", type: "yesno", title: "Do you own a business or hold equity?", gate: (a, h) => h.any(a, "founder", "operator"), why: "Billionaire High Performance Coach Track only fits ownership games.", bhpc: 'Appendix A Track 1 "When to activate"', field: "ownership (NEW)", engine: "recommendTrackKeys (business marker)", plate: "You only get the filters that fit your game." },
      { id: "career_lever", type: "multi", title: "What would move you up fastest?", options: [["visibility", "Visibility with leaders"], ["scope", "Bigger scope"], ["skills", "A new skill"], ["sponsor", "A sponsor"], ["results", "Measurable results"]], optional: true, gate: (a, h) => h.any(a, "operator"), why: "Operator persona focus (Career Capital gap).", bhpc: "docs/32 Operator gap", field: "careerLevers[] (NEW)", engine: "Radar career pattern", plate: "APM keeps your career moves on the calendar." }
    ]
  },
  {
    id: "s7",
    kind: "questions",
    name: "Home front",
    intro: "Family time gets defended like the biggest meeting of the week.",
    gate: (a, h) => h.any(a, "parent"),
    questions: [
      { id: "dependents", type: "multi", title: "Who depends on you?", options: [["baby", "A baby"], ["toddler", "A toddler"], ["school", "School-age kids"], ["teen", "Teens"], ["elder", "An ageing parent"], ["other", "Another adult"]], minPick: 1, why: "Shapes family logistics.", bhpc: "App Home Front Track (docs/32)", field: "familyContext.dependents[] (NEW)", engine: "home_front rules", plate: "APM tracks the family logistics, not you." },
      { id: "protected", type: "multi", title: "Which family moments are protected?", options: [["school_run", "School run"], ["dinner", "Dinner"], ["bedtime", "Bedtime"], ["weekend_am", "Weekend mornings"], ["activities", "Their sports / activities"], ["date", "Date night"]], minPick: 1, why: "Protected touchpoints are scheduled first.", bhpc: "App Home Front Track; D red lines", field: "familyContext.protected[] (NEW)", engine: "track-rules HOME_TOUCHPOINT", plate: "These get booked first. Work fits around them." },
      { id: "shared", type: "single", title: "Who shares the load?", options: [["partner", "A partner shares it"], ["me", "Mostly me"], ["coparent", "A co-parent"], ["help", "Paid or family help"]], why: "Capacity on hard days.", bhpc: "E: constraints", field: "familyContext.shared (NEW)", engine: "MVD sizing", plate: "APM sizes your day to the help you actually have." }
    ]
  },
  {
    id: "s8",
    kind: "questions",
    name: "Mind",
    intro: "APM supplies the prompt, the pages and the plan. You never design a practice.",
    questions: [
      { id: "practices", type: "multi", title: "Which practices matter to you?", options: [["prayer", "Prayer"], ["meditation", "Meditation"], ["journaling", "Journaling"], ["gratitude", "Gratitude"], ["reading", "Reading"], ["therapy", "Therapy sessions"], ["none", "None right now"]], minPick: 1, exclusive: "none", why: "Spirit pillar content.", bhpc: "H: practices", field: "mindSpiritLearningContext.practices[]", engine: "pillar proposal (spirit)", plate: "APM makes room for these without you guarding the time." },
      { id: "practice_cadence", type: "single", title: "How often?", options: [["daily", "Daily"], ["few", "A few times a week"], ["weekly", "Weekly"]], gate: (a) => arr(a, "practices").length > 0 && !arr(a, "practices").includes("none"), recommended: () => "daily", why: "Cadence.", bhpc: "H: cadence", field: "mindSpiritLearningContext.cadence", engine: "recurrence", plate: "It repeats on its own." },
      { id: "learning", type: "single", title: "What do you most want to learn this season?", options: [["leadership", "Leadership"], ["money", "Money / investing"], ["health", "Health"], ["craft", "A craft or skill"], ["faith", "Faith"], ["parenting", "Parenting"], ["none", "Nothing right now"]], why: "Learning priority.", bhpc: "H: learning priorities", field: "mindSpiritLearningContext.learning", engine: "pillar proposal", plate: "APM picks the next thing to learn, so you don't browse for it." },
      { id: "modality", type: "single", title: "How do you learn best?", options: [["read", "Reading"], ["audio", "Audio"], ["video", "Video"], ["doing", "By doing"], ["course", "A structured course"]], gate: (a) => typeof a.learning === "string" && a.learning !== "none", why: "Preferred learning modality.", bhpc: "H: preferred modality", field: "mindSpiritLearningContext.modality", engine: "action wording", plate: "Learning steps come in the format you'll actually use." }
    ]
  },
  {
    id: "s8b",
    kind: "questions",
    name: "Spirit",
    intro: "One tap. APM writes the daily action for each one.",
    gate: (a, h) => h.pillarOn(a, "spirit"),
    questions: [
      { id: "spirit", type: "multi", title: "What feeds your spirit?", note: "Faith wording is used only if you pick Faith.", options: [["faith", "Faith: prayer, scripture, worship, community"], ["meditation", "Meditation or mindfulness"], ["gratitude", "Gratitude"], ["nature", "Nature and stillness"], ["service", "Service and giving"], ["none", "Nothing right now"]], minPick: 1, exclusive: "none", essential: true, prefill: "spirit", why: "Spirit pillar content: each choice becomes one generated daily action, a cadence and a floor.", bhpc: "H: practices (spirit)", field: "spiritPractices[]", engine: "generatePractices, pillar proposal (spirit)", plate: "APM turns each one into one small daily action, with the words written for you." }
    ]
  },
  {
    id: "s9",
    kind: "questions",
    name: "Your week",
    intro: "Tap days. APM shapes the week around them.",
    after: { id: "i4", kind: "week", title: "Your week is mapped", plate: "Taken off your plate: fitting it all into the week." },
    questions: [
      { id: "heavy", type: "weekdays", title: "Which days can be heavy?", options: [["Mon", "Mon"], ["Tue", "Tue"], ["Wed", "Wed"], ["Thu", "Thu"], ["Fri", "Fri"], ["Sat", "Sat"], ["Sun", "Sun"]], optional: true, why: "Heavy days carry the hardest work.", bhpc: "I: heavy days", field: "weeklyCadence.heavyDays[]", engine: "availability.minutesByWeekday", plate: "Big tasks land on big days automatically." },
      { id: "light", type: "weekdays", title: "Which days should be light?", options: [["Mon", "Mon"], ["Tue", "Tue"], ["Wed", "Wed"], ["Thu", "Thu"], ["Fri", "Fri"], ["Sat", "Sat"], ["Sun", "Sun"]], optional: true, why: "Light days run near MVD scope.", bhpc: "I: light days", field: "weeklyCadence.lightDays[]", engine: "availability.restDays", plate: "Light days stay light. You won't be talked into more." },
      { id: "review", type: "single", title: "Which day is your weekly review?", options: [["Mon", "Mon"], ["Tue", "Tue"], ["Wed", "Wed"], ["Thu", "Thu"], ["Fri", "Fri"], ["Sat", "Sat"], ["Sun", "Sun"]], recommended: () => "Sun", why: "Weekly debrief day.", bhpc: "I: review day; Prompt #7 weekly debrief", field: "weeklyCadence.reviewDay", engine: "weekly review workflow", plate: "The review shows up on its own, already filled in." },
      { id: "recovery", type: "single", title: "Do you want a standing recovery day?", options: [["none", "No"], ["Mon", "Mon"], ["Tue", "Tue"], ["Wed", "Wed"], ["Thu", "Thu"], ["Fri", "Fri"], ["Sat", "Sat"], ["Sun", "Sun"]], recommended: () => "none", why: "Planned recovery.", bhpc: "I: recovery day; Mode 4 Recovery", field: "weeklyCadence.recoveryDay", engine: "resolveRuntimeMode (recovery)", plate: "Rest is scheduled, so it never feels like falling behind." },
      { id: "sched", type: "single", title: "How should your day be laid out?", options: [["strict_blocks", "Strict time blocks (9:00 to 10:00)"], ["loose_dayparts", "Loose: morning / afternoon / evening"], ["ordered_stack", "Just an ordered list"]], recommended: () => "loose_dayparts", why: "Agenda format.", bhpc: "N1: strict blocks vs loose routines vs ordered stack", field: "schedulingPreference", engine: "buildDailyPlan format", plate: "Your day arrives in the shape your brain likes." }
    ]
  },
  {
    id: "s10",
    kind: "questions",
    name: "What matters most",
    intro: "The big picture, and the lines APM should hold.",
    questions: [
      { id: "northstar", type: "single", title: "What is this all for, long term?", options: [["freedom", "Financial freedom"], ["lasting", "Building something that lasts"], ["healthy", "A healthy body for life"], ["present", "Being present for my family"], ["top", "The top of my field"], ["mastery", "Mastery of a craft"], ["peace", "Stability and peace"]], why: "North Star filters every later decision.", bhpc: "B: #1 multi-year outcome", field: "northStar", engine: "reveal + Track filters", plate: "APM keeps the big picture in view, so you don't have to." },
      { id: "horizon", type: "single", title: "Over roughly what horizon?", options: [["1", "1 year"], ["3", "3 years"], ["5", "5 years"], ["10", "10 years"]], recommended: () => "3", why: "Long-horizon thinking (Strategic Patience).", bhpc: "B: multi-year horizon", field: "northStarHorizon (NEW)", engine: "strategic_patience filters", plate: "APM stops short-term noise from changing the plan." },
      { id: "secondary", type: "multi", title: "What else needs to stay on track in the background?", options: [["health", "Health"], ["money", "Money"], ["business", "Business / career"], ["relationships", "Relationships"], ["family", "Family / home"], ["learning", "Learning"], ["faith", "Faith / spirit"], ["identity", "Confidence / identity"]], optional: true, why: "Background pillars get maintenance, not advancement.", bhpc: "B: secondary outcomes across health, money, identity, business, relationships, learning", field: "secondaryGoals[] (NEW)", engine: "pillar proposal; arbitrateForeground candidates", plate: "The background is maintained for you. Nothing silently collapses." },
      { id: "values", type: "multi", title: "Pick up to 5 values APM should protect.", options: [["integrity", "Integrity"], ["family", "Family"], ["freedom", "Freedom"], ["health", "Health"], ["faith", "Faith"], ["mastery", "Mastery"], ["excellence", "Excellence"], ["service", "Service"], ["wealth", "Wealth"], ["peace", "Peace"], ["courage", "Courage"], ["loyalty", "Loyalty"]], maxPick: 5, optional: true, why: "Values filter coaching and arbitration.", bhpc: "D: core values", field: "values[]", engine: "coaching context (Life Graph)", plate: "APM checks plans against your values for you." },
      { id: "lines", type: "multi", title: "Which lines should APM hold for you?", note: "Pre-ticked from what you already told us. Untick anything that is wrong.", options: [["dinner", "Family dinner"], ["sleep", "Sleep 7+ hours"], ["sabbath", "A weekly day of rest"], ["pickup", "Never miss pickup"], ["no_debt", "No new debt for wants"], ["workout", "My workouts"], ["worship", "Worship"], ["date", "Date night"], ["no_side_weekdays", "No side projects on weekdays"], ["no_screens_8", "No screens after 8 PM"], ["weekends_family", "Weekends are for family"], ["no_meet_10", "No meetings before 10"], ["no_work_7", "No work after 7 PM"], ["phone_bedroom", "Phone out of the bedroom"]], optional: true, prefill: "lines", why: "Red lines and hard scheduling boundaries in one list (was two questions).", bhpc: "D: red lines; N2: hard boundaries", field: "nonNegotiables[] + hardBoundaries[]", engine: "track-rules, Radar conflicts, buildDailyPlan, canMiddayReplan", plate: "APM flags anything that crosses these before it happens. You stop negotiating with yourself." }
    ]
  },
  {
    id: "s11",
    kind: "questions",
    name: "How APM coaches you",
    intro: "You stay in charge. APM adapts its voice.",
    questions: [
      { id: "tone", type: "single", title: "How hard do you want to be pushed?", options: [["gentle", "Gentle and supportive"], ["direct", "Calm and direct"], ["high_pressure", "High-Pressure Coaching: push me hard when I am stuck or avoiding"]], essential: true, recommended: (a, h) => h.tough(a) || arr(a, "patterns").some((p) => p === "burnout" || p === "shame") ? "gentle" : "direct", why: "Tone + firmness. Never pre-selected: she picks (BHPC User Authority; owner review 14 Nov 2026). Gentle is recommended after burnout, a shame spiral, load 8+ or a recovering season.", bhpc: "K: tone, firmness level; Mode 1 High-Pressure; User Authority", field: "coachingStyle.firmness", engine: "coaching state machine slot tone", plate: "You get the coach you respond to, without asking each time." },
      { id: "helps", type: "multi", title: "What language helps you?", options: [["short", "Short and clear"], ["numbers", "Numbers and data"], ["faith", "Faith language welcome"], ["sports", "Sports metaphors"], ["why", "Remind me why"], ["next", "Just tell me what's next"]], optional: true, why: "Language that helps.", bhpc: "K: language that helps", field: "coachingStyle.helps[] (NEW)", engine: "coaching slot rephrase context", plate: "Every message is written your way." },
      { id: "triggers", type: "multi", title: "What language turns you off?", options: [["hustle", "Hustle talk"], ["guilt", 'Guilt / "you should"'], ["toxic_pos", "Toxic positivity"], ["swearing", "Swearing"], ["diet", "Diet talk"], ["compare", "Comparing me to others"]], optional: true, why: "Language that triggers is banned in every slot.", bhpc: "K: language that triggers", field: "coachingStyle.avoid[] (NEW)", engine: "coaching slot guard", plate: "APM never says these to you." },
      { id: "start", type: "single", title: "How should your day start?", options: [["guided", "Guided Start: see the whole day, begin with the first step"], ["hard", "Hard Start: only the first step until I confirm it"]], recommended: () => "guided", why: "Accountability choice 1.", bhpc: "L1: Hard Start or Guided Start", field: "accountability.dayStart", engine: "Today gating", plate: "The morning starts itself. No deciding where to begin." },
      { id: "scoring", type: "single", title: "How should days be scored?", options: [["pillar", "Hit / Partial / Miss per pillar"], ["showed_up", 'Just "did I show up"'], ["off", "No scoring"]], recommended: () => "pillar", why: "Scoring method.", bhpc: "J: scoring method", field: "scoringConfig", engine: "scoreDay", plate: "APM keeps score so you don't replay the day in your head." },
      { id: "day_counts", type: "single", title: "What makes a day count?", options: [["critical", "My critical pillars got done"], ["one", "One meaningful action happened"], ["foreground", "My #1 goal moved"]], gate: (a) => a.scoring !== "off", recommended: () => "critical", why: "Day verdict rule.", bhpc: "J: what makes a day count", field: "scoringConfig.dayCounts (NEW)", engine: "scoreDay verdict", plate: "The finish line is set in advance. No moving goalposts." },
      { id: "floors", type: "multi", title: "On a 2-out-of-10 day, what is the smallest thing that still counts?", options: "floorOptions", minPick: 1, maxPick: 3, essential: true, prefill: "floors", why: "Minimum floors for the MVD.", bhpc: "L3: minimum floors; II Law 6 MVD", field: "minimumFloors{pillar}", engine: "selectMinimumViableAction, generateGoalPlan (userFloorMvd)", plate: "Bad days already have a plan. One small thing, then rest." },
      { id: "reminder", type: "yesno", title: "Nudge me if I go 7 days without coaching?", why: "Coaching reminder; never blocks execution.", bhpc: "L4: coaching reminder", field: "accountability.coachingReminderAfterDays", engine: "push evaluation", plate: "You never have to remember to check in." }
    ]
  },
  {
    id: "s12",
    kind: "questions",
    name: "Your morning launch",
    intro: "Up to 5 physical steps that start the day for you.",
    after: { id: "i5", kind: "morning", title: "Your Morning Sequence", plate: "Taken off your plate: how to start the day." },
    questions: [
      { id: "bed", type: "single", title: "Is getting out of bed hard for you?", options: [["yes", "Yes"], ["sometimes", "Sometimes"], ["no", "No"]], essential: true, why: "Yes or Sometimes adds a ready-made 10-minute Pilates-style mobility routine done in bed as step 1 of the morning (owner, 7 Oct 2026).", bhpc: "M1 + M2 (in-bed movement)", field: "morningSequence (design input)", engine: "normalizeMorningSequence", plate: "You don't design a routine or argue with yourself about getting up. The first 10 minutes happen lying down." },
      { id: "launch", type: "single", title: "Pick your morning launch.", options: [["quick", "Quick: glass of water, then my first task"], ["calm", "Calm: feet down, 1 minute of breathing, water, first task"], ["faith", "Faith: 1 minute of prayer, water, first task"], ["custom", "Build my own (5 quick taps)"]], essential: true, recommended: () => "calm", why: "Three ready-made BHPC Morning Sequences; M1 to M5 only for people who want to design their own.", bhpc: "M1 to M5 (preset); IV Step 5D", field: "morningSequence[\u22645]", engine: "normalizeMorningSequence", plate: "Your first minutes are designed for you. No thinking at 6 AM." },
      { id: "bed_move", type: "single", title: "Would 30 to 60 seconds of movement in bed help? Pick one.", options: [["none", "No thanks"], ["shoulder_rolls", "Shoulder rolls"], ["leg_raises", "Leg raises"], ["twists", "Seated twists"], ["feet_floor", "Feet to the floor"]], gate: (a) => a.launch === "custom" && a.bed === "no", why: "In-bed wake-up movement.", bhpc: "M2", field: "morningSequence[step]", engine: "normalizeMorningSequence", plate: "Your body gets moving before your brain argues." },
      { id: "mental", type: "single", title: "How do you want to start mentally?", options: [["silence", "Silence"], ["breathing", "Breathing"], ["gratitude", "Gratitude"], ["prayer", "Prayer"], ["visualization", "Visualization"]], gate: (a) => a.launch === "custom", why: "Mental start.", bhpc: "M3", field: "morningSequence[step]", engine: "normalizeMorningSequence", plate: "Your mind has one job for one minute." },
      { id: "where", type: "single", title: "Where should that happen?", options: [["bed", "In bed"], ["sitting", "Sitting up"], ["standing", "After standing"]], gate: (a) => a.launch === "custom", why: "Placement in sequence.", bhpc: "M4", field: "morningSequence order", engine: "normalizeMorningSequence", plate: "The order is set. No thinking at 6 AM." },
      { id: "start_action", type: "single", title: "What makes the day feel officially started?", options: [["water", "Drink water"], ["sunlight", "Sunlight"], ["coffee", "Coffee"], ["laptop", "Open the laptop"], ["outside", "Step outside"], ["journal", "One-line journal"]], gate: (a) => a.launch === "custom", why: "The physical start signal.", bhpc: "M5", field: "morningSequence[last]", engine: "normalizeMorningSequence (max 5)", plate: "One action flips the switch. APM reminds you which." },
      { id: "trigger", type: "single", title: "When should your agenda arrive?", options: [["wake", "The moment I wake up"], ["wake15", "15 minutes after I wake"], ["wake30", "30 minutes after I wake"]], essential: true, recommended: () => "wake15", why: "Automated morning trigger (never rely on memory).", bhpc: "IV Step 5D: automate the morning trigger", field: "morningTriggerTime (NEW) + push permission", engine: "push registration/evaluation", plate: "You never ask for your agenda again. It comes to you." }
    ]
  },
  {
    id: "s13",
    kind: "questions",
    name: "Anything else",
    intro: "The only typing in the whole setup, and it's optional.",
    questions: [
      { id: "catchall", type: "text", title: "Anything else on your mind? Dump it here.", optional: true, why: "Catch-all: anything a closed question missed.", bhpc: 'Prompt #1 "specific concerns or constraints" after each category', field: "catchAll (NEW, untrusted text)", engine: "intake_profile_synthesis (LLM, via Privacy Gateway)", plate: "Whatever you type here, APM sorts. You don't have to organize it." }
    ]
  }
];

// src/intake/healthData.ts
var CONSUMER_HEALTH_POLICY_VERSION = "2026-10-08";
var HEALTH_DATA_QUESTION_IDS = [
  "move",
  "workout_days",
  "food",
  "weight_now",
  "weigh_in",
  "clinician_flag",
  "clinician_sup",
  "health_routine",
  "bed",
  "bed_move",
  "load"
];
var HEALTH_DATA_GAME_IDS = ["weight"];
var HEALTH_DATA_GOAL_IDS = [...GOAL_TEMPLATES.weight.map((goal) => goal.id), "return_injury"];
var HEALTH_CONSENT_ANSWER_KEY = "_health";
function healthConsentGiven(a) {
  return a[HEALTH_CONSENT_ANSWER_KEY] === "yes";
}
function isHealthQuestion(id) {
  return HEALTH_DATA_QUESTION_IDS.includes(id);
}
function withoutHealthAnswers(answers) {
  const out = { ...answers };
  for (const id of HEALTH_DATA_QUESTION_IDS) delete out[id];
  if (Array.isArray(out.games)) out.games = out.games.filter((game) => !HEALTH_DATA_GAME_IDS.includes(game));
  if (typeof out.foreground === "string" && HEALTH_DATA_GAME_IDS.includes(out.foreground)) delete out.foreground;
  if (typeof out.goal === "string" && HEALTH_DATA_GOAL_IDS.includes(out.goal)) {
    delete out.goal;
    delete out.goal_size;
  }
  return out;
}

// src/intake/engine.ts
var arr2 = (a, id) => Array.isArray(a[id]) ? a[id] : [];
var str = (a, id) => typeof a[id] === "string" ? a[id] : void 0;
var num = (a, id) => typeof a[id] === "number" ? a[id] : void 0;
var gameIds = (a) => arr2(a, "games");
function foregroundGame(a) {
  return str(a, "foreground") ?? gameIds(a)[0] ?? "founder";
}
function goalTemplates(a) {
  return GOAL_TEMPLATES[foregroundGame(a)] ?? GOAL_TEMPLATES.founder;
}
function chosenGoal(a) {
  return goalTemplates(a).find((goal) => goal.id === a.goal);
}
function pillarOn(a, pillar) {
  return Array.isArray(a.core_pillars) ? a.core_pillars.includes(pillar) : true;
}
var helpers = {
  any: (a, ...games) => gameIds(a).some((game) => games.includes(game)),
  goalHasSize: (a) => Boolean(chosenGoal(a)?.size),
  bodyOn: (a) => gameIds(a).some((game) => game === "weight" || game === "athlete") || pillarOn(a, "body"),
  pillarOn,
  // An untouched load slider is no answer (owner review 14 Nov 2026): never a 7 she did not choose.
  tough: (a) => (num(a, "load") ?? 0) >= 8 || ["recovering", "rebuilding"].includes(str(a, "season") ?? "")
};
var ALL_QUESTIONS = SECTIONS.flatMap((section) => section.questions);
var OTHER_OPTION = "other";
var OTHER_LABEL = "Something else";
var OWN_GOAL_STEPS = ["Write down what done looks like", "Book 30 minutes for it this week", "Tell one person about it"];
function otherText(question, a) {
  if (!question.other) return void 0;
  const text2 = a[question.other];
  return typeof text2 === "string" && text2.trim() ? text2.trim().slice(0, 120) : void 0;
}
function skippable(question) {
  return question.optional === true || question.type === "slider" || question.type === "time";
}
var SECONDS_PER_QUESTION = 10;
function setupMinutes(questions) {
  return Math.max(1, Math.round(questions * SECONDS_PER_QUESTION / 60));
}
function daysUntil(to, from) {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 864e5);
}
function deadlineWindowFor(date, today) {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return void 0;
  const days = daysUntil(date, today);
  if (!Number.isFinite(days) || days < 0) return void 0;
  return days <= 7 ? "week" : days <= 31 ? "month" : "quarter";
}
function questionById(id) {
  return ALL_QUESTIONS.find((q) => q.id === id);
}
var gameLabel = (game) => GAMES.find(([key]) => key === game)?.[1] ?? game;
var REVEAL_SCREENS = [
  { id: "building", kind: "building", label: "Building your OS" },
  { id: "summary", kind: "summary", label: "Your operating system" },
  { id: "r1", kind: "detail", label: "Your pillars", detail: true },
  { id: "r2", kind: "detail", label: "Your foreground", detail: true },
  { id: "r3", kind: "detail", label: "Your Tracks", detail: true },
  { id: "r4", kind: "detail", label: "Your operating rules", detail: true },
  { id: "r5", kind: "detail", label: "Your morning", detail: true },
  { id: "r6", kind: "detail", label: "Your first 7 days", detail: true },
  // The paywall: the existing Phase D plan screen, after the summary, before Day 1.
  { id: "plan", kind: "plan", label: "Choose your plan" }
];
var SCREEN_PLATES = {
  welcome: "Your brain stops holding every project, role, rule and restart alone.",
  acct: "So nothing you've told APM is lost.",
  express: "You decide how much setup today. Nothing you skip is lost; it waits on Today.",
  building: "Taken off your plate: designing your own system.",
  summary: "Built from your answers. Change anything with one tap, then start.",
  r1: "You maintain the background. APM makes sure nothing silently collapses.",
  r2: "One priority gets your best energy. The rest is maintenance, already scheduled.",
  r3: "These filters run in the background. You never have to remember them.",
  r4: "The rules are set while your mind is clear, so you don't renegotiate them at 2 PM.",
  r5: "Your agenda comes to you. You never have to ask for it.",
  r6: "Week 1 has one job: show up. APM handles the rest.",
  plan: "Every tier lifts load. Higher tiers lift more.",
  today: "Do only the first item. Then stop. This is relief, not productivity."
};
var CARRY_DO = {
  deadlines: ["Deadlines", "Radar counts down each date and warns you a week out.", "chief_of_staff"],
  money: ["Money worries", "One money move a week, in the right order: buffer, then debt, then investing.", "chief_of_staff"],
  family_logistics: ["Family logistics", "Protected family moments are booked before work.", "chief_of_staff"],
  health: ["Health goals", "One small body step a day at a safe pace.", "chief_of_staff"],
  replies: ["Messages I owe", "Radar lists who is waiting on you once you connect email (offered on Day 2). Higher plans draft the replies.", "chief_of_staff", "email"],
  big_decision: ["A big decision", "Parked on Radar with a decide-by date, so it stops looping.", "chief_of_staff"],
  too_many: ["Too many projects", "One foreground. Everything else is parked or maintained, in writing.", "chief_of_staff"],
  restarting: ["Restarting (again)", "No catch-up, ever. A miss shrinks the next day instead of resetting you.", "chief_of_staff"],
  appointments: ["Appointments and forms", "Tracked and prepared ahead of time.", "life_os"],
  bills: ["Bills and renewals", "Due dates and renewals watched; price rises flagged.", "life_os"]
};
function registry(a, mode = str(a, "mode")) {
  const out = [];
  const quick = mode === "quick";
  let past = false;
  for (const section of SECTIONS) {
    if (section.kind === "account") {
      out.push({ id: "acct", kind: "account", group: "Account", on: true });
      continue;
    }
    if (section.kind === "express") {
      past = true;
      out.push({ id: "express", kind: "express", group: "Choice", on: true });
      continue;
    }
    const sectionOn = section.gate ? section.gate(a, helpers) : true;
    for (const question of section.questions) {
      const on = sectionOn && (question.gate ? question.gate(a, helpers) : true) && (!quick || !past || question.essential === true) && (!isHealthQuestion(question.id) || healthConsentGiven(a));
      out.push({ id: question.id, kind: "question", group: section.name, question, section, on });
    }
    if (section.after) out.push({ id: section.after.id, kind: "interstitial", group: section.name, section, interstitial: section.after, on: false });
  }
  for (const screen of REVEAL_SCREENS) out.push({ id: screen.id, kind: screen.kind, group: "Your OS", on: !screen.detail, detail: screen.detail === true });
  return out;
}
var path = (a, mode) => registry(a, mode).filter((screen) => screen.on);
var questionPath = (a, mode) => path(a, mode).filter((screen) => screen.kind === "question");
function answered(question, a) {
  const value = a[question.id];
  return value !== void 0 && value !== null && value !== "" && !(Array.isArray(value) && value.length === 0);
}
function options(question, a) {
  const source = question.options;
  if (question.id === "games" && Array.isArray(source) && !healthConsentGiven(a)) return source.filter(([v]) => !HEALTH_DATA_GAME_IDS.includes(v)).map(([v, l]) => [v, l]);
  if (Array.isArray(source)) return source.map(([v, l]) => [v, l]);
  if (source === "fromGames") return gameIds(a).map((game) => [game, gameLabel(game)]);
  if (source === "fromIncome") {
    const income = questionById("income").options;
    return arr2(a, "income").filter((x) => x !== "none").map((x) => [x, income.find(([v]) => v === x)?.[1] ?? x]);
  }
  if (source === "goalTemplates") return goalTemplates(a).filter((goal) => healthConsentGiven(a) || !HEALTH_DATA_GOAL_IDS.includes(goal.id)).map((goal) => [goal.id, goal.label]);
  if (source === "goalSteps") return [...a.goal === OTHER_OPTION ? OWN_GOAL_STEPS : (chosenGoal(a) ?? goalTemplates(a)[0]).steps].map((s) => [s, s]);
  if (source === "floorOptions") {
    const out = [];
    for (const key of [...gameIds(a), "_all"]) {
      for (const chip of FLOOR_CHIPS[key] ?? []) if (!out.some(([v]) => v === chip.label)) out.push([chip.label, chip.label]);
    }
    return out;
  }
  return [];
}
function optionLabel(questionId, value, a = {}) {
  const question = questionById(questionId);
  if (!question) return value;
  return options(question, a).find(([v]) => v === value)?.[1] ?? value;
}
function sliderSpec(question, a) {
  if (question.title === "goalSize") {
    const size = chosenGoal(a)?.size ?? { min: 1, max: 10, step: 1, unit: "", def: 5, question: "How big?" };
    return { min: size.min, max: size.max, step: size.step, unit: size.unit, def: size.def, title: size.question };
  }
  if (question.id === "weight_now" && a.weight_unit === "kg") return { min: 30, max: 320, step: 1, unit: "kg", def: 0, title: question.title };
  return { min: question.min ?? 0, max: question.max ?? 10, step: question.step ?? 1, unit: question.unit ?? "", def: question.def ?? question.min ?? 0, title: question.title, lo: question.lo, hi: question.hi };
}
function questionTitle(question, a) {
  return question.title === "goalSize" ? sliderSpec(question, a).title : question.title;
}
function requiredOk(question, a) {
  if (question.other && (a[question.id] === OTHER_OPTION || arr2(a, question.id).includes(OTHER_OPTION)) && !otherText(question, a)) return false;
  if (question.optional) return true;
  if (question.type === "slider" || question.type === "time") return true;
  if (question.type === "rank") return arr2(a, question.id).length === options(question, a).length;
  if (question.type === "multi" || question.type === "weekdays") return arr2(a, question.id).length >= (question.minPick ?? 1);
  return answered(question, a);
}
function requiredReason(question, a) {
  if (requiredOk(question, a)) return void 0;
  if (question.other && (a[question.id] === OTHER_OPTION || arr2(a, question.id).includes(OTHER_OPTION)) && !otherText(question, a)) return "Type it in a few words, or pick another.";
  return question.type === "rank" ? "Tap every item to set the order." : "Answer this one to continue.";
}
function recommendedValue(question, a) {
  return question.recommended?.(a, helpers);
}
function toggleOption(question, a, value) {
  let selected = [...arr2(a, question.id)];
  if (selected.includes(value)) return selected.filter((x) => x !== value);
  if (question.exclusive && value === question.exclusive) return [value];
  selected = selected.filter((x) => x !== question.exclusive);
  if (!question.maxPick || selected.length < question.maxPick) selected.push(value);
  return selected;
}
function rankTap(question, a, value) {
  const selected = [...arr2(a, question.id)];
  return selected.includes(value) ? selected : [...selected, value];
}
var NN_KEYS = ["dinner", "sleep", "sabbath", "pickup", "no_debt", "workout", "worship", "date"];
var nonNegotiableLines = (a) => arr2(a, "lines").filter((x) => NN_KEYS.includes(x));
var boundaryLines = (a) => arr2(a, "lines").filter((x) => !NN_KEYS.includes(x));
function prefillFor(question, a) {
  if (!question.prefill || a[question.id] !== void 0) return void 0;
  const mark = (value) => ({ [question.id]: value, [`_pf_${question.id}`]: true });
  if (question.prefill === "core") return mark(["mind", "body", "spirit"]);
  if (question.prefill === "floors") {
    const first = (FLOOR_CHIPS[foregroundGame(a)] ?? FLOOR_CHIPS._all)[0];
    return first ? mark([first.label]) : void 0;
  }
  if (question.prefill === "spirit") {
    const out = [];
    const practices = arr2(a, "practices");
    if (practices.includes("prayer") || arr2(a, "fixed").includes("worship")) out.push("faith");
    if (practices.includes("meditation")) out.push("meditation");
    if (practices.includes("gratitude")) out.push("gratitude");
    return out.length ? mark(out) : void 0;
  }
  if (question.prefill === "lines") {
    const out = [];
    const protectedMoments = arr2(a, "protected");
    const fixed = arr2(a, "fixed");
    if (protectedMoments.includes("dinner")) out.push("dinner");
    if (protectedMoments.includes("date")) out.push("date");
    if (protectedMoments.includes("school_run") || fixed.includes("school_run")) out.push("pickup");
    if (fixed.includes("worship")) out.push("worship");
    if (protectedMoments.includes("weekend_am")) out.push("weekends_family");
    return out.length ? mark(out) : void 0;
  }
  return void 0;
}
function withAnswer(a, id, value) {
  const next = { ...a, [id]: value };
  delete next[`_pf_${id}`];
  return next;
}
function stepScreen(a, current, direction, mode) {
  if (/^r[1-6]$/.test(current)) return "summary";
  const onPath = path(a, mode);
  const index = onPath.findIndex((screen) => screen.id === current);
  if (index < 0) {
    const all = registry(a, mode);
    const at = all.findIndex((screen) => screen.id === current);
    const candidate = direction > 0 ? all.slice(at + 1).find((screen) => screen.on) : all.slice(0, Math.max(at, 0)).reverse().find((screen) => screen.on);
    return (candidate ?? onPath[0]).id;
  }
  return (onPath[index + direction] ?? onPath[index]).id;
}
function resumeCursor(a, mode) {
  const firstOpen = questionPath(a, mode).find((screen) => screen.question && !answered(screen.question, a) && !skippable(screen.question));
  return firstOpen?.id ?? "summary";
}
function resolveDeepLink(a, target, cursor, mode) {
  if (!target) return cursor;
  return path(a, mode).some((screen) => screen.id === target) ? target : cursor;
}
var BRANCH_QUESTIONS = {
  games: "each game brings its own questions",
  clinician_flag: "a safety follow-up",
  goal: "this goal needs a number",
  deadlines: "a deadline needs its date",
  core_pillars: "each pillar has its own questions",
  income: "more than one income needs an order",
  practices: "a practice needs how often",
  launch: "a custom morning has more steps",
  learning: "a topic needs how you learn best"
};
var counted = (a, mode) => questionPath(a, mode).filter((screen) => screen.question.type !== "text");
function setupCount(a, mode) {
  const on = counted(a, mode === "full" ? "full" : "quick");
  const done = on.filter((screen) => answered(screen.question, a)).length;
  const quickIds = new Set(counted(a, "quick").map((screen) => screen.id));
  const deferred = counted(a, "full").filter((screen) => !quickIds.has(screen.id) && !answered(screen.question, a)).length;
  return { done, total: on.length, left: on.length - done, deferred };
}
function progress(a, current, mode) {
  const count = setupCount(a, mode);
  return {
    answered: count.done,
    total: count.total,
    index: counted(a, mode === "full" ? "full" : "quick").findIndex((screen) => screen.id === current)
  };
}
function holdingCount(a) {
  const count = (id, except) => arr2(a, id).filter((x) => x !== except).length;
  return count("carry") + count("fixed", "none") + count("deadlines", "none") + count("lines") + count("floors") + (a.first_step ? 1 : 0) + (a.goal ? 1 : 0);
}
function quickStartCounts(a) {
  const { left, deferred } = setupCount(a, "quick");
  return { quickLeft: left, deferred, fullLeft: left + deferred };
}
function questionsLeft(a, mode) {
  return setupCount(a, mode).left;
}
var quickStartRecommended = (a) => helpers.tough(a);
function deferredQuestionIds(a) {
  const quickIds = new Set(questionPath(a, "quick").map((screen) => screen.id));
  return questionPath(a, "full").filter((screen) => !quickIds.has(screen.id) && !answered(screen.question, a) && screen.question.type !== "text").map((screen) => screen.id);
}
function deferredForToday(a, input) {
  if (input.dayNumber < 2 || input.lightDay) return [];
  const room = Math.max(0, 2 - input.askedToday);
  return deferredQuestionIds(a).slice(0, room);
}
var OPTION_MIGRATIONS = {
  // v1 = prototype v1: no renames; v2 added `spirit` and split Mind & learning.
  1: {},
  // v3 (14 Nov 2026): the founder floor chip in plain words.
  2: { floors: { "Do 15 minutes on the foreground task": "Do 15 minutes on my #1 goal" } }
};
function migrateAnswers(a, fromVersion, toVersion) {
  const out = { ...a };
  for (let v = fromVersion; v < toVersion; v += 1) {
    for (const [qid, renames] of Object.entries(OPTION_MIGRATIONS[v] ?? {})) {
      const value = out[qid];
      if (typeof value === "string" && renames[value]) out[qid] = renames[value];
      if (Array.isArray(value)) out[qid] = value.map((x) => renames[x] ?? x);
    }
  }
  return out;
}
function visibleAnswers(a, mode) {
  void mode;
  const visible = new Set(questionPath(a, "full").map((screen) => screen.id));
  const out = {};
  for (const [key, value] of Object.entries(a)) {
    if (value === void 0) continue;
    const question = questionById(key);
    if (!question || visible.has(key)) out[key] = value;
  }
  return out;
}

// src/intake/profile.ts
var arr3 = (a, id) => Array.isArray(a[id]) ? a[id] : [];
var str2 = (a, id) => typeof a[id] === "string" ? a[id] : void 0;
var num2 = (a, id) => typeof a[id] === "number" ? a[id] : void 0;
var bool = (a, id) => typeof a[id] === "boolean" ? a[id] : void 0;
function trackRecommendations(a) {
  const out = [["operator_discipline", "Universal default: the morning plan is executed as written."]];
  const add = (key, reason) => {
    if (!out.some(([k]) => k === key)) out.push([key, reason]);
  };
  const patterns = arr3(a, "patterns");
  if (helpers.any(a, "founder") || helpers.any(a, "operator") && a.equity === true) {
    add("billionaire_mindset", "You play an ownership game: leverage, compounding, downside containment.");
    add("strategic_patience", "No pivots before the 30/60/90 gates.");
    add("resilience", "Founders burn out; recovery is part of execution.");
  }
  if (helpers.any(a, "weight", "athlete")) {
    add("body_foundation", "Small body behaviors at a safe pace.");
    add("strategic_patience", "Plateaus are data, not a reason to switch programs.");
    add("resilience", "One slip never becomes a lost week.");
  }
  if (helpers.any(a, "wealth")) {
    add("wealth_foundation", "Buffer before bets; one debt at a time.");
    add("strategic_patience", "No panic moves.");
  }
  if (helpers.any(a, "parent") && helpers.any(a, "founder", "operator")) {
    add("home_front", "You play a second game: family time is booked first.");
    add("resilience", "Two games need recovery capacity.");
  }
  if (helpers.any(a, "operator")) {
    add("strategic_patience", "Career moves compound; no quiet pivots.");
    add("resilience", "Protects capacity in high-pressure seasons.");
  }
  if (patterns.some((p) => ["burnout", "all_or_nothing", "crash"].includes(p)) || ["week", "quit"].includes(str2(a, "after_miss") ?? "")) {
    add("resilience", "You said a miss can cost you a week: APM shrinks the next day instead.");
  }
  return out.map(([key, reason]) => ({ key, name: TRACK_DISPLAY_NAMES[key], reason, on: a[`trk_${key}`] !== false }));
}
function highPressureSuggested(a) {
  return trackRecommendations(a).some((track) => track.key === "billionaire_mindset");
}
var COACHING_TONE_LABELS = {
  gentle: "Gentle and supportive",
  direct: "Calm and direct",
  high_pressure: "High-Pressure Coaching"
};
function coachingTone(a) {
  const chosen = str2(a, "tone");
  if (chosen) return { tone: chosen, preselected: false };
  const recommended = questionById("tone")?.recommended?.(a, helpers);
  return { tone: recommended === "gentle" ? "gentle" : "direct", preselected: false };
}
var GOAL_TEXT = {
  lose_weight: (n) => n ? `Lose ${n} lb` : "Lose weight",
  workout_habit: (n) => n ? `Get in shape: ${n} workouts a week` : "Get in shape: a steady workout habit",
  eat_better: () => "Get healthy: eat better most days",
  energy: () => "Get healthy: get my energy back",
  emergency_fund: (n) => n ? `Build an emergency fund covering ${n} months of expenses` : "Build an emergency fund",
  pay_debt: (n) => n ? `Pay off my ${n} debts` : "Pay off my debts",
  invest_monthly: () => "Start investing every month",
  save_goal: (n) => n ? `Build savings of $${n},000 for a big goal` : "Build savings for a big goal",
  launch: () => "Launch my product",
  customers: (n) => n ? `Get ${n} paying customers` : "Get paying customers",
  revenue: (n) => n ? `Hit $${n}k in monthly revenue` : "Hit a monthly revenue target",
  raise: () => "Raise money for my startup",
  hire: () => "Hire the next person for my business",
  promotion: () => "Get promoted",
  visible_project: () => "Ship a high-visibility project at work",
  lead_team: () => "Lead my team better at work",
  new_role: () => "Move up: land a new role or company",
  calm_mornings: () => "Calmer school mornings with my kids",
  present_time: () => "More present time with my kids",
  household: () => "Get the household organized for my family",
  newborn: () => "Stabilize a newborn routine for my baby",
  race: () => "Train for a race or event",
  stronger: () => "Get stronger",
  return_injury: () => "Return from injury safely",
  qualify: () => "Make the team or qualify",
  exam: () => "Pass a big exam",
  grades: () => "Raise my grades",
  thesis: () => "Finish a thesis or project",
  admission: () => "Get into a program",
  ship_release: () => "Ship a release or publication",
  consistent: (n) => n ? `Publish ${n} posts a week` : "Publish posts consistently every week",
  draft: () => "Finish a draft of my book",
  audience: () => "Grow an audience",
  new_job: () => "Land a new job",
  move: () => "Settle into a move",
  rebuild: () => "Rebuild after a loss or breakup",
  stabilise_money: () => "Stabilize my savings after a change"
};
function goalText(a) {
  const own = a.goal === OTHER_OPTION ? otherText(questionById("goal"), a) : void 0;
  if (own) return own;
  const goal = chosenGoal(a);
  if (!goal) return "Make one meaningful thing happen in the next 90 days";
  const size = goal.size ? num2(a, "goal_size") : void 0;
  return (GOAL_TEXT[goal.id] ?? (() => goal.label))(size);
}
function firstStepText(a) {
  const step = str2(a, "first_step");
  if (step === OTHER_OPTION) return otherText(questionById("first_step"), a);
  return step;
}
function goalOutcome(a) {
  const goal = chosenGoal(a);
  if (!goal?.size || num2(a, "goal_size") === void 0) return void 0;
  return `${num2(a, "goal_size")} ${goal.size.unit}`;
}
function targetDate(a, startDate) {
  const days = Number(str2(a, "target"));
  return Number.isFinite(days) && days > 0 ? addDays(startDate, days - 1) : void 0;
}
function spiritPractices(a) {
  if (!pillarOn(a, "spirit")) return [];
  const chosen = arr3(a, "spirit").filter((x) => x !== "none");
  const out = [...chosen];
  if (helpers.any(a, "parent") || arr3(a, "secondary").includes("family")) out.push("family_time");
  if (!chosen.length && !arr3(a, "spirit").includes("none")) out.unshift("meditation");
  if (arr3(a, "spirit").includes("none") && !out.length) out.push("meditation");
  return [...new Set(out)];
}
function mindPractices(a) {
  if (!pillarOn(a, "mind")) return [];
  return selectMindPractices({ practices: arr3(a, "practices"), learning: str2(a, "learning"), lines: arr3(a, "lines"), patterns: arr3(a, "patterns") });
}
function faithLanguage(a) {
  return arr3(a, "spirit").includes("faith") || arr3(a, "helps").includes("faith");
}
function practiceInput(a) {
  return {
    mind: mindPractices(a),
    spirit: spiritPractices(a),
    cadence: str2(a, "practice_cadence") ?? "daily",
    learningTopic: str2(a, "learning") && a.learning !== "none" ? a.learning : void 0,
    learningModality: str2(a, "modality"),
    lines: arr3(a, "lines"),
    fixed: arr3(a, "fixed"),
    protectedMoments: arr3(a, "protected"),
    faithLanguage: faithLanguage(a)
  };
}
function practicesFromProfile(profile, date, startDate = date) {
  return generatePractices({
    mind: profile.mindPractices,
    spirit: profile.spiritPractices,
    cadence: profile.practiceCadence ?? "daily",
    learningTopic: profile.learningTopic,
    learningModality: profile.learningModality,
    lines: profile.lineIds ?? [],
    fixed: profile.fixedCommitments,
    protectedMoments: profile.family?.protected ?? [],
    faithLanguage: profile.faithLanguage
  }, date, startDate);
}
function dailyPracticeFloors(practices, date, reviewDay = 0) {
  return practices.filter((p) => p.cadence === "daily" && practiceDueOn(p.cadence, date, reviewDay)).map((p) => ({ key: p.key, area: p.area, title: p.title, output: p.output, minutes: p.minutes, floor: p.floor, ...p.rotation ? { rotation: p.rotation } : {}, ...p.steps.length ? { steps: p.steps } : {} }));
}
var DEFAULT_AREA_FLOORS = {
  work: "Write tomorrow's first step",
  money: "Move any amount to savings",
  learning: "Read one page",
  focus: "Put your phone in another room for 15 minutes",
  mental_health: "Write one line in your journal",
  movement: "Walk 10 minutes",
  food: "Drink a glass of water with your next meal",
  sleep: "Put your phone outside the bedroom at bedtime",
  weight: "Log one meal",
  health_routines: "Do your daily health routine",
  faith: "1 minute of prayer or silence",
  meditation: "3 slow breaths: in for 4, out for 6",
  gratitude: "Write one line: one thing that went right",
  nature: "Step outside for 1 minute and take 3 slow breaths",
  service: "Send one kind message to someone",
  family: "One protected family touchpoint for 10 minutes, phone away"
};
var FLOOR_AREA = new Map(
  Object.values(FLOOR_CHIPS).flat().map((chip) => [chip.label, chip.area])
);
function floorArea(label) {
  return FLOOR_AREA.get(label);
}
function suggestedAreaKeys(a) {
  return arr3(a, "_suggested_areas").map((entry) => entry.split("|")[1]).filter((area) => Boolean(area && AREA_PILLAR[area]));
}
function proposePillars(a, foregroundArea) {
  const game = foregroundGame(a);
  const areas = /* @__PURE__ */ new Map();
  const on = (area) => areas.set(area, true);
  on("work");
  if (helpers.any(a, "wealth") || arr3(a, "secondary").includes("money") || arr3(a, "income").some((x) => x !== "none")) on("money");
  const mind = mindPractices(a);
  if (mind.includes("reading") || mind.includes("learning_plan") || arr3(a, "secondary").includes("learning")) on("learning");
  if (mind.includes("focus_hygiene")) on("focus");
  on("mental_health");
  on("movement");
  if (arr3(a, "food").some((x) => x !== "fine")) on("food");
  if (arr3(a, "lines").includes("sleep")) on("sleep");
  if (helpers.any(a, "weight") && a.goal === "lose_weight") on("weight");
  if (a.health_routine === true || ["yes", "sometimes"].includes(str2(a, "bed") ?? "")) on("health_routines");
  for (const practice of spiritPractices(a)) on(practice === "family_time" ? "family" : practice);
  for (const area of suggestedAreaKeys(a)) on(area);
  on(foregroundArea);
  let keptForForeground;
  const enabled = (pillar) => pillarOn(a, pillar) || pillar === "body" && helpers.bodyOn(a);
  const active = [...areas.keys()].filter((area) => {
    const pillar = AREA_PILLAR[area];
    if (enabled(pillar)) return true;
    if (area === foregroundArea) {
      keptForForeground = pillar;
      return true;
    }
    return false;
  });
  const nn = nonNegotiableLines(a);
  const critical = /* @__PURE__ */ new Set([foregroundArea]);
  if (nn.some((x) => ["dinner", "pickup", "date"].includes(x))) critical.add("family");
  if (nn.includes("sleep")) critical.add("sleep");
  if (nn.includes("workout")) critical.add("movement");
  if (nn.includes("worship")) critical.add("faith");
  if (nn.includes("no_debt")) critical.add("money");
  const chips = arr3(a, "floors");
  const practices = generatePractices(practiceInput(a), "2026-01-05");
  const floorFor = (area) => chips.find((chip) => floorArea(chip) === area) ?? practices.find((p) => p.area === area)?.floor.title ?? DEFAULT_AREA_FLOORS[area];
  const criticalOf = (area) => a[`crit_${area}`] !== void 0 ? a[`crit_${area}`] === true : critical.has(area);
  const proposed = active.map((area) => ({ area, label: areaLabel(area, game), critical: criticalOf(area), floor: floorFor(area) }));
  const pillars = PILLAR_NAMES.map((pillar) => ({
    pillar,
    label: PILLAR_LABELS[pillar],
    enabled: enabled(pillar) || keptForForeground === pillar,
    areas: proposed.filter((p) => AREA_PILLAR[p.area] === pillar)
  }));
  const minimumFloors = {};
  for (const p of proposed) if (p.floor) minimumFloors[p.area] = p.floor;
  return {
    pillars,
    foregroundArea,
    criticalAreas: proposed.filter((p) => p.critical).map((p) => p.area),
    activeAreas: proposed.map((p) => p.area),
    minimumFloors,
    ...keptForForeground ? { keptForForeground } : {}
  };
}
function bedRoutineFor(a) {
  return generateBedRoutine(str2(a, "bed"), str2(a, "clinician_flag"));
}
function compileMorning(a) {
  const first = `First task: ${firstStepText(a) ?? "your highest-leverage step"}`;
  const bed = bedRoutineFor(a) ? [BED_ROUTINE_STEP] : [];
  const launch = str2(a, "launch") ?? "calm";
  const presets = {
    quick: ["Glass of water"],
    calm: ["Feet to the floor (10 seconds)", "1 minute of breathing", "Glass of water"],
    faith: ["1 minute of prayer", "Glass of water"]
  };
  if (presets[launch]) return [...bed, ...presets[launch], first].slice(0, 5);
  const out = [...bed];
  if (!bed.length && a.bed_move && a.bed_move !== "none") out.push(`${optionLabel("bed_move", str2(a, "bed_move"))} in bed (30 to 60 seconds)`);
  if (a.mental) out.push(`1 minute of ${optionLabel("mental", str2(a, "mental")).toLowerCase()}${a.where ? ` (${optionLabel("where", str2(a, "where")).toLowerCase()})` : ""}`);
  if (a.start_action) out.push(optionLabel("start_action", str2(a, "start_action")));
  out.push(first);
  return out.slice(0, 5);
}
function agendaArrivalMinutes(a) {
  const offset = { wake: 0, wake15: 15, wake30: 30 }[str2(a, "trigger") ?? "wake15"] ?? 15;
  return ((num2(a, "wake") ?? 390) + offset) % 1440;
}
function hhmm(minutes) {
  const m = (minutes % 1440 + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}
function clockLabel(minutes) {
  const m = (minutes % 1440 + 1440) % 1440;
  const h = Math.floor(m / 60);
  return `${h % 12 || 12}:${String(m % 60).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
}
var DEFAULT_SYSTEM_NAME = "My A Player Mode";
var SYSTEM_NAME_MAX = 40;
function systemNameOptions(a) {
  const names = [DEFAULT_SYSTEM_NAME, "My Roundtable", "My Chief of Staff"];
  if (helpers.any(a, "founder") || a.equity === true) names.push("Billionaire Executive Roundtable");
  return names;
}
function coachingModeChips(a) {
  const deadlines = Array.isArray(a.deadlines) ? a.deadlines : [];
  const games = Array.isArray(a.games) ? a.games : [];
  const chips = [
    { mode: "high_pressure", label: "High-Pressure", when: "when stuck or avoiding" },
    { mode: "executive_review", label: "Executive Review", when: "head full: no new ideas, organize 3 to 7 items" },
    { mode: "recovery", label: "Recovery", when: "bad day: minimum day, no catch-up" }
  ];
  if (deadlines.some((d) => d !== "none")) chips.push({ mode: "sprint", label: "Sprint", when: "a deadline is close" });
  if (games.some((g) => ["founder", "operator", "creator", "student"].includes(g))) chips.push({ mode: "deep_work", label: "Deep Work", when: "protect one focus block" });
  return chips;
}
function synthesizeProfile(a, context) {
  const text2 = goalText(a);
  const roles = gameIds(a).map(gameLabel);
  const practices = generatePractices(practiceInput(a), context.startDate, context.startDate);
  const draftPlan = generateGoalPlan(text2, { roles: roles.length ? roles : ["Something else"], startDate: context.startDate, ...context.timezone ? { timezone: context.timezone } : {} });
  const pillars = proposePillars(a, draftPlan.foreground.pillar);
  const minutes = num2(a, "minutes");
  const plan = generateGoalPlan(text2, {
    roles: roles.length ? roles : ["Something else"],
    startDate: context.startDate,
    ...context.timezone ? { timezone: context.timezone } : {},
    ...targetDate(a, context.startDate) ? { targetDate: targetDate(a, context.startDate) } : {},
    ...minutes ? { availability: { defaultMinutes: minutes } } : {},
    minimumFloors: pillars.minimumFloors,
    practices: dailyPracticeFloors(practices.filter((p) => pillars.activeAreas.includes(p.area)), context.startDate),
    body: {
      ...num2(a, "weight_now") ? { currentWeight: num2(a, "weight_now"), unit: str2(a, "weight_unit") ?? "lb" } : {},
      ...a.clinician_sup === true ? { clinicianSupervised: true } : {},
      ...["yes", "skip"].includes(str2(a, "clinician_flag") ?? "") ? { referralActive: true } : {}
    }
  });
  const tone = coachingTone(a);
  const names = systemNameOptions(a);
  const chosenName = str2(a, "sysname")?.trim().slice(0, SYSTEM_NAME_MAX);
  return {
    goalText: text2,
    plan,
    tracks: trackRecommendations(a),
    pillars,
    coaching: { ...tone, label: COACHING_TONE_LABELS[tone.tone] },
    morning: compileMorning(a),
    agendaAt: clockLabel(agendaArrivalMinutes(a)),
    ...bedRoutineFor(a) ? { bedRoutine: bedRoutineFor(a) } : {},
    practices: practices.filter((p) => pillars.activeAreas.includes(p.area)),
    firstSevenDays: FIRST_SEVEN_DAYS,
    laws: CORE_LAWS.map((law) => law.label),
    // Her own words, or the default only because she left it blank.
    systemName: chosenName || DEFAULT_SYSTEM_NAME,
    systemNameChosen: Boolean(chosenName),
    systemNames: names,
    holding: 0,
    modeChips: coachingModeChips(a)
  };
}
var labels = (qid, values, a) => values.filter((v) => v !== "none").map((v) => optionLabel(qid, v, a));
var sentence = (parts) => parts.filter(Boolean).join(" ").trim() || void 0;
function buildIntakeProfile(a, mode, synthesis, today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)) {
  const deadlineWindow = deadlineWindowFor(str2(a, "deadline_date"), today);
  const family = helpers.any(a, "parent") ? { dependents: arr3(a, "dependents"), protected: arr3(a, "protected"), ...str2(a, "shared") ? { shared: str2(a, "shared") } : {} } : void 0;
  const learning = str2(a, "learning");
  const bodySafety = str2(a, "clinician_flag");
  return {
    bankVersion: BANK_VERSION,
    games: gameIds(a),
    ...gameIds(a).length ? { foregroundGame: foregroundGame(a) } : {},
    ...num2(a, "load") !== void 0 ? { loadBaseline: num2(a, "load") } : {},
    mentalLoadItems: arr3(a, "carry"),
    ...num2(a, "wake") !== void 0 ? { wakeTime: hhmm(num2(a, "wake")) } : {},
    ...num2(a, "sleep") !== void 0 ? { sleepTime: hhmm(num2(a, "sleep")) } : {},
    fixedCommitments: arr3(a, "fixed").filter((x) => x !== "none"),
    lineIds: arr3(a, "lines"),
    ...str2(a, "travel") ? { travelPattern: str2(a, "travel") } : {},
    ...num2(a, "minutes") !== void 0 ? { defaultMinutes: num2(a, "minutes") } : {},
    ...str2(a, "after_miss") ? { missPattern: str2(a, "after_miss") } : {},
    ...str2(a, "energy") ? { energyDip: str2(a, "energy") } : {},
    deadlines: arr3(a, "deadlines").filter((x) => x !== "none"),
    ...deadlineWindow ? { deadlineWindow } : {},
    realWork: arr3(a, "real_work"),
    fakeWork: arr3(a, "fake_work"),
    wealthContext: arr3(a, "money_state"),
    ...bool(a, "equity") !== void 0 ? { ownership: bool(a, "equity") } : {},
    careerLevers: arr3(a, "career_lever"),
    ...family ? { family } : {},
    mindPractices: mindPractices(a),
    ...learning && learning !== "none" ? { learningTopic: learning } : {},
    ...str2(a, "modality") ? { learningModality: str2(a, "modality") } : {},
    spiritPractices: spiritPractices(a),
    faithLanguage: faithLanguage(a),
    ...str2(a, "practice_cadence") ? { practiceCadence: str2(a, "practice_cadence") } : {},
    ...synthesis.bedRoutine ? { bedRoutine: { gentle: synthesis.bedRoutine.gentle } } : {},
    ...bodySafety ? { bodySafety: bodySafety === "no" ? "none" : bodySafety } : {},
    coachingHelps: arr3(a, "helps"),
    coachingAvoid: arr3(a, "triggers"),
    ...str2(a, "trigger") ? { morningTrigger: str2(a, "trigger") } : {},
    systemName: synthesis.systemName,
    quickStart: mode === "quick",
    deferredQuestionIds: mode === "quick" ? deferredQuestionIds(a) : [],
    suggestedAreas: Array.isArray(a._suggested_areas) ? a._suggested_areas.map((entry) => {
      const [label, area] = entry.split("|");
      return { label: label ?? "", area };
    }).filter((x) => x.label && AREA_PILLAR[x.area]) : []
  };
}
function toInstallPayload(allAnswers, context) {
  const a = visibleAnswers(allAnswers);
  const mode = a.mode === "quick" ? "quick" : "full";
  const synthesis = synthesizeProfile(a, context);
  const roles = gameIds(a).map(gameLabel);
  const tracks = synthesis.tracks.filter((track) => track.on).map((track) => track.key);
  const body = sentence([
    arr3(a, "move").length ? `Movement she will do: ${labels("move", arr3(a, "move"), a).join(", ")}.` : void 0,
    num2(a, "workout_days") !== void 0 ? `${num2(a, "workout_days")} days a week.` : void 0,
    arr3(a, "food").length ? `Food habits to work on: ${labels("food", arr3(a, "food"), a).join(", ")}.` : void 0,
    str2(a, "weigh_in") ? `Weigh-in: ${optionLabel("weigh_in", str2(a, "weigh_in"))}.` : void 0,
    a.health_routine === true ? "Has a daily health routine to be reminded of." : void 0
  ]);
  const work = sentence([
    arr3(a, "income").length ? `Income: ${labels("income", arr3(a, "income"), a).join(", ")}.` : void 0,
    arr3(a, "income_rank").length ? `Priority: ${labels("income", arr3(a, "income_rank"), a).join(" > ")}.` : void 0,
    arr3(a, "real_work").length ? `Real work: ${labels("real_work", arr3(a, "real_work"), a).join(", ")}.` : void 0,
    arr3(a, "fake_work").length ? `Fake work: ${labels("fake_work", arr3(a, "fake_work"), a).join(", ")}.` : void 0,
    arr3(a, "money_state").length ? `Money today: ${labels("money_state", arr3(a, "money_state"), a).join(", ")}.` : void 0
  ]);
  const mindSpirit = sentence([
    arr3(a, "practices").length ? `Practices: ${labels("practices", arr3(a, "practices"), a).join(", ")}.` : void 0,
    arr3(a, "spirit").length ? `Feeds her spirit: ${labels("spirit", arr3(a, "spirit"), a).join(", ")}.` : void 0,
    str2(a, "learning") && a.learning !== "none" ? `Learning: ${optionLabel("learning", str2(a, "learning"))} by ${optionLabel("modality", str2(a, "modality") ?? "read").toLowerCase()}.` : void 0
  ]);
  const separation = str2(a, "separation");
  const boundaries = [...labels("lines", boundaryLines(a), a), ...separation && separation !== "none" ? [optionLabel("separation", separation)] : []];
  return {
    displayName: context.displayName ?? "",
    roles: roles.length ? roles : ["Something else"],
    primaryGoal: synthesis.goalText,
    ...str2(a, "season") ? { currentSeason: optionLabel("season", str2(a, "season")) } : {},
    pillar: synthesis.pillars.foregroundArea,
    ...context.timezone ? { timezone: context.timezone } : {},
    ...goalOutcome(a) ? { goalOutcome: goalOutcome(a) } : {},
    ...targetDate(a, context.startDate) ? { goalTargetDate: targetDate(a, context.startDate) } : {},
    ...firstStepText(a) ? { firstNextAction: firstStepText(a) } : {},
    ...str2(a, "northstar") ? { northStar: `${optionLabel("northstar", str2(a, "northstar"))}${str2(a, "horizon") ? ` (${str2(a, "horizon")} years)` : ""}` } : {},
    values: labels("values", arr3(a, "values"), a),
    nonNegotiables: labels("lines", nonNegotiableLines(a), a),
    failurePatterns: labels("patterns", arr3(a, "patterns"), a),
    ...body ? { bodyContext: body } : {},
    ...work ? { workMoneyContext: work } : {},
    ...mindSpirit ? { mindSpiritLearningContext: mindSpirit } : {},
    weeklyCadence: {
      heavyDays: arr3(a, "heavy"),
      lightDays: arr3(a, "light"),
      reviewDay: str2(a, "review") ?? "Sun",
      ...str2(a, "recovery") && a.recovery !== "none" ? { recoveryDay: str2(a, "recovery") } : {}
    },
    coachingStyle: {
      firmness: synthesis.coaching.tone,
      ...arr3(a, "helps").length ? { helpfulLanguage: labels("helps", arr3(a, "helps"), a).join(", ") } : {},
      ...arr3(a, "triggers").length ? { avoidLanguage: labels("triggers", arr3(a, "triggers"), a).join(", ") } : {}
    },
    accountability: { dayStart: str2(a, "start") ?? "guided", ...a.reminder === false ? {} : { coachingReminderAfterDays: 7 } },
    criticalPillars: synthesis.pillars.criticalAreas,
    activeAreas: synthesis.pillars.activeAreas,
    pillarsEnabled: synthesis.pillars.pillars.filter((p) => p.enabled).map((p) => p.pillar),
    minimumFloors: synthesis.pillars.minimumFloors,
    trackKeys: tracks,
    activeMode: "standard",
    morningSequence: synthesis.morning,
    schedulingPreference: str2(a, "sched") ?? "loose_dayparts",
    hardBoundaries: boundaries,
    scoringConfig: { enabled: a.scoring !== "off", showSevenDaySnapshot: true },
    foregroundProjectName: synthesis.goalText,
    foregroundProjectObjective: goalOutcome(a) ? `${synthesis.goalText}: ${goalOutcome(a)}` : synthesis.goalText,
    reviewGateDays: 30,
    intakeProfile: buildIntakeProfile(a, mode, synthesis, context.startDate),
    idempotencyKey: `intake-v${context.draftVersion}`
  };
}

// src/daily-loop.ts
var PHASE_BRIDGE_QUESTION = "Do you need coaching to clear any friction, or are you ready to begin your First Hour?";
var MOOD_MVD_THRESHOLD = 2;
var CARRY_FORWARD_ACTION_KEY = "carry_forward";
var WEEKDAY_NAMES2 = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6
};
function weekdayFromName(name) {
  if (!name) return void 0;
  return WEEKDAY_NAMES2[name.trim().toLowerCase()];
}
function planContextFromGraph(graph, input) {
  const minimumFloors = {};
  for (const pillar of graph.pillarSettings) {
    if (pillar.active && pillar.minimumFloor?.trim()) minimumFloors[pillar.name] = pillar.minimumFloor.trim();
  }
  const recoveryDay = weekdayFromName(graph.personalOS?.weeklyCadence.recoveryDay);
  const activeAreas = new Set(graph.pillarSettings.filter((setting) => setting.active).map((setting) => setting.name));
  const profile = graph.personalOS?.intakeProfile;
  const practices = profile ? dailyPracticeFloors(practicesFromProfile(profile, input.startDate, input.startDate).filter((p) => activeAreas.has(p.area)), input.startDate) : [];
  const healthNotes = [graph.personalOS?.bodyContext, ...input.healthNotes ?? []].filter((note) => Boolean(note?.trim()));
  return {
    roles: graph.roles.filter((role) => role.active).map((role) => role.name),
    ...graph.identity.timezone ? { timezone: graph.identity.timezone } : {},
    startDate: input.startDate,
    ...input.goal.targetDate ? { targetDate: input.goal.targetDate.slice(0, 10) } : {},
    ...recoveryDay !== void 0 ? { availability: { restDays: [recoveryDay] } } : {},
    constraints: graph.personalOS?.hardBoundaries ?? [],
    minimumFloors,
    ...practices.length ? { practices } : {},
    ...input.yearHabit ? { yearHabit: input.yearHabit } : {},
    body: {
      healthNotes,
      ...graph.personalOS?.bodyReferral ? { referralActive: true } : {},
      ...input.clinicianCleared || graph.personalOS?.clinicianClearedAt && !graph.personalOS.bodyReferral ? { clinicianCleared: true } : {}
    }
  };
}
function deriveDayState(input) {
  if (input.recoveryMode) return { state: "recovery", reason: "declared_recovery" };
  const yesterday = addDays(input.date, -1);
  if (input.firstActiveDay && yesterday < input.firstActiveDay) return { state: "normal", reason: "normal" };
  const record = input.dayRecords.find((candidate) => candidate.day === yesterday);
  if (record?.verdict === "miss") return { state: "missed_yesterday", reason: "missed_yesterday_closed" };
  if (record?.verdict) return { state: "normal", reason: "normal" };
  const evidence = input.completions.some((completion) => completion.day === yesterday);
  if (!evidence && input.firstActiveDay) return { state: "missed_yesterday", reason: "missed_yesterday_unclosed" };
  return { state: "normal", reason: "normal" };
}
function dayStateFromGraph(graph, date, recoveryMode) {
  const running = (graph.goalPlans ?? []).filter((record) => isPlanEligible(record) && graph.goals.some((goal) => goal.id === record.goalId && goal.status === "active"));
  return deriveDayState({
    date,
    dayRecords: graph.dayRecords,
    completions: graph.planCompletions ?? [],
    firstActiveDay: running.map((record) => record.startDate).sort()[0],
    recoveryMode
  });
}
var PERSONA_LEVERAGE = {
  founder: 8,
  operator_promotion: 7,
  wealth_building: 7,
  weight_loss: 6,
  parent_plus: 7,
  generic: 5
};
var PERSONA_COMPOUNDING = {
  founder: 8,
  operator_promotion: 7,
  wealth_building: 9,
  weight_loss: 8,
  parent_plus: 7,
  generic: 6
};
var BILLIONAIRE_OWNERSHIP_PERSONAS = ["founder", "wealth_building"];
var BILLIONAIRE_LINEAR_INCOME_PERSONAS = ["operator_promotion"];
function billionaireAdjustment(persona, tracks) {
  if (!tracks?.includes("billionaire_mindset")) return { leverage: 0, compounding: 0 };
  if (BILLIONAIRE_OWNERSHIP_PERSONAS.includes(persona)) return { leverage: 2, compounding: 1 };
  if (BILLIONAIRE_LINEAR_INCOME_PERSONAS.includes(persona)) return { leverage: -1, compounding: 0 };
  return { leverage: 0, compounding: 0 };
}
function isPlanEligible(record) {
  return record.status !== "superseded" && record.decision !== "park";
}
function lastCompletionDay(planId, completions) {
  return completions.filter((completion) => completion.planId === planId).map((completion) => completion.day).sort().at(-1);
}
function arbitrationCandidate(entry, goal, context) {
  const persona = entry.plan.persona.key;
  const track = billionaireAdjustment(entry.plan.persona.foregroundPersona ?? persona, context.trackKeys);
  const daysToTarget = goal?.targetDate ? daysBetween(context.date, goal.targetDate.slice(0, 10)) : void 0;
  const urgency = daysToTarget === void 0 ? 0 : daysToTarget <= 14 ? 9 : daysToTarget <= 30 ? 7 : daysToTarget <= 60 ? 5 : 3;
  const supply = supplyDailyActions(entry.plan, { date: context.date, state: "normal" });
  const minutes = supply.foreground.durationMinutes;
  const energy = context.mood === void 0 ? 6 : context.mood <= 4 ? minutes <= 20 ? 8 : 3 : minutes >= 30 ? 8 : 6;
  const last = lastCompletionDay(entry.record.id, context.completions);
  const idleDays = last ? daysBetween(last, context.date) : planDayIndex(entry.plan, context.date);
  return {
    id: entry.record.id,
    leverage: (PERSONA_LEVERAGE[persona] ?? 5) + (goal?.priority === 1 ? 1 : 0) + track.leverage,
    urgency,
    energyMatch: energy,
    compounding: (PERSONA_COMPOUNDING[persona] ?? 6) + track.compounding,
    downside: idleDays >= 3 ? 8 : 4
  };
}
function selectForeground(input) {
  const eligible = input.plans.filter((entry) => {
    if (!isPlanEligible(entry.record)) return false;
    const goal = input.goals.find((candidate) => candidate.id === entry.record.goalId);
    return !goal || goal.status === "active";
  });
  if (eligible.length === 0) return { background: [] };
  const pinned = input.foregroundGoalId ? eligible.find((entry) => entry.record.goalId === input.foregroundGoalId) : void 0;
  if (pinned) return { foreground: pinned, background: eligible.filter((entry) => entry !== pinned), source: "pinned" };
  if (eligible.length === 1) return { foreground: eligible[0], background: [], source: "only_plan" };
  const arbitration = arbitrateForeground(
    eligible.map((entry) => arbitrationCandidate(entry, input.goals.find((goal) => goal.id === entry.record.goalId), input))
  );
  const winner = eligible.find((entry) => entry.record.id === arbitration.winnerId);
  return { foreground: winner, background: eligible.filter((entry) => entry !== winner), arbitration, source: "arbitration" };
}
function completionsFor(entry, completions) {
  return completions.filter((completion) => completion.planId === entry.record.id).map((completion) => ({ date: completion.day, actionKey: completion.actionKey }));
}
function itemFromSupplied(entry, action, kind, reasonCodes) {
  return {
    id: `plan:${entry.record.id}:${action.actionKey}`,
    kind,
    title: action.title,
    output: action.output,
    durationMinutes: action.durationMinutes,
    pillar: action.pillar,
    planId: entry.record.id,
    goalId: entry.record.goalId,
    actionKey: action.actionKey,
    scope: action.scope,
    status: action.status,
    reasonCodes
  };
}
function planEvidenceStats(planId, completions, from, to) {
  const inWindow = completions.filter((completion) => completion.planId === planId && completion.day >= from && completion.day <= to);
  return { completedDays: new Set(inWindow.map((completion) => completion.day)).size, evidenceCount: inWindow.length };
}
function gateReviewDue(entry, date, completions) {
  const dayIndex = planDayIndex(entry.plan, date);
  for (const gate of entry.plan.gates.slice(0, 2)) {
    if (dayIndex < gate.endDay || entry.record.gateReviews?.[gate.key]) continue;
    const stats = planEvidenceStats(entry.record.id, completions, gate.startDate, gate.endDate);
    return {
      planId: entry.record.id,
      gate: gate.key,
      label: `${gate.endDay}-day gate (${gate.label})`,
      recommended: reviewPlanGate(entry.plan, gate.key, { ...stats, stillAligned: true }),
      ...stats
    };
  }
  return void 0;
}
function composeAgenda(input) {
  const selection = selectForeground({ ...input, ...input.tracks ? { trackKeys: input.tracks.active } : {} });
  const reasons = /* @__PURE__ */ new Set();
  if (selection.source === "arbitration" && input.tracks?.active.includes("billionaire_mindset")) reasons.add("track.billionaire.arbitration");
  const dailyStack = [];
  let priority;
  let supply;
  const gateReviews = [];
  const decisions = [];
  for (const entry of [selection.foreground, ...selection.background].filter((candidate) => Boolean(candidate))) {
    const due = gateReviewDue(entry, input.date, input.completions);
    if (due) gateReviews.push(due);
    if (entry.record.status === "active" && planDayIndex(entry.plan, input.date) >= PLAN_LENGTH_DAYS) {
      const stats = planEvidenceStats(entry.record.id, input.completions, entry.plan.startDate, entry.plan.endDate);
      decisions.push({
        planId: entry.record.id,
        goalId: entry.record.goalId,
        recommended: decideAtDay90(entry.plan, { ...stats, stillAligned: true }),
        criteria: entry.plan.decision.criteria,
        ...stats
      });
    }
  }
  const safetyNotes = [];
  let referral = false;
  let doctorLine;
  const lowDay = input.state !== "normal" || input.mood !== void 0 && input.mood <= MOOD_MVD_THRESHOLD;
  if (selection.foreground) {
    const entry = selection.foreground;
    supply = supplyDailyActions(entry.plan, {
      date: input.date,
      state: input.state,
      mood: input.mood,
      completed: completionsFor(entry, input.completions),
      decision: entry.record.decision
    });
    for (const reason of supply.reasons) reasons.add(reason);
    priority = itemFromSupplied(entry, supply.foreground, "plan_action", supply.reasons);
    const coveredPillars = /* @__PURE__ */ new Set([supply.foreground.pillar]);
    if (!lowDay) {
      for (const floor of supply.floors) {
        coveredPillars.add(floor.pillar);
        dailyStack.push(itemFromSupplied(entry, floor, "plan_floor", ["floor_protected"]));
      }
    } else if (supply.floors.length) {
      reasons.add("floors_held_mvd");
    }
    if (!lowDay) {
      for (const background of selection.background) {
        const backgroundSupply = supplyDailyActions(background.plan, {
          date: input.date,
          state: "recovery",
          completed: completionsFor(background, input.completions),
          decision: background.record.decision
        });
        const maintenance = [backgroundSupply.foreground, ...backgroundSupply.floors].filter((action) => background.plan.floors.includes(action.actionKey));
        for (const floor of maintenance) {
          if (coveredPillars.has(floor.pillar) && floor.actionKey !== YEAR_HABIT_ACTION_KEY) continue;
          coveredPillars.add(floor.pillar);
          dailyStack.push(itemFromSupplied(background, floor, "plan_floor", ["background_maintenance"]));
        }
        reasons.add("background_maintenance");
      }
    } else if (selection.background.length) {
      reasons.add("background_held_mvd");
    }
    if (selection.arbitration) reasons.add("arbitration");
    referral = entry.plan.safety.referral;
    doctorLine = entry.plan.safety.doctorLine;
    safetyNotes.push(...entry.plan.safety.notes);
  }
  for (const action of lowDay ? [] : input.nextActions ?? []) {
    if (action.status !== "open") continue;
    if (!isExecutableActionTitle(action.title)) continue;
    dailyStack.push({
      id: `next_action:${action.id}`,
      kind: "next_action",
      title: action.title,
      ...action.estimatedMinutes ? { durationMinutes: action.estimatedMinutes } : {},
      goalId: action.goalId,
      nextActionId: action.id,
      status: "open",
      reasonCodes: ["user_next_action"]
    });
  }
  if (input.carryForward && input.carryForward.fromDay === addDays(input.date, -1)) {
    if (lowDay) {
      reasons.add("carry_forward_held");
    } else {
      dailyStack.push({
        id: "carry_forward",
        kind: "carry_forward",
        title: input.carryForward.text,
        output: "Carried item done",
        durationMinutes: 15,
        ...selection.foreground ? { planId: selection.foreground.record.id, goalId: selection.foreground.record.goalId } : {},
        actionKey: CARRY_FORWARD_ACTION_KEY,
        status: input.completions.some((c) => c.day === input.date && c.actionKey === CARRY_FORWARD_ACTION_KEY) ? "done" : "open",
        reasonCodes: ["carry_forward"]
      });
      reasons.add("carry_forward");
    }
  }
  if (lowDay && (input.nextActions ?? []).some((action) => action.status === "open")) reasons.add("backlog_held_mvd");
  const recovery = supply?.mode === "recovery" || lowDay;
  const agenda = {
    version: 1,
    date: input.date,
    state: input.state,
    mode: recovery ? "recovery" : "standard",
    ...input.mood !== void 0 ? { mood: input.mood } : {},
    ...supply ? { dayIndex: supply.dayIndex, phase: supply.phase } : {},
    ...selection.foreground ? {
      foregroundPriority: {
        planId: selection.foreground.record.id,
        goalId: selection.foreground.record.goalId,
        label: input.goals.find((goal) => goal.id === selection.foreground.record.goalId)?.title ?? selection.foreground.plan.foreground.label,
        pillar: selection.foreground.plan.foreground.pillar,
        source: selection.source
      }
    } : {},
    firstHour: { sequence: input.morningSequence.slice(0, 5), ...priority ? { priority } : {} },
    dailyStack,
    background: selection.background.map((entry) => ({
      planId: entry.record.id,
      goalId: entry.record.goalId,
      label: input.goals.find((goal) => goal.id === entry.record.goalId)?.title ?? entry.plan.foreground.label
    })),
    ...selection.arbitration ? { arbitration: selection.arbitration } : {},
    gateReviews,
    decisions,
    reasons: [...reasons],
    bridge: PHASE_BRIDGE_QUESTION,
    problems: [],
    trackFlags: [],
    safety: { referral, ...doctorLine ? { doctorLine } : {}, notes: safetyNotes }
  };
  if (input.tracks) {
    const shaped = applyTrackRules(agenda, input.tracks, lowDay);
    shaped.agenda.trackFlags = shaped.flags;
    for (const flag of shaped.flags) shaped.agenda.reasons.push(flag.code);
    shaped.agenda.problems = validateAgenda(shaped.agenda);
    return shaped.agenda;
  }
  agenda.problems = validateAgenda(agenda);
  return agenda;
}
function agendaItems(agenda) {
  return [...agenda.firstHour.priority ? [agenda.firstHour.priority] : [], ...agenda.dailyStack];
}
var GENERIC_AGENDA_PATTERNS = [
  /^review (your |my )?(goals?|plan|priorities)\b/i,
  /^(be|stay) (productive|focused|positive|motivated)\b/i,
  /^(check|process) (email|inbox)$/i,
  /^(plan|organi[sz]e) (the|your|my) (day|week)$/i,
  /^(do|get) (some|more) (work|stuff|things)\b/i,
  /^(keep|continue) going\b/i,
  /^reflect\b/i
];
function isGenericAgendaTitle(title) {
  const normalized = title.trim();
  return !isExecutableActionTitle(normalized) || GENERIC_AGENDA_PATTERNS.some((pattern) => pattern.test(normalized));
}
function agendaItemProblem(item) {
  if (isGenericAgendaTitle(item.title)) return `"${item.title}" is not a physical action.`;
  if (item.kind === "plan_action" || item.kind === "plan_floor" || item.kind === "track_floor") {
    if (!item.output || item.output.trim().length < 6) return `"${item.title}" has no observable output.`;
    if (!item.durationMinutes || item.durationMinutes < 1) return `"${item.title}" has no time box.`;
  }
  return null;
}
function validateAgenda(agenda) {
  const problems = [];
  if (agenda.foregroundPriority && !agenda.firstHour.priority) problems.push("No foreground action: the First Hour has nothing to execute.");
  for (const item of agendaItems(agenda)) {
    const problem = agendaItemProblem(item);
    if (problem) problems.push(problem);
  }
  return problems;
}
function withCompletionStatus(agenda, completions, nextActions = []) {
  const done = (item) => {
    if (item.planId && item.actionKey) {
      return completions.some((completion) => completion.planId === item.planId && completion.actionKey === item.actionKey && completion.day === agenda.date) ? "done" : item.status;
    }
    if (item.nextActionId) return nextActions.find((action) => action.id === item.nextActionId)?.status === "done" ? "done" : item.status;
    return item.status;
  };
  return {
    ...agenda,
    firstHour: { ...agenda.firstHour, ...agenda.firstHour.priority ? { priority: { ...agenda.firstHour.priority, status: done(agenda.firstHour.priority) } } : {} },
    dailyStack: agenda.dailyStack.map((item) => ({ ...item, status: done(item) }))
  };
}
var COMPENSATION_PATTERN = /\b(double|twice as|extra|make up|makeup|catch[- ]?up|skip (a |the )?(meal|breakfast|lunch|dinner)|fast(ing)? (all|the whole) day|punish|burn (it )?off)\b/i;
function carryForwardProblem(text2) {
  const trimmed = text2.trim();
  if (trimmed.length < 5 || trimmed.length > 200) return "A carry-forward item is one short physical action (5\u2013200 characters).";
  if (isGenericAgendaTitle(trimmed)) return "Ambiguity stop: name the physical action, not a theme.";
  if (COMPENSATION_PATTERN.test(trimmed)) return "No Catch-Up: tomorrow does not pay for today. Carry one normal action, not a make-up.";
  return null;
}
function suggestPillarReview(agenda) {
  const items = agendaItems(agenda).filter((item) => item.pillar);
  const order = [...new Set(items.map((item) => item.pillar))];
  return order.map((pillar) => {
    const forPillar = items.filter((item) => item.pillar === pillar);
    const done = forPillar.filter((item) => item.status === "done");
    const score = done.length === 0 ? "miss" : done.length === forPillar.length ? "hit" : "partial";
    return { pillar, score, ...done.length ? { completed: done.map((item) => item.title).join("; ").slice(0, 300) } : {} };
  });
}
function continuityView(dayRecords, today) {
  return Array.from({ length: 7 }, (_, index) => {
    const day = addDays(today, index - 6);
    const verdict = dayRecords.find((record) => record.day === day)?.verdict;
    const symbol = verdict === "full_day" ? "\u2705" : verdict === "mvd" ? "\u26A1" : verdict === "miss" ? "\u274C" : "\xB7";
    return { day, ...verdict ? { verdict } : {}, symbol };
  });
}
function dayInsight(continuity, verdict) {
  const shown = continuity.filter((day) => day.verdict);
  const counted2 = shown.filter((day) => day.verdict !== "miss").length;
  if (verdict === "miss") return "A miss is data. Tomorrow starts as a Recovery Day: one small thing, then close.";
  if (verdict === "mvd") return `Minimum Viable Day kept the chain: ${counted2} of the last ${Math.max(shown.length, 1)} recorded days counted.`;
  const streak = [...continuity].reverse().findIndex((day) => !day.verdict || day.verdict === "miss");
  const run = streak === -1 ? continuity.length : streak;
  return run >= 3 ? `${run} days in a row that counted. Keep it boring.` : `${counted2} of the last ${Math.max(shown.length, 1)} recorded days counted. Continuity beats intensity.`;
}
function midDayReplanDecision(reason) {
  if (canMiddayReplan(reason)) {
    return { allowed: true, code: "replan_allowed", message: "Declared change accepted. Today is rebuilt from your plan; nothing from earlier is carried as debt." };
  }
  return {
    allowed: false,
    code: "no_midday_negotiation",
    message: "The plan was made this morning and it stands. If it feels heavy, do the smallest version of the next item and close the day. Tomorrow is rebuilt automatically."
  };
}
function scoreAgendaDay(agenda, criticalPillars) {
  const items = agendaItems(agenda).filter((item) => item.kind !== "next_action");
  const critical = new Set(criticalPillars);
  const criticalItems = items.filter((item) => item.pillar && critical.has(item.pillar));
  const requiredPillars = new Set(criticalItems.map((item) => item.pillar));
  const completedPillars = new Set(criticalItems.filter((item) => item.status === "done").map((item) => item.pillar));
  const mvdActionCompleted = agenda.firstHour.priority?.status === "done" || items.some((item) => item.status === "done");
  const scored = scoreDay({
    completedCritical: completedPillars.size,
    requiredCritical: requiredPillars.size,
    recoveryMode: agenda.mode === "recovery",
    mvdActionCompleted
  });
  const verdict = scored === "miss" && mvdActionCompleted ? "mvd" : scored;
  return { verdict, requiredCritical: requiredPillars.size, completedCritical: completedPillars.size, mvdActionCompleted };
}
function planProgress(plan, date) {
  return { dayIndex: Math.max(0, Math.min(PLAN_LENGTH_DAYS, planDayIndex(plan, date))), of: PLAN_LENGTH_DAYS };
}

// src/recurrence.ts
var DAY_MS = 864e5;
function lastDayOfMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}
function safeTimezone(timezone) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone || "UTC" }).format(/* @__PURE__ */ new Date(0));
    return timezone || "UTC";
  } catch {
    return "UTC";
  }
}
function zonedParts(value, timezone) {
  const tz = safeTimezone(timezone);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
  }).formatToParts(value);
  const read = (type) => Number(parts.find((part) => part.type === type)?.value);
  return {
    year: read("year"),
    month: read("month"),
    day: read("day"),
    hour: read("hour"),
    minute: read("minute"),
    second: read("second"),
    millisecond: value.getUTCMilliseconds()
  };
}
function localPartsToDate(parts, timezone) {
  const tz = safeTimezone(timezone);
  const desiredAsUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
    parts.millisecond
  );
  let candidate = desiredAsUtc;
  for (let pass = 0; pass < 4; pass += 1) {
    const observed = zonedParts(new Date(candidate), tz);
    const observedAsUtc = Date.UTC(
      observed.year,
      observed.month - 1,
      observed.day,
      observed.hour,
      observed.minute,
      observed.second,
      parts.millisecond
    );
    const delta = observedAsUtc - desiredAsUtc;
    if (delta === 0) break;
    candidate -= delta;
  }
  return new Date(candidate);
}
function localDayIndex(parts) {
  return Math.floor(Date.UTC(parts.year, parts.month - 1, parts.day) / DAY_MS);
}
function addLocalDays(anchor, days, timezone) {
  const dayDate = new Date(Date.UTC(anchor.year, anchor.month - 1, anchor.day + days));
  return localPartsToDate({
    ...anchor,
    year: dayDate.getUTCFullYear(),
    month: dayDate.getUTCMonth() + 1,
    day: dayDate.getUTCDate()
  }, timezone);
}
function addLocalMonthsClamped(anchor, months, timezone) {
  const absoluteMonth = anchor.year * 12 + (anchor.month - 1) + months;
  const targetYear = Math.floor(absoluteMonth / 12);
  const targetMonthIndex = (absoluteMonth % 12 + 12) % 12;
  const targetMonth = targetMonthIndex + 1;
  return localPartsToDate({
    ...anchor,
    year: targetYear,
    month: targetMonth,
    day: Math.min(anchor.day, lastDayOfMonth(targetYear, targetMonth))
  }, timezone);
}
function addLocalYearsClamped(anchor, years, timezone) {
  const targetYear = anchor.year + years;
  return localPartsToDate({
    ...anchor,
    year: targetYear,
    day: Math.min(anchor.day, lastDayOfMonth(targetYear, anchor.month))
  }, timezone);
}
function occurrenceFromAnchor(anchor, occurrence, recurrence, timezone) {
  const frequency = recurrence.frequency;
  if (!frequency || Number.isNaN(anchor.getTime())) return void 0;
  const interval = Math.max(1, Math.min(365, Math.trunc(recurrence.interval ?? 1)));
  const parts = zonedParts(anchor, timezone);
  if (frequency === "daily") return addLocalDays(parts, occurrence * interval, timezone);
  if (frequency === "weekly") return addLocalDays(parts, occurrence * interval * 7, timezone);
  if (frequency === "monthly") return addLocalMonthsClamped(parts, occurrence * interval, timezone);
  if (frequency === "yearly") return addLocalYearsClamped(parts, occurrence * interval, timezone);
  return void 0;
}
function addRecurrence(base, recurrence, timezone = recurrence.timezone) {
  return occurrenceFromAnchor(base, 1, recurrence, timezone);
}
function nextRecurringOccurrence(scheduledAt, completedAt, recurrence, timezone = recurrence.timezone) {
  if (Number.isNaN(scheduledAt.getTime()) || Number.isNaN(completedAt.getTime())) return void 0;
  const frequency = recurrence.frequency;
  if (!frequency) return void 0;
  const tz = safeTimezone(timezone);
  const interval = Math.max(1, Math.min(365, Math.trunc(recurrence.interval ?? 1)));
  const scheduledLocal = zonedParts(scheduledAt, tz);
  const completedLocal = zonedParts(completedAt, tz);
  let occurrence = 1;
  if (frequency === "daily" || frequency === "weekly") {
    const stepDays = frequency === "daily" ? interval : interval * 7;
    const deltaDays = localDayIndex(completedLocal) - localDayIndex(scheduledLocal);
    occurrence = Math.max(1, Math.floor(deltaDays / stepDays));
  } else if (frequency === "monthly") {
    const monthDelta = (completedLocal.year - scheduledLocal.year) * 12 + completedLocal.month - scheduledLocal.month;
    occurrence = Math.max(1, Math.floor(monthDelta / interval));
  } else {
    const yearDelta = completedLocal.year - scheduledLocal.year;
    occurrence = Math.max(1, Math.floor(yearDelta / interval));
  }
  let candidate = occurrenceFromAnchor(scheduledAt, occurrence, recurrence, tz);
  if (!candidate) return void 0;
  while (candidate.getTime() <= completedAt.getTime()) {
    occurrence += 1;
    candidate = occurrenceFromAnchor(scheduledAt, occurrence, recurrence, tz);
    if (!candidate) return void 0;
  }
  return candidate;
}
function parseAnchor(value) {
  if (!value) return void 0;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? void 0 : parsed;
}
function laterOf(a, b) {
  return b && b.getTime() > a.getTime() ? b : a;
}
function nextRecurringSchedule(schedule, completedAt, recurrence, timezoneOverride) {
  const timezone = recurrence.timezone ?? timezoneOverride ?? "UTC";
  const dueAnchor = parseAnchor(recurrence.anchorDueAt) ?? schedule.dueAt;
  const startAnchor = parseAnchor(recurrence.anchorStartsAt) ?? schedule.startsAt;
  const hasExplicitSchedule = Boolean(dueAnchor || startAnchor);
  const nextDue = dueAnchor ? nextRecurringOccurrence(dueAnchor, laterOf(completedAt, schedule.dueAt), recurrence, timezone) : !hasExplicitSchedule ? nextRecurringOccurrence(completedAt, completedAt, recurrence, timezone) : void 0;
  const nextStart = startAnchor ? nextRecurringOccurrence(startAnchor, laterOf(completedAt, schedule.startsAt), recurrence, timezone) : void 0;
  let nextEnd;
  if (nextStart && schedule.startsAt && schedule.endsAt) {
    const duration = schedule.endsAt.getTime() - schedule.startsAt.getTime();
    if (Number.isFinite(duration) && duration >= 0) {
      nextEnd = new Date(nextStart.getTime() + duration);
    }
  }
  return { dueAt: nextDue, startsAt: nextStart, endsAt: nextEnd };
}

// src/intake/draft.ts
var DRAFT_STORAGE_KEY = "apm.intake.draft.v1";
var DRAFT_MAX_BYTES = 64e3;
var CATCH_ALL_MAX_CHARS = 4e3;
function emptyDraft(now) {
  return { bankVersion: BANK_VERSION, version: 0, answers: {}, answeredAt: {}, cursor: "games", updatedAt: now };
}
function clean(answers) {
  const out = {};
  for (const [key, value] of Object.entries(answers)) if (value !== void 0) out[key] = value;
  return out;
}
function setDraftAnswer(draft, id, value, now) {
  let answer = value;
  if (id === "catchall" && typeof answer === "string") answer = answer.slice(0, CATCH_ALL_MAX_CHARS);
  const answers = clean(withAnswer(draft.answers, id, answer));
  return { ...draft, answers, answeredAt: { ...draft.answeredAt, [id]: now }, version: draft.version + 1, updatedAt: now };
}
function patchDraft(draft, patch, now) {
  const answeredAt = { ...draft.answeredAt };
  for (const key of Object.keys(patch)) answeredAt[key] = now;
  return { ...draft, answers: { ...draft.answers, ...patch }, answeredAt, version: draft.version + 1, updatedAt: now };
}
function setDraftCursor(draft, cursor, now) {
  if (draft.cursor === cursor) return draft;
  return { ...draft, cursor, version: draft.version + 1, updatedAt: now };
}
function mergeDrafts(a, b) {
  const answers = {};
  const answeredAt = {};
  const keys = /* @__PURE__ */ new Set([...Object.keys(a.answeredAt), ...Object.keys(b.answeredAt), ...Object.keys(a.answers), ...Object.keys(b.answers)]);
  for (const key of keys) {
    const ta = a.answeredAt[key] ?? -1;
    const tb = b.answeredAt[key] ?? -1;
    const winner = tb > ta ? b : a;
    const time = Math.max(ta, tb);
    if (key in winner.answers) answers[key] = winner.answers[key];
    if (time >= 0) answeredAt[key] = time;
  }
  const newer = b.updatedAt > a.updatedAt ? b : a;
  return {
    bankVersion: Math.max(a.bankVersion, b.bankVersion),
    version: Math.max(a.version, b.version) + 1,
    answers,
    answeredAt,
    cursor: newer.cursor,
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
    ...a.installedVersion !== void 0 || b.installedVersion !== void 0 ? { installedVersion: Math.max(a.installedVersion ?? 0, b.installedVersion ?? 0) } : {}
  };
}
function upgradeDraft(draft) {
  if (draft.bankVersion >= BANK_VERSION) return draft;
  return { ...draft, answers: clean(migrateAnswers(draft.answers, draft.bankVersion, BANK_VERSION)), bankVersion: BANK_VERSION };
}
function parseDraft(raw, now) {
  if (!raw || typeof raw !== "object") return emptyDraft(now);
  const value = raw;
  if (typeof value.answers !== "object" || value.answers === null || typeof value.version !== "number") return emptyDraft(now);
  return upgradeDraft({
    bankVersion: typeof value.bankVersion === "number" ? value.bankVersion : 1,
    version: value.version,
    answers: value.answers,
    answeredAt: typeof value.answeredAt === "object" && value.answeredAt ? value.answeredAt : {},
    cursor: typeof value.cursor === "string" && value.cursor ? value.cursor : resumeCursor(value.answers),
    updatedAt: typeof value.updatedAt === "number" ? value.updatedAt : now,
    ...typeof value.installedVersion === "number" ? { installedVersion: value.installedVersion } : {}
  });
}
function answeredCount(draft) {
  return Object.keys(draft.answers).filter((key) => !key.startsWith("_") && !key.startsWith("crit_") && !key.startsWith("trk_") && key !== "mode" && key !== "sysname" && key !== "push").length;
}

// src/index.ts
function calendarDateInTimezone(value, timezone) {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "";
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(date);
    const read = (type) => parts.find((part) => part.type === type)?.value ?? "";
    const year = read("year");
    const month = read("month");
    const day = read("day");
    return year && month && day ? `${year}-${month}-${day}` : date.toISOString().slice(0, 10);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}
function compareGoals(a, b) {
  if (a.priority !== b.priority) return a.priority - b.priority;
  const healthRank = {
    at_risk: 0,
    stalled: 1,
    unknown: 2,
    on_track: 3
  };
  return healthRank[a.health] - healthRank[b.health];
}
function selectStandardNumberOneMove(graph) {
  const foregroundGoalId = graph.personalOS?.foregroundGoalId;
  if (foregroundGoalId) {
    const foreground = graph.nextActions.find(
      (candidate) => candidate.goalId === foregroundGoalId && candidate.status === "open"
    );
    if (foreground) return foreground;
  }
  const activeGoals = graph.goals.filter((goal) => goal.status === "active").sort(compareGoals);
  for (const goal of activeGoals) {
    const action = graph.nextActions.find(
      (candidate) => candidate.goalId === goal.id && candidate.status === "open"
    );
    if (action) return action;
  }
  return graph.nextActions.find((candidate) => candidate.status === "open");
}
function calendarEventDate(graph, event) {
  if (event.allDay) {
    if (event.provider === "device") {
      return calendarDateInTimezone(event.startsAt, event.timezone ?? graph.identity.timezone);
    }
    return event.startsAt.slice(0, 10);
  }
  return calendarDateInTimezone(event.startsAt, graph.identity.timezone);
}
function calendarBlocks(graph, date) {
  const blocks = /* @__PURE__ */ new Map();
  for (const event of graph.calendarEvents.filter((candidate) => !candidate.deleted && calendarEventDate(graph, candidate) === date).sort((a, b) => a.startsAt.localeCompare(b.startsAt))) {
    const key = `${event.provider}:${event.externalEventId}:${event.startsAt}`;
    const existing = blocks.get(key);
    if (existing) {
      if (event.connectionId && !existing.connectionIds?.includes(event.connectionId)) existing.connectionIds = [...existing.connectionIds ?? [], event.connectionId];
      continue;
    }
    blocks.set(key, {
      id: `calendar:${event.id}`,
      title: event.title || "Busy",
      startAt: event.startsAt,
      endAt: event.endsAt,
      source: "calendar",
      ...event.connectionId ? { connectionIds: [event.connectionId] } : {}
    });
  }
  return [...blocks.values()];
}
function lifeOsBlocks(graph, date, minImportance = 1) {
  const timezone = graph.identity.timezone;
  return (graph.lifeAdminItems ?? []).filter((item) => {
    if (["completed", "cancelled", "paused"].includes(item.status) || item.importance < minImportance) return false;
    const scheduledToday = Boolean(item.startsAt && calendarDateInTimezone(item.startsAt, timezone) === date);
    const dueToday = Boolean(item.dueAt && calendarDateInTimezone(item.dueAt, timezone) === date);
    return scheduledToday || dueToday;
  }).sort((a, b) => (a.startsAt ?? a.dueAt ?? "").localeCompare(b.startsAt ?? b.dueAt ?? "")).map((item) => {
    const scheduledToday = Boolean(item.startsAt && calendarDateInTimezone(item.startsAt, timezone) === date);
    return {
      id: `life-os:${item.id}`,
      title: item.title,
      startAt: scheduledToday ? item.startsAt : void 0,
      endAt: scheduledToday ? item.endsAt : void 0,
      lifeAdminItemId: item.id,
      source: "life_os"
    };
  });
}
function actionBlock(action) {
  if (!action) return [];
  const problem = executableActionProblem(action.title);
  return [
    {
      id: `action:${action.id}`,
      title: problem ? `Clarify next action: ${action.title}` : action.title,
      actionId: action.id,
      goalId: action.goalId,
      source: "methodology"
    }
  ];
}
function buildDailyPlan(graph, options2 = {}) {
  const date = options2.date ?? calendarDateInTimezone(options2.now ?? /* @__PURE__ */ new Date(), graph.identity.timezone);
  const continuityRecovery = dayStateFromGraph(graph, date, false).state === "missed_yesterday";
  const mode = options2.mode ?? (continuityRecovery ? "recovery" : graph.personalOS?.activeMode ?? "standard");
  const numberOneMove = mode === "recovery" ? selectMinimumViableAction(graph) : selectStandardNumberOneMove(graph);
  const openActions = graph.nextActions.filter((action) => action.status === "open");
  const doneActions = graph.nextActions.filter((action) => action.status === "done");
  const completionState = openActions.length === 0 && doneActions.length > 0 ? "complete" : doneActions.length > 0 ? "in_progress" : "not_started";
  const calendar = calendarBlocks(graph, date);
  const lifeOs = lifeOsBlocks(graph, date, mode === "recovery" ? 4 : 1);
  const firstMove = actionBlock(numberOneMove);
  const blocks = mode === "recovery" ? [...calendar, ...lifeOs, ...firstMove] : [...firstMove, ...calendar, ...lifeOs];
  return {
    userId: graph.identity.userId,
    date,
    mode,
    numberOneMove,
    morningSequence: graph.personalOS?.morningSequence ?? [],
    blocks,
    routineIds: graph.routines.filter((routine) => routine.active).map((routine) => routine.id),
    commitmentIds: graph.commitments.filter((commitment) => !["verified", "closed", "dismissed"].includes(commitment.status)).map((commitment) => commitment.id),
    approvalActionIds: graph.actions.filter((action) => {
      if (action.status !== "prepared" || !action.requiresApproval) return false;
      if (!action.idempotencyKey.startsWith("suite:")) return true;
      if (!graph.entitlement || !["life_os", "autopilot"].includes(graph.entitlement.plan) || !["active", "trialing"].includes(graph.entitlement.status)) return false;
      if (action.payload.suiteProposal === "reply" && action.payload.aiGenerated !== true) return false;
      if (typeof action.payload.day === "string" && action.payload.day !== date) return false;
      const proposal = action.payload.suiteProposal;
      const deadlines = proposal === "calendar_fix" ? [action.payload.originalStartsAt] : proposal === "clear_day" ? [action.payload.expiresAt, action.payload.originalStartsAt] : [action.payload.expiresAt];
      const nowMs = (options2.now ?? /* @__PURE__ */ new Date()).getTime();
      return deadlines.every((deadline) => typeof deadline === "string" && Date.parse(deadline) > nowMs);
    }).map((action) => action.id),
    radarItemIds: graph.radarItems.filter((item) => item.status === "open").map((item) => item.id),
    completionState,
    verdict: mode === "recovery" && completionState === "complete" ? "mvd" : void 0
  };
}
export {
  ACTION_MAX_MINUTES,
  ALL_QUESTIONS,
  BANK_VERSION,
  BED_ROUTINE,
  BED_ROUTINE_GENTLE,
  BED_ROUTINE_SAFETY,
  BED_ROUTINE_STEP,
  BILLIONAIRE_FILTERS,
  BILLIONAIRE_LINEAR_INCOME_PERSONAS,
  BILLIONAIRE_OWNERSHIP_PERSONAS,
  BLOCKERS_QUESTION,
  BODY_FLOOR_ACTION_KEY,
  BODY_PRESCRIPTION_PATTERN,
  BODY_SHAME_PATTERN,
  BRANCH_QUESTIONS,
  BUILTIN_MODES,
  BUILTIN_TRACKS,
  CARRY_DO,
  CARRY_FORWARD_ACTION_KEY,
  CATCH_ALL_MAX_CHARS,
  COACHING_TONE_LABELS,
  COMPENSATION_PATTERN,
  CONSUMER_HEALTH_POLICY_VERSION,
  CORE_LAWS,
  DECISION_ACTION_KEY,
  DEFAULT_HOME_TOUCHPOINT,
  DEFAULT_MOVEMENT_FLOOR,
  DEFAULT_SYSTEM_NAME,
  DOCTOR_LINE,
  DRAFT_MAX_BYTES,
  DRAFT_STORAGE_KEY,
  FIRST_SEVEN_DAYS,
  FLOOR_CHIPS,
  GAMES,
  GENERIC_AGENDA_PATTERNS,
  GOAL_TEMPLATES,
  GRATITUDE_PROMPTS,
  HEALTH_CONSENT_ANSWER_KEY,
  HEALTH_DATA_GAME_IDS,
  HEALTH_DATA_GOAL_IDS,
  HEALTH_DATA_QUESTION_IDS,
  HOME_TOUCHPOINT_ACTION_KEY,
  JOURNAL_PROMPTS,
  LINEAR_EFFORT_PATTERN,
  LOOK_BACK_QUESTIONS,
  MEDITATION_SCRIPTS,
  MIND_PRACTICES,
  MOOD_MVD_THRESHOLD,
  MVD_MAX_MINUTES,
  NATURE_STEPS,
  OBSTACLES,
  OPTION_MIGRATIONS,
  OTHER_LABEL,
  OTHER_OPTION,
  PHASE_BRIDGE_QUESTION,
  PLAN_LENGTH_DAYS,
  PRACTICE_LIBRARY,
  REVEAL_SCREENS,
  SCREEN_PLATES,
  SECONDS_PER_QUESTION,
  SECTIONS,
  SECURITIES_PATTERN,
  SERVICE_ACTS,
  SPECULATIVE_PATTERN,
  SPIRIT_PRACTICES,
  SPIRIT_QUESTION_OPTIONS,
  SYSTEM_NAME_MAX,
  WEEKLY_REFLECTION_QUESTIONS,
  WEEK_ONE_RULES,
  WELCOME_BACK,
  WORK_AREA_LABELS,
  YEAR_HABIT_ACTION_KEY,
  YEAR_HABIT_MAX_MINUTES,
  YEAR_PLAN_DAYS,
  YEAR_PLAN_IF_THEN_COUNT,
  YEAR_PLAN_MAX_GOALS,
  actionAmbiguityProblem,
  actionSafetyProblem,
  adaptivePrimaryGoalPrompt,
  addRecurrence,
  agendaArrivalMinutes,
  agendaItemProblem,
  agendaItems,
  answered,
  answeredCount,
  applyTrackRules,
  arbitrateForeground,
  arbitrationCandidate,
  areaLabel,
  bedRoutineFor,
  bedRoutineGentle,
  bedRoutineOn,
  bodyRedFlags,
  boundaryLines,
  bufferMet,
  buildDailyPlan,
  buildIntakeProfile,
  buildOnePagePlan,
  cadenceDays,
  calendarDateInTimezone,
  canMiddayReplan,
  carriedYearHabit,
  carryForwardProblem,
  chosenGoal,
  classifySuggestedArea,
  clockLabel,
  coachingCheckIn,
  coachingModeChips,
  coachingOpeningQuestion,
  coachingTone,
  compileMorning,
  composeAgenda,
  continuityView,
  dailyPracticeFloors,
  dayInsight,
  dayStateFromGraph,
  daysUntil,
  deadlineWindowFor,
  decideAtDay90,
  deferredForToday,
  deferredQuestionIds,
  deriveDayState,
  detectDrift,
  emptyDraft,
  executableActionProblem,
  faithLanguage,
  faithLanguageAllowed,
  firstStepText,
  firstWeekProgramme,
  floorArea,
  foregroundGame,
  formatHours,
  formatPillarRollUp,
  gameIds,
  gameLabel,
  generateBedRoutine,
  generateGoalPlan,
  generatePractices,
  goalOutcome,
  goalTemplates,
  goalText,
  healthConsentGiven,
  helpers,
  hhmm,
  highPressureSuggested,
  holdingCount,
  isExecutableActionTitle,
  isGenericAgendaTitle,
  isHealthQuestion,
  isObstacleKey,
  isPlanEligible,
  likeliestObstacles,
  mergeDrafts,
  midDayReplanDecision,
  migrateAnswers,
  mindPractices,
  moveSuggestedArea,
  nextRecurringOccurrence,
  nextRecurringSchedule,
  nonNegotiableLines,
  normalizeMorningSequence,
  obstacleByKey,
  onePagePlanText,
  optionLabel,
  options,
  otherText,
  parseDraft,
  parseWeightTarget,
  patchDraft,
  path,
  pillarOn,
  planContextFromGraph,
  planDayIndex,
  planEvidenceStats,
  planProgress,
  practiceDueOn,
  practiceInput,
  practicePillar,
  practicesFromProfile,
  prefillFor,
  prescribesDietOrMedication,
  preselectSpiritPractices,
  progress,
  proposePillars,
  quarterOf,
  quarterWindows,
  questionById,
  questionPath,
  questionTitle,
  questionsLeft,
  quickStartCounts,
  quickStartRecommended,
  rankTap,
  recognizePersona,
  recommendTrackKeys,
  recommendedValue,
  registry,
  reprintAgenda,
  requiredOk,
  requiredReason,
  resolveDeepLink,
  resumeCursor,
  reviewGateVerdict,
  reviewPlanGate,
  rollUpPillars,
  scoreAgendaDay,
  scoreDay,
  selectForeground,
  selectMindPractices,
  selectMinimumViableAction,
  setDraftAnswer,
  setDraftCursor,
  setupCount,
  setupMinutes,
  skippable,
  sliderSpec,
  spiritPractices,
  stabilizationDay,
  stepScreen,
  stripGateLabel,
  suggestPillarReview,
  suggestWeeklyAdjustment,
  suggestedAreaKeys,
  supplyDailyActions,
  synthesizeProfile,
  systemNameOptions,
  targetDate,
  toInstallPayload,
  toggleOption,
  trackRecommendations,
  upgradeDraft,
  validateAgenda,
  validatePlan,
  validateYearPlan,
  visibleAnswers,
  weekStartFor,
  weekdayFromName,
  weekdayName,
  weekdayOf,
  weeklyDebrief,
  weeklyMinutesNeeded,
  weeklyRateCeiling,
  weeklyReviewDue,
  withAnswer,
  withCompletionStatus,
  withoutHealthAnswers,
  yearHabitPractice
};
