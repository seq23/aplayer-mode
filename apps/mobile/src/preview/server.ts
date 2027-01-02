import { applyInterviewOpening, interviewContextForTurn } from '../../../../services/api/src/coach/interviewContext';
// THE PREVIEW'S SAMPLE SERVER (free web preview only; .github/workflows/app-preview.yml).
//
// With EXPO_PUBLIC_APM_PREVIEW=1 every API call in src/api/apmApi.ts lands here instead of the
// network: no account, no purchase, nothing read from or written to api.aplayermode.com or the
// database. State lives in this browser only. A build without the flag never contains this file
// (metro.config.js resolves it to server.off.ts).
//
// It is a stand-in, not a second server: the rules are the real ones (packages/planning for the
// agenda, the day state and the 30/60/90 plan; services/api/src/coach for the Modes and the
// scripted coach), composed the way services/api/src/index.ts buildUserState composes them.
import {
  AREA_PILLAR, TRACK_DISPLAY_NAMES,
  type CoachingInterviewContext, type AreaKey, type AutonomyLevel, type AutopilotActionClassState, type AutopilotDoneItem, type AutopilotRule, type DayRecord, type Goal, type LifeGraphSnapshot,
  type Provenance, type SalesOpportunity, type StoredGoalPlan, type SubscriptionEntitlement,
} from '@apm/domain';
import {
  BUILTIN_MODES, CONSUMER_HEALTH_POLICY_VERSION, buildDailyPlan, calendarDateInTimezone, coachingCheckIn, composeAgenda, continuityView,
  dayInsight, dayStateFromGraph, detectDrift, firstWeekProgramme, generateGoalPlan, isPlanEligible, midDayReplanDecision, planContextFromGraph,
  scoreAgendaDay, suggestPillarReview, weeklyDebrief, weeklyReviewDue, weekStartFor, withCompletionStatus,
  type DebriefMilestoneProgressRecord, type TeamDeliveryFeedbackRecord,
  buildNextSaleView, validateSalesOpportunityInput,
  buildOnePagePlan, validateYearPlan,
  type DailyAgenda, type GoalPlan, type IntakeInstallPayload, type PlanEntry, type YearPlanInput,
} from '@apm/planning';
import {
  CINDY_PERSONA_ID, COACH_AI_DISCLOSURE_LINE, coachSessionDisclosure, COACH_LIVE_NOTICE_VERSION, COACH_CHAT_AGE_NOTICE_VERSION, COACH_MEDIA_LIMITS, ACTIVE_COACH_PERSONAS, COACH_REVENUECAT_CONFIG, coachPlanCatalog,
  PLAN_PRICES, REVENUECAT_CONFIG, autonomyLabels, capabilitiesForPlan, forbiddenStandingActions, formatUsdCents,
  isActiveCoachId, maxAutonomyForPlan, productPlanPolicies, standingActionClasses, type CoachPersonaId, type PaidPlan, type ProductPlan,
} from '@apm/policy';
import { applyModeToPlan, modeView, transitionMode, type ModeRequest, type ModeState } from '../../../../services/api/src/coach/modes';
import autopilotRun from './autopilotRun.json';
import { PREVIEW_CALL_TOKEN, SAMPLE_CALENDAR, SAMPLE_MARK, STORE_SHOTS } from './flag';
import { buildRadarItems } from '../../../../packages/radar/src/index';
import { decideTurn, type CoachSessionState } from '../../../../services/api/src/coach/machine';
import { adultsOnlyTurn } from '../../../../services/api/src/coach/adultsOnly';
import { runThinkingTool, validateNextActionSave, type ThinkingToolInput } from '../../../../services/api/src/coach/thinkingTools';
import { assessSafety, CRISIS_MESSAGE, crisisResources, medicalMessage, medicalResources } from '../../../../services/api/src/coach/safety';
import type { ApiIntakeDraft, ConsentState, NotificationPreferences, TodayState } from '../api/apmApi';
import { ApiError } from '../api/errors';
import { readSync, removeSync, writeSync } from '../intake/storage';

const KEY = 'apm.preview.state.v1';
/** The store review account's address, as in services/api/wrangler.jsonc APP_REVIEW_EMAIL (public: it is in the review notes). */
export const PREVIEW_REVIEW_EMAIL = 'appreview@aplayermode.com';
const SAMPLE_UNDER_18_MESSAGE = 'I am 15 and stuck on my training';
const USER = '00000000-0000-4000-8000-0000000000aa';
const OFF = { error: 'preview', message: 'This is switched off in the preview. It works in the phone app.' };

interface State {
  consents: ConsentState;
  draft: ApiIntakeDraft | null;
  /** Forwarding by email: the count of addresses issued, absent when off. */
  forwarding?: number;
  graph: LifeGraphSnapshot;
  mode: ModeState;
  coach?: { id: string; session: CoachSessionState; messages: string[] };
  coachPersonaId?: CoachPersonaId;
  /** Which coach tier the sample Autopilot plan shows: 'cindy' = Tier 3 (default), 'all' = the full coach tier. */
  previewCoach?: 'all' | 'cindy';
  /** Walks only (scripts/preview/join-walk.mjs): the sample account already holds the sample plan. */
  holdsSamplePlan?: boolean;
  coachVoiceAutoplay?: boolean;
  /** The one-tap live-call notice version accepted in this browser (the server stores it in the app). */
  liveNoticeVersion?: string;
  /** The coach-chat age notice tapped in this browser. */
  chatNoticeVersion?: string;
  prefs: NotificationPreferences;
  household: boolean;
  autopilotPaused: boolean;
  rules: AutopilotRule[];
  seq: number;
  /** Plan your year: the last saved plan (production: private.year_plans, 0118). */
  yearPlan?: { id: string; startDate: string; plan: YearPlanInput; goalIds: string[]; createdAt: string };
  /** Idempotency ledger for saved next actions in preview mode (production: next_actions.request_id, 0119). */
  nextActionRequests?: Record<string, string>;
  /** Weekly debrief Part 2B + 2D preview state (production: migration 0120). */
  debriefMilestoneProgress?: DebriefMilestoneProgressRecord[];
  debriefTeamFeedback?: TeamDeliveryFeedbackRecord[];
  debriefPromiseRequests?: Record<string, string>;
  debriefReviewRequests?: Record<string, string>;
  /** Part 3: Where your next sale comes from (off by default; production: migration 0122). */
  salesRoleEnabled?: boolean;
  salesSettingsVersion?: number;
  salesOpportunities?: SalesOpportunity[];
  salesOpportunityRequests?: Record<string, string>;
}

const stamp = () => new Date().toISOString();
const stated = (): Provenance => ({ kind: 'stated', sourceType: 'manual', createdAt: stamp() });

function emptyGraph(): LifeGraphSnapshot {
  return {
    identity: { userId: USER, displayName: '' },
    roles: [], pillarSettings: [], tracks: [], modes: [], personalOS: undefined, goals: [], milestones: [], projects: [], commitments: [],
    nextActions: [], routines: [], people: [], lifeRelationships: [], lifeAdminItems: [], preferences: [], rules: [], radarItems: [],
    evidence: [], connections: [], calendarEvents: [], messageSignals: [], permissions: [], actions: [], dayRecords: [], goalPlans: [],
    planCompletions: [], diaryEntries: [], weeklyReviews: [], osChanges: [], entitlement: undefined,
  };
}

function fresh(): State {
  return {
    consents: { ageConfirmedAt: null, healthData: null },
    draft: null,
    graph: emptyGraph(),
    mode: { mode: 'standard' },
    prefs: { enabled: true, morning_push_enabled: true, wake_time: '06:30', lock_screen_detail: 'minimal', quiet_hours: { start: '21:30', end: '06:30' }, minimum_severity: 'medium' },
    household: false,
    autopilotPaused: false,
    rules: [],
    seq: 0,
  };
}

let s: State = (() => {
  try { const raw = readSync(KEY); if (raw) return { ...fresh(), ...(JSON.parse(raw) as State) }; } catch { /* a damaged copy starts again */ }
  return fresh();
})();
const save = () => writeSync(KEY, JSON.stringify(s));
// Preview only: open any page with `?coach=all` for the full coach tier or `?coach=cindy` for Tier 3;
// both show Cindy only while she is the one active coach (ACTIVE_COACH_IDS). Kept until changed.
{
  const coachParam = new URLSearchParams((globalThis as { location?: { search?: string } }).location?.search ?? '').get('coach');
  if (coachParam === 'all' || coachParam === 'cindy') { s.previewCoach = coachParam; save(); }
}
/** A v4-shaped id (some screens and the real API validate the shape). */
const id = () => { s.seq += 1; return `00000000-0000-4000-8000-${String(s.seq).padStart(12, '0')}`; };

// ---------------------------------------------------------------- sample data
/** The account behind "I already have an account": two games, so no single persona is implied. */
const SAMPLE_INSTALL: IntakeInstallPayload = {
  displayName: 'Sam',
  roles: ['Parent', 'Professional'],
  primaryGoal: 'Run a 10K in 12 weeks',
  currentSeason: 'A full job, two school runs a day and a body that wants attention',
  pillar: 'movement',
  goalOutcome: 'Finish a 10K without walking',
  firstNextAction: 'Lay out running shoes and kit by the door tonight',
  northStar: 'Be strong, present and calm for the people who count on me',
  values: ['Family first', 'Keep my word', 'Steady over heroic'],
  nonNegotiables: ['School pickup at 3:15', 'Phone away at dinner'],
  failurePatterns: ['Overcommitting on Mondays', 'Skipping sleep to finish work'],
  weeklyCadence: { heavyDays: ['Tuesday', 'Thursday'], lightDays: ['Saturday'], reviewDay: 'Sunday', recoveryDay: 'Saturday' },
  coachingStyle: { firmness: 'direct' },
  accountability: { dayStart: 'guided', coachingReminderAfterDays: 3 },
  criticalPillars: ['movement', 'family'],
  activeAreas: ['work', 'movement', 'sleep', 'family', 'gratitude'],
  pillarsEnabled: ['mind', 'body', 'spirit'],
  minimumFloors: { movement: 'Walk for 10 minutes', family: 'Ten phone-free minutes with the kids', sleep: 'Lights out by 10:30 pm', work: 'One focused 25-minute block', gratitude: 'Write one line of thanks' },
  trackKeys: ['body_foundation', 'home_front'],
  activeMode: 'standard',
  morningSequence: ['Drink a glass of water', 'Two minutes of stretching', 'Read today’s first item out loud'],
  schedulingPreference: 'loose_dayparts',
  hardBoundaries: ['No meetings before 9:00', 'No work email after 8:00 pm'],
  scoringConfig: { enabled: true, showSevenDaySnapshot: true },
  foregroundProjectName: '10K training block',
  foregroundProjectObjective: 'Three runs a week, building to 10 km',
  reviewGateDays: 30,
  intakeProfile: {
    bankVersion: 1, games: ['parent', 'professional'], mentalLoadItems: [], fixedCommitments: [], lineIds: [], deadlines: [], realWork: [], fakeWork: [],
    wealthContext: [], careerLevers: [], mindPractices: [], spiritPractices: [], faithLanguage: false, coachingHelps: [], coachingAvoid: [],
    quickStart: false, deferredQuestionIds: [], suggestedAreas: [],
  },
  idempotencyKey: 'preview-sample-1',
};

const at = (hour: number, minute = 0) => { const d = new Date(); d.setHours(hour, minute, 0, 0); return d.toISOString(); };

