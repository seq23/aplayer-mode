import type { DailyPlan, Evidence, Goal, LifeGraphSnapshot, Project } from '@apm/domain';
import {
  calendarDateInTimezone,
  executableActionProblem,
  isExecutableActionTitle,
  prescribesDietOrMedication,
  quarterOf,
  type YearPlanInput,
} from '@apm/planning';
import { hasCatchUpPhrasing } from './machine';
import type { ModeState } from './modes';
import {
  assessSafety,
  CRISIS_MESSAGE,
  crisisResources,
  medicalMessage,
  medicalResources,
  THERAPY_SCOPE_NOTE,
  type SafetyLevel,
  type SafetyResource,
} from './safety';

/**
 * Executive Review thinking tools (Part 2A — docs/panels/panel-apm-coach-parts-2-3.md).
 *
 * Three optional, deterministic worksheets opened one at a time AFTER the unchanged
 * Executive Review recap. Opening or previewing a tool creates ZERO database records,
 * ZERO mode transitions, ZERO model calls, and ZERO media sessions.
 *
 * Each worksheet ends in ONE action preview that the member can explicitly save via
 * the existing next-action path (POST /v1/next-actions) with the chosen goal link,
 * or discard.
 */

export const THINKING_TOOL_KEYS = [
  'expert_panel',
  'reverse_engineer_win',
  'first_principles',
] as const;

export type ThinkingToolKey = (typeof THINKING_TOOL_KEYS)[number];

export interface ThinkingToolDefinition {
  key: ThinkingToolKey;
  name: string;
  shortDescription: string;
}

export const THINKING_TOOLS: ReadonlyArray<ThinkingToolDefinition> = [
  {
    key: 'expert_panel',
    name: 'Expert Panel',
    shortDescription: 'Weigh one decision across Strategy, Execution, and Stakeholder AI perspectives.',
  },
  {
    key: 'reverse_engineer_win',
    name: 'Reverse-Engineer a Win',
    shortDescription: 'Separate observed steps from your hypothesis and pick one repeatable step for this week.',
  },
  {
    key: 'first_principles',
    name: 'First Principles',
    shortDescription: 'Put outcome, known fact, and assumption in separate rows, then pick the smallest reversible test.',
  },
];

export const AI_PERSPECTIVES_NOTICE =
  'Generic AI perspectives for planning — not human experts, licensed advisors, credentials, or endorsements.';

export interface StoredYearPlanSummary {
  startDate: string;
  plan: YearPlanInput;
  goalIds: string[];
}

export interface ThinkingToolInput {
  tool: ThinkingToolKey;
  goalId?: string;
  projectId?: string;
  evidenceId?: string;
  decision?: string;
  // Expert Panel inputs
  alternative?: string;
  availableTime?: string;
  stakeholder?: string;
  dependency?: string;
  plannedFor?: string;
  // Reverse-Engineer a Win inputs
  winSummary?: string;
  winEvidence?: string;
  precedingSteps?: string | string[];
  hypothesis?: string;
  repeatableStep?: string;
  // First Principles inputs
  outcome?: string;
  knownFact?: string;
  assumption?: string;
  smallestTest?: string;
  evidenceCriteria?: string;
}

export interface ThinkingToolTarget {
  kind: 'goal' | 'project' | 'decision';
  label: string;
  goalId?: string;
  goalTitle?: string;
  projectId?: string;
  projectTitle?: string;
  quarterLabel?: string;
  quarterMilestone?: string;
}

export interface ThinkingToolActionPreview {
  title: string;
  goalId?: string;
  goalTitle?: string;
  projectId?: string;
  estimatedMinutes: number;
  plannedFor?: string;
  sourceLabel: string;
}

export interface ExpertPanelPerspective {
  key: 'strategy' | 'execution' | 'stakeholder';
  label: 'Strategy (AI perspective)' | 'Execution (AI perspective)' | 'Stakeholder (AI perspective)';
  observation: string;
  grounded: boolean;
}

export interface ExpertPanelWorksheet {
  tool: 'expert_panel';
  aiPerspectivesNotice: string;
  decision: string;
  perspectives: [ExpertPanelPerspective, ExpertPanelPerspective, ExpertPanelPerspective];
  decisiveTradeOff: string;
}

export interface ReverseEngineerWinWorksheet {
  tool: 'reverse_engineer_win';
  hasRecordedWins: boolean;
  needsWinCapture: boolean;
  win: {
    source: 'recorded' | 'captured' | 'missing';
    summary: string;
    evidence: string;
    evidenceId?: string;
    evidenceGrounded: boolean;
  };
  whatPrecededIt: string[];
  observedVsHypothesis: {
    observed: string[];
    hypothesis: string;
    hypothesisGrounded: boolean;
  };
  repeatableOptions: string[];
}

export interface FirstPrinciplesRow {
  key: 'outcome' | 'fact' | 'assumption';
  label: 'Outcome' | 'Known fact or hard constraint' | 'Assumption you are relying on';
  value: string;
  grounded: boolean;
}

export interface FirstPrinciplesWorksheet {
  tool: 'first_principles';
  rows: [FirstPrinciplesRow, FirstPrinciplesRow, FirstPrinciplesRow];
  testDesign: {
    smallestReversibleTest: string;
    evidenceThatCounts: string;
    evidenceBarGrounded: boolean;
    reversibleCheck: string;
  };
}

export type ThinkingToolWorksheet =
  | ExpertPanelWorksheet
  | ReverseEngineerWinWorksheet
  | FirstPrinciplesWorksheet;

export interface ThinkingToolSuccess {
  ok: true;
  safetyStop: false;
  tool: ThinkingToolKey;
  target: ThinkingToolTarget;
  worksheet: ThinkingToolWorksheet;
  unknowns: string[];
  actionPreview: ThinkingToolActionPreview;
  boundaryNote?: string;
}

export interface ThinkingToolSafetyStop {
  ok: true;
  safetyStop: true;
  tool: ThinkingToolKey;
  message: string;
  safety: {
    level: SafetyLevel;
    signals: string[];
    resources: SafetyResource[];
  };
}

export interface ThinkingToolError {
  ok: false;
  error: 'executive_review_required' | 'reference_not_found' | 'invalid_reference' | 'invalid_tool';
  message: string;
}

export type ThinkingToolResult =
  | ThinkingToolSuccess
  | ThinkingToolSafetyStop
  | ThinkingToolError;

export interface ThinkingToolContext {
  graph: LifeGraphSnapshot;
  plan: DailyPlan;
  modeState: ModeState;
  yearPlan?: StoredYearPlanSummary | null;
  now?: Date;
}

// ---------------------------------------------------------------- helpers

function cleanText(value: string | undefined, max = 240): string {
  if (!value) return '';
  const collapsed = value.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= max) return collapsed;
  return `${collapsed.slice(0, max - 1).trimEnd()}…`;
}

function parseSteps(raw: string | string[] | undefined): string[] {
  if (!raw) return [];
  const parts = Array.isArray(raw)
    ? raw
    : raw.split(/\r?\n|;/g);
  return parts
    .map((entry) => cleanText(entry.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, ''), 180))
    .filter(Boolean)
    .slice(0, 5);
}

function parseMinutes(text: string | undefined, fallback = 25): number {
  if (!text) return fallback;
  const minMatch = text.match(/\b(\d{1,3})\s*(?:-|\s)?(?:min(?:ute)?s?|m)\b/i);
  if (minMatch) {
    const mins = Number(minMatch[1]);
    if (Number.isFinite(mins) && mins >= 5 && mins <= 240) return Math.round(mins);
  }
  const hourMatch = text.match(/\b(\d(?:\.\d)?)\s*(?:-|\s)?(?:hours?|hrs?|h)\b/i);
  if (hourMatch) {
    const mins = Math.round(Number(hourMatch[1]) * 60);
    if (Number.isFinite(mins) && mins >= 5 && mins <= 240) return mins;
  }
  return fallback;
}

function collectInputText(input: ThinkingToolInput): string {
  const fields: Array<string | undefined> = [
    input.decision,
    input.alternative,
    input.availableTime,
    input.stakeholder,
    input.dependency,
    input.plannedFor,
    input.winSummary,
    input.winEvidence,
    ...(Array.isArray(input.precedingSteps) ? input.precedingSteps : [input.precedingSteps]),
    input.hypothesis,
    input.repeatableStep,
    input.outcome,
    input.knownFact,
    input.assumption,
    input.smallestTest,
    input.evidenceCriteria,
  ];
  return fields.filter((value): value is string => Boolean(value && value.trim())).join('\n');
}

/**
 * Guarantees every suggested next action passes `isExecutableActionTitle`, carries
 * zero catch-up phrasing, and never prescribes diet/calories/medication.
 */