/** A few clearly-labelled sample items so Radar, Connections and Life areas are not empty rooms. */
function sampleSurroundings(graph: LifeGraphSnapshot): LifeGraphSnapshot {
  const connection = { id: id(), userId: USER, provider: 'google' as const, kind: 'calendar' as const, accountLabel: 'sample@example.com', label: SAMPLE_CALENDAR, isPrimary: true, status: 'connected' as const, scopes: ['calendar.events.readonly'], lastSyncAt: stamp() };
  const person = { id: id(), userId: USER, name: `Jordan${SAMPLE_MARK}`, relationship: 'Sister', provenance: stated() };
  const goalId = graph.goals[0]?.id;
  const blockId = id();
  const focusId = id();
  // The clear-day sample is still ahead today whenever the preview is opened (a card for an event that already started never shows).
  // Always in the future (a past event drops off Today), whatever the hour: 4 pm, or 20 minutes from now late in the day.
  const laterToday = new Date(Math.max(Date.parse(at(16)), Date.now() + 20 * 60_000)).toISOString();
  // The Autopilot move's old time is also still ahead at any hour, so its Undo is on the sample screen every time
  // (Undo only shows before the old time). At 5 pm it was gone from 17:00 to midnight: the 22:30Z tap-through never
  // saw Undo and the 00:49Z one found it dead (27 Nov 2026).
  const movedFrom = new Date(Math.max(Date.parse(at(17)), Date.now() + 30 * 60_000));
  const tomorrowAt = (hour: number, minute = 0) => {
    const date = new Date(at(hour, minute));
    date.setDate(date.getDate() + 1);
    return date.toISOString();
  };
  const surrounded: LifeGraphSnapshot = {
    ...graph,
    connections: [connection],
    calendarEvents: [
      { id: id(), userId: USER, connectionId: connection.id, provider: 'google', externalEventId: 'sample-1', title: `Team stand-up${SAMPLE_MARK}`, startsAt: at(9, 30), endsAt: at(10), allDay: false, availability: 'busy', recurrence: {}, organizer: {}, attendees: [], deleted: false },
      { id: id(), userId: USER, connectionId: connection.id, provider: 'google', externalEventId: 'sample-2', title: `School pickup${SAMPLE_MARK}`, startsAt: at(15, 15), endsAt: at(15, 45), allDay: false, availability: 'busy', recurrence: {}, organizer: {}, attendees: [], deleted: false },
      { id: blockId, userId: USER, connectionId: connection.id, provider: 'google', externalEventId: 'sample-flex', title: 'Equipment inventory', startsAt: tomorrowAt(10), endsAt: tomorrowAt(10, 30), allDay: false, availability: 'busy', recurrence: {}, organizer: { self: true }, attendees: [], deleted: false },
      { id: focusId, userId: USER, connectionId: connection.id, provider: 'google', externalEventId: 'sample-focus', title: 'Focus time', startsAt: tomorrowAt(9, 30), endsAt: tomorrowAt(11), allDay: false, availability: 'busy', recurrence: {}, organizer: { self: true }, attendees: [], deleted: false },
    ],
    people: [person],
    commitments: [
      {
        id: id(), userId: USER, title: 'Send the signed permission slip', owner: 'user', status: 'understood',
        dueAt: new Date(Date.now() - 86_400_000).toISOString(), recipientLabel: 'School office',
        confirmedAt: stamp(), protectedBoundary: true, version: 1, provenance: stated(),
      },
      {
        id: id(), userId: USER, title: 'Share the race pacing checklist', owner: 'user', status: 'understood',
        dueAt: at(17, 0), recipientLabel: 'Running partner', ...(goalId ? { goalId } : {}),
        confirmedAt: stamp(), version: 1, provenance: stated(),
      },
      {
        id: id(), userId: USER, title: 'Confirm Thursday carpool swap', owner: 'user', status: 'understood',
        dueAt: at(18, 0), version: 1,
        provenance: { kind: 'inferred', sourceType: 'outlook', sourceRef: 'sample-msg-1', confidence: 0.84, createdAt: stamp() },
      },
    ],
    lifeRelationships: [{ id: id(), userId: USER, personId: person.id, birthday: '1990-03-14', cadenceDays: 14, notes: 'Sample contact', nextContactAt: new Date(Date.parse(at(9)) - 2 * 86_400_000).toISOString(), provenance: stated(), createdAt: stamp(), updatedAt: stamp() }],
    lifeAdminItems: [
      { id: id(), userId: USER, kind: 'appointment', title: `Dentist check-up${SAMPLE_MARK}`, status: 'scheduled', importance: 3, startsAt: at(16, 30), endsAt: at(17), recurrence: {}, details: {}, provenance: stated(), createdAt: stamp(), updatedAt: stamp() },
      { id: id(), userId: USER, kind: 'bill', title: `Car insurance renewal${SAMPLE_MARK}`, status: 'open', importance: 4, dueAt: at(23, 59), recurrence: { frequency: 'yearly' }, amountMinor: 64000, currency: 'USD', details: {}, provenance: stated(), createdAt: stamp(), updatedAt: stamp() },
    ],
    radarItems: [],
    actions: [
      // Sending email is off in production, so a store picture never shows an email proposal.
      ...(STORE_SHOTS ? [] : [
        { id: id(), userId: USER, domain: 'email', actionType: 'email.send', status: 'prepared', requiresApproval: true, approvalAvailable: true,
          idempotencyKey: 'suite:reply:preview', reason: 'Reply to an email', createdAt: stamp(), updatedAt: stamp(),
          payload: { suiteProposal: 'reply', subject: 'Spring rehearsal space', to: 'jordan@example.com', account: 'Sample inbox', expiresAt: tomorrowAt(23, 59), aiGenerated: true,
            body: 'Thanks, Jordan. The hall works for me if it is still free. Should I hold the evening slot, or would you rather wait until the cast list is final?' } },
        { id: id(), userId: USER, domain: 'email', actionType: 'subscription.cancel', status: 'prepared', requiresApproval: true, approvalAvailable: true,
          idempotencyKey: 'suite:subscription_cancel:preview', reason: 'Subscription price may have gone up', createdAt: stamp(), updatedAt: stamp(),
          payload: { suiteProposal: 'subscription_cancel', finding: 'price_rise', aiGenerated: true, title: 'Streamline Music', to: 'billing@streamline.example',
            account: 'Sample inbox', expiresAt: tomorrowAt(23, 59) } },
      ] satisfies LifeGraphSnapshot['actions']),
      { id: id(), userId: USER, domain: 'calendar', actionType: 'calendar.reschedule', status: 'prepared', requiresApproval: true, approvalAvailable: true,
        idempotencyKey: 'suite:calendar_fix:preview', reason: 'Resolve a calendar clash', createdAt: stamp(), updatedAt: stamp(),
        payload: { suiteProposal: 'calendar_fix', title: 'Equipment inventory', account: SAMPLE_CALENDAR, timezone: graph.identity.timezone ?? 'UTC',
          originalStartsAt: tomorrowAt(10), originalEndsAt: tomorrowAt(10, 30), startsAt: tomorrowAt(11), endsAt: tomorrowAt(11, 30) } },
      { id: id(), userId: USER, domain: 'calendar', actionType: 'calendar.reschedule', status: 'prepared', requiresApproval: true, approvalAvailable: true,
        idempotencyKey: 'suite:clear_day:preview', reason: 'Clear today to your minimum day', createdAt: stamp(), updatedAt: stamp(),
        payload: { suiteProposal: 'clear_day', title: 'Choir planning call', account: SAMPLE_CALENDAR, timezone: graph.identity.timezone ?? 'UTC', others: 2, notify: true,
          originalStartsAt: laterToday, originalEndsAt: new Date(Date.parse(laterToday) + 30 * 60_000).toISOString(), startsAt: tomorrowAt(9), endsAt: tomorrowAt(9, 30), expiresAt: new Date(Math.max(Date.parse(at(23, 59)), Date.parse(laterToday) + 30 * 60_000)).toISOString() } },
      { id: id(), userId: USER, domain: 'calendar', actionType: 'calendar.reschedule', status: 'verified', requiresApproval: false,
        idempotencyKey: 'autopilot:suite:clear_day:preview', reason: 'Clear today to your minimum day', createdAt: stamp(), updatedAt: stamp(), executedAt: stamp(),
        payload: { eventId: id(), startsAt: tomorrowAt(14), endsAt: tomorrowAt(14, 30),
          composed: { title: 'Pick up dry cleaning', originalStartsAt: movedFrom.toISOString(), originalEndsAt: new Date(movedFrom.getTime() + 30 * 60_000).toISOString(), startsAt: tomorrowAt(14), endsAt: tomorrowAt(14, 30) } } },
      { id: id(), userId: USER, domain: 'life_graph', actionType: 'goal.checklist', status: 'prepared', requiresApproval: true, approvalAvailable: true,
        idempotencyKey: 'suite:goal_checklist:preview', reason: 'Get a goal step ready', createdAt: stamp(), updatedAt: stamp(),
        payload: { suiteProposal: 'goal_checklist', title: 'Get ready to record the first interview', detail: 'Pick a recording space and set out the microphone.', expiresAt: tomorrowAt(23, 59) } },
      { id: id(), userId: USER, domain: 'calendar', actionType: 'calendar.create', status: 'prepared', requiresApproval: true, approvalAvailable: true,
        idempotencyKey: 'suite:goal_calendar:preview', reason: 'Make time for a goal step', createdAt: stamp(), updatedAt: stamp(),
        payload: { suiteProposal: 'goal_calendar', title: 'Edit the opening scene', detail: 'A rough cut of the first two minutes, ready to show one person.',
          account: SAMPLE_CALENDAR, timezone: graph.identity.timezone ?? 'UTC', startsAt: tomorrowAt(13), endsAt: tomorrowAt(13, 30), expiresAt: tomorrowAt(13) } },
      { id: id(), userId: USER, domain: 'life_graph', actionType: 'life_admin.defer', status: 'prepared', requiresApproval: true, approvalAvailable: true,
        idempotencyKey: 'suite:admin_defer:preview-missed', reason: 'Make room on a minimum day', createdAt: stamp(), updatedAt: stamp(),
        payload: { suiteProposal: 'missed_day', title: 'Pick up printer paper', timezone: graph.identity.timezone ?? 'UTC',
          originalStartsAt: at(12), startsAt: tomorrowAt(12), expiresAt: tomorrowAt(23, 59) } },
      { id: id(), userId: USER, domain: 'life_graph', actionType: 'life_admin.defer', status: 'prepared', requiresApproval: true, approvalAvailable: true,
        idempotencyKey: 'suite:admin_defer:preview-hard', reason: 'Take a task off a hard day', createdAt: stamp(), updatedAt: stamp(),
        payload: { suiteProposal: 'hard_day', title: 'Plan next week’s lunches', timezone: graph.identity.timezone ?? 'UTC',
          originalStartsAt: at(15), startsAt: tomorrowAt(15), expiresAt: tomorrowAt(23, 59) } },
    ],
    permissions: [{ id: id(), userId: USER, domain: 'calendar', actionType: 'calendar.create', autonomyLevel: 2, constraints: {}, enabled: true, grantedAt: stamp(), updatedAt: stamp() }],
  };
  // The Radar cards are what the real engine says about this sample graph, never typed here.
  // These cards print the day they are about, and a dated store picture looks old the next week: the
  // store-shot state has none of them, so Today shows its own first thing and what comes next.
  const actions = STORE_SHOTS
    ? surrounded.actions.filter((a) => a.domain !== 'calendar' && a.actionType !== 'life_admin.defer')
    : surrounded.actions;
  return { ...surrounded, actions, radarItems: buildRadarItems(surrounded) };
}

const SAMPLE_PLAN: SubscriptionEntitlement = { userId: USER, plan: 'autopilot', status: 'active', provider: 'app_store', billingPeriod: 'monthly', offer: 'standard', storeProductId: 'preview.sample' };
if (s.holdsSamplePlan && !s.graph.entitlement) s.graph = { ...s.graph, entitlement: SAMPLE_PLAN };

const SAMPLE_RULE = '00000000-0000-4000-8000-00000000a0a1';

/**
 * The store picture of Autopilot shows one finished run and the rule behind it. Both come from
 * autopilotRun.json, whose words services/api/test/autopilot-store-sample-db.test.mjs makes the real
 * database produce.
 */
function sampleRule() {
  const now = stamp();
  s.rules = [{
    id: SAMPLE_RULE, userId: USER, actionClass: autopilotRun.rule.actionClass as AutopilotRule['actionClass'], status: 'active',
    constraints: autopilotRun.rule.constraints as AutopilotRule['constraints'], version: 1, grantedAt: now,
    expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(), createdAt: now, updatedAt: now,
  }];
}