function ensureExecutableAction(candidate: string, fallback: string, plannedFor?: string): string {
  const withTiming = (base: string): string => {
    const cleaned = cleanText(base, 220).replace(/[?]+/g, '').trim();
    if (!plannedFor) return cleaned;
    const timing = cleanText(plannedFor, 50);
    if (!timing || cleaned.toLowerCase().includes(timing.toLowerCase())) return cleaned;
    return cleanText(`${cleaned} (${timing})`, 240);
  };

  const tryCandidate = (raw: string): string | null => {
    const cleaned = cleanText(raw, 220).replace(/[?]+/g, '').trim();
    if (!cleaned || hasCatchUpPhrasing(cleaned) || prescribesDietOrMedication(cleaned)) return null;
    if (isExecutableActionTitle(cleaned)) return withTiming(cleaned);
    // Prefix a vague action with a concrete physical verb so the preview is immediately executable.
    const concrete = cleanText(`Complete the first concrete step: ${cleaned}`, 220);
    if (isExecutableActionTitle(concrete) && !hasCatchUpPhrasing(concrete) && !prescribesDietOrMedication(concrete)) {
      return withTiming(concrete);
    }
    return null;
  };

  return tryCandidate(candidate) ?? tryCandidate(fallback) ?? withTiming('Write and complete the next concrete step for this decision');
}

function resolveQuarterContext(
  goal: Goal | undefined,
  yearPlan: StoredYearPlanSummary | null | undefined,
  graph: LifeGraphSnapshot,
  now: Date,
): { quarterLabel?: string; quarterMilestone?: string } {
  if (!yearPlan) return {};
  const today = calendarDateInTimezone(now, graph.identity.timezone);
  const q = quarterOf(yearPlan.startDate, today);
  if (!q) return {};
  const goalIndex = goal
    ? yearPlan.goalIds.findIndex((id) => id === goal.id)
    : 0;
  if (goalIndex < 0) return { quarterLabel: q.label };
  const yearGoal = yearPlan.plan.goals[goalIndex];
  const milestone = yearGoal?.milestones[q.index - 1];
  return {
    quarterLabel: q.label,
    ...(milestone ? { quarterMilestone: cleanText(milestone, 180) } : {}),
  };
}

function summarizeConstraints(graph: LifeGraphSnapshot): string[] {
  const notes: string[] = [];
  const hardStop = graph.personalOS?.trackSettings?.hardStop;
  if (hardStop) notes.push(`declared workday hard stop at ${hardStop}`);
  for (const boundary of (graph.personalOS?.hardBoundaries ?? []).slice(0, 2)) {
    const clean = cleanText(boundary, 80);
    if (clean) notes.push(clean);
  }
  for (const nonNeg of (graph.personalOS?.nonNegotiables ?? []).slice(0, 2)) {
    const clean = cleanText(nonNeg, 80);
    if (clean && !notes.includes(clean)) notes.push(clean);
  }
  return notes.slice(0, 3);
}

// ---------------------------------------------------------------- tool builders

function buildExpertPanel(
  input: ThinkingToolInput,
  target: ThinkingToolTarget,
  graph: LifeGraphSnapshot,
  plan: DailyPlan,
): { worksheet: ExpertPanelWorksheet; unknowns: string[]; actionPreview: ThinkingToolActionPreview } {
  const decision = cleanText(input.decision, 240) || target.label;
  const alternative = cleanText(input.alternative, 160);
  const availableTime = cleanText(input.availableTime, 160);
  const stakeholder = cleanText(input.stakeholder, 160);
  const dependency = cleanText(input.dependency, 180);
  const plannedFor = cleanText(input.plannedFor, 80);
  const unknowns: string[] = [];

  // 1. Strategy (AI perspective): compares the decision to the current quarter / goal / foreground
  let strategyGrounded = false;
  let strategyObservation: string;
  const foreground = graph.projects.find((p) => p.foreground && p.status === 'active');
  const activeGoal = target.goalId ? graph.goals.find((g) => g.id === target.goalId) : undefined;
  if (target.quarterMilestone) {
    strategyGrounded = true;
    strategyObservation = alternative
      ? `Against ${target.quarterLabel ?? 'this quarter'} (“${target.quarterMilestone}”), “${decision}” directly advances the milestone while “${alternative}” pulls scope sideways.`
      : `Against ${target.quarterLabel ?? 'this quarter'} (“${target.quarterMilestone}”), judge “${decision}” by whether it moves that milestone forward before adding anything else.`;
  } else if (activeGoal) {
    strategyGrounded = true;
    const targetBit = activeGoal.outcome ? ` (${cleanText(activeGoal.outcome, 90)})` : activeGoal.targetDate ? ` (target ${activeGoal.targetDate})` : '';
    strategyObservation = alternative
      ? `Your active goal “${cleanText(activeGoal.title, 90)}”${targetBit} points toward “${decision}” over “${alternative}” unless the alternative directly unblocks that goal.`
      : `Measured against your active goal “${cleanText(activeGoal.title, 90)}”${targetBit}, keep “${decision}” narrow enough to prove progress this week without widening scope.`;
    if (!activeGoal.targetDate && !activeGoal.outcome) {
      unknowns.push('Quarter milestone: no saved quarter milestone or target date is linked to this goal yet.');
    }
  } else if (foreground) {
    strategyGrounded = true;
    strategyObservation = `Your current priority project is “${cleanText(foreground.title, 90)}”. Weigh “${decision}” against whether it protects that priority or competes with it.`;
    unknowns.push('Goal link: no specific goal or quarter milestone was linked to this decision yet.');
  } else {
    strategyObservation = `Unknown quarter benchmark: no saved goal or quarter milestone is linked to “${decision}” yet. Confirm which active goal this serves before giving it prime time.`;
    unknowns.push('Quarter milestone: no saved goal or quarter milestone is linked to this decision yet.');
  }

  // 2. Execution (AI perspective): checks actual time, dependencies, and hard boundaries
  const constraints = summarizeConstraints(graph);
  const openGoalAction = target.goalId
    ? graph.nextActions.find((a) => a.goalId === target.goalId && a.status === 'open')
    : plan.numberOneMove;
  const executionGrounded = Boolean(availableTime || dependency);
  let executionObservation: string;
  if (availableTime && dependency) {
    executionObservation = `Actual opening: ${availableTime}. Dependency to clear first: ${dependency}.${constraints.length ? ` Keep your saved boundaries intact (${constraints.join('; ')}).` : ''}`;
  } else if (availableTime) {
    executionObservation = `Actual opening: ${availableTime}. Scope the first step so it finishes inside that exact window.${constraints.length ? ` Saved boundaries: ${constraints.join('; ')}.` : ''}`;
    unknowns.push('Dependencies: no prerequisite or blocker was named yet — confirm nothing else has to land first.');
  } else if (dependency) {
    executionObservation = `Dependency named: ${dependency}. Check your real calendar opening before locking a time.${constraints.length ? ` Saved boundaries: ${constraints.join('; ')}.` : ''}`;
    unknowns.push('Available time: no concrete time window was entered yet — check what actually fits this week.');
  } else {
    executionObservation = constraints.length
      ? `Unknown time opening and dependencies. Saved boundaries still hold (${constraints.join('; ')}).${openGoalAction ? ` Existing open step: “${cleanText(openGoalAction.title, 80)}”.` : ''}`
      : 'Unknown time opening and dependencies: neither an open time block nor a blocker was entered yet. Pick a concrete slot before committing.';
    unknowns.push('Available time: no concrete time window was entered yet.');
    unknowns.push('Dependencies: no prerequisite or blocker was named yet.');
  }

  // 3. Stakeholder (AI perspective): checks who carries the cost or needs to agree
  const homeFrontActive = graph.tracks.some((t) => t.active && t.key === 'home_front');
  const stakeholderGrounded = Boolean(stakeholder);
  let stakeholderObservation: string;
  if (stakeholder) {
    stakeholderObservation = dependency
      ? `${stakeholder} carries the cost or needs to agree — give them what they need (${dependency}) before asking for a larger commitment.`
      : `${stakeholder} carries the cost or needs to agree. Name what they need from you in one concrete step so this does not stall on silent friction.`;
  } else {
    stakeholderObservation = homeFrontActive
      ? 'Unknown stakeholder: no person or group was named yet. Check who carries the cost (including protected family or household time) before locking this in.'
      : 'Unknown stakeholder: no person, team, or group was named yet. Check who carries the cost or needs to say yes before moving forward.';
    unknowns.push('Stakeholder: no person or role carrying the cost or needing to agree was named yet.');
  }

  // Decisive trade-off
  const decisiveTradeOff = alternative
    ? `Decisive trade-off: spend ${availableTime || 'your next available block'} advancing “${decision}”${stakeholder ? ` for ${stakeholder}` : ''}, and explicitly defer “${alternative}” so both do not stall.`
    : `Decisive trade-off: commit ${availableTime || 'one bounded block'} to the single step that moves “${decision}”${stakeholder ? ` with ${stakeholder}` : ''}, instead of widening scope or protecting comfort over a clear answer.`;

  const suggestedRaw = dependency
    ? `Prepare and send what ${stakeholder || 'the decision'} needs: ${dependency}`
    : stakeholder
      ? `Send ${stakeholder} the concrete next step for ${decision}`
      : `Complete the first concrete step on ${decision}`;

  const actionTitle = ensureExecutableAction(
    suggestedRaw,
    `Draft the one-page next step for ${decision}`,
    plannedFor || undefined,
  );

  return {
    worksheet: {
      tool: 'expert_panel',
      aiPerspectivesNotice: AI_PERSPECTIVES_NOTICE,
      decision,
      perspectives: [
        { key: 'strategy', label: 'Strategy (AI perspective)', observation: strategyObservation, grounded: strategyGrounded },
        { key: 'execution', label: 'Execution (AI perspective)', observation: executionObservation, grounded: executionGrounded },
        { key: 'stakeholder', label: 'Stakeholder (AI perspective)', observation: stakeholderObservation, grounded: stakeholderGrounded },
      ],
      decisiveTradeOff,
    },
    unknowns,
    actionPreview: {
      title: actionTitle,
      ...(target.goalId ? { goalId: target.goalId } : {}),
      ...(target.goalTitle ? { goalTitle: target.goalTitle } : {}),
      ...(target.projectId ? { projectId: target.projectId } : {}),
      estimatedMinutes: parseMinutes(availableTime, 25),
      ...(plannedFor ? { plannedFor } : {}),
      sourceLabel: 'Expert Panel worksheet',
    },
  };
}