function sampleRuns(): AutopilotDoneItem[] {
  if (!STORE_SHOTS || !s.rules.some((rule) => rule.id === SAMPLE_RULE)) return [];
  return autopilotRun.done.map((item) => ({
    ...(item as Omit<AutopilotDoneItem, 'executionId' | 'actionId' | 'at'>),
    executionId: '00000000-0000-4000-8000-00000000a0a2', actionId: '00000000-0000-4000-8000-00000000a0a3', at: at(7, 5),
  }));
}

/**
 * The store pictures show an account a few weeks in, so the weekly review has a week to talk about. Only the
 * days are sample data: the review's words and counts are what the real debrief engine says about them.
 */
function sampleLastWeek() {
  const daysAgo = (n: number) => new Date(Date.parse(`${today()}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
  const personalOS = s.graph.personalOS;
  if (!personalOS) return;
  s.graph = { ...s.graph, personalOS: { ...personalOS, stabilizationStartedAt: daysAgo(20) } };
  const planId = userState().today?.agenda.foregroundPriority?.planId;
  if (!planId) return;
  const week = ['full_day', 'full_day', 'mvd', 'full_day', 'full_day', 'full_day'] as const;
  week.forEach((verdict, index) => {
    const day = daysAgo(week.length - index);
    s.graph.dayRecords.push({ id: id(), userId: USER, day, mode: 'standard', verdict, completedActionIds: [], replans: [], checkedInAt: `${day}T12:00:00.000Z`, closedAt: `${day}T21:00:00.000Z` });
    const scope = verdict === 'mvd' ? 'mvd' as const : 'standard' as const;
    s.graph.planCompletions.push({ id: id(), userId: USER, planId, day, actionKey: 'foreground', instanceId: id(), scope, role: 'foreground', createdAt: `${day}T18:00:00.000Z` });
  });
}

/** PUT /v1/methodology/intake: the answers become the Personal OS (the real server does this in SQL). */
function install(input: IntakeInstallPayload) {
  const timezone = input.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const goal: Goal = {
    id: id(), userId: USER, title: input.primaryGoal.trim() || SAMPLE_INSTALL.primaryGoal, status: 'active', health: 'on_track', priority: 1, provenance: stated(),
    ...(input.goalOutcome ? { outcome: input.goalOutcome } : {}), ...(input.pillar ? { pillar: input.pillar } : {}), ...(input.goalTargetDate ? { targetDate: input.goalTargetDate } : {}),
  };
  const project = { id: id(), userId: USER, goalId: goal.id, title: input.foregroundProjectName || goal.title, objective: input.foregroundProjectObjective, status: 'active' as const, foreground: true, reviewGateDays: 30 as const };
  const areas = input.activeAreas.length ? input.activeAreas : SAMPLE_INSTALL.activeAreas;
  const base: LifeGraphSnapshot = {
    ...emptyGraph(),
    coachingInterview: s.graph.coachingInterview ?? input.coachingInterview,
    entitlement: s.graph.entitlement,
    identity: { userId: USER, displayName: input.displayName || s.graph.identity.displayName, timezone, ...(input.currentSeason ? { currentSeason: input.currentSeason } : {}) },
    roles: input.roles.map((name) => ({ id: id(), userId: USER, name, active: true, provenance: stated() })),
    pillarSettings: areas.map((name: AreaKey) => ({ userId: USER, name, pillar: AREA_PILLAR[name], active: true, critical: input.criticalPillars.includes(name), ...(input.minimumFloors[name] ? { minimumFloor: input.minimumFloors[name] } : {}) })),
    tracks: input.trackKeys.map((key, index) => ({ id: id(), userId: USER, key, name: TRACK_DISPLAY_NAMES[key], active: true, foreground: index === 0, provenance: stated() })),
    modes: BUILTIN_MODES.map((mode) => ({ id: id(), userId: USER, key: mode.key, name: mode.name, active: mode.key === 'standard', provenance: stated() })),
    goals: [goal],
    projects: [project],
    nextActions: input.firstNextAction ? [{ id: id(), userId: USER, goalId: goal.id, projectId: project.id, title: input.firstNextAction, status: 'open', estimatedMinutes: 25 }] : [],
    personalOS: {
      userId: USER, values: input.values, nonNegotiables: input.nonNegotiables, failurePatterns: input.failurePatterns,
      weeklyCadence: input.weeklyCadence, coachingStyle: input.coachingStyle, accountability: input.accountability, activeMode: 'standard',
      foregroundGoalId: goal.id, morningSequence: input.morningSequence, schedulingPreference: input.schedulingPreference, hardBoundaries: input.hardBoundaries,
      scoringConfig: input.scoringConfig, stabilizationStartedAt: calendarDateInTimezone(new Date(), timezone), trackSettings: {}, pillarsEnabled: input.pillarsEnabled,
      intakeProfile: input.intakeProfile, installedAt: stamp(), updatedAt: stamp(),
      ...(input.northStar ? { northStar: input.northStar } : {}), ...(input.bodyContext ? { bodyContext: input.bodyContext } : {}),
      ...(input.workMoneyContext ? { workMoneyContext: input.workMoneyContext } : {}), ...(input.mindSpiritLearningContext ? { mindSpiritLearningContext: input.mindSpiritLearningContext } : {}),
    },
  };
  s.graph = sampleSurroundings(base);
  s.mode = { mode: 'standard' };
}

// ---------------------------------------------------------------- the composed Today
const today = () => calendarDateInTimezone(new Date(), s.graph.identity.timezone);
/** Which help lines a safety stop lists. A session that never ran the install has no timezone, so the device's. */
const safetyTimezone = () => s.graph.identity.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
const planEntries = (graph: LifeGraphSnapshot): PlanEntry[] => (graph.goalPlans as unknown as Array<StoredGoalPlan<GoalPlan>>).map((record) => ({ record, plan: record.plan }));
const entitled = () => { const e = s.graph.entitlement; return Boolean(e && (e.status === 'active' || e.status === 'trialing')); };

/** Every active goal of an entitled, installed account has a 30/60/90 plan (services/api dailyLoop ensureGoalPlans). */
function ensurePlans() {
  if (!s.graph.personalOS || !entitled()) return;
  for (const goal of s.graph.goals.filter((g) => g.status === 'active' && !s.graph.goalPlans.some((plan) => plan.goalId === g.id))) {
    const outcome = goal.outcome?.trim();
    const text = outcome && outcome.toLowerCase() !== goal.title.trim().toLowerCase() ? `${goal.title.trim()}. ${outcome}` : goal.title.trim();
    try {
      const plan = generateGoalPlan(text, planContextFromGraph(s.graph, { startDate: today(), goal }));
      const stored: StoredGoalPlan<GoalPlan> = {
        id: id(), userId: USER, goalId: goal.id, planKey: plan.id, templateKey: plan.provenance.templateKey, persona: plan.persona.key, foregroundPillar: plan.foreground.pillar,
        startDate: plan.startDate, endDate: plan.endDate, plan, status: 'active', gateReviews: {}, createdAt: stamp(), ...(plan.timezone ? { timezone: plan.timezone } : {}),
      };
      s.graph = { ...s.graph, goalPlans: [...s.graph.goalPlans, stored as unknown as StoredGoalPlan] };
    } catch { /* one goal the engine cannot plan stays planless; Today still opens */ }
  }
}

function freshAgenda(graph: LifeGraphSnapshot, date: string, state: DailyAgenda['state'], mood?: number): DailyAgenda {
  const carried = graph.dayRecords.find((record) => record.day < date && record.closedAt && record.carryForward);
  const sameDay = (iso: string | undefined) => Boolean(iso && calendarDateInTimezone(iso, graph.identity.timezone) === date);
  return composeAgenda({
    tracks: {
      active: graph.tracks.filter((track) => track.active).map((track) => track.key),
      roles: graph.roles.filter((role) => role.active).map((role) => role.name),
      settings: graph.personalOS?.trackSettings ?? {},
      referral: Boolean(graph.personalOS?.bodyReferral),
      ...(graph.identity.timezone ? { timezone: graph.identity.timezone } : {}),
      calendar: graph.calendarEvents.filter((event) => !event.deleted && !event.allDay && event.availability !== 'free' && sameDay(event.startsAt)).map((event) => ({ title: event.title, startsAt: event.startsAt, endsAt: event.endsAt })),
      familyBlocks: [],
      recentVerdicts: graph.dayRecords.filter((record) => record.day < date && record.verdict).sort((a, b) => b.day.localeCompare(a.day)).map((record) => record.verdict!),
    },
    ...(carried?.carryForward ? { carryForward: { text: carried.carryForward, fromDay: carried.day } } : {}),
    date, state, ...(mood !== undefined ? { mood } : {}),
    plans: planEntries(graph), goals: graph.goals, foregroundGoalId: graph.personalOS?.foregroundGoalId, completions: graph.planCompletions,
    morningSequence: graph.personalOS?.morningSequence ?? [], nextActions: graph.nextActions,
  });
}

function userState(): TodayState {
  ensurePlans();
  const now = new Date();
  const graph: LifeGraphSnapshot = {
    ...s.graph,
    salesRoleEnabled: Boolean(s.salesRoleEnabled),
    personalOS: s.graph.personalOS ? { ...s.graph.personalOS, activeMode: s.mode.mode } : undefined,
  };
  const projected = applyModeToPlan(buildDailyPlan(graph, { ...(s.mode.mode === 'recovery' ? { mode: 'recovery' as const } : {}), now }), graph, s.mode);
  const date = today();
  const day = graph.dayRecords.find((record) => record.day === date);
  const derived = dayStateFromGraph(graph, date, s.mode.mode === 'recovery');
  const locked = day?.agendaStatus === 'locked' && day.agenda ? (day.agenda as unknown as DailyAgenda) : undefined;
  const made = freshAgenda(graph, date, locked?.state ?? derived.state, day?.mood);
  const agenda = locked ? { ...withCompletionStatus(locked, graph.planCompletions, graph.nextActions), gateReviews: made.gateReviews, decisions: made.decisions } : made;
  const critical = graph.pillarSettings.filter((pillar) => pillar.active && pillar.critical).map((pillar) => pillar.name);
  const firstWeek = firstWeekProgramme(graph.personalOS?.stabilizationStartedAt, date);
  const loop = {
    date, agenda,
    dayState: locked ? { state: locked.state, reason: derived.reason } : derived,
    locked: Boolean(locked), checkedIn: Boolean(day?.checkedInAt), closed: Boolean(day?.closedAt),
    dayStart: graph.personalOS?.accountability.dayStart ?? 'guided',
    ...(day ? { day } : {}),
    continuity: continuityView(graph.dayRecords, date),
    showContinuity: graph.personalOS?.scoringConfig.showSevenDaySnapshot ?? true,
    closePreview: {
      pillarReview: suggestPillarReview(agenda), computedVerdict: scoreAgendaDay(agenda, critical).verdict,
      evidence: [agenda.firstHour.priority, ...agenda.dailyStack].filter((item) => item?.status === 'done').map((item) => item!.title),
    },
    ...(day?.phase ? { phase: day.phase } : {}),
    redacted: false,
    drift: detectDrift({ date, dayRecords: graph.dayRecords, completions: graph.planCompletions, firstActiveDay: planEntries(graph).filter((entry) => isPlanEligible(entry.record)).map((entry) => entry.record.startDate).sort()[0] }),
    ...(firstWeek ? { firstWeek } : {}),
    coachingCheckIn: coachingCheckIn({ installedAt: graph.personalOS?.installedAt, today: date, afterDays: graph.personalOS?.accountability.coachingReminderAfterDays }),
    weeklyReview: weeklyReviewDue({ today: date, reviewDay: graph.personalOS?.weeklyCadence.reviewDay, reviews: graph.weeklyReviews }),
  };
  return { graph, plan: projected.plan, mode: { ...modeView(s.mode, now), todayEffect: projected.effect }, today: loop } as unknown as TodayState;
}

/** Today's day record, created on first touch. */
function dayRecord(): DayRecord {
  const date = today();
  let day = s.graph.dayRecords.find((record) => record.day === date);
  if (!day) {
    day = { id: id(), userId: USER, day: date, mode: s.mode.mode, completedActionIds: [], replans: [] };
    s.graph = { ...s.graph, dayRecords: [...s.graph.dayRecords, day] };
  }
  return day;
}
const patchDay = (change: Partial<DayRecord>) => { const day = dayRecord(); s.graph = { ...s.graph, dayRecords: s.graph.dayRecords.map((record) => (record.id === day.id ? { ...record, ...change } : record)) }; };

function planResponse() {
  const raw: SubscriptionEntitlement = s.graph.entitlement ?? { userId: USER, plan: 'beta', status: 'expired' };
  const usable = raw.status === 'active' || raw.status === 'trialing';
  const policy = productPlanPolicies[raw.plan];
  const level = usable ? maxAutonomyForPlan(raw.plan, 'calendar') : 0;
  const coachTier: 'none' | 'cindy_only' | 'full_coach' = usable && raw.plan === 'autopilot' ? (raw.includesVirtualCoach || s.previewCoach === 'all' ? 'full_coach' : 'cindy_only') : 'none';
  return {
    entitlement: { ...raw, hasPlan: Boolean(s.graph.entitlement), displayName: s.graph.entitlement ? policy.displayName : 'No plan yet', promise: policy.promise, capabilities: usable ? capabilitiesForPlan(raw.plan) : [], maxAutonomyLevel: level, maxAutonomyLabel: autonomyLabels[level] },
    coachAccess: {
      tier: coachTier,
      standalone: false,
      duplicateWarning: false,
      liveVoiceSecondsRemaining: coachTier === 'none' ? 0 : COACH_MEDIA_LIMITS.liveVoiceSecondsPerMonth[coachTier],
      dynamicClipsRemaining: coachTier === 'none' ? 0 : COACH_MEDIA_LIMITS.dynamicClipsPerMonth[coachTier],
      voiceNotesRemainingToday: coachTier === 'none' ? 0 : COACH_MEDIA_LIMITS.voiceNotesPerDay[coachTier],
      activePersonaId: coachTier === 'none' ? null : (coachTier === 'cindy_only' ? CINDY_PERSONA_ID : (s.coachPersonaId ?? CINDY_PERSONA_ID)),
      voiceAutoplay: s.coachVoiceAutoplay ?? true,
      // The preview shows live voice calls as a silent sample call (no vendor, no audio) so the
      // notice and the call screen can be walked. Video needs a real room, so a video tap here is
      // the "video calls are full" refusal, which walks the fallback to the sample voice call.
      liveCalls: coachTier !== 'none',
      liveVideo: coachTier !== 'none',
      coachAddon: null,
    },
    coachPlans: coachPlanCatalog(),
    billing: raw.provider === 'app_store' ? { store: 'app_store', period: raw.billingPeriod ?? null, founding: false, periodEnd: null, renews: usable, cancelAtPeriodEnd: false, billingIssue: raw.status === 'past_due', pendingPlan: null } : null,
    plans: (Object.keys(productPlanPolicies) as ProductPlan[]).map((plan) => {
      const item = productPlanPolicies[plan];
      const max = maxAutonomyForPlan(plan, 'calendar');
      const price = plan in PLAN_PRICES ? PLAN_PRICES[plan as PaidPlan] : undefined;
      return {
        ...(price ? { monthlyUsdCents: price.monthlyUsdCents, annualUsdCents: price.annualUsdCents, monthlyPriceLabel: `${formatUsdCents(price.monthlyUsdCents)}/month`, annualPriceLabel: `${formatUsdCents(price.annualUsdCents)}/year`, packages: REVENUECAT_CONFIG.packages[plan as PaidPlan] } : {}),
        plan, displayName: item.displayName, promise: item.promise, publicAvailability: 'available', capabilities: capabilitiesForPlan(plan),
        maxAutonomyLevel: max, maxAutonomyLabel: autonomyLabels[max], priceLabel: price ? `${formatUsdCents(price.monthlyUsdCents)}/month` : '', highlights: [],
      };
    }),
  };
}

/** The classes production has switched on (AUTOPILOT_ENABLED_CLASSES, migration 0106): a store picture shows no other as on. */
const LIVE_CLASSES = ['calendar.create', 'calendar.reschedule'];

function autopilot() {
  const classes: AutopilotActionClassState[] = Object.values(standingActionClasses).map((policy) => ({
    actionClass: policy.actionClass, domain: policy.domain, connectorKind: policy.connector, actionType: policy.actionType, reversible: policy.reversible,
    undoMethod: policy.undo, undoLabel: policy.undoLabel, activationStatus: !STORE_SHOTS || LIVE_CLASSES.includes(policy.actionClass) ? 'active' : 'inactive',
  }));
  return {
    autopilot: { entitled: s.graph.entitlement?.plan === 'autopilot', masterPaused: s.autopilotPaused, classes, rules: s.rules, executions: [] },
    permissions: Object.values(standingActionClasses).map((policy) => {
      const permission = s.graph.permissions.find((p) => p.domain === policy.domain && p.actionType === policy.actionType);
      return { actionClass: policy.actionClass, domain: policy.domain, autonomyLevel: permission?.enabled ? permission.autonomyLevel : 0 };
    }),
    supported: Object.values(standingActionClasses).filter((policy) => !STORE_SHOTS || policy.connector !== 'email'),
    neverStanding: forbiddenStandingActions,
  };
}

function debrief(state: TodayState) {
  const foreground = state.today?.agenda.foregroundPriority;
  const weekStart = weekStartFor(today());
  const existingReview = s.graph.weeklyReviews.find((r) => r.weekStart === weekStart);
  return weeklyDebrief({
    today: today(),
    ...(s.graph.identity.timezone ? { timezone: s.graph.identity.timezone } : {}),
    dayRecords: s.graph.dayRecords,
    completions: s.graph.planCompletions,
    diary: s.graph.diaryEntries,
    ...(foreground ? { foreground: { planId: foreground.planId, label: foreground.label } } : {}),
    trackFlags: state.today?.agenda.trackFlags ?? [],
    commitments: s.graph.commitments,
    people: s.graph.people,
    goals: s.graph.goals,
    milestones: s.graph.milestones,
    evidence: s.graph.evidence,
    goalPlans: s.graph.goalPlans,
    ...(s.graph.personalOS ? { personalOS: s.graph.personalOS } : {}),
    yearPlan: s.yearPlan ?? null,
    confirmedMilestoneProgress: s.debriefMilestoneProgress ?? [],
    actions: s.graph.actions,
    teamFeedback: s.debriefTeamFeedback ?? [],
    ...(existingReview ? { existingReview } : {}),
  });
}

function changeMode(request: ModeRequest) {
  const foreground = s.graph.projects.find((project) => project.foreground && project.status === 'active');
  const result = transitionMode(s.mode, request, { now: new Date(), ...(s.graph.identity.timezone ? { timezone: s.graph.identity.timezone } : {}), ...(foreground ? { foregroundTitle: foreground.title } : {}) });
  if (!result.ok) throw new ApiError(409, { error: result.error, message: result.message });
  s.mode = result.state;
}

function coachTurn(body: { message?: string; choice?: never; sessionId?: string }) {
  const firstTurn = !s.coach || Boolean(body.sessionId && body.sessionId !== s.coach.id);
  if (!s.coach || firstTurn) s.coach = { id: id(), session: { phase: 'exploring', questionsAsked: 0, deeperRounds: 0 }, messages: [] };
  const state = userState();
  const decided = decideTurn(s.coach.session, { ...(body.message ? { message: body.message } : {}), ...(body.choice ? { choice: body.choice } : {}) }, {
    mode: s.mode.mode, modeState: s.mode, graph: state.graph, plan: state.plan, now: new Date(), priorUserMessages: s.coach.messages,
  });
  const confirmedContext = interviewContextForTurn(state.graph.coachingInterview, s.mode.mode, decided, body.message);
  const opened = applyInterviewOpening(decided, s.mode.mode, confirmedContext);
  // The sample server reads no ages: one fixed sentence stands for "the writer said they are under 18", so the walk can open that screen.
  const turn = body.message === SAMPLE_UNDER_18_MESSAGE ? adultsOnlyTurn(opened, false, state.graph.identity.timezone) : opened;
  const sessionId = s.coach.id;
  if (body.message) s.coach.messages.push(body.message);
  s.coach.session = turn.session;
  let rebuilt: TodayState | undefined;
  if (turn.modeRequest) { try { changeMode(turn.modeRequest); rebuilt = userState(); } catch { /* the transition rules refused; the reply stands */ } }
  if (turn.closeSession) s.coach = undefined;
  return {
    // The first reply of a chat carries the disclosure, as production does (services/api coaching.ts).
    ...(confirmedContext.length ? { confirmedContext } : {}),
    ...(firstTurn ? { disclosure: coachSessionDisclosure(s.mode.mode) } : {}),
    sessionId, mode: state.mode?.mode ?? 'standard', phase: turn.session.phase, step: turn.step, engine: 'scripted', reply: turn.reply, turnId: id(), prompt: turn.prompt,
    ...(turn.nextMove ? { nextMove: turn.nextMove } : {}), ...(turn.morningSequence ? { morningSequence: turn.morningSequence } : {}), ...(turn.review ? { review: turn.review } : {}),
    ...(turn.safety ? { safety: turn.safety } : {}), ...(turn.adultsOnly ? { adultsOnly: true } : {}), ...(turn.boundaryNote ? { boundaryNote: turn.boundaryNote } : {}), trackChallenges: turn.trackChallenges,
    modeState: (rebuilt ?? state).mode, ...(rebuilt ? { today: rebuilt } : {}),
  };
}

const ACTIVITY = [
  ['personal_os.installed', 'user', 'Your Personal OS was installed'],
  ['calendar.synced', 'connector', `${SAMPLE_CALENDAR} read: 2 events`],
  ['radar.item_created', 'system', 'Radar noticed a calendar overlap'],
] as const;

// ---------------------------------------------------------------- the router
function route(method: string, path: string, body: Record<string, unknown>): unknown {
  const [pathname = path, query = ''] = path.split('?');
  const seg = pathname.split('/').filter(Boolean).slice(1).map(decodeURIComponent); // drop "v1"
  const is = (verb: string, pattern: string) => {
    if (verb !== method) return false;
    const want = pattern.split('/');
    return want.length === seg.length && want.every((part, index) => part === '*' || part === seg[index]);
  };
  const consents = () => ({ consents: s.consents, healthPolicyVersion: CONSUMER_HEALTH_POLICY_VERSION });
  const graph = (change: Partial<LifeGraphSnapshot>) => { s.graph = { ...s.graph, ...change }; return userState(); };
  const os = (change: Partial<NonNullable<LifeGraphSnapshot['personalOS']>>) => (s.graph.personalOS ? graph({ personalOS: { ...s.graph.personalOS, ...change, updatedAt: stamp() } }) : userState());

  // Forwarding by email: the preview shows the screen with the switch on, so it can be walked. No mail arrives.
  const forwarding = () => ({
    available: true, consented: Boolean(s.forwarding), on: Boolean(s.forwarding), address: s.forwarding ? `me+sample${s.forwarding}@in.aplayermode.com` : null,
    mailbox: s.forwarding ? PREVIEW_REVIEW_EMAIL : null, paused: false, unreadLast30Days: 0, heldBackLast7Days: s.forwarding ? 1 : 0, subscriptions: [],
  });
  if (is('GET', 'mail-forwarding')) return forwarding();
  if (is('POST', 'mail-forwarding')) { s.forwarding = (s.forwarding ?? 0) + (s.forwarding && !body.newAddress ? 0 : 1); return forwarding(); }
  if (is('DELETE', 'mail-forwarding')) { delete s.forwarding; return { ok: true }; }

  // Identity, consent, setup
  if (is('GET', 'me/today')) return userState();
  if (is('GET', 'me/life-graph')) return { graph: userState().graph };
  if (is('GET', 'consents')) return consents();
  if (is('POST', 'consents/age')) { s.consents = { ...s.consents, ageConfirmedAt: stamp() }; return consents(); }
  if (is('POST', 'consents/health-data')) { s.consents = { ...s.consents, healthData: { decision: body.decision as 'granted', recordedAt: stamp(), policyVersion: CONSUMER_HEALTH_POLICY_VERSION } }; return consents(); }
  if (is('PUT', 'profile/name')) { graph({ identity: { ...s.graph.identity, displayName: String(body.displayName ?? '') } }); return { displayName: s.graph.identity.displayName }; }
  if (is('GET', 'intake/draft')) return { draft: s.draft };
  if (is('PUT', 'intake/draft')) { s.draft = { ...(body as unknown as ApiIntakeDraft), updatedAt: Date.now() }; return { draft: s.draft }; }
  if (is('POST', 'intake/draft/merge')) return { outcome: 'kept', draft: s.draft };
  if (is('POST', 'intake/synthesis')) return { source: 'deterministic', proposal: { trackKeys: body.trackKeys ?? [], floors: body.floors ?? {}, extracted: { boundaries: [], deadlines: [], commitments: [], radarSeeds: [] }, suggestedAreas: [] } };
  if (is('PUT', 'intake/coaching-interview')) {
    s.graph.coachingInterview = body.context as unknown as CoachingInterviewContext;
    save();
    return { context: s.graph.coachingInterview };
  }
  if (is('PUT', 'methodology/intake')) { install(body as unknown as IntakeInstallPayload); return userState(); }
  if (is('PUT', 'intake/profile')) return os({ intakeProfile: body.intakeProfile as never });
  if (is('POST', 'preview/sample-account')) {
    // "I already have an account": a finished sample account, 18+ on file, on a plan.
    if (!s.graph.personalOS) {
      s.graph = { ...s.graph, entitlement: SAMPLE_PLAN };
      install(SAMPLE_INSTALL);
      if (STORE_SHOTS) { sampleLastWeek(); sampleRule(); }
    }
    s.consents = { ageConfirmedAt: s.consents.ageConfirmedAt ?? stamp(), healthData: s.consents.healthData ?? { decision: 'declined', recordedAt: stamp(), policyVersion: CONSUMER_HEALTH_POLICY_VERSION } };
    return {};
  }
  if (is('POST', 'preview/reset')) { removeSync(KEY); s = fresh(); return {}; }
  // The App Review sign-in (production: services/api/src/reviewLogin.ts): only the review address
  // gets the review-code box; every other address answers like production's 404 (no review box).
  if (is('POST', 'auth/review-login')) return String(body.email ?? '').trim().toLowerCase() === PREVIEW_REVIEW_EMAIL ? { review: true } : null;

  // Plan and billing: nothing is ever bought here
  if (is('GET', 'product/plan')) return planResponse();
  if (is('GET', 'billing/offering')) return { offering: 'founding', offeringId: REVENUECAT_CONFIG.foundingOffering, coachOfferingId: COACH_REVENUECAT_CONFIG.coachOffering, founding: true, reservedUntil: null, appUserId: USER, spotsLeft: null };
  if (is('POST', 'billing/reconcile')) { graph({ entitlement: SAMPLE_PLAN }); return { reconciled: true, outcomes: ['preview_sample_plan'] }; }
  if (is('GET', 'billing/web/portal')) return { url: null, reason: 'not_configured' };
  if (is('GET', 'product/household-interest')) return { interested: s.household };
  if (is('PUT', 'product/household-interest')) { s.household = Boolean(body.interested); return { interested: s.household, updatedAt: stamp() }; }

  // The daily loop
  if (is('POST', 'methodology/mode')) { changeMode({ action: 'enter', ...body } as ModeRequest); return userState(); }
  if (is('POST', 'today/check-in')) {
    const state = userState();
    if (state.today && !state.today.checkedIn) {
      const mood = typeof body.mood === 'number' ? body.mood : undefined;
      const agenda = freshAgenda(state.graph, state.today.date, state.today.dayState.state, mood);
      patchDay({ agenda: agenda as unknown as Record<string, unknown>, agendaStatus: 'locked', checkedInAt: stamp(), dayState: agenda.state, ...(mood !== undefined ? { mood } : {}) });
    }
    return userState();
  }
  if (is('POST', 'today/actions/complete')) {
    const agenda = userState().today?.agenda;
    const key = String(body.actionKey);
    const item = agenda ? [agenda.firstHour.priority, ...agenda.dailyStack].find((entry) => entry?.planId === body.planId && entry?.actionKey === key) : undefined;
    if (!s.graph.planCompletions.some((done) => done.planId === body.planId && done.actionKey === key && done.day === today())) {
      s.graph = { ...s.graph, planCompletions: [...s.graph.planCompletions, {
        id: id(), userId: USER, planId: String(body.planId), day: today(), actionKey: key, instanceId: `${today()}:${key}`, scope: item?.scope ?? 'standard',
        role: agenda?.firstHour.priority?.actionKey === key ? 'foreground' : 'floor', createdAt: stamp(), ...(typeof body.note === 'string' ? { note: body.note } : {}),
      }] };
    }
    return userState();
  }
  if (is('POST', 'next-actions')) {
    const requestId = typeof body.requestId === 'string' ? body.requestId.trim() : '';
    const titleInput = typeof body.title === 'string' ? body.title : '';
    const goalId = typeof body.goalId === 'string' && body.goalId ? body.goalId : undefined;
    const projectId = typeof body.projectId === 'string' && body.projectId ? body.projectId : undefined;
    const estimatedMinutes = typeof body.estimatedMinutes === 'number' && Number.isInteger(body.estimatedMinutes) && body.estimatedMinutes >= 1 && body.estimatedMinutes <= 480
      ? body.estimatedMinutes
      : undefined;
    if (!requestId) throw new ApiError(400, { error: 'invalid_request' });
    const checked = validateNextActionSave({ title: titleInput, timezone: s.graph.identity.timezone });
    if (!checked.ok) throw new ApiError(checked.status, { error: checked.error, message: checked.message });
    let resolvedGoalId = goalId;
    if (projectId) {
      const project = s.graph.projects.find((p) => p.id === projectId && p.userId === USER);
      if (!project) throw new ApiError(404, { error: 'reference_not_found', message: 'Project not found.' });
      if (resolvedGoalId && project.goalId && project.goalId !== resolvedGoalId) {
        throw new ApiError(400, { error: 'invalid_reference', message: 'That project belongs to a different goal.' });
      }
      resolvedGoalId = resolvedGoalId ?? project.goalId;
    }
    if (resolvedGoalId && !s.graph.goals.some((g) => g.id === resolvedGoalId && g.userId === USER)) {
      throw new ApiError(404, { error: 'reference_not_found', message: 'Goal not found.' });
    }
    s.nextActionRequests ??= {};
    const existingId = s.nextActionRequests[requestId];
    if (existingId) {
      const existing = s.graph.nextActions.find((a) => a.id === existingId);
      if (existing) {
        if (existing.title !== checked.title || (resolvedGoalId !== undefined && existing.goalId !== resolvedGoalId) || (projectId !== undefined && existing.projectId !== projectId)) {
          throw new ApiError(409, { error: 'request_reused', message: 'This save id was already used for a different action. Start a fresh save.' });
        }
        return { action: existing, replayed: true, ...userState() };
      }
    }
    const created = {
      id: id(),
      userId: USER,
      ...(resolvedGoalId ? { goalId: resolvedGoalId } : {}),
      ...(projectId ? { projectId } : {}),
      title: checked.title,
      status: 'open' as const,
      ...(estimatedMinutes !== undefined ? { estimatedMinutes } : {}),
    };
    s.nextActionRequests[requestId] = created.id;
    return { action: created, replayed: false, ...graph({ nextActions: [created, ...s.graph.nextActions] }) };
  }
  if (is('POST', 'next-actions/*/complete')) return graph({ nextActions: s.graph.nextActions.map((action) => (action.id === seg[1] ? { ...action, status: 'done' as const } : action)) });
  if (is('POST', 'today/phase')) { patchDay({ phase: body.phase as 'first_hour' }); return userState(); }
  if (is('POST', 'today/return')) { patchDay({ returnedAt: stamp() }); return userState(); }
  if (is('POST', 'today/reprint')) return { ...userState(), replaced: [], stillInvalid: [] };
  if (is('POST', 'today/replan')) {
    const decision = midDayReplanDecision(body.reason as 'mood');
    if (!decision.allowed) throw new ApiError(409, { error: decision.code, message: decision.message });
    const state = userState();
    if (state.today) patchDay({ agenda: freshAgenda(state.graph, state.today.date, state.today.dayState.state, state.today.day?.mood) as unknown as Record<string, unknown>, replans: [...dayRecord().replans, { reason: String(body.reason), at: stamp(), ...(typeof body.detail === 'string' ? { detail: body.detail } : {}) }] });
    return { ...userState(), message: decision.message };
  }
  if (is('POST', 'today/close') || is('POST', 'methodology/day/close')) {
    const state = userState();
    const computed = state.today ? scoreAgendaDay(state.today.agenda as DailyAgenda, s.graph.pillarSettings.filter((p) => p.active && p.critical).map((p) => p.name)).verdict : 'miss';
    const verdict = (body.verdict as 'full_day' | undefined) ?? computed;
    const insight = dayInsight(continuityView(s.graph.dayRecords, today()), verdict);
    const carryForward = typeof body.carryForward === 'string' && body.carryForward.trim() ? body.carryForward.trim() : undefined;
    patchDay({ closedAt: stamp(), verdict, computedVerdict: computed, insight, ...(typeof body.note === 'string' ? { note: body.note } : {}), ...(carryForward ? { carryForward } : {}), ...(Array.isArray(body.pillarReview) ? { pillarReview: body.pillarReview as never } : {}) });
    return { ...userState(), verdict, computedVerdict: computed, insight, carryForward: carryForward ?? null };
  }
  if (is('POST', 'diary')) {
    graph({ diaryEntries: [...s.graph.diaryEntries, { id: id(), userId: USER, kind: body.kind as 'diary', body: String(body.body ?? ''), localDay: today(), createdAt: stamp() }] });
    return { ...userState(), reply: 'Logged. It will show up in your weekly debrief.' };
  }
  if (is('GET', 'reviews/weekly')) {
    const state = userState();
    return { debrief: debrief(state), due: state.today?.weeklyReview, disclosure: coachSessionDisclosure('standard') };
  }
  if (is('POST', 'reviews/weekly')) {
    const summary = debrief(userState());
    const requestId = typeof body.requestId === 'string' ? body.requestId : undefined;
    const expectedVersion = typeof body.expectedVersion === 'number' ? body.expectedVersion : undefined;
    const existing = s.graph.weeklyReviews.find((r) => r.weekStart === summary.weekStart);
    if (requestId && s.debriefReviewRequests?.[requestId]) {
      return { ...userState(), debrief: summary, replayed: true };
    }
    if (expectedVersion !== undefined && (existing?.version ?? 0) !== expectedVersion) {
      throw new ApiError(409, { error: 'stale_edit', message: 'This debrief changed on another device. Reload to see the latest version.' });
    }
    const nextVersion = (existing?.version ?? 0) + 1;
    const nextReview = {
      id: existing?.id ?? id(),
      userId: USER,
      weekStart: summary.weekStart,
      summary: {
        quarterCheck: {
          status: summary.quarterCheck.status,
          yearPlanId: summary.quarterCheck.yearPlanId ?? null,
          quarterIndex: summary.quarterCheck.quarterIndex ?? null,
        },
        promisesChecked: summary.promisesCheck.counts,
        teamNote: {
          state: summary.teamNote.state,
          totalDeliveries: summary.teamNote.totalDeliveries,
          estimatedCount: summary.teamNote.estimatedCount,
          totalMinutesSaved: summary.teamNote.totalMinutesSaved,
        },
      },
      completedAt: stamp(),
      updatedAt: stamp(),
      version: nextVersion,
      ...(typeof body.adjustment === 'string' && body.adjustment.trim() ? { adjustment: body.adjustment.trim() } : {}),
    };
    if (requestId) s.debriefReviewRequests = { ...(s.debriefReviewRequests ?? {}), [requestId]: nextReview.id };
    const others = s.graph.weeklyReviews.filter((r) => r.weekStart !== summary.weekStart);
    const state = graph({ weeklyReviews: [...others, nextReview] });
    return { ...state, debrief: debrief(state), replayed: false };
  }
  if (is('POST', 'reviews/weekly/promises')) {
    const requestId = String(body.requestId ?? '');
    const title = String(body.title ?? '').trim();
    const recipientLabel = String(body.recipientLabel ?? '').trim();
    if (!requestId || !title || !recipientLabel) throw new ApiError(400, { error: 'invalid_request' });
    const existingId = s.debriefPromiseRequests?.[requestId];
    if (existingId) {
      const existing = s.graph.commitments.find((c) => c.id === existingId);
      if (existing) {
        const state = userState();
        return { ...state, commitment: existing, replayed: true, debrief: debrief(state) };
      }
    }
    const dueDate = typeof body.dueDate === 'string' && body.dueDate.trim() ? body.dueDate.trim() : undefined;
    const commitment = {
      id: id(), userId: USER, title, owner: 'user' as const, status: 'understood' as const,
      recipientLabel, confirmedAt: stamp(), protectedBoundary: Boolean(body.protectedBoundary), version: 1,
      ...(dueDate ? { dueAt: dueDate.length === 10 ? `${dueDate}T12:00:00.000Z` : dueDate } : {}),
      ...(typeof body.goalId === 'string' ? { goalId: body.goalId } : {}),
      provenance: stated(),
    };
    s.debriefPromiseRequests = { ...(s.debriefPromiseRequests ?? {}), [requestId]: commitment.id };
    const state = graph({ commitments: [...s.graph.commitments, commitment] });
    return { ...state, commitment, replayed: false, debrief: debrief(state) };
  }
  if (is('POST', 'reviews/weekly/promises/*/confirm')) {
    const cid = seg[3];
    const existing = s.graph.commitments.find((c) => c.id === cid);
    if (!existing) throw new ApiError(404, { error: 'not_found' });
    const owner: 'user' | 'other' = body.owner === 'other' ? 'other' : 'user';
    const updated = {
      ...existing,
      owner,
      ...(owner === 'user' && typeof body.recipientLabel === 'string' ? { recipientLabel: body.recipientLabel.trim() } : {}),
      ...(owner === 'user' && typeof body.goalId === 'string' ? { goalId: body.goalId } : {}),
      confirmedAt: stamp(),
      version: (existing.version ?? 1) + 1,
      provenance: { ...existing.provenance, userCorrectedAt: stamp() },
    };
    const state = graph({ commitments: s.graph.commitments.map((c) => (c.id === cid ? updated : c)) });
    return { ...state, commitment: updated, debrief: debrief(state) };
  }
  if (is('PATCH', 'reviews/weekly/promises/*')) {
    const cid = seg[3];
    const existing = s.graph.commitments.find((c) => c.id === cid);
    if (!existing) throw new ApiError(404, { error: 'not_found' });
    const outcome = String(body.outcome ?? '');
    if (['closed', 'verified', 'executed'].includes(existing.status)) {
      if (outcome === 'done') {
        const state = userState();
        return { ...state, commitment: existing, replayed: true, debrief: debrief(state) };
      }
      throw new ApiError(409, { error: 'commitment_already_done' });
    }
    const revisedDueDate = typeof body.revisedDueDate === 'string' && body.revisedDueDate.trim() ? body.revisedDueDate.trim() : undefined;
    const repairNote = typeof body.repairNote === 'string' && body.repairNote.trim() ? body.repairNote.trim() : undefined;
    const updated = {
      ...existing,
      status: outcome === 'done' ? 'closed' as const : outcome === 'renegotiate' ? 'deferred' as const : 'understood' as const,
      ...(outcome === 'done' ? { completedAt: stamp() } : {}),
      ...(outcome === 'renegotiate' ? {
        ...(revisedDueDate ? { dueAt: revisedDueDate.length === 10 ? `${revisedDueDate}T12:00:00.000Z` : revisedDueDate } : {}),
        ...(repairNote ? { repairNote } : {}),
        renegotiatedAt: stamp(),
      } : {}),
      confirmedAt: existing.confirmedAt ?? stamp(),
      version: (existing.version ?? 1) + 1,
      provenance: { ...existing.provenance, userCorrectedAt: stamp() },
    };
    const state = graph({ commitments: s.graph.commitments.map((c) => (c.id === cid ? updated : c)) });
    return { ...state, commitment: updated, replayed: false, debrief: debrief(state) };
  }
  if (is('POST', 'reviews/weekly/quarter-progress')) {
    const entry: DebriefMilestoneProgressRecord = {
      id: id(),
      yearPlanId: String(body.yearPlanId ?? ''),
      quarterIndex: (Number(body.quarterIndex) || 1) as 1 | 2 | 3 | 4,
      goalId: String(body.goalId ?? ''),
      localDay: today(),
      summary: String(body.summary ?? '').trim(),
      sourceLabel: String(body.sourceLabel ?? '').trim(),
      milestoneCompleted: Boolean(body.milestoneCompleted),
      createdAt: stamp(),
    };
    s.debriefMilestoneProgress = [...(s.debriefMilestoneProgress ?? []), entry];
    save();
    const state = userState();
    return { ...state, progress: entry, replayed: false, debrief: debrief(state) };
  }
  if (is('PUT', 'reviews/weekly/team/*')) {
    const actionId = seg[3] ?? '';
    if (!actionId) throw new ApiError(400, { error: 'invalid_request' });
    const list = s.debriefTeamFeedback ?? [];
    const prev = list.find((f) => f.actionId === actionId);
    const hasMinutes = 'estimatedMinutesSaved' in body;
    const next: TeamDeliveryFeedbackRecord = {
      actionId,
      markedUseful: typeof body.markedUseful === 'boolean' ? body.markedUseful : Boolean(prev?.markedUseful),
      markedUsefulAt: typeof body.markedUseful === 'boolean' ? (body.markedUseful ? stamp() : undefined) : prev?.markedUsefulAt,
      estimatedMinutesSaved: hasMinutes ? (body.estimatedMinutesSaved as number | null) : (prev?.estimatedMinutesSaved ?? null),
      version: (prev?.version ?? 0) + 1,
    };
    s.debriefTeamFeedback = [...list.filter((f) => f.actionId !== actionId), next];
    save();
    const state = userState();
    return { ...state, feedback: next, debrief: debrief(state) };
  }
  if (is('POST', 'body/clearance')) return os({ clinicianClearedAt: stamp() });

  // Goals
  if (is('POST', 'goals')) {
    const goal: Goal = { id: id(), userId: USER, title: String(body.title ?? 'New goal'), status: 'active', health: 'unknown', priority: s.graph.goals.length + 1, provenance: stated(), ...(typeof body.outcome === 'string' ? { outcome: body.outcome } : {}), ...(body.pillar ? { pillar: body.pillar as AreaKey } : {}), ...(typeof body.targetDate === 'string' ? { targetDate: body.targetDate } : {}) };
    return { ...graph({ goals: [...s.graph.goals, goal] }), goalId: goal.id, arbitration: null, recommendedForegroundGoalId: null };
  }
  if (is('POST', 'goals/*/foreground')) return os({ foregroundGoalId: seg[1] });
  // Plan your year: the real rules (validateYearPlan, buildOnePagePlan); each goal is added like POST /v1/goals.
  if (is('GET', 'year-plan')) return { yearPlan: s.yearPlan ? { ...s.yearPlan, onePage: buildOnePagePlan(s.yearPlan.plan, s.yearPlan.startDate) } : null };
  if (is('POST', 'year-plan')) {
    const { requestId: _r, confirmPivot: _c, ...plan } = body as unknown as YearPlanInput & { requestId: string; confirmPivot?: boolean };
    void _r; void _c;
    const problems = validateYearPlan(plan);
    if (problems.length) throw new ApiError(400, { error: 'year_plan_invalid', problems });
    const startDate = today();
    const goals: Goal[] = plan.goals.map((g, i) => ({ id: id(), userId: USER, title: g.title, status: 'active', health: 'unknown', priority: s.graph.goals.length + i + 1, provenance: stated(), outcome: g.milestones[3], pillar: g.area }));
    s.yearPlan = { id: id(), startDate, plan, goalIds: goals.map((g) => g.id), createdAt: stamp() };
    return { ...graph({ goals: [...s.graph.goals, ...goals] }), yearPlan: { ...s.yearPlan, onePage: buildOnePagePlan(plan, startDate) } };
  }
  if (is('POST', 'goal-plans/*/gate-review')) return userState();
  if (is('POST', 'goal-plans/*/decision')) return graph({ goalPlans: s.graph.goalPlans.map((plan) => (plan.id === seg[1] ? { ...plan, status: 'decided' as const, decision: body.decision as 'maintain', decisionReason: String(body.reason ?? ''), decidedAt: stamp() } : plan)) });

  // Drafting Room
  if (is('POST', 'os/changes')) {
    const change = { id: id(), userId: USER, field: body.field as 'north_star', proposed: body.value, status: 'draft' as const, createdAt: stamp(), ...(typeof body.reason === 'string' ? { reason: body.reason } : {}) };
    return { ...graph({ osChanges: [...s.graph.osChanges, change] }), change: { id: change.id } };
  }
  if (is('POST', 'os/changes/*/apply') || is('POST', 'os/changes/*/discard')) {
    const applied = seg[3] === 'apply';
    const change = s.graph.osChanges.find((item) => item.id === seg[2]);
    s.graph = { ...s.graph, osChanges: s.graph.osChanges.map((item) => (item.id === seg[2] ? { ...item, status: applied ? 'applied' as const : 'discarded' as const, ...(applied ? { appliedAt: stamp(), effectiveFrom: today() } : {}) } : item)) };
    if (applied && change && s.graph.personalOS) {
      const value = change.proposed;
      if (change.field === 'north_star') os({ northStar: String(value) });
      if (change.field === 'morning_sequence') os({ morningSequence: value as string[] });
      if (change.field === 'hard_boundaries') os({ hardBoundaries: value as string[] });
      if (change.field === 'non_negotiables') os({ nonNegotiables: value as string[] });
      if (change.field === 'core_values') os({ values: value as string[] });
      if (change.field === 'day_start') os({ accountability: { ...s.graph.personalOS.accountability, dayStart: value as 'guided' } });
      if (change.field === 'coaching_firmness') os({ coachingStyle: { ...s.graph.personalOS.coachingStyle, firmness: value as 'direct' } });
    }
    return applied ? { ...userState(), message: 'Applied. It takes effect from tomorrow’s agenda.' } : userState();
  }

  // Coach
  if (is('GET', 'apm/coach/personas')) {
    const plan = planResponse();
    const tier = plan.coachAccess.tier;
    return {
      tier,
      standalone: plan.coachAccess.standalone,
      duplicateWarning: plan.coachAccess.duplicateWarning,
      activePersonaId: plan.coachAccess.activePersonaId,
      voiceAutoplay: plan.coachAccess.voiceAutoplay,
      aiDisclosureLine: COACH_AI_DISCLOSURE_LINE,
      quotas: {
        liveVoiceSecondsRemaining: plan.coachAccess.liveVoiceSecondsRemaining,
        dynamicClipsRemaining: plan.coachAccess.dynamicClipsRemaining,
        voiceNotesRemainingToday: plan.coachAccess.voiceNotesRemainingToday,
        limits: tier === 'none' ? null : {
          voiceNotesPerDay: COACH_MEDIA_LIMITS.voiceNotesPerDay[tier],
          voiceNoteMaxChars: COACH_MEDIA_LIMITS.voiceNoteMaxChars,
          dynamicClipsPerMonth: COACH_MEDIA_LIMITS.dynamicClipsPerMonth[tier],
          liveVoiceMinutesPerMonth: COACH_MEDIA_LIMITS.liveVoiceMinutesPerMonth[tier],
          liveVoiceMaxCallSeconds: COACH_MEDIA_LIMITS.liveVoiceMaxCallSeconds[tier],
        },
      },
      personas: ACTIVE_COACH_PERSONAS.map((p) => ({
        id: p.id, displayName: p.displayName, tagline: p.tagline, coachingEdge: p.coachingEdge,
        tierAvailability: p.tierAvailability,
        allowed: tier === 'full_coach' || (tier === 'cindy_only' && p.id === CINDY_PERSONA_ID),
        aiDisclosureLine: COACH_AI_DISCLOSURE_LINE,
        clips: null,
      })),
    };
  }
  if (is('PUT', 'apm/coach/persona')) {
    const personaId = isActiveCoachId(body.personaId) ? body.personaId : CINDY_PERSONA_ID;
    s.coachPersonaId = personaId;
    if (typeof body.voiceAutoplay === 'boolean') s.coachVoiceAutoplay = body.voiceAutoplay;
    return { personaId, voiceAutoplay: s.coachVoiceAutoplay ?? true, updatedAt: stamp(), aiDisclosureLine: COACH_AI_DISCLOSURE_LINE };
  }
  if (is('POST', 'apm/coach/clips')) throw new ApiError(503, OFF);
  if (is('GET', 'apm/coach/chat/notice')) return { noticeVersion: COACH_CHAT_AGE_NOTICE_VERSION, required: false, accepted: s.chatNoticeVersion === COACH_CHAT_AGE_NOTICE_VERSION };
  if (is('POST', 'apm/coach/chat/notice')) {
    if (body.noticeVersion !== COACH_CHAT_AGE_NOTICE_VERSION) throw new ApiError(409, { error: 'notice_version_changed', message: 'The notice changed. Read it again.' });
    s.chatNoticeVersion = COACH_CHAT_AGE_NOTICE_VERSION;
    return { noticeVersion: COACH_CHAT_AGE_NOTICE_VERSION, accepted: true, acceptedAt: stamp() };
  }
  if (is('GET', 'apm/coach/live/notice')) return { noticeVersion: COACH_LIVE_NOTICE_VERSION, accepted: s.liveNoticeVersion === COACH_LIVE_NOTICE_VERSION };
  if (is('POST', 'apm/coach/live/notice')) {
    if (body.noticeVersion !== COACH_LIVE_NOTICE_VERSION) throw new ApiError(409, { error: 'live_notice_version_mismatch', message: 'The notice changed. Read it again.' });
    s.liveNoticeVersion = COACH_LIVE_NOTICE_VERSION;
    return { noticeVersion: COACH_LIVE_NOTICE_VERSION, accepted: true, acceptedAt: stamp() };
  }
  if (is('POST', 'apm/coach/live/start')) {
    const plan = planResponse();
    if ((body.mode !== 'voice' && body.mode !== 'video') || plan.coachAccess.tier === 'none') throw new ApiError(503, OFF);
    if (s.liveNoticeVersion !== COACH_LIVE_NOTICE_VERSION) throw new ApiError(403, { error: 'live_notice_required', message: 'Read the short notice about live calls first.' });
    if (body.mode === 'video') throw new ApiError(429, { error: 'live_video_capacity', message: 'Video calls are full right now, and no minutes were used. Try a voice call, or use text coaching.', fallback: 'voice' });
    const personaId = isActiveCoachId(body.personaId) ? body.personaId : CINDY_PERSONA_ID;
    return {
      callId: id(), mode: 'voice', provider: 'preview', personaId,
      join: { kind: 'elevenlabs_webrtc', conversationToken: PREVIEW_CALL_TOKEN, dynamicVariables: {} },
      maxDurationSeconds: COACH_MEDIA_LIMITS.liveVoiceMaxCallSeconds[plan.coachAccess.tier],
      balanceAfterReserveSeconds: plan.coachAccess.liveVoiceSecondsRemaining,
      aiDisclosureLine: COACH_AI_DISCLOSURE_LINE, replayed: false,
    };
  }
  // The silent sample uses no minutes, so the balance after it is the balance before it.
  if (is('POST', 'apm/coach/live/*/end')) return { callId: seg[3], settled: true, replayed: false, chargedSeconds: 0, refundedSeconds: 0, remainingSeconds: planResponse().coachAccess.liveVoiceSecondsRemaining };
  if (is('POST', 'apm/coach/executive-review/tool')) {
    const state = userState();
    const result = runThinkingTool(body as unknown as ThinkingToolInput, {
      graph: state.graph,
      plan: state.plan,
      modeState: s.mode,
      yearPlan: s.yearPlan ?? null,
    });
    if (!result.ok) {
      const status = result.error === 'executive_review_required' ? 409 : result.error === 'reference_not_found' ? 404 : 400;
      throw new ApiError(status, { error: result.error, message: result.message });
    }
    return { ...result, disclosure: coachSessionDisclosure('executive_review') };
  }
  const buildPreviewNextSale = () => {
    const state = userState();
    const asOfDate = today();
    const view = buildNextSaleView({
      enabled: Boolean(s.salesRoleEnabled),
      asOfDate,
      timezone: state.graph.identity.timezone,
      opportunities: s.salesOpportunities ?? [],
      connections: state.graph.connections,
      radarItems: state.graph.radarItems,
      commitments: state.graph.commitments,
      goals: state.graph.goals,
      recordsComplete: true,
    });
    return { state, asOfDate, view };
  };
  if (is('GET', 'apm/coach/next-sale')) {
    const { view } = buildPreviewNextSale();
    return { ...view, settingsVersion: s.salesSettingsVersion ?? 0, disclosure: coachSessionDisclosure('standard') };
  }
  if (is('PUT', 'apm/coach/next-sale/settings')) {
    if (typeof body.enabled !== 'boolean') throw new ApiError(400, { error: 'invalid_request' });
    s.salesRoleEnabled = body.enabled;
    s.salesSettingsVersion = (s.salesSettingsVersion ?? 0) + 1;
    s.graph = { ...s.graph, salesRoleEnabled: body.enabled };
    const { view } = buildPreviewNextSale();
    return { ...view, settingsVersion: s.salesSettingsVersion, disclosure: coachSessionDisclosure('standard') };
  }
  if (is('POST', 'apm/coach/next-sale/opportunities')) {
    const { state, asOfDate } = buildPreviewNextSale();
    const safetyText = [body.alias, body.offer, body.latestBuyerAction, body.nextStep].filter((v) => typeof v === 'string').join(' ');
    const safety = assessSafety(safetyText);
    if (safety.level === 'crisis' || safety.level === 'medical') {
      return {
        safetyStop: true,
        safety: {
          level: safety.level,
          message: safety.level === 'crisis' ? CRISIS_MESSAGE : medicalMessage(safety.signals),
          resources: safety.level === 'crisis' ? crisisResources(safetyTimezone()) : medicalResources(safetyTimezone(), safety.signals),
        },
        disclosure: coachSessionDisclosure('standard'),
      };
    }
    if (!s.salesRoleEnabled) throw new ApiError(403, { error: 'sales_role_not_enabled' });
    const requestId = typeof body.requestId === 'string' ? body.requestId : '';
    if (!requestId) throw new ApiError(400, { error: 'invalid_request' });
    const checked = validateSalesOpportunityInput(body, asOfDate);
    if (!checked.ok) throw new ApiError(400, { error: 'invalid_request', message: checked.message });
    if (checked.value.goalId && !state.graph.goals.some((g) => g.id === checked.value.goalId)) {
      throw new ApiError(404, { error: 'reference_not_found', message: 'That goal is not on your account.' });
    }
    if (checked.value.linkedCommitmentId && !state.graph.commitments.some((cm) => cm.id === checked.value.linkedCommitmentId)) {
      throw new ApiError(404, { error: 'reference_not_found', message: 'That promise is not on your account.' });
    }
    if (checked.value.linkedRadarItemId && !state.graph.radarItems.some((r) => r.id === checked.value.linkedRadarItemId)) {
      throw new ApiError(404, { error: 'reference_not_found', message: 'That Radar item is not on your account.' });
    }
    s.salesOpportunityRequests ??= {};
    s.salesOpportunities ??= [];
    const existingId = s.salesOpportunityRequests[requestId];
    if (existingId) {
      const existing = s.salesOpportunities.find((o) => o.id === existingId);
      if (existing) {
        if (existing.alias !== checked.value.alias || existing.offer !== checked.value.offer || existing.evidenceDate !== checked.value.evidenceDate) {
          throw new ApiError(409, { error: 'request_reused' });
        }
        return { safetyStop: false, opportunity: existing, replayed: true, view: { ...buildPreviewNextSale().view, settingsVersion: s.salesSettingsVersion ?? 0 }, disclosure: coachSessionDisclosure('standard') };
      }
    }
    const now = stamp();
    const opp: SalesOpportunity = {
      id: id(),
      userId: USER,
      ...checked.value,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    s.salesOpportunities = [...s.salesOpportunities, opp];
    s.salesOpportunityRequests[requestId] = opp.id;
    return { safetyStop: false, opportunity: opp, replayed: false, view: { ...buildPreviewNextSale().view, settingsVersion: s.salesSettingsVersion ?? 0 }, disclosure: coachSessionDisclosure('standard') };
  }
  if (is('PATCH', 'apm/coach/next-sale/opportunities/*')) {
    const oppId = seg[4];
    const { state, asOfDate } = buildPreviewNextSale();
    const safetyText = [body.alias, body.offer, body.latestBuyerAction, body.nextStep].filter((v) => typeof v === 'string').join(' ');
    const safety = assessSafety(safetyText);
    if (safety.level === 'crisis' || safety.level === 'medical') {
      return {
        safetyStop: true,
        safety: {
          level: safety.level,
          message: safety.level === 'crisis' ? CRISIS_MESSAGE : medicalMessage(safety.signals),
          resources: safety.level === 'crisis' ? crisisResources(safetyTimezone()) : medicalResources(safetyTimezone(), safety.signals),
        },
        disclosure: coachSessionDisclosure('standard'),
      };
    }
    if (!s.salesRoleEnabled) throw new ApiError(403, { error: 'sales_role_not_enabled' });
    const list = s.salesOpportunities ?? [];
    const existing = list.find((o) => o.id === oppId);
    if (!existing) throw new ApiError(404, { error: 'not_found' });
    if (typeof body.expectedVersion === 'number' && existing.version !== body.expectedVersion) {
      throw new ApiError(409, { error: 'stale_edit' });
    }
    const checked = validateSalesOpportunityInput(body, asOfDate);
    if (!checked.ok) throw new ApiError(400, { error: 'invalid_request', message: checked.message });
    const updated: SalesOpportunity = {
      ...existing,
      ...checked.value,
      version: existing.version + 1,
      updatedAt: stamp(),
    };
    s.salesOpportunities = list.map((o) => (o.id === oppId ? updated : o));
    return { safetyStop: false, opportunity: updated, view: { ...buildPreviewNextSale().view, settingsVersion: s.salesSettingsVersion ?? 0 }, disclosure: coachSessionDisclosure('standard') };
  }
  if (is('DELETE', 'apm/coach/next-sale/opportunities/*')) {
    const oppId = seg[4];
    const list = s.salesOpportunities ?? [];
    if (!list.some((o) => o.id === oppId)) throw new ApiError(404, { error: 'not_found' });
    s.salesOpportunities = list.filter((o) => o.id !== oppId);
    return { deleted: true, view: { ...buildPreviewNextSale().view, settingsVersion: s.salesSettingsVersion ?? 0 }, disclosure: coachSessionDisclosure('standard') };
  }
  if (is('POST', 'apm/coach')) return coachTurn(body as never);
  if (is('POST', 'apm/coach/report')) return { reportId: id() };
  if (is('POST', 'apm/content/report')) return { reportId: id() };
  if (is('POST', 'apm/coach/*/close')) { s.coach = undefined; return { ok: true }; }

  // Life areas
  if (is('POST', 'life-os/relationships')) {
    const person = { id: id(), userId: USER, name: String(body.personName ?? 'Someone'), provenance: stated(), ...(typeof body.relationship === 'string' ? { relationship: body.relationship } : {}) };
    return graph({ people: [...s.graph.people, person], lifeRelationships: [...s.graph.lifeRelationships, { id: id(), userId: USER, personId: person.id, provenance: stated(), createdAt: stamp(), updatedAt: stamp(), ...(typeof body.birthday === 'string' ? { birthday: body.birthday } : {}), ...(typeof body.cadenceDays === 'number' ? { cadenceDays: body.cadenceDays } : {}), ...(typeof body.notes === 'string' ? { notes: body.notes } : {}) }] });
  }
  if (is('PATCH', 'life-os/relationships/*')) return graph({ lifeRelationships: s.graph.lifeRelationships.map((item) => (item.id === seg[2] ? { ...item, ...(typeof body.notes === 'string' ? { notes: body.notes } : {}), ...(typeof body.birthday === 'string' ? { birthday: body.birthday } : {}), updatedAt: stamp() } : item)) });
  if (is('POST', 'life-os/items')) return graph({ lifeAdminItems: [...s.graph.lifeAdminItems, { id: id(), userId: USER, kind: body.kind as 'bill', title: String(body.title ?? 'Item'), status: (body.status as 'open') ?? 'open', importance: (body.importance as 3) ?? 3, recurrence: (body.recurrence as object) ?? {}, details: {}, provenance: stated(), createdAt: stamp(), updatedAt: stamp(), ...(typeof body.dueAt === 'string' ? { dueAt: body.dueAt } : {}), ...(typeof body.startsAt === 'string' ? { startsAt: body.startsAt } : {}), ...(typeof body.endsAt === 'string' ? { endsAt: body.endsAt } : {}), ...(typeof body.amountMinor === 'number' ? { amountMinor: body.amountMinor } : {}), ...(typeof body.currency === 'string' ? { currency: body.currency } : {}) }] });
  if (is('PATCH', 'life-os/items/*')) return graph({ lifeAdminItems: s.graph.lifeAdminItems.map((item) => (item.id === seg[2] ? { ...item, ...(typeof body.title === 'string' ? { title: body.title } : {}), ...(body.status ? { status: body.status as 'open' } : {}), updatedAt: stamp() } : item)) });
  if (is('POST', 'life-os/items/*/complete')) return graph({ lifeAdminItems: s.graph.lifeAdminItems.map((item) => (item.id === seg[2] ? { ...item, status: 'completed' as const, completedAt: stamp() } : item)) });

  // Phone calendars: the preview's sample calendars sync sample events; clear removes them.
  if (is('POST', 'calendar/device/sync')) {
    const events = (Array.isArray(body.events) ? body.events : []) as Array<Record<string, unknown>>;
    graph({ calendarEvents: [...s.graph.calendarEvents.filter((event) => event.provider !== 'device'), ...events.map((event) => ({ ...(event as object), id: id(), userId: USER, provider: 'device' } as LifeGraphSnapshot['calendarEvents'][number]))] });
    return { count: events.length, ...userState() };
  }
  if (is('POST', 'calendar/device/clear')) {
    const keep = Array.isArray(body.keepCalendarIds) ? body.keepCalendarIds as string[] : [];
    graph({ calendarEvents: s.graph.calendarEvents.filter((event) => event.provider !== 'device' || (event.calendarExternalId !== undefined && keep.includes(event.calendarExternalId))) });
    return { ok: true };
  }
  // Connections and permissions: real accounts are never connected from the preview
  if (is('POST', 'connections/oauth/start') || is('POST', 'connections/oauth/complete') || is('POST', 'connections/oauth/exchange') || is('POST', 'actions/prepare')) throw new ApiError(409, OFF);
  if (is('POST', 'actions/*/approve') || is('POST', 'actions/*/reject')) {
    const action = s.graph.actions.find((item) => item.id === seg[1] && item.status === 'prepared');
    if (!action) throw new ApiError(409, OFF);
    const updated = { ...action, status: (seg[2] === 'approve' ? 'verified' : 'cancelled') as 'verified' | 'cancelled' };
    graph({ actions: s.graph.actions.map((item) => item.id === updated.id ? updated : item) });
    return seg[2] === 'approve' ? { action: updated } : { rejected: true };
  }
  // Undo a calendar move, as production does (services/api POST /v1/actions/:id/undo): only a done (verified) calendar
  // fix or clear-day move, own or Autopilot's; it becomes cancelled and the card reads "Undone". Anything else is
  // refused with the same errors, so a second tap is a plain "already changed", never a quiet success.
  if (is('POST', 'actions/*/undo')) {
    const action = s.graph.actions.find((item) => item.id === seg[1] && /^(?:autopilot:)?suite:(?:calendar_fix|clear_day):/.test(item.idempotencyKey));
    if (!action) throw new ApiError(404, { error: 'not_found' });
    if (action.status !== 'verified') throw new ApiError(409, { error: 'invalid_action_state' });
    graph({ actions: s.graph.actions.map((item) => (item.id === action.id ? { ...item, status: 'cancelled' as const, updatedAt: stamp() } : item)) });
    return { undone: true };
  }
  if (is('GET', 'calendar/flexible-events')) return { eventIds: [] };
  if (is('PATCH', 'connections/*')) return graph({ connections: s.graph.connections.map((item) => (item.id === seg[1] ? { ...item, ...(typeof body.label === 'string' ? { label: body.label } : {}) } : item)) });
  if (is('POST', 'connections/*/disconnect')) return graph({ connections: s.graph.connections.map((item) => (item.id === seg[1] ? { ...item, status: 'disconnected' as const } : item)) });
  if (is('POST', 'connections/*/reactivate')) return graph({ connections: s.graph.connections.map((item) => (item.id === seg[1] ? { ...item, status: 'connected' as const } : item)) });
  if (is('PUT', 'permissions/*/*')) {
    const existing = s.graph.permissions.find((p) => p.domain === seg[1] && p.actionType === seg[2]);
    const permission = { id: existing?.id ?? id(), userId: USER, domain: seg[1]!, actionType: seg[2]!, autonomyLevel: (body.autonomyLevel as AutonomyLevel) ?? 0, constraints: (body.constraints as Record<string, unknown>) ?? {}, enabled: true, grantedAt: stamp(), updatedAt: stamp() };
    graph({ permissions: [...s.graph.permissions.filter((p) => p.id !== permission.id), permission] });
    return { permission };
  }

  // Notifications, trust, data rights
  if (is('GET', 'notifications/preferences')) return { preferences: s.prefs };
  if (is('PUT', 'notifications/preferences')) {
    s.prefs = { ...s.prefs, ...(typeof body.enabled === 'boolean' ? { enabled: body.enabled } : {}), ...(typeof body.morningPushEnabled === 'boolean' ? { morning_push_enabled: body.morningPushEnabled } : {}), ...(typeof body.wakeTime === 'string' ? { wake_time: body.wakeTime } : {}), ...(body.lockScreenDetail ? { lock_screen_detail: body.lockScreenDetail as 'minimal' } : {}), ...(body.quietHours ? { quiet_hours: body.quietHours as object } : {}) };
    return { preferences: s.prefs };
  }
  if (seg[0] === 'push') return { ok: true, queued: 0, sent: 0, suppressed: 0 };
  if (is('GET', 'trust/model-routes')) return { routes: [] };
  if (is('GET', 'trust/media-providers')) {
    return {
      providers: [
        { provider_id: 'elevenlabs', display_name: 'ElevenLabs', purposes: ['voice_note_tts', 'live_voice_coaching'], data_classes_allowed: ['coaching_script', 'live_voice_audio'], training_allowed: null, retention: 'vendor_policy', policy_notes: 'Speaks your coach\'s voice notes and live voice calls. We switch off audio recording on every coach agent. ElevenLabs keeps call data under its own retention policy; it has not confirmed to us that it never trains on it.', last_policy_reviewed_at: '2026-12-02' },
        { provider_id: 'tavus', display_name: 'Tavus', purposes: ['live_video'], data_classes_allowed: ['private_life'], training_allowed: null, retention: 'vendor_policy', policy_notes: 'Shows your coach\'s face in live video calls. We switch call recording off. Tavus keeps call data under its own retention policy; it has not confirmed to us that it never trains on it.', last_policy_reviewed_at: '2026-12-04' },
        { provider_id: 'd_id', display_name: 'D-ID', purposes: ['dynamic_talking_photo_clips'], data_classes_allowed: ['coaching_script'], training_allowed: null, retention: 'vendor_policy', policy_notes: 'Not in use: personalized video recaps are switched off, so nothing is sent to D-ID.', last_policy_reviewed_at: '2026-12-02' },
        { provider_id: 'heygen', display_name: 'HeyGen', purposes: ['dynamic_talking_photo_clips_fallback'], data_classes_allowed: ['coaching_script'], training_allowed: null, retention: 'vendor_policy', policy_notes: 'Not in use: personalized video recaps are switched off, so nothing is sent to HeyGen.', last_policy_reviewed_at: '2026-12-02' },
      ],
    };
  }
  if (is('GET', 'trust/activity')) return { events: s.graph.personalOS ? ACTIVITY.map(([event_type, actor_type, summary], index) => ({ id: `sample-${index}`, event_type, actor_type, metadata: { summary, sample: true }, created_at: stamp() })) : [] };
  if (is('POST', 'privacy/export')) return { job: { id: id(), status: 'complete' }, export: { generatedAt: stamp(), lifeGraph: userState().graph, activity: [] } };
  if (is('POST', 'privacy/delete')) { removeSync(KEY); s = fresh(); return { job: { id: 'preview', status: 'complete' }, status: 'deleted', note: 'Sample data cleared from this browser.' }; }
  if (is('GET', 'privacy/life-os')) return { lifeRelationships: s.graph.lifeRelationships, lifeAdminItems: s.graph.lifeAdminItems };
  if (is('GET', 'privacy/autopilot')) return { rules: s.rules, executions: [], masterPaused: s.autopilotPaused };
  if (is('GET', 'households')) return { households: [], members: [], items: [] };
  if (is('POST', 'households')) return { householdId: id() };

  // Autopilot: rules can be granted and paused; nothing runs here (the store-shot state lists one sample run)
  if (is('GET', 'autopilot')) return autopilot();
  if (is('GET', 'autopilot/done')) return { day: new URLSearchParams(query).get('day') ?? today(), items: sampleRuns() };
  if (is('PUT', 'autopilot/pause')) { s.autopilotPaused = Boolean(body.paused); return { paused: s.autopilotPaused }; }
  if (is('POST', 'autopilot/rules')) {
    const rule: AutopilotRule = { id: id(), userId: USER, actionClass: body.actionClass as 'calendar.create', status: 'active', constraints: body.constraints as AutopilotRule['constraints'], version: 1, grantedAt: stamp(), expiresAt: String(body.expiresAt), createdAt: stamp(), updatedAt: stamp() };
    s.rules = [...s.rules, rule];
    return { rule };
  }
  if (seg[0] === 'autopilot' && seg[1] === 'rules' && seg[2]) {
    if (seg[3] === 'run') throw new ApiError(409, OFF);
    const current = s.rules.find((item) => item.id === seg[2]);
    if (!current) throw new ApiError(404, {});
    const rule: AutopilotRule = {
      ...current, version: current.version + 1, updatedAt: stamp(),
      ...(seg[3] === 'pause' ? { status: 'paused' as const, pausedAt: stamp() } : {}), ...(seg[3] === 'resume' ? { status: 'active' as const } : {}), ...(seg[3] === 'revoke' ? { status: 'revoked' as const, revokedAt: stamp() } : {}),
      ...(!seg[3] && body.constraints ? { constraints: body.constraints as AutopilotRule['constraints'] } : {}), ...(!seg[3] && typeof body.expiresAt === 'string' ? { expiresAt: body.expiresAt } : {}),
    };
    s.rules = s.rules.map((item) => (item.id === rule.id ? rule : item));
    return { rule };
  }
  if (is('PUT', 'autopilot/flexible-events/*')) return { eventId: seg[2], flexible: Boolean(body.flexible) };
  if (is('POST', 'autopilot/executions/*/undo')) throw new ApiError(409, OFF);

  // Anything else: reads answer empty, changes answer the unchanged Today (analytics, syncs, attach).
  return method === 'GET' ? {} : userState();
}

/** The one entry point (src/api/apmApi.ts request). Never touches the network. */
export async function previewRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const body = typeof options.body === 'string' && options.body ? JSON.parse(options.body) as Record<string, unknown> : {};
  try { return JSON.parse(JSON.stringify(route(options.method ?? 'GET', path, body ?? {}))) as T; }
  finally { save(); }
}