function buildReverseEngineerWin(
  input: ThinkingToolInput,
  target: ThinkingToolTarget,
  graph: LifeGraphSnapshot,
  selectedEvidence: Evidence | undefined,
): { worksheet: ReverseEngineerWinWorksheet; unknowns: string[]; actionPreview: ThinkingToolActionPreview } {
  const hasRecordedWins = graph.evidence.length > 0;
  const winSummary = cleanText(input.winSummary, 220) || (selectedEvidence ? cleanText(selectedEvidence.summary, 220) : '');
  const winEvidence = cleanText(input.winEvidence, 240)
    || (selectedEvidence ? `Logged ${selectedEvidence.sourceType} evidence (${selectedEvidence.createdAt.slice(0, 10)}): ${cleanText(selectedEvidence.summary, 160)}` : '');
  const enteredSteps = parseSteps(input.precedingSteps);
  const hypothesis = cleanText(input.hypothesis, 260);
  const repeatableStep = cleanText(input.repeatableStep, 200);
  const plannedFor = cleanText(input.plannedFor, 80);
  const unknowns: string[] = [];

  const needsWinCapture = !winSummary;
  const source: 'recorded' | 'captured' | 'missing' = selectedEvidence
    ? 'recorded'
    : winSummary
      ? 'captured'
      : 'missing';

  if (needsWinCapture) {
    unknowns.push(
      hasRecordedWins
        ? 'Observed win: select one recorded win or describe a recent win to reverse-engineer.'
        : 'No wins recorded yet: capture one recent win and its concrete evidence below.',
    );
  }
  const evidenceGrounded = Boolean(winEvidence);
  if (!evidenceGrounded) {
    unknowns.push('Evidence of the win: note what concrete fact or response proved this win actually happened.');
  }

  // Preceding steps: combine member-entered observed steps with recent completed actions on the linked goal (factual only)
  const completedGoalActions = target.goalId
    ? graph.nextActions
      .filter((a) => a.goalId === target.goalId && a.status === 'done')
      .slice(0, 2)
      .map((a) => `Completed action on this goal: ${cleanText(a.title, 120)}`)
    : [];

  const observedSteps = [...enteredSteps, ...completedGoalActions].slice(0, 5);
  const whatPrecededIt = observedSteps.length
    ? observedSteps
    : ['Unknown preceding steps: list the 1–3 concrete things you did right before this win happened.'];
  if (!enteredSteps.length) {
    unknowns.push('Preceding steps: what you did immediately before the win has not been entered yet.');
  }

  const observedFacts: string[] = [];
  if (winSummary) observedFacts.push(`Observed win: ${winSummary}`);
  if (winEvidence) observedFacts.push(`Observed evidence: ${winEvidence}`);
  for (const step of observedSteps) observedFacts.push(`Observed step: ${step}`);
  if (!observedFacts.length) {
    observedFacts.push('No observed win or steps entered yet.');
  }

  const hypothesisGrounded = Boolean(hypothesis);
  const hypothesisText = hypothesisGrounded
    ? `Your hypothesis (unverified until repeated): ${hypothesis}`
    : 'Unknown hypothesis: you have not written why you think those steps worked yet.';
  if (!hypothesisGrounded) {
    unknowns.push('Hypothesis: note your best guess for why those steps produced the win (kept separate from observed facts).');
  }

  // Repeatable options for this week
  const candidatePool = [
    ...(repeatableStep ? [repeatableStep] : []),
    ...enteredSteps.map((step) => `Repeat this week: ${step}`),
    ...(winSummary ? [`Repeat the setup that produced “${cleanText(winSummary, 80)}” on one current case`] : []),
  ];
  const repeatableOptions = [...new Set(candidatePool)]
    .map((item) => cleanText(item, 180))
    .slice(0, 3);
  if (!repeatableOptions.length) {
    repeatableOptions.push('Capture one observed win and its preceding step, then schedule a repeat this week');
  }

  const chosenStep = repeatableStep
    || (enteredSteps[0] ? `Repeat this week: ${enteredSteps[0]}` : '')
    || (winSummary ? `Repeat the concrete step behind “${cleanText(winSummary, 90)}” once this week` : '');

  const actionTitle = ensureExecutableAction(
    chosenStep,
    `Capture one observed win for ${target.label} and schedule one repeatable step`,
    plannedFor || undefined,
  );

  return {
    worksheet: {
      tool: 'reverse_engineer_win',
      hasRecordedWins,
      needsWinCapture,
      win: {
        source,
        summary: winSummary || 'No win selected or captured yet.',
        evidence: winEvidence || 'Unknown: no concrete evidence entered yet.',
        ...(selectedEvidence ? { evidenceId: selectedEvidence.id } : {}),
        evidenceGrounded,
      },
      whatPrecededIt,
      observedVsHypothesis: {
        observed: observedFacts,
        hypothesis: hypothesisText,
        hypothesisGrounded,
      },
      repeatableOptions,
    },
    unknowns,
    actionPreview: {
      title: actionTitle,
      ...(target.goalId ? { goalId: target.goalId } : {}),
      ...(target.goalTitle ? { goalTitle: target.goalTitle } : {}),
      ...(target.projectId ? { projectId: target.projectId } : {}),
      estimatedMinutes: 25,
      ...(plannedFor ? { plannedFor } : {}),
      sourceLabel: 'Reverse-Engineer a Win worksheet',
    },
  };
}

function buildFirstPrinciples(
  input: ThinkingToolInput,
  target: ThinkingToolTarget,
  graph: LifeGraphSnapshot,
): { worksheet: FirstPrinciplesWorksheet; unknowns: string[]; actionPreview: ThinkingToolActionPreview } {
  const goal = target.goalId ? graph.goals.find((g) => g.id === target.goalId) : undefined;
  const outcome = cleanText(input.outcome, 220)
    || cleanText(input.decision, 220)
    || cleanText(target.quarterMilestone, 220)
    || cleanText(goal?.outcome, 220)
    || target.label;
  const knownFact = cleanText(input.knownFact, 240);
  const assumption = cleanText(input.assumption, 240);
  const smallestTest = cleanText(input.smallestTest, 220);
  const evidenceCriteria = cleanText(input.evidenceCriteria, 220);
  const plannedFor = cleanText(input.plannedFor, 80);
  const unknowns: string[] = [];

  const savedConstraints = summarizeConstraints(graph);
  const outcomeGrounded = Boolean(outcome && outcome !== 'Standalone decision');
  if (!outcomeGrounded) {
    unknowns.push('Outcome: name the concrete result you want before designing a test.');
  }

  const factGrounded = Boolean(knownFact);
  const factValue = knownFact
    || (savedConstraints.length
      ? `Unknown new fact (saved constraint on file: ${savedConstraints[0]}). Add the hard fact or constraint for this decision.`
      : 'Unknown: no known fact or hard constraint entered yet.');
  if (!factGrounded) {
    unknowns.push('Known fact or hard constraint: enter at least one verified fact or hard time/resource limit.');
  }

  const assumptionGrounded = Boolean(assumption);
  const assumptionValue = assumption || 'Unknown: no assumption entered yet — name what you are taking for granted.';
  if (!assumptionGrounded) {
    unknowns.push('Assumption: name the belief you are relying on that has not been proven yet.');
  }

  const testLine = smallestTest
    || (assumption
      ? `Run a small reversible test to check whether “${cleanText(assumption, 110)}” is actually required for ${cleanText(outcome, 90)}`
      : `Run one 20-minute reversible test toward ${cleanText(outcome, 110)} before committing more time`);

  const evidenceBarGrounded = Boolean(evidenceCriteria);
  const evidenceThatCounts = evidenceCriteria
    || (assumption
      ? `Decide ahead of time what observable response proves or disproves “${cleanText(assumption, 100)}” (for example, a dated reply or completed check).`
      : 'Unknown evidence bar: define one observable result that tells you whether the test passed or failed.');
  if (!evidenceBarGrounded) {
    unknowns.push('Evidence bar: define what observable signal will count as proof before running the test.');
  }

  const reversibleCheck = savedConstraints.length
    ? `Small, reversible test that stays inside your saved boundaries (${savedConstraints.join('; ')}) with zero irreversible commitment.`
    : 'Small, reversible test: bounded to one session with zero irreversible spend, promise, or rebuild.';

  const actionTitle = ensureExecutableAction(
    smallestTest || testLine,
    `Run one reversible test for ${cleanText(outcome, 100)}`,
    plannedFor || undefined,
  );

  return {
    worksheet: {
      tool: 'first_principles',
      rows: [
        { key: 'outcome', label: 'Outcome', value: outcome, grounded: outcomeGrounded },
        { key: 'fact', label: 'Known fact or hard constraint', value: factValue, grounded: factGrounded },
        { key: 'assumption', label: 'Assumption you are relying on', value: assumptionValue, grounded: assumptionGrounded },
      ],
      testDesign: {
        smallestReversibleTest: testLine,
        evidenceThatCounts,
        evidenceBarGrounded,
        reversibleCheck,
      },
    },
    unknowns,
    actionPreview: {
      title: actionTitle,
      ...(target.goalId ? { goalId: target.goalId } : {}),
      ...(target.goalTitle ? { goalTitle: target.goalTitle } : {}),
      ...(target.projectId ? { projectId: target.projectId } : {}),
      estimatedMinutes: parseMinutes(knownFact, 25),
      ...(plannedFor ? { plannedFor } : {}),
      sourceLabel: 'First Principles worksheet',
    },
  };
}

// ---------------------------------------------------------------- entrypoint

export function runThinkingTool(input: ThinkingToolInput, context: ThinkingToolContext): ThinkingToolResult {
  const { graph, plan, modeState, yearPlan } = context;
  const now = context.now ?? new Date();
  const ownerId = graph.identity.userId;

  if (!THINKING_TOOL_KEYS.includes(input.tool)) {
    return { ok: false, error: 'invalid_tool', message: 'Unknown thinking tool.' };
  }

  // 1. Mode lock: thinking tools live strictly inside Executive Review.
  if (modeState.mode !== 'executive_review') {
    return {
      ok: false,
      error: 'executive_review_required',
      message: 'Thinking tools are available inside Executive Review. Switch to Executive Review first.',
    };
  }

  // 2. Cross-account and ownership validation BEFORE reading or echoing anything.
  let project: Project | undefined;
  if (input.projectId) {
    project = graph.projects.find((p) => p.id === input.projectId && p.userId === ownerId);
    if (!project) {
      return {
        ok: false,
        error: 'reference_not_found',
        message: 'That project does not belong to this account.',
      };
    }
  }

  let goal: Goal | undefined;
  const requestedGoalId = input.goalId ?? project?.goalId;
  if (input.goalId && project?.goalId && project.goalId !== input.goalId) {
    return {
      ok: false,
      error: 'invalid_reference',
      message: 'That project belongs to a different goal.',
    };
  }
  if (requestedGoalId) {
    goal = graph.goals.find((g) => g.id === requestedGoalId && g.userId === ownerId);
    if (!goal) {
      return {
        ok: false,
        error: 'reference_not_found',
        message: 'That goal does not belong to this account.',
      };
    }
  }

  let selectedEvidence: Evidence | undefined;
  if (input.evidenceId) {
    selectedEvidence = graph.evidence.find((e) => e.id === input.evidenceId && e.userId === ownerId);
    if (!selectedEvidence) {
      return {
        ok: false,
        error: 'reference_not_found',
        message: 'That recorded win does not belong to this account.',
      };
    }
    if (!goal && selectedEvidence.relatedGoalId) {
      goal = graph.goals.find((g) => g.id === selectedEvidence!.relatedGoalId && g.userId === ownerId);
    }
  }

  // 3. Not-therapy and crisis/medical safety check on EVERY user input before building output.
  const allUserText = collectInputText(input);
  const safety = assessSafety(allUserText);
  if (safety.level === 'crisis' || safety.level === 'medical') {
    const crisis = safety.level === 'crisis';
    return {
      ok: true,
      safetyStop: true,
      tool: input.tool,
      message: crisis ? CRISIS_MESSAGE : medicalMessage(safety.signals),
      safety: {
        level: safety.level,
        signals: safety.signals,
        resources: crisis
          ? crisisResources(graph.identity.timezone)
          : medicalResources(graph.identity.timezone, safety.signals),
      },
    };
  }
  const boundaryNote = safety.level === 'therapy_scope' ? THERAPY_SCOPE_NOTE : undefined;

  // 4. Resolve the member's chosen target (goal, project, or standalone decision).
  const quarter = resolveQuarterContext(goal, yearPlan, graph, now);
  const target: ThinkingToolTarget = project
    ? {
        kind: 'project',
        label: cleanText(project.title, 160),
        projectId: project.id,
        projectTitle: cleanText(project.title, 160),
        ...(goal ? { goalId: goal.id, goalTitle: cleanText(goal.title, 160) } : {}),
        ...quarter,
      }
    : goal
      ? {
          kind: 'goal',
          label: cleanText(goal.title, 160),
          goalId: goal.id,
          goalTitle: cleanText(goal.title, 160),
          ...quarter,
        }
      : {
          kind: 'decision',
          label: cleanText(input.decision || input.outcome || input.winSummary, 160) || 'Standalone decision',
          ...quarter,
        };

  // 5. Run the selected deterministic worksheet.
  const built = input.tool === 'expert_panel'
    ? buildExpertPanel(input, target, graph, plan)
    : input.tool === 'reverse_engineer_win'
      ? buildReverseEngineerWin(input, target, graph, selectedEvidence)
      : buildFirstPrinciples(input, target, graph);

  return {
    ok: true,
    safetyStop: false,
    tool: input.tool,
    target,
    worksheet: built.worksheet,
    unknowns: built.unknowns,
    actionPreview: built.actionPreview,
    ...(boundaryNote ? { boundaryNote } : {}),
  };
}

/** Shared validation for saving a next action from a worksheet preview (API + preview server). */
export function validateNextActionSave(input: {
  title: string;
  timezone?: string;
}): { ok: true; title: string } | { ok: false; status: 400 | 409; error: string; message: string; safety?: { level: SafetyLevel; signals: string[]; resources: SafetyResource[] } } {
  const title = cleanText(input.title, 300);
  if (title.length < 3) {
    return { ok: false, status: 400, error: 'invalid_request', message: 'Write a clear next action (at least 3 characters).' };
  }
  const safety = assessSafety(title);
  if (safety.level === 'crisis' || safety.level === 'medical') {
    const crisis = safety.level === 'crisis';
    return {
      ok: false,
      status: 409,
      error: 'safety_stop',
      message: crisis ? CRISIS_MESSAGE : medicalMessage(safety.signals),
      safety: {
        level: safety.level,
        signals: safety.signals,
        resources: crisis ? crisisResources(input.timezone) : medicalResources(input.timezone, safety.signals),
      },
    };
  }
  if (prescribesDietOrMedication(title)) {
    return { ok: false, status: 400, error: 'invalid_request', message: 'A Player Mode does not prescribe diet, calories, or medication.' };
  }
  if (hasCatchUpPhrasing(title)) {
    return { ok: false, status: 400, error: 'invalid_request', message: 'No catch-up: frame the action around today or the next step forward.' };
  }
  const problem = executableActionProblem(title);
  if (problem) {
    return { ok: false, status: 400, error: 'action_not_executable', message: problem };
  }
  return { ok: true, title };
}
