import { approveSuiteProposal, replyBody, suiteEntitled, suitePermission, prepareSuiteProposals, SUITE_PROPOSAL_PREFIX } from './proposalProducers';
import { executeSuiteCalendarMove, movableEventIds } from './suiteCalendar';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import { buildDailyPlan, reprintAgenda, weeklyDebrief, weekStartFor, localDayOf, carryForwardProblem, continuityView, dayInsight, midDayReplanDecision, scoreAgendaDay, selectForeground, buildOnePagePlan, quarterWindows, validateYearPlan, yearHabitPractice, INTERVIEW_FIELDS, INTERVIEW_FIELD_LIMIT, interviewValueProblem, buildNextSaleView, SALES_BUYER_SIGNAL_TYPES, SALES_EVIDENCE_SOURCE_KINDS, SALES_OPPORTUNITY_STATUSES, SALES_RELATIONSHIP_KINDS, validateSalesOpportunityInput } from '@apm/planning';
import { buildRadarItems } from '@apm/radar';
import { AREA_KEYS, neverHadPlan, toAreaKey, type ActionRecord, type AutonomyLevel, type OperatingModeKey, type SubscriptionEntitlement } from '@apm/domain';
import { autonomyLabels, BILLING_PRODUCTS, capabilitiesForPlan, COACH_AI_DISCLOSURE_LINE, COACH_BILLING_PRODUCTS, COACH_BUNDLE_PRICE, COACH_CHAT_AGE_NOTICE_VERSION, COACH_LIVE_NOTICE_VERSION, coachPlanCatalog, COACH_MEDIA_LIMITS, COACH_PERSONA_IDS, COACH_REVENUECAT_CONFIG, coachSessionDisclosure, formatUsdCents, PLAN_PRICES, REVENUECAT_CONFIG, VIRTUAL_COACH_ADDON_PRICE, type CoachPersonaId, type PaidPlan, forbiddenStandingActions, localMoment, maxAutonomyForPlan, planHasCapability, planPriceLabels, productPlanPolicies, standingActionClasses, STANDING_RULE_MAX_DAYS, validateStandingConstraints, type ActionDomain, type ProductPlan } from '@apm/policy';
import { authenticateRequest, devBypassMisconfigured, verifyAccessToken } from './auth';
import { AccountStopped, AccountStopUnknown, accountStopCalls, accountStoppedBody, accountStopView, carryAccountStop, myAccountStop, recordAgeSignal, recordParentOff, stopAllows, STOP_OPEN_ROUTES, STOP_UNKNOWN_BODY, type AccountStopWrite } from './accountStop';
import { claimIntakeInstall, deleteAuthUser, finishIntakeInstall, getIntakeDraft, hasServiceCredential, mergeAnonymousDraft, saveIntakeDraft } from './intakeRepository';
import { synthesizeIntake } from './intakeSynthesis';
import { AGE_GATE_OPEN_ROUTES, AGE_REQUIRED_BODY, AgeConfirmationRequired, ageConfirmed, carryConsents, CONSUMER_HEALTH_POLICY_VERSION, getConsentState, HEALTH_REQUIRED_BODY, healthConsentActive, recordConsent, withoutHealthData } from './consent';
import type { ApiEnv } from './env';
import { coachChatAgeReaderOn, coachDynamicClipsEnabled, coachLiveVideoEnabled, coachLiveVoiceEnabled } from './env';
import { restErrorMessage, serviceRpc, SERVICE_ROLE_TOKEN, SupabaseRestError, supabaseRest } from './db';
import { claimPrecheckout, attachPrecheckout, billingOfferingFor, fetchCoachAccessSummary, foundingPlaces, foundingPlacesFrom, handleRevenueCatWebhook, reconcileBillingFor, webCustomerPortalFor, type CoachAccessSummary } from './billing';
import { recordPartnerEvent } from './partner';
import {
  completeNextAction,
  getLifeGraph,
  saveMethodologyIntake,
  saveNextAction,
  saveOnboarding,
  saveDisplayName,
} from './lifeGraphRepository';
import {
  closeDay,
  getAuditEvents,
  getHouseholdInterest,
  getLifeOsExportState,
  listMediaProviderPolicies,
  listModelRoutes,
  recordAnalyticsEvent,
  registerPushSubscription,
  unregisterPushSubscription,
  requestDataRightsJob,
  getDataRightsExport,
  completeDataExportJob,
  setHouseholdInterest,
  upsertPermission,
} from './platformRepository';
import {
  completeLifeAdminItem,
  lifeOsErrorResponse,
  createLifeAdminItem,
  createRelationship,
  updateLifeAdminItem,
  updateRelationship,
} from './lifeOsRepository';
import { ConnectorStop } from './connectors/oauth';
import { completeConnectorFlow, connectorCallback, connectorConfigStop, connectorFlowResult, startConnectorFlow } from './connectors/oauthFlow';
import { clearDeviceCalendar, syncCloudCalendar, syncDeviceCalendar } from './connectors/calendar';
import { syncEmailSignals } from './connectors/email';
import { emailActionsEnabled, mailReadEnabled } from './features';
import { closeCoachingSession, coach, noteTypedAge } from './coaching';
import { createDynamicClip, getDynamicClipForUser, handleAvatarWebhook, serializeDynamicClip } from './avatar';
import { synthesizeVoiceNote } from './voice';
import { acceptChatNotice, chatNoticeAccepted } from './coach/chatNotice';
import { acceptLiveNotice, endLiveCall, handleElevenLabsWebhook, handleTavusWebhook, liveNoticeAccepted, startLiveCall } from './coach/liveCalls';
import { reviewLogin } from './reviewLogin';
import { CoachMediaRefused, coachMediaRefusalResponse, limiterAllows, PaidCallRefused, paidRefusal, paidRouteAllowed } from './paidCalls';
import { LAUNCH_UPDATES_ORIGINS, launchUpdatesSignup } from './launchUpdates';
import { COACH_CHOICES } from './coach/machine';
import { safetyFirst } from './coach/safetyFirst';
import { deferOn, recordHelpShown } from './coach/helpRecord';
import { runThinkingTool, THINKING_TOOL_KEYS, validateNextActionSave } from './coach/thinkingTools';
import { assessSafety, CRISIS_MESSAGE, crisisResources, medicalMessage, medicalResources } from './coach/safety';
import {
  confirmDebriefMilestoneProgress,
  confirmDebriefPromise,
  createDebriefPromise,
  readWeeklyDebriefExtras,
  saveDebriefReview,
  setDebriefTeamFeedback,
  updateDebriefPromise,
} from './weeklyDebriefRepository';
import {
  createSalesOpportunity,
  deleteSalesOpportunity,
  readNextSaleState,
  setNextSaleEnabled,
  updateSalesOpportunity,
} from './nextSaleRepository';
import { applyModeToPlan, modeView, reconcileModeState, transitionMode, type ModeEvent, type ModeRequest, type ModeState } from './coach/modes';
import { personaRosterPayload, resolvePersonaForUser } from './coach/personas';
import { ACTIVE_TRACK_KEYS } from './coach/tracks';
import { getModeState, saveModeState } from './modeRepository';
import { deleteForwardedSubscription, getForwarding, MailForwardingError, turnOffForwarding, turnOnForwarding } from './mailForwarding';
import { actionErrorResponse, authorizeAction, approveAndMaybeExecuteAction, prepareAction } from './actionEngine';
import {
  autopilotErrorResponse,
  getAutopilotDoneList,
  getAutopilotExportState,
  getAutopilotState,
  grantAutopilotRule,
  hasAutopilotAccess,
  revokeAutopilotRule,
  runStandingRule,
  setAutopilotEventFlexible,
  setAutopilotMasterPause,
  setAutopilotRuleStatus,
  undoStandingExecution,
  updateAutopilotRule,
} from './autopilotRepository';
import { notifyRadarItems } from './push';
import { recordAudit, type SystemAuditEvent, type UserAuditEvent } from './audit';
import { entitlementIsUsable } from './entitlement';
import { CLIENT_ANALYTICS_EVENT_NAMES, sanitizeAnalyticsProperties } from './analytics';
import { workPushHold } from './morningTrigger';
import { authStartTarget } from './authStart';
import { beginYearPlan, latestYearPlan, recordYearPlanGoal, toYearPlanInput, yearPlanRequestSchema } from './yearPlan';
import { buildGoalPlan, criticalPillars, ensureGoalPlans, pauseBodyCoachingIfFlagged, pillarRebuildsPending, rebuildBodyPlans, redactForHardStart, trackContext, freshAgenda, localToday, planEntries, todayLoopState } from './dailyLoop';
import {
  applyOsChange,
  asLoopError,
  discardOsChange,
  draftOsChange,
  logDiary,
  recordClinicianClearance,
  reprintDay,
  returnResetDay,
  saveWeeklyReview,
  setDayPhase,
  checkInDay,
  closeDayReview,
  completePlanAction,
  createGoalWithPlan,
  decideGoalPlan,
  getDailyLoopExportState,
  loopErrorResponse,
  replanDay,
  reviewGoalPlanGate,
  saveGoalPlan,
  setForegroundGoal,
} from './dailyLoopRepository';

type WorkerEnv = { Bindings: ApiEnv };

/** First-run drop-off events (docs/34 §6.1). */
export const INTAKE_ANALYTICS_EVENTS = [
  'onboarding_started', 'intake_question_viewed', 'intake_question_answered', 'intake_question_skipped', 'intake_back',
  'intake_finish_later', 'intake_resumed', 'intake_quick_start_shown', 'intake_quick_start_chosen', 'account_prompt_shown',
  'account_prompt_result', 'os_build_ms', 'os_ai_fallback', 'paywall_viewed', 'paywall_result', 'push_prompt_result',
] as const;
const INTAKE_ANALYTICS_KEYS = new Set(['qid', 'index', 'pathLength', 'ms', 'changed', 'gap', 'mode', 'provider', 'result', 'errorCode', 'reason', 'games', 'screen']);
/** Only whitelisted keys; strings must be ids (no spaces, no free text); the Q1 game ids are the only answer-derived value. */
export function intakeAnalyticsProblem(properties: Record<string, unknown>): string | null {
  for (const [key, value] of Object.entries(properties)) {
    if (!INTAKE_ANALYTICS_KEYS.has(key)) return `property ${key} is not allowed`;
    if (typeof value === 'string' && !/^[a-z0-9_,:.-]{0,80}$/.test(value)) return `property ${key} must be an id`;
    if (key === 'games' && typeof value === 'string' && value.split(',').some((g) => g && !['wealth', 'weight', 'founder', 'operator', 'parent', 'athlete', 'student', 'creator', 'transition'].includes(g))) return 'games must be Q1 game ids';
  }
  return null;
}
const app = new Hono<WorkerEnv>();
/** A route that can reach a billed model was called too fast (src/paidCalls.ts). */
const PAID_RATE_LIMITED = { error: 'rate_limited', message: 'Too many requests. Wait a minute and try again.' } as const;

/**
 * An AREA key (three pillars, areas inside them: 0060). Older clients may still send a
 * legacy pillar key (execution, wealth, body, spirit, family): it is mapped to its area.
 */
const pillarSchema = z.preprocess((value) => (typeof value === 'string' ? toAreaKey(value) ?? value : value), z.enum(AREA_KEYS));
/** Floors keyed by area (legacy keys mapped). */
const areaFloorsSchema = z.preprocess(
  (value) => (value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, floor]) => [toAreaKey(key, typeof floor === 'string' ? floor : undefined) ?? key, floor]))
    : value),
  z.partialRecord(z.enum(AREA_KEYS), z.string().trim().max(300)),
);
const idList = (max = 20) => z.array(z.string().trim().regex(/^[A-Za-z0-9_]{1,40}$/)).max(max);
const intakeProfileSchema = z.object({
  bankVersion: z.number().int().min(1).max(1000),
  games: idList(9),
  foregroundGame: z.string().regex(/^[a-z_]{1,20}$/).optional(),
  loadBaseline: z.number().int().min(1).max(10).optional(),
  mentalLoadItems: idList(),
  wakeTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  sleepTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  fixedCommitments: idList(),
  lineIds: idList(),
  travelPattern: z.string().regex(/^[a-z_]{1,20}$/).optional(),
  defaultMinutes: z.number().int().min(5).max(480).optional(),
  missPattern: z.string().regex(/^[a-z_]{1,20}$/).optional(),
  energyDip: z.string().regex(/^[a-z_]{1,20}$/).optional(),
  deadlines: idList(),
  deadlineWindow: z.string().regex(/^[a-z_]{1,20}$/).optional(),
  realWork: idList(),
  fakeWork: idList(),
  wealthContext: idList(),
  ownership: z.boolean().optional(),
  careerLevers: idList(),
  family: z.object({ dependents: idList(), protected: idList(), shared: z.string().regex(/^[a-z_]{1,20}$/).optional() }).strict().optional(),
  mindPractices: idList(10),
  learningTopic: z.string().regex(/^[a-z_]{1,20}$/).optional(),
  learningModality: z.string().regex(/^[a-z_]{1,20}$/).optional(),
  spiritPractices: idList(10),
  faithLanguage: z.boolean(),
  practiceCadence: z.enum(['daily', 'few', 'weekly']).optional(),
  bedRoutine: z.object({ gentle: z.boolean() }).strict().optional(),
  bodySafety: z.enum(['none', 'yes', 'skip']).optional(),
  coachingHelps: idList(),
  coachingAvoid: idList(),
  morningTrigger: z.enum(['wake', 'wake15', 'wake30']).optional(),
  systemName: z.string().trim().min(1).max(40).optional(),
  quickStart: z.boolean(),
  deferredQuestionIds: idList(80),
  suggestedAreas: z.array(z.object({ label: z.string().trim().min(1).max(60), area: z.enum(AREA_KEYS) }).strict()).max(10),
}).strict();
const trackSchema = z.enum(ACTIVE_TRACK_KEYS);
const modeSchema = z.enum(['standard','recovery','high_pressure','executive_review','sprint','deep_work']);
const providerSchema = z.enum(['google','microsoft']);
const integrationKindSchema = z.enum(['calendar','email']);

function isValidDateOnly(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year
    && parsed.getUTCMonth() === month - 1
    && parsed.getUTCDate() === day
  );
}

const dateOnlySchema = z.string().refine(isValidDateOnly, { message: 'invalid calendar date' });

const onboardingSchema = z.object({
  displayName: z.string().trim().min(1).max(120),
  roles: z.array(z.string().trim().min(1).max(120)).min(1).max(12),
  primaryGoal: z.string().trim().min(5).max(500),
  currentSeason: z.string().trim().max(240).optional(),
  becoming: z.string().trim().max(500).optional(),
  pillar: pillarSchema.optional(),
});




function hasLifeOsAccess(entitlement: SubscriptionEntitlement | undefined): boolean {
  return Boolean(
    entitlement
    && entitlementIsUsable(entitlement)
    && entitlement.plan !== 'household'
    && planHasCapability(entitlement.plan, 'life_os_domains'),
  );
}

function planResponse(entitlement: SubscriptionEntitlement | undefined, userId: string, coachAccess: CoachAccessSummary | undefined, features: { mailRead: boolean; emailActions: boolean }) {
  // No entitlement row means no plan: never an implicit active beta.
  const raw: SubscriptionEntitlement = entitlement ?? { userId, plan: 'beta', status: 'expired' };
  const resolved: SubscriptionEntitlement = raw.plan === 'household' ? { ...raw, plan: 'autopilot' } : raw;
  const usable = entitlementIsUsable(resolved);
  const policy = productPlanPolicies[resolved.plan];
  const maxAutonomyLevel = usable ? maxAutonomyForPlan(resolved.plan, 'calendar') : 0;
  // Sign-up's placeholder row is not a plan she had.
  const hasPlan = !neverHadPlan(entitlement);
  return {
    entitlement: {
      ...resolved,
      // Never bought anything: say so, never "Executive Roundtable Beta · ended" (owner review 14 Nov 2026).
      hasPlan,
      displayName: hasPlan
        ? (resolved.plan === 'autopilot' && resolved.includesVirtualCoach ? COACH_BUNDLE_PRICE.displayName : policy.displayName)
        : 'No plan yet',
      promise: policy.promise,
      capabilities: usable ? capabilitiesForPlan(resolved.plan) : [],
      maxAutonomyLevel,
      maxAutonomyLabel: autonomyLabels[maxAutonomyLevel],
    },
    ...(coachAccess ? { coachAccess } : {}),
    features,
    // The bundle every 6 months, the coach alone yearly (her ruling 5 Dec 2026).
    coachPlans: coachPlanCatalog(),
    // Store or web (card) subscription state, as the verified RevenueCat webhook last wrote it (docs/33).
    billing: resolved.provider === 'app_store' || resolved.provider === 'google_play' || resolved.provider === 'web'
      ? {
          store: resolved.provider,
          period: resolved.billingPeriod ?? null,
          founding: resolved.offer === 'founding',
          periodEnd: resolved.currentPeriodEnd ?? null,
          renews: usable && !resolved.cancelAtPeriodEnd,
          cancelAtPeriodEnd: Boolean(resolved.cancelAtPeriodEnd),
          billingIssue: Boolean(resolved.billingIssueAt),
          pendingPlan: resolved.pendingPlan ?? null,
        }
      : null,
    plans: (Object.keys(productPlanPolicies) as ProductPlan[]).map((plan) => {
      const item = productPlanPolicies[plan];
      const level = maxAutonomyForPlan(plan, 'calendar');
      const price = plan in PLAN_PRICES ? PLAN_PRICES[plan as PaidPlan] : undefined;
      return {
        ...(price ? {
          monthlyUsdCents: price.monthlyUsdCents,
          annualUsdCents: price.annualUsdCents,
          monthlyPriceLabel: `${formatUsdCents(price.monthlyUsdCents)}/month`,
          annualPriceLabel: `${formatUsdCents(price.annualUsdCents)}/year`,
          packages: REVENUECAT_CONFIG.packages[plan as PaidPlan],
        } : {}),
        plan,
        displayName: item.displayName,
        promise: item.promise,
        publicAvailability: item.publicAvailability,
        capabilities: capabilitiesForPlan(plan),
        maxAutonomyLevel: level,
        maxAutonomyLabel: autonomyLabels[level],
        priceLabel: planPriceLabels[plan],
        highlights: plan === 'chief_of_staff'
          ? ['All five jobs: plans and coaches you', 'Today + Radar + coaching', features.mailRead ? 'Calendar/email awareness' : 'Calendar awareness', 'Prepare supported actions; you do the last step']
          : plan === 'life_os'
            ? [`Everything in ${PLAN_PRICES.chief_of_staff.displayName}`, 'Life areas: relationships, appointments and travel, bills and subscriptions, meals, health and life admin', 'One-tap approve-and-execute']
            : plan === 'autopilot'
              ? [`Everything in ${PLAN_PRICES.life_os.displayName}`, 'Handles recurring things inside rules you set', 'Saves money, never spends it', 'Revocable domain-by-domain control']
              : plan === 'household'
                ? ['Future shared household coordination', 'Interest list only — no access granted']
                : [`${PLAN_PRICES.chief_of_staff.displayName} capability ceiling during beta`],
      };
    }),
  };
}

const coachingInterviewSchema = z.strictObject({
  business: z.boolean(),
  fields: z.partialRecord(z.enum(INTERVIEW_FIELDS),
    z.string().trim().max(INTERVIEW_FIELD_LIMIT).refine((value) => !interviewValueProblem(value))),
}).refine(({ business, fields }) => business || (!fields.offer && !fields.buyers));

const methodologyIntakeSchema = onboardingSchema.extend({
  // The first-run intake installs before (or without) an account name: empty is allowed.
  displayName: z.string().trim().max(120).default(''),
  timezone: z.string().trim().max(120).optional(),
  goalOutcome: z.string().trim().max(800).optional(),
  goalTargetDate: dateOnlySchema.optional(),
  firstNextAction: z.string().trim().min(3).max(500).optional(),
  northStar: z.string().trim().max(1000).optional(),
  values: z.array(z.string().trim().min(1).max(160)).max(20),
  nonNegotiables: z.array(z.string().trim().min(1).max(240)).max(20),
  failurePatterns: z.array(z.string().trim().min(1).max(300)).max(20),
  bodyContext: z.string().trim().max(1200).optional(),
  workMoneyContext: z.string().trim().max(1200).optional(),
  mindSpiritLearningContext: z.string().trim().max(1200).optional(),
  weeklyCadence: z.object({
    heavyDays: z.array(z.string().trim().min(1).max(20)).max(7),
    lightDays: z.array(z.string().trim().min(1).max(20)).max(7),
    reviewDay: z.string().trim().max(20).optional(),
    recoveryDay: z.string().trim().max(20).optional(),
  }),
  coachingStyle: z.object({
    firmness: z.enum(['gentle','direct','high_pressure']),
    helpfulLanguage: z.string().trim().max(500).optional(),
    avoidLanguage: z.string().trim().max(500).optional(),
  }),
  accountability: z.object({ dayStart: z.enum(['guided','hard']), coachingReminderAfterDays: z.number().int().min(1).max(60).optional() }),
  criticalPillars: z.array(pillarSchema).max(AREA_KEYS.length),
  minimumFloors: areaFloorsSchema,
  activeAreas: z.array(pillarSchema).max(AREA_KEYS.length).optional(),
  pillarsEnabled: z.array(z.enum(['mind', 'body', 'spirit'])).max(3).optional(),
  intakeProfile: intakeProfileSchema.optional(),
  coachingInterview: coachingInterviewSchema.optional(),
  /** Install idempotency (docs/34 §6 rule 7): a retry with the same key replays. */
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_.:-]{1,80}$/).optional(),
  trackKeys: z.array(trackSchema).max(ACTIVE_TRACK_KEYS.length),
  // Sprint and Deep Work need a declared duration, so they start only via POST /v1/methodology/mode.
  activeMode: z.enum(['standard','recovery','high_pressure','executive_review']).optional(),
  morningSequence: z.array(z.string().trim().min(1).max(240)).max(5).optional(),
  schedulingPreference: z.enum(['strict_blocks','loose_dayparts','ordered_stack']).optional(),
  hardBoundaries: z.array(z.string().trim().min(1).max(300)).max(20).optional(),
  scoringConfig: z.object({ enabled: z.boolean(), showSevenDaySnapshot: z.boolean() }).optional(),
  foregroundProjectName: z.string().trim().max(300).optional(),
  foregroundProjectObjective: z.string().trim().max(800).optional(),
  reviewGateDays: z.union([z.literal(30), z.literal(60), z.literal(90)]).optional(),
});

const lifeAdminKindSchema = z.enum([
  'appointment','trip','bill','subscription','meal_plan','shopping',
  'health_routine','recurring_obligation','family_obligation',
]);
const lifeAdminStatusSchema = z.enum(['open','planned','scheduled','completed','paused','cancelled']);
const lifeAdminMutableStatusSchema = z.enum(['open','planned','scheduled','paused','cancelled']);
const lifeAdminRecurrenceSchema = z.object({
  frequency: z.enum(['daily','weekly','monthly','yearly']).optional(),
  interval: z.number().int().min(1).max(365).optional(),
}).default({});
const optionalDateSchema = z.union([dateOnlySchema, z.literal('')]).optional();
const optionalDateTimeSchema = z.union([z.string().datetime(), z.literal('')]).optional();

const relationshipCreateSchema = z.object({
  personId: z.string().uuid().optional(),
  personName: z.string().trim().min(1).max(200).optional(),
  relationship: z.string().trim().max(120).optional(),
  email: z.union([z.string().email().max(320), z.literal('')]).optional(),
  phone: z.string().trim().max(80).optional(),
  birthday: optionalDateSchema,
  nextContactAt: optionalDateTimeSchema,
  cadenceDays: z.number().int().min(1).max(3650).optional(),
  notes: z.string().max(4000).optional(),
}).superRefine((value, ctx) => {
  if (!value.personId && !value.personName) ctx.addIssue({ code: 'custom', message: 'personId or personName is required' });
});

const relationshipPatchSchema = z.object({
  personName: z.string().trim().min(1).max(200).optional(),
  relationship: z.string().trim().max(120).optional(),
  email: z.union([z.string().email().max(320), z.literal('')]).optional(),
  phone: z.string().trim().max(80).optional(),
  birthday: optionalDateSchema,
  nextContactAt: optionalDateTimeSchema,
  cadenceDays: z.number().int().min(1).max(3650).nullable().optional(),
  notes: z.string().max(4000).optional(),
}).refine((value) => Object.keys(value).length > 0, { message: 'at least one field is required' });

const lifeAdminCreateSchema = z.object({
  personId: z.string().uuid().optional(),
  kind: lifeAdminKindSchema,
  title: z.string().trim().min(1).max(500),
  status: lifeAdminMutableStatusSchema.optional(),
  importance: z.union([z.literal(1),z.literal(2),z.literal(3),z.literal(4),z.literal(5)]).optional(),
  dueAt: z.string().datetime().optional(),
  startsAt: z.string().datetime().optional(),
  endsAt: z.string().datetime().optional(),
  recurrence: lifeAdminRecurrenceSchema.optional(),
  amountMinor: z.number().int().min(0).max(9_000_000_000_000).optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  details: z.record(z.string(), z.unknown()).optional(),
}).superRefine((value, ctx) => {
  if (value.startsAt && value.endsAt && Date.parse(value.endsAt) < Date.parse(value.startsAt)) {
    ctx.addIssue({ code: 'custom', message: 'endsAt must be at or after startsAt' });
  }
});

const lifeAdminPatchSchema = z.object({
  personId: z.union([z.string().uuid(), z.literal('')]).optional(),
  kind: lifeAdminKindSchema.optional(),
  title: z.string().trim().min(1).max(500).optional(),
  status: lifeAdminMutableStatusSchema.optional(),
  importance: z.union([z.literal(1),z.literal(2),z.literal(3),z.literal(4),z.literal(5)]).optional(),
  dueAt: optionalDateTimeSchema,
  startsAt: optionalDateTimeSchema,
  endsAt: optionalDateTimeSchema,
  recurrence: lifeAdminRecurrenceSchema.optional(),
  amountMinor: z.number().int().min(0).max(9_000_000_000_000).nullable().optional(),
  currency: z.union([z.string().regex(/^[A-Z]{3}$/), z.literal('')]).optional(),
  details: z.record(z.string(), z.unknown()).optional(),
}).refine((value) => Object.keys(value).length > 0, { message: 'at least one field is required' });

// Phase C — Autopilot standing rules. Shapes mirror migration 0018; the
// database stays authoritative and re-validates everything.
const standingWindowSchema = {
  timezone: z.string().trim().min(1).max(120),
  weekdays: z.array(z.number().int().min(1).max(7)).min(1).max(7),
  windowStart: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
  windowEnd: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
};
const calendarConstraintsSchema = z.object({
  ...standingWindowSchema,
  maxDurationMinutes: z.number().int().min(15).max(240),
  maxPerDay: z.number().int().min(1).max(10),
  horizonDays: z.number().int().min(1).max(30),
  collision: z.literal('never_overlap_busy'),
}).strict();
const emailDraftConstraintsSchema = z.object({
  ...standingWindowSchema,
  maxPerDay: z.number().int().min(1).max(20),
  allowedRecipientDomains: z.array(z.string().trim().toLowerCase().min(3).max(253)).min(1).max(10),
}).strict();
const expiresAtSchema = z.string().datetime().refine((value) => {
  const ms = Date.parse(value) - Date.now();
  return ms > 3_600_000 && ms <= STANDING_RULE_MAX_DAYS * 86_400_000;
}, { message: `expiresAt must be between 1 hour and ${STANDING_RULE_MAX_DAYS} days ahead` });
// Header-safe single-line text: CR/LF or any control character could inject MIME headers.
const headerSafe = (max: number) => z.string().trim().min(1).max(max).refine((value) => !/[\u0000-\u001f\u007f]/.test(value), { message: 'control characters are not allowed' });
const lowerList = (max: number, len: number) => z.array(z.string().trim().toLowerCase().min(1).max(len)).max(max);
const criteriaSchema = {
  matchTitleKeywords: lowerList(10, 60),
  maxAttendees: z.number().int().min(0).max(50),
  protectedTitleKeywords: lowerList(10, 60),
};
const emailSendConstraintsSchema = z.object({
  ...standingWindowSchema,
  maxPerDay: z.number().int().min(1).max(20),
  maxPerRecipientPerDay: z.number().int().min(1).max(3),
  allowedKinds: z.array(z.enum(['scheduling_reply','follow_up','confirmation','template'])).min(1).max(4),
  allowedRecipients: z.array(z.string().trim().toLowerCase().email().max(320)).max(25),
  allowedRecipientDomains: z.array(z.string().trim().toLowerCase().min(3).max(253)).max(10),
  templates: z.array(z.object({ id: z.string().regex(/^[a-z0-9_-]{1,40}$/), label: headerSafe(80), subject: headerSafe(300), body: z.string().min(1).max(5000) }).strict()).max(10),
}).strict();
const rescheduleConstraintsSchema = z.object({
  ...standingWindowSchema, ...criteriaSchema,
  maxPerDay: z.number().int().min(1).max(10),
  horizonDays: z.number().int().min(1).max(30),
  maxShiftDays: z.number().int().min(0).max(7),
  collision: z.literal('never_overlap_busy'),
}).strict();
const declineConstraintsSchema = z.object({
  timezone: standingWindowSchema.timezone, ...criteriaSchema,
  maxPerDay: z.number().int().min(1).max(10),
  horizonDays: z.number().int().min(1).max(30),
  boundaries: z.array(z.object({ weekdays: standingWindowSchema.weekdays, start: standingWindowSchema.windowStart, end: standingWindowSchema.windowEnd }).strict()).min(1).max(10),
  declineNote: headerSafe(500).optional(),
}).strict();
const appointmentConstraintsSchema = z.object({
  ...standingWindowSchema,
  maxPerDay: z.number().int().min(1).max(3),
  horizonDays: z.number().int().min(1).max(60),
  providers: z.array(z.object({
    email: z.string().trim().toLowerCase().email().max(320),
    label: headerSafe(80),
    category: z.enum(['medical','dental','vision','therapy','vet','personal_care','auto','home','other']),
    appointmentTypes: z.array(headerSafe(80)).min(1).max(5),
  }).strict()).min(1).max(10),
}).strict();
const subscriptionCancelConstraintsSchema = z.object({
  timezone: standingWindowSchema.timezone,
  maxPerDay: z.number().int().min(1).max(5),
  allowedProviderDomains: z.array(z.string().trim().toLowerCase().min(3).max(253)).min(1).max(10),
}).strict();
const autopilotGrantSchema = z.discriminatedUnion('actionClass', [
  z.object({ actionClass: z.literal('calendar.create'), constraints: calendarConstraintsSchema, expiresAt: expiresAtSchema }),
  z.object({ actionClass: z.literal('email.draft'), constraints: emailDraftConstraintsSchema, expiresAt: expiresAtSchema }),
  z.object({ actionClass: z.literal('email.send'), constraints: emailSendConstraintsSchema, expiresAt: expiresAtSchema }),
  z.object({ actionClass: z.literal('calendar.reschedule'), constraints: rescheduleConstraintsSchema, expiresAt: expiresAtSchema }),
  z.object({ actionClass: z.literal('calendar.decline'), constraints: declineConstraintsSchema, expiresAt: expiresAtSchema }),
  z.object({ actionClass: z.literal('appointment.book'), constraints: appointmentConstraintsSchema, expiresAt: expiresAtSchema }),
  z.object({ actionClass: z.literal('subscription.cancel'), constraints: subscriptionCancelConstraintsSchema, expiresAt: expiresAtSchema }),
]);
const autopilotUpdateSchema = z.object({
  expectedVersion: z.number().int().min(1),
  constraints: z.record(z.string(), z.unknown()).optional(),
  expiresAt: expiresAtSchema.optional(),
}).refine((value) => value.constraints !== undefined || value.expiresAt !== undefined, { message: 'constraints or expiresAt is required' });
const autopilotVersionSchema = z.object({ expectedVersion: z.number().int().min(1) });
const autopilotRunBaseSchema = { idempotencyKey: z.string().min(8).max(200), reason: z.string().trim().min(3).max(1000) };
const autopilotRunPayloadSchemas = {
  'calendar.create': z.object({
    connectionId: z.string().uuid(),
    title: z.string().trim().min(1).max(200),
    startsAt: z.string().datetime(),
    endsAt: z.string().datetime(),
    location: z.string().max(300).optional(),
  }).strict(),
  'email.draft': z.object({
    connectionId: z.string().uuid(),
    to: z.string().email().max(320),
    // The subject becomes a MIME header; control characters could inject recipients.
    subject: z.string().trim().min(1).max(300).refine((value) => !/[\u0000-\u001f\u007f]/.test(value), { message: 'control characters are not allowed' }),
    body: z.string().max(10000),
  }).strict(),
  // Rule-defined kinds only; the database binds each kind to a real source.
  'email.send': z.discriminatedUnion('kind', [
    z.object({ connectionId: z.string().uuid(), kind: z.literal('template'), to: z.string().email().max(320), templateId: z.string().regex(/^[a-z0-9_-]{1,40}$/) }).strict(),
    z.object({ connectionId: z.string().uuid(), kind: z.literal('follow_up'), to: z.string().email().max(320), subject: headerSafe(300), body: z.string().trim().min(1).max(5000), commitmentId: z.string().uuid() }).strict(),
    z.object({ connectionId: z.string().uuid(), kind: z.enum(['scheduling_reply','confirmation']), to: z.string().email().max(320), subject: headerSafe(300), body: z.string().trim().min(1).max(5000), sourceSignalId: z.string().uuid() }).strict(),
  ]),
  'calendar.reschedule': z.object({ eventId: z.string().uuid(), startsAt: z.string().datetime(), endsAt: z.string().datetime() }).strict(),
  'calendar.decline': z.object({ eventId: z.string().uuid() }).strict(),
  // No free text: the request is composed by the database from the rule.
  'appointment.book': z.object({
    connectionId: z.string().uuid(), providerEmail: z.string().email().max(320), appointmentType: headerSafe(80),
    startsAt: z.string().datetime(), endsAt: z.string().datetime(), paymentRequired: z.boolean(), sourceSignalId: z.string().uuid().optional(),
  }).strict(),
  'subscription.cancel': z.discriminatedUnion('route', [
    z.object({ connectionId: z.string().uuid(), lifeAdminItemId: z.string().uuid(), route: z.literal('email'), cancelEmail: z.string().email().max(320), accountRef: headerSafe(120).optional() }).strict(),
    z.object({ connectionId: z.string().uuid(), lifeAdminItemId: z.string().uuid(), route: z.literal('web') }).strict(),
  ]),
} as const;

const deviceCalendarEventSchema = z.object({
  provider: z.string().default('device'), externalEventId: z.string().min(1).max(500), calendarExternalId: z.string().max(500).optional(),
  title: z.string().max(1000).default(''), location: z.string().max(1000).optional(), startsAt: z.string().datetime(), endsAt: z.string().datetime(),
  timezone: z.string().max(120).optional(), allDay: z.boolean(), availability: z.enum(['free','busy','tentative','out_of_office']).default('busy'),
  recurrence: z.record(z.string(), z.unknown()).optional(), organizer: z.record(z.string(), z.unknown()).optional(), attendees: z.array(z.unknown()).optional(),
  sourceVersion: z.string().max(500).optional(), deleted: z.boolean().optional(),
});

async function persistModeEvents(env: ApiEnv, _accessToken: string, userId: string, events: ModeEvent[], state: ModeState, actor: 'user' | 'system') {
  const metadata = { mode: state.mode, endsAt: state.endsAt ?? null, recoveryLockedUntil: state.recoveryLockedUntil ?? null };
  for (const event of events) {
    const typed = actor === 'user'
      ? { actor, type: event as UserAuditEvent }
      : { actor, type: event as SystemAuditEvent };
    await recordAudit(env, userId, typed as Parameters<typeof recordAudit>[2], metadata, 'personal_os', userId);
  }
}

/** Mode auto-exit (Deep Work block end, Sprint end → mandatory recovery, declared Recovery return) is applied on every read. */
async function currentModeState(env: ApiEnv, accessToken: string, userId: string, timezone: string | undefined, now: Date): Promise<ModeState> {
  const stored = await getModeState(env, accessToken, userId);
  const reconciled = reconcileModeState(stored, now, timezone);
  if (reconciled.changed) {
    await saveModeState(env, accessToken, reconciled.state);
    await persistModeEvents(env, accessToken, userId, reconciled.events, reconciled.state, 'system');
  }
  return reconciled.state;
}

async function buildUserState(env: ApiEnv, accessToken: string, userId: string) {
  const now = new Date();
  const persistedGraph = await ensureGoalPlans(env, accessToken, await getLifeGraph(env, accessToken, userId), now);
  const modeState = persistedGraph.personalOS
    ? await currentModeState(env, accessToken, userId, persistedGraph.identity.timezone, now)
    : { mode: 'standard' as const };
  const graph = {
    ...persistedGraph,
    personalOS: persistedGraph.personalOS ? { ...persistedGraph.personalOS, activeMode: modeState.mode } : undefined,
    radarItems: buildRadarItems(persistedGraph),
    actions: persistedGraph.actions.map((action) => {
      if (!action.idempotencyKey.startsWith(SUITE_PROPOSAL_PREFIX)) return action;
      const permission = suitePermission(persistedGraph, action.payload.suiteProposal);
      const account = persistedGraph.connections.find((item) => item.id === action.payload.connectionId);
      return { ...action, approvalAvailable: suiteEntitled(persistedGraph.entitlement)
        && (!action.payload.connectionId || (account?.status === 'connected' && !account.pausedAt))
        && Boolean(permission && authorizeAction({ env, userId, domain: action.domain as Parameters<typeof authorizeAction>[0]['domain'], requestedLevel: 4,
          permission, entitlement: persistedGraph.entitlement, forExecution: true }).allowed) };
    }),
  };
  const projected = applyModeToPlan(buildDailyPlan(graph, { mode: modeState.mode === 'recovery' ? 'recovery' : undefined, now }), graph, modeState);
  const lastCoaching = persistedGraph.personalOS
    ? await supabaseRest<Array<{ started_at: string }>>(env, accessToken, `/rest/v1/coaching_sessions?user_id=eq.${encodeURIComponent(userId)}&select=started_at&order=started_at.desc&limit=1`).catch(() => [])
    : [];
  const today = redactForHardStart(todayLoopState(graph, { now, recoveryMode: modeState.mode === 'recovery', lastCoachingAt: lastCoaching[0]?.started_at }));
  return { graph, plan: projected.plan, mode: { ...modeView(modeState, now), todayEffect: projected.effect }, today };
}

function loopFailure(c: any, error: unknown) {
  const mapped = loopErrorResponse(error);
  if (!mapped) throw error;
  return c.json({ error: mapped.error, message: mapped.message }, mapped.status);
}

async function requireUser(c: any) {
  const user = await authenticateRequest(c.req.raw, c.env as ApiEnv);
  if (!user) return null;
  // The local dev bypass (development only, auth.ts) has no real session to look either up with.
  if (user.accessToken === 'apm-dev-bypass') return user;
  // The account stop (migration 0138): read fresh on every request, before anything else. A
  // stopped account keeps only what stopAllows names, and a read that fails refuses.
  const route = `${c.req.method} ${c.req.routePath}`;
  if (!STOP_OPEN_ROUTES.has(route)) {
    const stop = await myAccountStop(c.env as ApiEnv, user.accessToken);
    if (!stopAllows(stop, route)) throw new AccountStopped(stop);
  }
  // 18+ (migration 0093): every account route refuses until the confirmation is on file.
  if (!AGE_GATE_OPEN_ROUTES.has(c.req.routePath) && !(await ageConfirmed(c.env as ApiEnv, user))) {
    throw new AgeConfirmationRequired();
  }
  return user;
}

/** A stop that was just written: hang up the person's open coach calls, then answer. */
async function endCallsAndAnswer(c: any, userId: string, written: AccountStopWrite) {
  await endStoppedCalls(c.env as ApiEnv, userId, written.liveCallIds);
  return c.json(accountStopView(written.stop));
}

async function endStoppedCalls(env: ApiEnv, userId: string, callIds: string[]): Promise<void> {
  for (const callId of callIds) {
    await endLiveCall({ env, userId, callId })
      .catch((error: unknown) => console.error('APM stopped account call not ended', { callId, message: error instanceof Error ? error.message : String(error) }));
  }
}

/** A user-actor audit row, written by the Worker through the service-role allow-list (0043). */
async function audit(env: ApiEnv, _accessToken: string, userId: string, eventType: UserAuditEvent, metadata: Record<string, unknown> = {}, objectType?: string, objectId?: string) {
  await recordAudit(env, userId, { actor: 'user', type: eventType }, metadata, objectType, objectId);
}

app.use('*', async (c, next) => {
  const requestId = c.req.header('x-request-id') ?? crypto.randomUUID();
  c.header('x-request-id', requestId);
  c.header('cache-control', 'no-store');
  c.header('x-content-type-options', 'nosniff');
  c.header('referrer-policy', 'no-referrer');
  // aplayermode.com may call ONLY the launch-updates route and read the public Founding 100
  // count; everything else answers the app's origin.
  const origin = c.req.header('origin') ?? '';
  if (c.req.path === '/v1/launch-updates' && LAUNCH_UPDATES_ORIGINS.has(origin)) {
    c.header('access-control-allow-origin', origin);
    c.header('vary', 'origin');
    c.header('access-control-allow-headers', 'content-type');
    c.header('access-control-allow-methods', 'POST, OPTIONS');
  } else if (c.req.path === FOUNDING_PLACES_PATH && LAUNCH_UPDATES_ORIGINS.has(origin)) {
    c.header('access-control-allow-origin', origin);
    c.header('vary', 'origin');
    c.header('access-control-allow-methods', 'GET, OPTIONS');
  } else if (c.env.ALLOWED_ORIGIN) {
    c.header('access-control-allow-origin', c.env.ALLOWED_ORIGIN);
    // The answer depends on the origin (the public count is cached 30 s): without this a browser
    // that read the count on the app reused it on aplayermode.com and the CORS check failed.
    c.header('vary', 'origin');
    c.header('access-control-allow-headers', 'authorization, content-type, x-request-id');
    c.header('access-control-allow-methods', 'GET, PUT, POST, PATCH, DELETE, OPTIONS');
  }
  if (c.req.method === 'OPTIONS') return c.body(null, 204);
  await next();
});

// The first address a web sign-in opens, so iOS names aplayermode.com, not the Supabase host
// (src/authStart.ts). Public: it only redirects to an allowed sign-in address; anything else is refused.
app.get('/v1/auth/:provider/start', (c) => {
  const target = authStartTarget(c.env as ApiEnv, c.req.param('provider'), c.req.query('to'));
  if (!target) return c.text('This sign-in link is not valid. Go back to A Player Mode and try again.', 400);
  return c.redirect(target, 302);
});

app.get('/v1/health', (c) => {
  if (devBypassMisconfigured(c.env as ApiEnv)) {
    return c.json({ ok: false, service: 'aplayer-mode-api', error: 'dev_auth_bypass_configured', message: 'AUTH_DEV_BYPASS_USER_ID must never be set on a deployed Worker; it is ignored, remove it.' }, 503);
  }
  return c.json({ ok: true, service: 'aplayer-mode-api', dataPlatform: 'supabase', time: new Date().toISOString() });
});

// ---------------------------------------------------------------- Gmail by forwarding (docs/42, migration 0123)
app.get('/v1/mail-forwarding', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  return c.json(await getForwarding(c.env as ApiEnv, user.id));
});

// Turn on, or { "newAddress": true } to kill the old address and issue another. A first turn-on also
// carries { "consentVersion" }: the wording the member just agreed to.
app.post('/v1/mail-forwarding', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const body = await c.req.json().catch(() => ({}));
  try {
    return c.json(await turnOnForwarding(c.env as ApiEnv, user, body?.newAddress === true, body?.consentVersion));
  } catch (error) {
    if (error instanceof MailForwardingError) return c.json({ error: error.code }, error.status);
    throw error;
  }
});

app.delete('/v1/mail-forwarding', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  await turnOffForwarding(c.env as ApiEnv, user.id);
  return c.json({ on: false });
});

app.delete('/v1/mail-forwarding/facts/:id', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const id = z.uuid().safeParse(c.req.param('id'));
  if (!id.success || !(await deleteForwardedSubscription(c.env as ApiEnv, user.id, id.data))) return c.json({ error: 'not_found' }, 404);
  return c.json({ deleted: true });
});

// ---------------------------------------------------------------- account stop (migration 0138)
// The person is always the verified session's: no user id is read from a request, so nobody can
// stop another account. Nothing here reopens a parent stop (support only, RUNBOOK).
app.get('/v1/account/stop', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  return c.json(accountStopView(await myAccountStop(c.env, user.accessToken)));
});

// What the phone's store said: under 18, or adult. Declined, unknown and failed checks are not
// sent, and are refused here. `checkAgain` is the person asking for a fresh read on the stop screen.
app.post('/v1/account/age-signal', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ answer: z.enum(['under_18', 'adult']), store: z.enum(['apple', 'google']), checkAgain: z.boolean().optional() }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  if (!hasServiceCredential(c.env)) return c.json(STOP_UNKNOWN_BODY, 503);
  return endCallsAndAnswer(c, user.id, await recordAgeSignal(c.env, user.id, parsed.data));
});

// Settings, "For parents". No proof is asked; only support reopens.
app.post('/v1/account/parent-off', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ confirm: z.literal(true) }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  if (!hasServiceCredential(c.env)) return c.json(STOP_UNKNOWN_BODY, 503);
  return endCallsAndAnswer(c, user.id, await recordParentOff(c.env, user.id));
});

// ---------------------------------------------------------------- consents (migration 0093)
app.get('/v1/consents', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  return c.json({ consents: await getConsentState(c.env, user.accessToken), healthPolicyVersion: CONSUMER_HEALTH_POLICY_VERSION });
});

// "I'm 18 or older": only an explicit true is accepted; the server stamps the time.
app.post('/v1/consents/age', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ confirmed: z.literal(true) }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json(AGE_REQUIRED_BODY, 400);
  return c.json({ consents: await recordConsent(c.env, user, 'age_18_plus', 'confirmed'), healthPolicyVersion: CONSUMER_HEALTH_POLICY_VERSION });
});

// The separate consumer health data consent: a grant must name the policy version on screen.
app.post('/v1/consents/health-data', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ decision: z.enum(['granted', 'declined', 'withdrawn']), policyVersion: z.string().max(20).optional() }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  if (parsed.data.decision === 'granted' && parsed.data.policyVersion !== CONSUMER_HEALTH_POLICY_VERSION) {
    return c.json({ error: 'policy_version_outdated', message: 'The Consumer Health Data Privacy Policy has changed. Read the current version, then agree again.', healthPolicyVersion: CONSUMER_HEALTH_POLICY_VERSION }, 409);
  }
  // A stopped account may withdraw, never grant (the route is open to it for the withdrawal).
  if (parsed.data.decision === 'granted') {
    const stop = await myAccountStop(c.env as ApiEnv, user.accessToken);
    if (stop.stopped) throw new AccountStopped(stop);
  }
  return c.json({ consents: await recordConsent(c.env, user, 'consumer_health_data', parsed.data.decision), healthPolicyVersion: CONSUMER_HEALTH_POLICY_VERSION });
});

app.get('/v1/me/life-graph', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const { graph } = await buildUserState(c.env, user.accessToken, user.id); return c.json({ graph });
});
app.get('/v1/me/today', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  return c.json(await buildUserState(c.env, user.accessToken, user.id));
});

app.get('/v1/product/plan', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const { graph } = await buildUserState(c.env, user.accessToken, user.id);
  const coachAccess = await fetchCoachAccessSummary(c.env, user.accessToken, user.id, graph.entitlement);
  const features = { mailRead: await mailReadEnabled(c.env, user.accessToken), emailActions: emailActionsEnabled(c.env) };
  return c.json(planResponse(graph.entitlement, user.id, coachAccess, features));
});

// RevenueCat webhook (docs/33). No user session: the shared Authorization secret is the
// credential, checked in constant time before anything is parsed.
app.post(REVENUECAT_CONFIG.webhookPath, async (c) => {
  const result = await handleRevenueCatWebhook(c.env, c.req.raw);
  // Partner trace (partner.ts): only once the purchase is applied, after the answer, and it never throws.
  if (result.received) {
    const noted = recordPartnerEvent(c.env, result.received);
    try { c.executionCtx.waitUntil(noted); } catch { await noted; }
  }
  return c.json(result.body, result.status);
});

// D-ID / HeyGen dynamic talking-photo completion webhook (docs/39 §6.3).
// No user session: verified in constant time against AVATAR_WEBHOOK_SECRET.
app.post('/v1/webhooks/avatar', async (c) => {
  const result = await handleAvatarWebhook(c.env, c.req.raw);
  return c.json(result.body, result.status);
});

// Tavus live video callbacks: X-Tavus-Signature (HMAC-SHA256 of the raw body) checked in constant
// time; a shutdown re-reads the call from Tavus's API and settles it.
app.post('/v1/webhooks/tavus', async (c) => {
  const result = await handleTavusWebhook(c.env, c.req.raw);
  return c.json(result.body, result.status);
});

// ElevenLabs post-call webhook: the coach voice agents keep no conversation (zero retention), so
// this signed callback (ElevenLabs-Signature, HMAC-SHA256 over "<t>.<raw body>") settles voice.
app.post('/v1/webhooks/elevenlabs', async (c) => {
  const result = await handleElevenLabsWebhook(c.env, c.req.raw);
  return c.json(result.body, result.status);
});

// Which RevenueCat offering the paywall may show. The server decides Founding 100.
app.get('/v1/billing/offering', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const offering = await billingOfferingFor(c.env, user.id);
  // Live Founding 100 scarcity (0062): the server's number or null; the app never invents one.
  const spotsLeft = hasServiceCredential(c.env)
    ? await supabaseRest<number>(c.env, SERVICE_ROLE_TOKEN, '/rest/v1/rpc/apm_service_billing_founding_spots_left', { method: 'POST', body: '{}' }).then((n) => (typeof n === 'number' ? n : null)).catch(() => null)
    : null;
  return c.json({
    ...offering,
    spotsLeft,
    offeringId: offering.offering === 'founding' ? REVENUECAT_CONFIG.foundingOffering : REVENUECAT_CONFIG.defaultOffering,
    coachOfferingId: COACH_REVENUECAT_CONFIG.coachOffering,
    // The paywall sells live calls and video recaps only while their production switch is on.
    coachLive: { liveCalls: coachLiveVoiceEnabled(c.env), liveVideo: coachLiveVideoEnabled(c.env), videoRecaps: coachDynamicClipsEnabled(c.env) },
    appUserId: user.id,
    products: BILLING_PRODUCTS.filter((item) => offering.offering === 'founding' || item.offer === 'standard').map(({ productId, store, plan, period, offer }) => ({ productId, store, plan, period, offer })),
    coachProducts: COACH_BILLING_PRODUCTS.map(({ productId, store, plan, period, offer, entitlementScope }) => ({ productId, store, plan, period, offer, entitlementScope })),
  });
});

// The PUBLIC Founding 100 count: no session (the web app's join button before sign-up and
// aplayermode.com read it). Cached at the edge for FOUNDING_PLACES_CACHE_S; an unreadable count
// is answered null and never cached, so the buttons fall back to asking again, never guessing.
const FOUNDING_PLACES_PATH = '/v1/billing/founding';
const FOUNDING_PLACES_CACHE_S = 30;
app.get(FOUNDING_PLACES_PATH, async (c) => {
  const edge = (globalThis as { caches?: { default?: Cache } }).caches?.default;
  const key = new Request(new URL(FOUNDING_PLACES_PATH, c.req.url).toString());
  const hit = await edge?.match(key).catch(() => undefined);
  const places = hit ? foundingPlacesFrom((await hit.json() as { remaining?: unknown }).remaining) : await foundingPlaces(c.env);
  if (!hit && edge && places.remaining !== null) {
    const stored = edge.put(key, new Response(JSON.stringify(places), { headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${FOUNDING_PLACES_CACHE_S}` } })).catch(() => undefined);
    try { c.executionCtx.waitUntil(stored); } catch { await stored; }
  }
  c.header('cache-control', places.remaining === null ? 'no-store' : `public, max-age=${FOUNDING_PLACES_CACHE_S}`);
  return c.json(places);
});

// The webhook's safety net (after a card checkout, "I already paid"): read the SESSION user's
// subscriptions from RevenueCat and apply them through the webhook's own writer. Rate-limited.
app.post('/v1/billing/reconcile', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const result = await reconcileBillingFor(c.env, user.id);
  if (!result.reconciled && result.reason === 'rate_limited') return c.json(result, 429);
  return c.json(result);
});

// Pay first, account after (docs/33 §10): no session yet, so the checkout id plus the email the
// buyer typed at checkout are the claim; the account is created with id = checkout id and the
// buyer then signs in with the usual email code. Rate-limited per checkout id.
app.post('/v1/billing/precheckout/claim', async (c) => {
  // No session: the per-checkout limit alone lets one caller walk new ids into RevenueCat's quota.
  // 'local': the caller has already paid, so a broken counter must not stop them collecting it.
  if (!(await limiterAllows(c.env.RECONCILE_LIMITER, `precheckout-claim:${c.req.header('cf-connecting-ip') ?? 'unknown'}`, 6, Date.now(), 'local'))) return c.json({ error: 'rate_limited' }, 429);
  const result = await claimPrecheckout(c.env as ApiEnv, await c.req.json().catch(() => null));
  return c.json(result.body, result.status);
});

// Pay first with an email that already has an account (migration 0096): the claim above granted
// nothing; the buyer signed in with the 6-digit code, and THIS session attaches the checkout.
app.post('/v1/billing/precheckout/attach', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const result = await attachPrecheckout(c.env as ApiEnv, user, await c.req.json().catch(() => null));
  return c.json(result.body, result.status);
});

// Web (card) subscribers: the RevenueCat customer portal link for the signed-in user only.
// "Get launch updates" on aplayermode.com (migration 0095): no session; rate-limited per IP.
app.post('/v1/launch-updates', async (c) => {
  const ip = c.req.header('cf-connecting-ip') ?? 'unknown';
  const allowed = () => limiterAllows(c.env.RECONCILE_LIMITER, `launch-updates:${ip}`, 6);
  const result = await launchUpdatesSignup(c.env as ApiEnv, await c.req.json().catch(() => null), allowed);
  return c.json(result.body, result.status);
});

app.get('/v1/billing/web/portal', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  return c.json(await webCustomerPortalFor(c.env, user.id));
});

app.get('/v1/product/household-interest', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  return c.json(await getHouseholdInterest(c.env, user.accessToken, user.id));
});

app.put('/v1/product/household-interest', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ interested: z.boolean() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  const result = await setHouseholdInterest(c.env, user.accessToken, user.id, parsed.data.interested);
  await audit(c.env, user.accessToken, user.id, 'product_interest.changed', { interest: 'household', interested: result.interested }, 'product_interest', 'household');
  await recordAnalyticsEvent(c.env, user.accessToken, user.id, 'household_interest_changed', { interested: result.interested });
  return c.json(result);
});

app.post('/v1/life-os/relationships', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = relationshipCreateSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  const before = await getLifeGraph(c.env, user.accessToken, user.id);
  if (!hasLifeOsAccess(before.entitlement)) return c.json({ error: 'life_os_required' }, 403);
  try {
    const created = await createRelationship(c.env, user.accessToken, user.id, parsed.data);
    await recordAnalyticsEvent(c.env, user.accessToken, user.id, 'life_os_relationship_saved');
    return c.json(await buildUserState(c.env, user.accessToken, user.id), 201);
  } catch (error) {
    const mapped = lifeOsErrorResponse(error);
    if (mapped) return c.json({ error: mapped.error }, mapped.status);
    throw error;
  }
});

app.patch('/v1/life-os/relationships/:id', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = relationshipPatchSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  const before = await getLifeGraph(c.env, user.accessToken, user.id);
  if (!hasLifeOsAccess(before.entitlement)) return c.json({ error: 'life_os_required' }, 403);
  try {
    const relationship = await updateRelationship(c.env, user.accessToken, user.id, c.req.param('id'), parsed.data);
    return c.json(await buildUserState(c.env, user.accessToken, user.id));
  } catch (error) {
    const mapped = lifeOsErrorResponse(error);
    if (mapped) return c.json({ error: mapped.error }, mapped.status);
    throw error;
  }
});

app.post('/v1/life-os/items', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = lifeAdminCreateSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  if (parsed.data.kind === 'health_routine' && !(await healthConsentActive(c.env, user.accessToken))) return c.json(HEALTH_REQUIRED_BODY, 403);
  const before = await getLifeGraph(c.env, user.accessToken, user.id);
  if (!hasLifeOsAccess(before.entitlement)) return c.json({ error: 'life_os_required' }, 403);
  try {
    const item = await createLifeAdminItem(c.env, user.accessToken, user.id, parsed.data, before.identity.timezone);
    await recordAnalyticsEvent(c.env, user.accessToken, user.id, 'life_os_item_created', { kind: item.kind });
    return c.json(await buildUserState(c.env, user.accessToken, user.id), 201);
  } catch (error) {
    const mapped = lifeOsErrorResponse(error);
    if (mapped) return c.json({ error: mapped.error }, mapped.status);
    throw error;
  }
});

app.patch('/v1/life-os/items/:id', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = lifeAdminPatchSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  const before = await getLifeGraph(c.env, user.accessToken, user.id);
  if (!hasLifeOsAccess(before.entitlement)) return c.json({ error: 'life_os_required' }, 403);
  try {
    const item = await updateLifeAdminItem(c.env, user.accessToken, user.id, c.req.param('id'), parsed.data, before.identity.timezone);
    return c.json(await buildUserState(c.env, user.accessToken, user.id));
  } catch (error) {
    const mapped = lifeOsErrorResponse(error);
    if (mapped) return c.json({ error: mapped.error }, mapped.status);
    throw error;
  }
});

app.post('/v1/life-os/items/:id/complete', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const before = await getLifeGraph(c.env, user.accessToken, user.id);
  if (!hasLifeOsAccess(before.entitlement)) return c.json({ error: 'life_os_required' }, 403);
  try {
    const item = await completeLifeAdminItem(c.env, user.accessToken, user.id, c.req.param('id'), before.identity.timezone);
    await recordAnalyticsEvent(c.env, user.accessToken, user.id, 'life_os_item_completed', { kind: item.kind, recurring: Boolean(item.recurrence.frequency) });
    return c.json(await buildUserState(c.env, user.accessToken, user.id));
  } catch (error) {
    const mapped = lifeOsErrorResponse(error);
    if (mapped) return c.json({ error: mapped.error }, mapped.status);
    throw error;
  }
});

// The person's name (sign-up, /billing/return, Settings) -> identity.displayName (Today's greeting).
app.put('/v1/profile/name', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ displayName: z.string().trim().min(1).max(60) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  await saveDisplayName(c.env, user.accessToken, user.id, parsed.data.displayName);
  return c.json({ displayName: parsed.data.displayName });
});

app.put('/v1/onboarding', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = onboardingSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request', fields: parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })) }, 400);
  await saveOnboarding(c.env, user.accessToken, user.id, parsed.data);
  await recordAnalyticsEvent(c.env, user.accessToken, user.id, 'onboarding_completed');
  return c.json(await buildUserState(c.env, user.accessToken, user.id));
});

app.put('/v1/methodology/intake', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = methodologyIntakeSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request', fields: parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })) }, 400);
  // Consumer health data is installed only with a live consent (migration 0093).
  if (!(await healthConsentActive(c.env, user.accessToken))) parsed.data = withoutHealthData(parsed.data);
  // Install idempotency (docs/34 §6 rule 7, AT8): a retry or a double tap installs once.
  const key = parsed.data.idempotencyKey;
  if (key) {
    const claim = await claimIntakeInstall(c.env, user.accessToken, key);
    if (claim === 'replay') return c.json({ ...(await buildUserState(c.env, user.accessToken, user.id)), replayed: true });
    if (claim === 'in_progress') return c.json({ error: 'install_in_progress', message: 'Your OS is already installing.' }, 409);
  }
  const version = key ? Number(key.match(/(\d+)$/)?.[1] ?? 0) || null : null;
  try {
    const installed = await saveMethodologyIntake(c.env, user.accessToken, user.id, parsed.data);
    await audit(c.env, user.accessToken, user.id, 'personal_os.installed', { roles: parsed.data.roles.length, trackCount: parsed.data.trackKeys.length, areas: parsed.data.activeAreas?.length ?? 0 }, 'personal_os', user.id);
    // Goal → plan at intake: the primary goal gets its 30/60/90 plan now (a re-run intake replaces it).
    const primary = installed.goals.find((goal) => goal.id === installed.personalOS?.foregroundGoalId)
      ?? installed.goals.find((goal) => goal.status === 'active' && goal.priority === 1);
    try {
      // Without access yet (no plan bought, not on the beta list: 0044) the OS is still
      // installed; the plan is created by the Today backfill once access exists, after the
      // plan choice that follows the summary (docs/34 §9).
      if (primary) await saveGoalPlan(c.env, user.id, primary.id, buildGoalPlan(installed, primary, new Date()), 'intake')
        .catch((error: unknown) => { if (!/loop_entitlement_required/.test(String((error as Error)?.message ?? error))) throw error; });
      // A red flag in the body context, or the body safety question answered "Yes" or
      // "Prefer not to say", persists the pause until clinician clearance.
      const safety = parsed.data.intakeProfile?.bodySafety;
      await pauseBodyCoachingIfFlagged(c.env, user.accessToken, user.id, [parsed.data.bodyContext], 'intake', new Date(), safety === 'yes' || safety === 'skip');
    } catch (error) {
      if (key) await finishIntakeInstall(c.env, user.accessToken, key, false, version).catch(() => undefined);
      return loopFailure(c, error);
    }
    if (key) await finishIntakeInstall(c.env, user.accessToken, key, true, version);
    // Drop-off analytics: ids and timings only; the Q1 game ids are the one answer-derived dimension.
    await recordAnalyticsEvent(c.env, user.accessToken, user.id, 'onboarding_completed', {
      quickStart: parsed.data.intakeProfile?.quickStart ?? false,
      games: (parsed.data.intakeProfile?.games ?? []).join(','),
    }).catch(() => undefined);
  } catch (error) {
    if (key) await finishIntakeInstall(c.env, user.accessToken, key, false, version).catch(() => undefined);
    throw error;
  }
  return c.json(await buildUserState(c.env, user.accessToken, user.id));
});

// ---------------------------------------------------------------------------
// First-run intake draft (docs/34 §6): saved on every change, merged per question.
// ---------------------------------------------------------------------------

const intakeDraftSchema = z.object({
  bankVersion: z.number().int().min(1).max(1000),
  version: z.number().int().min(0),
  answers: z.record(z.string().regex(/^[a-z_][a-z0-9_|]{0,59}$/), z.union([z.string().max(4000), z.number(), z.boolean(), z.array(z.string().max(120)).max(40)])),
  answeredAt: z.record(z.string(), z.number()).default({}),
  cursor: z.string().regex(/^[a-z0-9_]{1,40}$/),
  updatedAt: z.number().optional(),
}).strict();

app.get('/v1/intake/draft', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  return c.json({ draft: await getIntakeDraft(c.env, user.accessToken) });
});

app.put('/v1/intake/draft', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const raw = await c.req.text();
  if (raw.length > 80_000) return c.json({ error: 'invalid_request', message: 'Draft too large.' }, 413);
  let body: unknown = null;
  try { body = JSON.parse(raw); } catch { /* invalid */ }
  const parsed = intakeDraftSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  return c.json({ draft: await saveIntakeDraft(c.env, user.accessToken, parsed.data) });
});

// Explicit read-back confirmation. This edits coaching facts without reinstalling the Personal OS.
app.put('/v1/intake/coaching-interview', bodyLimit({ maxSize: 8192 }), async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.strictObject({ context: coachingInterviewSchema, base: coachingInterviewSchema.nullable() })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  const saved = await supabaseRest<boolean>(c.env, user.accessToken, '/rest/v1/rpc/apm_edit_coaching_interview', {
    method: 'POST',
    body: JSON.stringify({ p_context: parsed.data.context, p_base: parsed.data.base }),
  });
  if (!saved) return c.json({ error: 'coaching_interview_changed', message: 'Your context changed on another device. Reopen this interview before saving.' }, 409);
  return c.json({ context: parsed.data.context });
});

// Signing in to an EXISTING account after answering anonymously (docs/34 §5 9c): the
// server proves both sessions, merges the anonymous draft by rule and deletes the
// anonymous user. Without the service credential the app re-saves its local copy instead.
app.post('/v1/intake/draft/merge', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ anonymousAccessToken: z.string().min(20).max(4096) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  if (user.isAnonymous) return c.json({ error: 'account_required', message: 'Sign in to your account first.' }, 409);
  if (!hasServiceCredential(c.env)) return c.json({ error: 'merge_unavailable' }, 503);
  const anonymous = await verifyAccessToken(parsed.data.anonymousAccessToken, c.env);
  if (!anonymous || !anonymous.isAnonymous || anonymous.id === user.id) return c.json({ error: 'invalid_anonymous_session' }, 403);
  // A stop the anonymous session carries moves to the account before that session is deleted.
  await carryAccountStop(c.env, anonymous.id, user.id);
  // The account takes the anonymous session's 18+ and health-data decisions it lacks, first,
  // so the merged answers are kept or stripped by the same decision the person just made.
  const consents = await carryConsents(c.env, anonymous.id, user.id);
  if (!consents.ageConfirmedAt) return c.json(AGE_REQUIRED_BODY, 403);
  const result = await mergeAnonymousDraft(c.env, anonymous.id, user.id);
  await deleteAuthUser(c.env, anonymous.id).catch((error: unknown) => console.error('APM anonymous user delete failed', { message: error instanceof Error ? error.message : String(error) }));
  return c.json({ outcome: result.outcome, draft: await getIntakeDraft(c.env, user.accessToken) });
});

// Answers given after install ("2 quick taps", docs/34 §4.6): the body safety answer applies at
// once; everything else updates the profile from Day 8 (Week-1 rules; the database refuses earlier).
app.put('/v1/intake/profile', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ intakeProfile: intakeProfileSchema }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  if (!(await healthConsentActive(c.env, user.accessToken))) parsed.data = withoutHealthData(parsed.data);
  const safety = parsed.data.intakeProfile.bodySafety;
  try {
    if (safety === 'yes' || safety === 'skip') await pauseBodyCoachingIfFlagged(c.env, user.accessToken, user.id, [], 'intake', new Date(), true);
  } catch (error) { return loopFailure(c, error); }
  try {
    await supabaseRest(c.env, user.accessToken, '/rest/v1/rpc/apm_update_intake_profile', { method: 'POST', body: JSON.stringify({ p_profile: parsed.data.intakeProfile }) });
  } catch (error) {
    const body = JSON.stringify((error as { body?: unknown })?.body ?? '');
    if (/loop_week_one_lock/.test(body)) return c.json({ ...(await buildUserState(c.env, user.accessToken, user.id)), held: 'week_one' });
    throw error;
  }
  return c.json(await buildUserState(c.env, user.accessToken, user.id));
});

// intake_profile_synthesis (docs/34 §7.2): candidate only, deterministic fallback, 8 s cap.
app.post('/v1/intake/synthesis', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  if (!(await paidRouteAllowed(c.env, user.id))) return c.json(PAID_RATE_LIMITED, 429);
  const parsed = z.object({
    catchAll: z.string().max(4000).optional(),
    games: idList(9),
    ownership: z.boolean().optional(),
    trackKeys: z.array(trackSchema).max(ACTIVE_TRACK_KEYS.length),
    floors: areaFloorsSchema,
    suggestedAreas: z.array(z.string().trim().min(1).max(60)).max(5).optional(),
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  const started = Date.now();
  // The timezone picks which crisis lines a safety stop names; it comes from the edge, not the caller.
  const timezone = (c.req.raw as { cf?: { timezone?: string } }).cf?.timezone;
  const result = await synthesizeIntake(c.env, user.accessToken, user.id, parsed.data, timezone);
  await recordAnalyticsEvent(c.env, user.accessToken, user.id, result.source === 'model' ? 'os_build_ms' : 'os_ai_fallback', {
    ms: Date.now() - started, ...(result.fallbackReason ? { reason: result.fallbackReason } : {}),
  }).catch(() => undefined);
  if (result.safety) await recordHelpShown(c.env as ApiEnv, user.id, result.safety, { type: 'intake' }, { defer: deferOn(c) });
  return c.json(result);
});

async function stateWithPlanProposals(env: ApiEnv, accessToken: string, userId: string) {
  const state = await buildUserState(env, accessToken, userId);
  if (!suiteEntitled(state.graph.entitlement)) return state;
  const result = await prepareSuiteProposals(env, state.graph, new Date(), accessToken, true).catch(() => ({
    prepared: 0, stops: ['SUITE_PLAN_PROPOSALS_UNAVAILABLE'],
  }));
  if (result.prepared || result.stops.length) {
    console.log(`OUTPUT ${result.prepared} suite_plan_proposals_prepared${result.stops.length ? ` NAMED STOP [${result.stops.join(', ')}]` : ''}`);
  }
  return result.prepared ? buildUserState(env, accessToken, userId) : state;
}

const modeRequestSchema = z.union([
  z.object({ action: z.literal('exit') }),
  z.object({ action: z.literal('enter').default('enter'), mode: z.enum(['standard','high_pressure','executive_review','recovery']) }),
  z.object({ action: z.literal('enter').default('enter'), mode: z.literal('sprint'), days: z.number().int().min(1).max(14) }),
  z.object({ action: z.literal('enter').default('enter'), mode: z.literal('deep_work'), minutes: z.number().int().min(15).max(240), focus: z.string().trim().min(1).max(200) }),
]);

async function changeMode(env: ApiEnv, accessToken: string, userId: string, request: ModeRequest) {
  const now = new Date();
  const graph = await getLifeGraph(env, accessToken, userId);
  if (!graph.personalOS) return { ok: false as const, error: 'personal_os_missing', message: 'Complete the Personal OS intake first.' };
  const current = await currentModeState(env, accessToken, userId, graph.identity.timezone, now);
  const foreground = graph.projects.find((project) => project.foreground && project.status === 'active');
  const result = transitionMode(current, request, { now, timezone: graph.identity.timezone, foregroundTitle: foreground?.title });
  if (!result.ok) return result;
  if (result.events.length) {
    await saveModeState(env, accessToken, result.state);
    await persistModeEvents(env, accessToken, userId, result.events, result.state, 'user');
  }
  return result;
}

app.post('/v1/methodology/mode', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = modeRequestSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  const result = await changeMode(c.env, user.accessToken, user.id, parsed.data as ModeRequest);
  if (!result.ok) return c.json({ error: result.error, message: result.message }, 409);
  await audit(c.env, user.accessToken, user.id, 'operating_mode.changed', { mode: result.state.mode }, 'personal_os', user.id);
  return c.json(await stateWithPlanProposals(c.env, user.accessToken, user.id));
});

app.post('/v1/methodology/day/close', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ verdict: z.enum(['full_day','mvd','miss']), note: z.string().trim().max(1000).optional() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  let row;
  try {
    row = await closeDay(c.env, user.accessToken, parsed.data.verdict, parsed.data.note);
    // Every free-text route runs the body red-flag check (as /v1/today/close does).
    await pauseBodyCoachingIfFlagged(c.env, user.accessToken, user.id, [parsed.data.note], 'day_close', new Date());
  } catch (error) { return loopFailure(c, error); }
  return c.json({ day: row, ...(await buildUserState(c.env, user.accessToken, user.id)) });
});

// ---------------------------------------------------------------- BHPC daily loop (migration 0021)
app.post('/v1/today/check-in', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ mood: z.number().int().min(1).max(10).optional() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  // The 1–10 mood is consumer health data (0094): with consent it is required; without it a
  // score sent anyway is discarded here, never used for the agenda and never stored.
  const moodAllowed = await healthConsentActive(c.env, user.accessToken);
  if (moodAllowed && parsed.data.mood === undefined) return c.json({ error: 'invalid_request', message: 'Tap a number from 1 to 10 first.' }, 400);
  const mood = moodAllowed ? parsed.data.mood : undefined;
  const state = await buildUserState(c.env, user.accessToken, user.id);
  if (!state.graph.personalOS) return c.json({ error: 'personal_os_missing', message: 'Complete the Personal OS intake first.' }, 409);
  if (state.today.checkedIn) return c.json({ replayed: true, ...(await stateWithPlanProposals(c.env, user.accessToken, user.id)) });
  // Never lock an agenda from a plan that has not received an in-effect pillar change yet.
  // Fail closed: if the check itself fails, the plans' state is unknown, so do not lock.
  if (await pillarRebuildsPending(c.env, user.id).catch(() => true)) {
    return c.json({ error: 'plans_updating', message: 'Your Drafting Room change is still reaching your plans. Try the check-in again in a moment.' }, 503);
  }
  // The Mood Gate runs here, in the morning: mood ≤ 2 prints a Minimum Viable Day.
  const agenda = freshAgenda(state.graph, { date: state.today.date, state: state.today.dayState.state, ...(mood !== undefined ? { mood } : {}) });
  try { await checkInDay(c.env, user.id, { day: state.today.date, ...(mood !== undefined ? { mood } : {}), agenda }); }
  catch (error) { return loopFailure(c, error); }
  return c.json({ replayed: false, ...(await stateWithPlanProposals(c.env, user.accessToken, user.id)) });
});

app.post('/v1/today/actions/complete', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ planId: z.string().uuid(), actionKey: z.string().trim().min(1).max(120), note: z.string().trim().max(500).optional() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  let result;
  try { result = await completePlanAction(c.env, user.accessToken, parsed.data); }
  catch (error) { return loopFailure(c, error); }
  return c.json({ replayed: result.replayed, ...(await buildUserState(c.env, user.accessToken, user.id)) });
});

const replanReasonSchema = z.enum(['external_change', 'safety', 'permission', 'mood', 'discomfort']);
app.post('/v1/today/replan', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ reason: replanReasonSchema, detail: z.string().trim().max(300).optional() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  const decision = midDayReplanDecision(parsed.data.reason);
  if (decision.allowed && !parsed.data.detail) {
    const graph = await getLifeGraph(c.env, user.accessToken, user.id);
    // Operator Discipline: a change is declared with a reason, never drifted into.
    if (graph.tracks.some((track) => track.active && track.key === 'operator_discipline')) {
      return c.json({ error: 'declare_the_change', message: 'Operator Discipline is active: say in one line what changed before the plan is reopened.' }, 409);
    }
  }
  if (!decision.allowed) {
    await audit(c.env, user.accessToken, user.id, 'day.replan_refused', { reason: parsed.data.reason }, 'day_record');
    return c.json({ error: decision.code, message: decision.message }, 409);
  }
  const state = await buildUserState(c.env, user.accessToken, user.id);
  if (!state.today.locked) return c.json({ error: 'opening_step_required', message: 'Check in first; the agenda is set at check-in.' }, 409);
  // A declared safety issue runs the rest of today at recovery scope; an external change keeps the day's state.
  const dayState = parsed.data.reason === 'safety' ? 'recovery' : state.today.agenda.state;
  const agenda = freshAgenda(state.graph, { date: state.today.date, state: dayState, mood: state.today.day?.mood });
  try { await replanDay(c.env, user.id, { day: state.today.date, reason: parsed.data.reason, detail: parsed.data.detail, agenda }); }
  catch (error) { return loopFailure(c, error); }
  return c.json({ message: decision.message, ...(await stateWithPlanProposals(c.env, user.accessToken, user.id)) });
});

// End-of-day check-in (BHPC Prompt #6): what was completed pillar by pillar, Hit /
// Partial / Miss, the verdict, the 7-day snapshot, one insight and one carry item.
app.post('/v1/today/close', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({
    pillarReview: z.array(z.object({ pillar: pillarSchema, score: z.enum(['hit', 'partial', 'miss']), completed: z.string().trim().max(300).optional() })).min(1).max(AREA_KEYS.length),
    verdict: z.enum(['full_day', 'mvd', 'miss']).optional(),
    note: z.string().trim().max(1000).optional(),
    carryForward: z.string().trim().max(200).optional(),
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  if (new Set(parsed.data.pillarReview.map((entry) => entry.pillar)).size !== parsed.data.pillarReview.length) return c.json({ error: 'invalid_request', message: 'One score per pillar.' }, 400);
  const carry = parsed.data.carryForward?.trim() || undefined;
  const carryProblem = carry ? carryForwardProblem(carry) : null;
  if (carryProblem) return c.json({ error: 'invalid_carry_forward', message: carryProblem }, 400);
  const state = await buildUserState(c.env, user.accessToken, user.id);
  // Computed from the locked agenda's evidence, not from the self-review (engine P1-1):
  // a critical pillar the engine left off today's agenda is never a miss.
  const computedVerdict = scoreAgendaDay(state.today.agenda, criticalPillars(state.graph)).verdict;
  // The user has final authority over the verdict; the computed one is kept next to it.
  // Evidence before verdict: without the check-in the day can only close as a Miss.
  if (!state.today.checkedIn && parsed.data.verdict && parsed.data.verdict !== 'miss') {
    return c.json({ error: 'opening_step_required', message: 'A Full Day or MVD needs the check-in first. Without it, today closes as a Miss.' }, 409);
  }
  const hasEvidence = state.today.closePreview.evidence.length > 0;
  if (parsed.data.verdict && parsed.data.verdict !== 'miss' && !hasEvidence) {
    return c.json({ error: 'verdict_needs_evidence', message: 'A Full Day or MVD needs at least one completed action today. Otherwise close it as a Miss — a miss is data.' }, 409);
  }
  const items = [state.today.agenda.firstHour.priority, ...state.today.agenda.dailyStack].filter((item) => (item?.planId && item.actionKey) || item?.nextActionId);
  // A recovery agenda (MVD) closes as an MVD at most, whatever was done.
  const allDone = items.length > 0 && items.every((item) => item!.status === 'done') && state.today.agenda.mode !== 'recovery';
  if (parsed.data.verdict === 'full_day' && !allDone) {
    return c.json({ error: 'verdict_needs_evidence', message: 'A Full Day needs every agenda item done. Close it as an MVD — that still counts.' }, 409);
  }
  // Never claim more than the evidence: the computed verdict is capped the same way.
  const cappedComputed = computedVerdict === 'full_day' && !allDone ? (hasEvidence ? 'mvd' : 'miss') : computedVerdict;
  const verdict = state.today.checkedIn && hasEvidence ? parsed.data.verdict ?? cappedComputed : 'miss';
  const continuity = continuityView([{ day: state.today.date, verdict }, ...state.graph.dayRecords.filter((record) => record.day !== state.today.date)], state.today.date);
  const insight = dayInsight(continuity, verdict);
  try {
    await closeDayReview(c.env, user.accessToken, { verdict, computedVerdict: cappedComputed, pillarReview: parsed.data.pillarReview, note: parsed.data.note, carryForward: carry, insight });
    await pauseBodyCoachingIfFlagged(c.env, user.accessToken, user.id, [parsed.data.note], 'day_close', new Date());
  } catch (error) { return loopFailure(c, error); }
  return c.json({ verdict, computedVerdict: cappedComputed, insight, continuity, carryForward: carry ?? null, ...(await buildUserState(c.env, user.accessToken, user.id)) });
});

// ---------------------------------------------------------------- BHPC loop, part 3 (migration 0028)
app.post('/v1/diary', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ kind: z.enum(['diary', 'breakthrough', 'slip']).default('diary'), body: z.string().trim().min(1).max(4000) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  let logged;
  try {
    logged = await logDiary(c.env, user.accessToken, parsed.data);
    // Silent logging still keeps people safe: a red flag pauses body coaching.
    await pauseBodyCoachingIfFlagged(c.env, user.accessToken, user.id, [parsed.data.body], 'diary', new Date());
  } catch (error) { return loopFailure(c, error); }
  return c.json({ reply: logged.reply, ...(await buildUserState(c.env, user.accessToken, user.id)) });
});

app.post('/v1/today/phase', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ phase: z.enum(['first_hour', 'executing']) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  try { await setDayPhase(c.env, user.accessToken, parsed.data.phase); }
  catch (error) { return loopFailure(c, error); }
  return c.json(await buildUserState(c.env, user.accessToken, user.id));
});

app.post('/v1/today/return', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  try { await returnResetDay(c.env, user.accessToken); }
  catch (error) { return loopFailure(c, error); }
  return c.json(await buildUserState(c.env, user.accessToken, user.id));
});

app.post('/v1/today/reprint', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ itemIds: z.array(z.string().min(1).max(300)).max(20).optional() }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  const state = await buildUserState(c.env, user.accessToken, user.id);
  if (!state.today.locked) return c.json({ error: 'opening_step_required', message: 'Check in first; REPRINT works on the printed agenda.' }, 409);
  const result = reprintAgenda(state.today.agenda, planEntries(state.graph), parsed.data.itemIds ?? []);
  if (!result.replaced.length) return c.json({ error: 'nothing_to_reprint', message: 'Every item on today’s agenda is a physical action with an output and a time box.' }, 409);
  try { await reprintDay(c.env, user.id, { day: state.today.date, agenda: result.agenda }); }
  catch (error) { return loopFailure(c, error); }
  return c.json({ replaced: result.replaced, stillInvalid: result.stillInvalid, ...(await buildUserState(c.env, user.accessToken, user.id)) });
});

function dueAtIsoForInput(value: string | undefined, timezone?: string): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const noon = new Date(`${trimmed}T12:00:00.000Z`);
    const dayAtNoon = localDayOf(noon, timezone);
    if (dayAtNoon === trimmed) return noon.toISOString();
    if (dayAtNoon && dayAtNoon > trimmed) {
      // East of UTC+12, noon UTC is already the next day: save the member's own noon on the typed day.
      const [hour, minute] = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format(noon).split(':').map(Number);
      return new Date(noon.getTime() - ((12 + hour!) * 60 + minute!) * 60_000).toISOString();
    }
    return new Date(noon.getTime() + 12 * 3_600_000).toISOString();
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}

async function checkDebriefSafety(
  env: ApiEnv,
  userId: string,
  timezone: string | undefined,
  texts: Array<string | undefined>,
  ref: string,
) {
  const combined = texts.map((t) => t?.trim() ?? '').filter(Boolean).join('\n');
  if (!combined) return null;
  const assessment = assessSafety(combined);
  if (assessment.level !== 'crisis' && assessment.level !== 'medical') return null;
  await recordAudit(
    env,
    userId,
    { actor: 'system', type: 'coaching.safety_stop' },
    { level: assessment.level, signals: assessment.signals },
    'weekly_debrief',
    ref,
  ).catch((error: unknown) => console.error('APM debrief safety-stop audit failed', { message: error instanceof Error ? error.message : String(error) }));
  return {
    safetyStop: true as const,
    safety: {
      level: assessment.level,
      signals: assessment.signals,
      message: assessment.level === 'crisis' ? CRISIS_MESSAGE : medicalMessage(assessment.signals),
      resources: assessment.level === 'crisis' ? crisisResources(timezone) : medicalResources(timezone, assessment.signals),
    },
    disclosure: coachSessionDisclosure('standard'),
  };
}

async function debriefFor(env: ApiEnv, userId: string, state: Awaited<ReturnType<typeof buildUserState>>) {
  const foreground = state.today.agenda.foregroundPriority;
  const extras = await readWeeklyDebriefExtras(env, userId, state.today.date);
  const weekStart = weekStartFor(state.today.date);
  const existingReview = state.graph.weeklyReviews.find((review) => review.weekStart === weekStart);
  return weeklyDebrief({
    today: state.today.date,
    ...(state.graph.identity.timezone ? { timezone: state.graph.identity.timezone } : {}),
    dayRecords: state.graph.dayRecords,
    completions: state.graph.planCompletions,
    ...(foreground ? { foreground: { planId: foreground.planId, label: foreground.label } } : {}),
    diary: state.graph.diaryEntries,
    trackFlags: state.today.agenda.trackFlags ?? [],
    commitments: state.graph.commitments,
    people: state.graph.people,
    goals: state.graph.goals,
    milestones: state.graph.milestones,
    evidence: state.graph.evidence,
    goalPlans: state.graph.goalPlans,
    ...(state.graph.personalOS ? { personalOS: state.graph.personalOS } : {}),
    yearPlan: extras.yearPlan,
    confirmedMilestoneProgress: extras.milestoneProgress,
    actions: state.graph.actions,
    teamFeedback: extras.teamFeedback,
    revertedActionIds: extras.revertedActionIds,
    ...(existingReview ? { existingReview } : {}),
  });
}

app.get('/v1/reviews/weekly', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const state = await buildUserState(c.env, user.accessToken, user.id);
  let debrief;
  try { debrief = await debriefFor(c.env, user.id, state); }
  catch (error) { return loopFailure(c, error); }
  return c.json({ debrief, due: state.today.weeklyReview, disclosure: coachSessionDisclosure('standard') });
});

app.post('/v1/reviews/weekly', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({
    adjustment: z.string().trim().min(3).max(500).optional(),
    requestId: z.string().uuid().optional(),
    expectedVersion: z.number().int().min(0).optional(),
  }).strict().safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  const state = await buildUserState(c.env, user.accessToken, user.id);
  const safetyHit = await checkDebriefSafety(c.env, user.id, state.graph.identity.timezone, [parsed.data.adjustment], 'save');
  if (safetyHit) return c.json(safetyHit, 200);
  let debrief;
  try { debrief = await debriefFor(c.env, user.id, state); }
  catch (error) { return loopFailure(c, error); }
  const summary = {
    executionScore: debrief.executionScore,
    foregroundFocus: debrief.foregroundFocus,
    friction: debrief.friction,
    trackSignals: debrief.trackSignals.map((signal) => signal.code),
    quarterCheck: {
      status: debrief.quarterCheck.status,
      yearPlanId: debrief.quarterCheck.yearPlanId ?? null,
      yearPlanStartDate: debrief.quarterCheck.yearPlanStartDate ?? null,
      quarterIndex: debrief.quarterCheck.quarterIndex ?? null,
      quarterLabel: debrief.quarterCheck.quarterLabel ?? null,
      quarterStartDate: debrief.quarterCheck.quarterStartDate ?? null,
      quarterEndDate: debrief.quarterCheck.quarterEndDate ?? null,
      goalsChecked: debrief.quarterCheck.goals.map((g) => ({
        goalId: g.goalId,
        milestone: g.milestone,
        hasProgressInWindow: g.hasProgressInWindow,
        milestoneCompleted: g.milestoneCompleted,
      })),
    },
    promisesChecked: debrief.promisesCheck.counts,
    teamNote: {
      state: debrief.teamNote.state,
      totalDeliveries: debrief.teamNote.totalDeliveries,
      estimatedCount: debrief.teamNote.estimatedCount,
      totalMinutesSaved: debrief.teamNote.totalMinutesSaved,
    },
  };
  let replayed = false;
  try {
    if (parsed.data.requestId !== undefined || parsed.data.expectedVersion !== undefined) {
      const saved = await saveDebriefReview(c.env, user.id, {
        weekStart: debrief.weekStart,
        summary,
        ...(parsed.data.adjustment ? { adjustment: parsed.data.adjustment } : {}),
        ...(parsed.data.requestId ? { requestId: parsed.data.requestId } : {}),
        ...(parsed.data.expectedVersion !== undefined ? { expectedVersion: parsed.data.expectedVersion } : {}),
      });
      replayed = Boolean(saved.replayed);
    } else {
      await saveWeeklyReview(c.env, user.accessToken, {
        weekStart: debrief.weekStart,
        summary,
        ...(parsed.data.adjustment ? { adjustment: parsed.data.adjustment } : {}),
      });
    }
  } catch (error) { return loopFailure(c, error); }
  const nextState = await buildUserState(c.env, user.accessToken, user.id);
  const nextDebrief = await debriefFor(c.env, user.id, nextState).catch(() => debrief);
  return c.json({ debrief: nextDebrief, replayed, ...nextState });
});

const debriefDateSchema = z.string().trim().refine(
  (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) || !Number.isNaN(Date.parse(v)),
  'invalid_date',
);

app.post('/v1/reviews/weekly/promises', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({
    requestId: z.string().uuid(),
    title: z.string().trim().min(1).max(300),
    recipientLabel: z.string().trim().min(1).max(120),
    dueDate: debriefDateSchema.optional(),
    goalId: z.string().uuid().optional(),
    protectedBoundary: z.boolean().optional(),
  }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  const state = await buildUserState(c.env, user.accessToken, user.id);
  const safetyHit = await checkDebriefSafety(
    c.env,
    user.id,
    state.graph.identity.timezone,
    [parsed.data.title, parsed.data.recipientLabel],
    'promise_create',
  );
  if (safetyHit) return c.json(safetyHit, 200);
  const dueAt = dueAtIsoForInput(parsed.data.dueDate, state.graph.identity.timezone);
  let created;
  try {
    created = await createDebriefPromise(c.env, user.id, {
      requestId: parsed.data.requestId,
      title: parsed.data.title,
      recipientLabel: parsed.data.recipientLabel,
      ...(dueAt ? { dueAt } : {}),
      ...(parsed.data.goalId ? { goalId: parsed.data.goalId } : {}),
      protectedBoundary: parsed.data.protectedBoundary,
    });
  } catch (error) { return loopFailure(c, error); }
  const nextState = await buildUserState(c.env, user.accessToken, user.id);
  const debrief = await debriefFor(c.env, user.id, nextState);
  return c.json({ commitment: created.commitment, replayed: created.replayed, debrief, ...nextState }, created.replayed ? 200 : 201);
});

app.post('/v1/reviews/weekly/promises/:id/confirm', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const commitmentId = c.req.param('id');
  if (!z.string().uuid().safeParse(commitmentId).success) return c.json({ error: 'invalid_request' }, 400);
  const parsed = z.object({
    expectedVersion: z.number().int().min(1).optional(),
    owner: z.enum(['user', 'other']),
    recipientLabel: z.string().trim().min(1).max(120).optional(),
    goalId: z.string().uuid().optional(),
    protectedBoundary: z.boolean().optional(),
  }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success || (parsed.data.owner === 'user' && !parsed.data.recipientLabel)) {
    return c.json({ error: 'invalid_request' }, 400);
  }
  const state = await buildUserState(c.env, user.accessToken, user.id);
  const safetyHit = await checkDebriefSafety(
    c.env,
    user.id,
    state.graph.identity.timezone,
    [parsed.data.recipientLabel],
    'promise_confirm',
  );
  if (safetyHit) return c.json(safetyHit, 200);
  let result;
  try {
    result = await confirmDebriefPromise(c.env, user.id, {
      commitmentId,
      expectedVersion: parsed.data.expectedVersion,
      owner: parsed.data.owner,
      recipientLabel: parsed.data.recipientLabel,
      goalId: parsed.data.goalId,
      protectedBoundary: parsed.data.protectedBoundary,
    });
  } catch (error) { return loopFailure(c, error); }
  const nextState = await buildUserState(c.env, user.accessToken, user.id);
  const debrief = await debriefFor(c.env, user.id, nextState);
  return c.json({ commitment: result.commitment, debrief, ...nextState });
});

app.patch('/v1/reviews/weekly/promises/:id', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const commitmentId = c.req.param('id');
  if (!z.string().uuid().safeParse(commitmentId).success) return c.json({ error: 'invalid_request' }, 400);
  const parsed = z.object({
    expectedVersion: z.number().int().min(1).optional(),
    outcome: z.enum(['done', 'still_open', 'renegotiate']),
    revisedDueDate: debriefDateSchema.optional(),
    repairNote: z.string().trim().min(1).max(500).optional(),
    confirmedRepair: z.boolean().optional(),
    goalId: z.string().uuid().optional(),
    recipientLabel: z.string().trim().min(1).max(120).optional(),
  }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  if (parsed.data.outcome === 'renegotiate' && (!parsed.data.confirmedRepair || (!parsed.data.revisedDueDate && !parsed.data.repairNote))) {
    return c.json({ error: 'confirmation_required', message: 'Confirm a revised date or repair note before saving.' }, 400);
  }
  const state = await buildUserState(c.env, user.accessToken, user.id);
  const safetyHit = await checkDebriefSafety(
    c.env,
    user.id,
    state.graph.identity.timezone,
    [parsed.data.repairNote, parsed.data.recipientLabel],
    'promise_update',
  );
  if (safetyHit) return c.json(safetyHit, 200);
  const revisedDueAt = dueAtIsoForInput(parsed.data.revisedDueDate, state.graph.identity.timezone);
  let result;
  try {
    result = await updateDebriefPromise(c.env, user.id, {
      commitmentId,
      expectedVersion: parsed.data.expectedVersion,
      outcome: parsed.data.outcome,
      ...(revisedDueAt ? { revisedDueAt } : {}),
      repairNote: parsed.data.repairNote,
      confirmedRepair: parsed.data.confirmedRepair,
      goalId: parsed.data.goalId,
      recipientLabel: parsed.data.recipientLabel,
    });
  } catch (error) { return loopFailure(c, error); }
  const nextState = await buildUserState(c.env, user.accessToken, user.id);
  const debrief = await debriefFor(c.env, user.id, nextState);
  return c.json({ commitment: result.commitment, replayed: result.replayed, debrief, ...nextState });
});

app.post('/v1/reviews/weekly/quarter-progress', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({
    requestId: z.string().uuid(),
    yearPlanId: z.string().uuid(),
    quarterIndex: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
    goalId: z.string().uuid(),
    summary: z.string().trim().min(1).max(300),
    sourceLabel: z.string().trim().min(1).max(120),
    milestoneCompleted: z.boolean().optional(),
  }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  const state = await buildUserState(c.env, user.accessToken, user.id);
  const safetyHit = await checkDebriefSafety(
    c.env,
    user.id,
    state.graph.identity.timezone,
    [parsed.data.summary, parsed.data.sourceLabel],
    'quarter_progress',
  );
  if (safetyHit) return c.json(safetyHit, 200);
  let result;
  try {
    result = await confirmDebriefMilestoneProgress(c.env, user.id, {
      ...parsed.data,
      localDay: state.today.date,
    });
  } catch (error) { return loopFailure(c, error); }
  const nextState = await buildUserState(c.env, user.accessToken, user.id);
  const debrief = await debriefFor(c.env, user.id, nextState);
  return c.json({ progress: result.progress, replayed: result.replayed, debrief, ...nextState }, result.replayed ? 200 : 201);
});

app.put('/v1/reviews/weekly/team/:actionId', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const actionId = c.req.param('actionId');
  if (!z.string().uuid().safeParse(actionId).success) return c.json({ error: 'invalid_request' }, 400);
  const raw = await c.req.json().catch(() => null);
  const parsed = z.object({
    expectedVersion: z.number().int().min(0).optional(),
    markedUseful: z.boolean().optional(),
    estimatedMinutesSaved: z.number().int().min(0).max(600).nullable().optional(),
  }).strict().safeParse(raw);
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  const setMinutes = Boolean(raw && typeof raw === 'object' && 'estimatedMinutesSaved' in raw);
  if (parsed.data.markedUseful === undefined && !setMinutes) return c.json({ error: 'invalid_request' }, 400);
  let feedback;
  try {
    feedback = await setDebriefTeamFeedback(c.env, user.id, {
      actionId,
      expectedVersion: parsed.data.expectedVersion,
      markedUseful: parsed.data.markedUseful,
      setMinutes,
      estimatedMinutesSaved: parsed.data.estimatedMinutesSaved,
    });
  } catch (error) { return loopFailure(c, error); }
  const nextState = await buildUserState(c.env, user.accessToken, user.id);
  const debrief = await debriefFor(c.env, user.id, nextState);
  return c.json({ feedback, debrief, ...nextState });
});

const osChangeSchema = z.discriminatedUnion('field', [
  z.object({ field: z.literal('morning_sequence'), value: z.array(z.string().trim().min(1).max(240)).max(5) }),
  z.object({ field: z.enum(['hard_boundaries', 'non_negotiables', 'core_values']), value: z.array(z.string().trim().min(1).max(300)).max(20) }),
  z.object({ field: z.literal('coaching_firmness'), value: z.enum(['gentle', 'direct', 'high_pressure']) }),
  z.object({ field: z.literal('day_start'), value: z.enum(['guided', 'hard']) }),
  z.object({ field: z.literal('coaching_reminder_days'), value: z.number().int().min(1).max(60) }),
  z.object({ field: z.literal('show_seven_day_snapshot'), value: z.boolean() }),
  z.object({ field: z.enum(['review_day', 'recovery_day']), value: z.enum(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']) }),
  z.object({ field: z.literal('north_star'), value: z.string().trim().max(1000) }),
  z.object({ field: z.literal('pillar'), value: z.object({ name: pillarSchema, critical: z.boolean(), minimumFloor: z.string().trim().max(300).optional() }) }),
  z.object({ field: z.literal('tracks'), value: z.array(trackSchema).max(7) }),
  z.object({ field: z.literal('track_settings'), value: z.object({
    hardStop: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/).optional(),
    homeTouchpoint: z.string().trim().min(5).max(200).optional(),
    movementFloor: z.string().trim().min(5).max(200).optional(),
    bufferMonths: z.number().min(0).max(120).optional(),
    bufferTarget: z.number().min(0).max(120).optional(),
    highInterestDebt: z.boolean().optional(),
    debtOrder: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
  }).strict() }),
]);

// BHPC Chat C, the Drafting Room: draft a change, then apply it. Nothing is real until applied.
app.post('/v1/os/changes', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const body = await c.req.json().catch(() => null) as { reason?: unknown } | null;
  const parsed = osChangeSchema.safeParse(body);
  const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 500) : undefined;
  if (!parsed.success) return c.json({ error: 'invalid_request', fields: parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })) }, 400);
  let draft;
  try { draft = await draftOsChange(c.env, user.accessToken, { field: parsed.data.field, value: parsed.data.value, reason }); }
  catch (error) { return loopFailure(c, error); }
  return c.json({ change: draft, ...(await buildUserState(c.env, user.accessToken, user.id)) }, 201);
});

app.post('/v1/os/changes/:id/apply', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  let applied;
  // A pillar-floor change regenerates the affected plans on its effective date, when the
  // next read reconciles it (ensureGoalPlans → reconcilePillarRebuilds, 0037).
  try { applied = await applyOsChange(c.env, user.accessToken, c.req.param('id')); }
  catch (error) { return loopFailure(c, error); }
  return c.json({ change: applied, message: `Applied. It takes effect from ${applied.effective_from}: today's locked agenda is not rewritten.`, ...(await buildUserState(c.env, user.accessToken, user.id)) });
});

app.post('/v1/os/changes/:id/discard', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  try { await discardOsChange(c.env, user.accessToken, c.req.param('id')); }
  catch (error) { return loopFailure(c, error); }
  return c.json(await buildUserState(c.env, user.accessToken, user.id));
});

app.post('/v1/body/clearance', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ confirm: z.literal(true) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'confirmation_required', message: 'Confirm that a clinician has cleared you to continue body goals.' }, 400);
  if (!(await healthConsentActive(c.env, user.accessToken))) return c.json(HEALTH_REQUIRED_BODY, 403);
  try {
    await recordClinicianClearance(c.env, user.accessToken);
    await rebuildBodyPlans(c.env, user.accessToken, user.id, 'clearance', new Date());
  } catch (error) { return loopFailure(c, error); }
  return c.json(await buildUserState(c.env, user.accessToken, user.id));
});

app.post('/v1/goals', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({
    title: z.string().trim().min(3).max(300),
    outcome: z.string().trim().max(800).optional(),
    pillar: pillarSchema.optional(),
    targetDate: dateOnlySchema.optional(),
    confirmPivot: z.boolean().optional(),
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request', fields: parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })) }, 400);
  const now = new Date();
  const graph = await getLifeGraph(c.env, user.accessToken, user.id);
  const activeTracks = new Set(graph.tracks.filter((track) => track.active).map((track) => track.key));
  // Strategic Patience: no new project before the foreground reaches its 30-day gate, unless declared.
  const foregroundPlan = planEntries(graph).find((entry) => entry.record.goalId === graph.personalOS?.foregroundGoalId && entry.record.status === 'active');
  const foregroundDay = foregroundPlan ? Math.floor((Date.parse(`${localToday(graph, now)}T00:00:00Z`) - Date.parse(`${foregroundPlan.plan.startDate}T00:00:00Z`)) / 86_400_000) + 1 : undefined;
  if (activeTracks.has('strategic_patience') && foregroundDay !== undefined && foregroundDay < 30 && !parsed.data.confirmPivot) {
    return c.json({ error: 'patience_gate', reasonCode: 'patience.premature_pivot', message: `Strategic Patience is active: your foreground is on day ${foregroundDay} of 30. Add this anyway only as a declared choice.` }, 409);
  }
  const { confirmPivot: _confirm, ...goalInput } = parsed.data;
  void _confirm;
  // A red flag in the goal text pauses body coaching BEFORE the plan is built, so a
  // body plan made from it carries the referral stop.
  let planGraph = graph;
  try {
    if (await pauseBodyCoachingIfFlagged(c.env, user.accessToken, user.id, [goalInput.title, goalInput.outcome], 'goal', now)) {
      planGraph = await getLifeGraph(c.env, user.accessToken, user.id);
    }
  } catch (error) { return loopFailure(c, error); }
  const plan = buildGoalPlan(planGraph, goalInput, now);
  let created;
  try { created = await createGoalWithPlan(c.env, user.id, goalInput, plan); }
  catch (error) { return loopFailure(c, error); }
  const state = await buildUserState(c.env, user.accessToken, user.id);
  // BHPC: a new project is run through the Arbitration Engine against the current foreground.
  // The result is a recommendation; only the user moves the foreground.
  const arbitration = selectForeground({
    plans: planEntries(state.graph),
    goals: state.graph.goals,
    date: localToday(state.graph, now),
    completions: state.graph.planCompletions,
    // Track rules shape arbitration, not only new-goal filters (Billionaire Mindset).
    trackKeys: [...activeTracks],
  });
  return c.json({
    goalId: created.goal.id,
    arbitration: arbitration.arbitration ?? null,
    recommendedForegroundGoalId: arbitration.foreground?.record.goalId ?? null,
    ...(activeTracks.has('billionaire_mindset') ? { filters: ['Long-horizon: is this still right in 10 years?', 'Asymmetry: what is the upside vs downside?', 'Downside containment: is the worst case survivable?', 'Leverage: does this scale without you?'] } : {}),
    ...state,
  }, 201);
});

// Plan your year (her ask 11 Dec 2026): an executive-coach session any member can run any time.
// Every rule is re-checked here (validateYearPlan); the app's numbers are never trusted. All goal
// plans are built before anything is written; a retry with the same requestId creates only the
// goals still missing (0118), never a second copy.
app.get('/v1/year-plan', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  let stored;
  try { stored = await latestYearPlan(c.env, user.id); }
  catch (error) { return loopFailure(c, error); }
  return c.json({ yearPlan: stored ? { ...stored, onePage: buildOnePagePlan(stored.plan, stored.startDate) } : null });
});

app.post('/v1/year-plan', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = yearPlanRequestSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request', fields: parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })) }, 400);
  const input = toYearPlanInput(parsed.data);
  const problems = validateYearPlan(input);
  if (problems.length) return c.json({ error: 'year_plan_invalid', problems }, 400);
  const now = new Date();
  let graph;
  try { graph = await getLifeGraph(c.env, user.accessToken, user.id); }
  catch (error) { return loopFailure(c, error); }
  const activeTracks = new Set(graph.tracks.filter((track) => track.active).map((track) => track.key));
  const foregroundPlan = planEntries(graph).find((entry) => entry.record.goalId === graph.personalOS?.foregroundGoalId && entry.record.status === 'active');
  const foregroundDay = foregroundPlan ? Math.floor((Date.parse(`${localToday(graph, now)}T00:00:00Z`) - Date.parse(`${foregroundPlan.plan.startDate}T00:00:00Z`)) / 86_400_000) + 1 : undefined;
  if (activeTracks.has('strategic_patience') && foregroundDay !== undefined && foregroundDay < 30 && !parsed.data.confirmPivot) {
    return c.json({ error: 'patience_gate', reasonCode: 'patience.premature_pivot', message: `Strategic Patience is active: your current focus goal is on day ${foregroundDay} of 30. Save this year plan anyway only as a declared choice.` }, 409);
  }
  const startDate = localToday(graph, now);
  const targetDate = quarterWindows(startDate)[3]!.endDate;
  let planGraph = graph;
  try {
    const texts = input.goals.flatMap((g) => [g.title, g.why, g.habit.title, ...g.milestones]);
    if (await pauseBodyCoachingIfFlagged(c.env, user.accessToken, user.id, texts, 'goal', now)) {
      planGraph = await getLifeGraph(c.env, user.accessToken, user.id);
    }
  } catch (error) { return loopFailure(c, error); }
  const goalInputs = input.goals.map((g) => ({ title: g.title, outcome: g.milestones[3], pillar: g.area, targetDate }));
  let plans;
  try { plans = input.goals.map((g, i) => buildGoalPlan(planGraph, goalInputs[i]!, now, { yearHabit: yearHabitPractice(g) })); }
  catch (error) { return c.json({ error: 'year_plan_invalid', problems: [(error as Error).message.replace(/^goal_plan_invalid: /, '')] }, 400); }
  let stored;
  try {
    stored = await beginYearPlan(c.env, user.id, parsed.data.requestId, startDate, input);
    if (stored.plan.goals.length !== input.goals.length || stored.plan.goals.some((g, i) => g.title !== input.goals[i]!.title)) {
      return c.json({ error: 'request_reused', message: 'This save id was already used for a different plan. Start the save again.' }, 409);
    }
    const goalIds = [...stored.goalIds];
    for (let i = goalIds.length; i < input.goals.length; i += 1) {
      const created = await createGoalWithPlan(c.env, user.id, goalInputs[i]!, plans[i]!);
      await recordYearPlanGoal(c.env, user.id, stored.id, i, created.goal.id);
      goalIds.push(created.goal.id);
    }
    stored = { ...stored, goalIds };
  } catch (error) { return loopFailure(c, error); }
  const state = await buildUserState(c.env, user.accessToken, user.id);
  return c.json({ yearPlan: { ...stored, onePage: buildOnePagePlan(stored.plan, stored.startDate) }, ...state }, 201);
});

app.post('/v1/goals/:id/foreground', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  try { await setForegroundGoal(c.env, user.accessToken, c.req.param('id')); }
  catch (error) { return loopFailure(c, error); }
  return c.json(await buildUserState(c.env, user.accessToken, user.id));
});

app.post('/v1/goal-plans/:id/gate-review', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ gate: z.enum(['foundation', 'build']), stillAligned: z.boolean() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  try { await reviewGoalPlanGate(c.env, user.accessToken, { planId: c.req.param('id'), ...parsed.data }); }
  catch (error) { return loopFailure(c, error); }
  return c.json(await buildUserState(c.env, user.accessToken, user.id));
});

app.post('/v1/goal-plans/:id/decision', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ decision: z.enum(['promote', 'maintain', 'park']), reason: z.string().trim().min(3).max(500) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  try { await decideGoalPlan(c.env, user.accessToken, { planId: c.req.param('id'), ...parsed.data }); }
  catch (error) { return loopFailure(c, error); }
  return c.json(await buildUserState(c.env, user.accessToken, user.id));
});

app.post('/v1/next-actions', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({
    requestId: z.string().uuid(),
    title: z.string().trim().min(3).max(300),
    goalId: z.string().uuid().optional(),
    projectId: z.string().uuid().optional(),
    estimatedMinutes: z.number().int().min(1).max(480).optional(),
  }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  const current = await buildUserState(c.env, user.accessToken, user.id);
  const checked = validateNextActionSave({
    title: parsed.data.title,
    timezone: current.graph.identity.timezone,
  });
  if (!checked.ok) {
    if (checked.safety) {
      await recordAudit(
        c.env,
        user.id,
        { actor: 'system', type: 'coaching.safety_stop' },
        { level: checked.safety.level, signals: checked.safety.signals },
        'next_action_save',
        parsed.data.requestId,
      ).catch(() => undefined);
    }
    return c.json({ error: checked.error, message: checked.message, ...(checked.safety ? { safety: checked.safety } : {}) }, checked.status);
  }
  let saved;
  try {
    saved = await saveNextAction(c.env, user.id, {
      requestId: parsed.data.requestId,
      title: checked.title,
      goalId: parsed.data.goalId,
      projectId: parsed.data.projectId,
      estimatedMinutes: parsed.data.estimatedMinutes,
    });
  } catch (error) {
    return loopFailure(c, asLoopError(error));
  }
  if (
    saved.replayed
    && (
      saved.action.title !== checked.title
      || (parsed.data.goalId !== undefined && saved.action.goalId !== parsed.data.goalId)
      || (parsed.data.projectId !== undefined && saved.action.projectId !== parsed.data.projectId)
    )
  ) {
    return c.json({ error: 'request_reused', message: 'This save id was already used for a different action. Start a fresh save.' }, 409);
  }
  const state = await buildUserState(c.env, user.accessToken, user.id);
  return c.json({ action: saved.action, replayed: saved.replayed, ...state }, saved.replayed ? 200 : 201);
});

app.post('/v1/next-actions/:id/complete', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  let result;
  try { result = await completeNextAction(c.env, user.accessToken, user.id, c.req.param('id')); }
  catch (error) { return loopFailure(c, asLoopError(error)); }
  if (!result) return c.json({ error: 'not_found' }, 404);
  await audit(c.env, user.accessToken, user.id, 'next_action.completed', {}, 'next_action', c.req.param('id'));
  return c.json({ ...result, ...(await buildUserState(c.env, user.accessToken, user.id)) });
});

app.get('/v1/apm/coach/personas', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const { graph } = await buildUserState(c.env, user.accessToken, user.id);
  const coachAccess = await fetchCoachAccessSummary(c.env, user.accessToken, user.id, graph.entitlement);
  return c.json({
    tier: coachAccess.tier,
    standalone: coachAccess.standalone,
    duplicateWarning: coachAccess.duplicateWarning,
    activePersonaId: coachAccess.activePersonaId,
    voiceAutoplay: coachAccess.voiceAutoplay,
    aiDisclosureLine: COACH_AI_DISCLOSURE_LINE,
    quotas: {
      liveVoiceSecondsRemaining: coachAccess.liveVoiceSecondsRemaining,
      dynamicClipsRemaining: coachAccess.dynamicClipsRemaining,
      voiceNotesRemainingToday: coachAccess.voiceNotesRemainingToday,
      limits: coachAccess.tier === 'none'
        ? null
        : {
            voiceNotesPerDay: COACH_MEDIA_LIMITS.voiceNotesPerDay[coachAccess.tier],
            voiceNoteMaxChars: COACH_MEDIA_LIMITS.voiceNoteMaxChars,
            dynamicClipsPerMonth: COACH_MEDIA_LIMITS.dynamicClipsPerMonth[coachAccess.tier],
            liveVoiceMinutesPerMonth: COACH_MEDIA_LIMITS.liveVoiceMinutesPerMonth[coachAccess.tier],
            liveVoiceMaxCallSeconds: COACH_MEDIA_LIMITS.liveVoiceMaxCallSeconds[coachAccess.tier],
          },
    },
    personas: personaRosterPayload(c.env, coachAccess.tier),
  });
});

app.put('/v1/apm/coach/persona', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({
    personaId: z.enum(COACH_PERSONA_IDS as [CoachPersonaId, ...CoachPersonaId[]]),
    voiceAutoplay: z.boolean().optional(),
  }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);

  const { graph } = await buildUserState(c.env, user.accessToken, user.id);
  const coachAccess = await fetchCoachAccessSummary(c.env, user.accessToken, user.id, graph.entitlement);
  const resolved = resolvePersonaForUser(coachAccess.tier, parsed.data.personaId, coachAccess.activePersonaId);
  if (!resolved.ok) {
    return c.json({
      error: resolved.error,
      message: resolved.error === 'coach_persona_not_entitled'
        ? 'Unlock every AI coach with Virtual AI Coach or the Autopilot + Virtual AI Coach bundle.'
        : 'Choosing an AI coaching persona requires Autopilot or Virtual AI Coach.',
    }, 403);
  }

  try {
    const saved = await supabaseRest<{ personaId: CoachPersonaId; voiceAutoplay: boolean; updatedAt: string }>(
      c.env,
      user.accessToken,
      '/rest/v1/rpc/apm_set_coach_preference',
      {
        method: 'POST',
        body: JSON.stringify({
          p_persona_id: resolved.persona.id,
          p_voice_autoplay: parsed.data.voiceAutoplay ?? null,
        }),
      },
    );
    // Close any open coaching session cleanly when switching personas so conversation state stays coherent.
    if (coachAccess.activePersonaId && coachAccess.activePersonaId !== resolved.persona.id) {
      const nowIso = new Date().toISOString();
      await supabaseRest(
        c.env,
        user.accessToken,
        `/rest/v1/coaching_sessions?user_id=eq.${encodeURIComponent(user.id)}&status=eq.open`,
        { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status: 'closed', phase: 'closed', closed_at: nowIso, updated_at: nowIso }) },
      ).catch(() => undefined);
    }
    return c.json({ ...saved, aiDisclosureLine: COACH_AI_DISCLOSURE_LINE });
  } catch (error) {
    const message = restErrorMessage(error) ?? '';
    if (/coach_access_required|coach_persona_not_entitled/.test(message)) {
      return c.json({ error: message, message: 'That coach is not included on your current plan.' }, 403);
    }
    if (/coach_invalid_persona/.test(message)) return c.json({ error: 'invalid_request' }, 400);
    throw error;
  }
});

// The safety check runs ahead of the burst limit and every read (coach/safetyFirst.ts).
app.post('/v1/apm/coach', (c) => {
  // One key per request: the route and its fallback record the same shown help once.
  const helpKey = crypto.randomUUID();
  return safetyFirst(c, () => coachTurnRoute(c, helpKey), (stop) => recordHelpWithoutRoute(c, stop, helpKey));
});

/** The route did not answer but the help lines did: record them for the signed-in person. */
async function recordHelpWithoutRoute(c: any, stop: { level: string; signals: string[] }, helpKey: string): Promise<void> {
  const verify = () => authenticateRequest(c.req.raw, c.env as ApiEnv);
  const user = await verify().catch(() => verify().catch(() => null));
  // A token nobody can check is not counted: anyone could send one.
  if (!user) { console.error('HELP_SHOWN_UNRECORDED', { at: 'safety_first_no_user' }); return; }
  await recordHelpShown(c.env as ApiEnv, user.id, stop, { type: 'coaching_fallback' }, { helpKey });
  // The route may not have reached the turn: an age typed beside the danger is still kept.
  const message = (await c.req.json().catch(() => null) as { message?: unknown } | null)?.message;
  if (typeof message === 'string') await noteTypedAge(c.env as ApiEnv, user.id, message.slice(0, 8000));
}

async function coachTurnRoute(c: any, helpKey: string): Promise<Response> {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  if (!(await paidRouteAllowed(c.env, user.id))) return c.json(PAID_RATE_LIMITED, 429);
  const parsed = z.object({
    message: z.string().trim().max(8000).optional(),
    choice: z.enum(COACH_CHOICES as [string, ...string[]]).optional(),
    sessionId: z.string().uuid().optional(),
    personaId: z.enum(COACH_PERSONA_IDS as [CoachPersonaId, ...CoachPersonaId[]]).optional(),
    voiceNote: z.boolean().optional(),
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  const state = await buildUserState(c.env, user.accessToken, user.id);
  const coachAccess = await fetchCoachAccessSummary(c.env, user.accessToken, user.id, state.graph.entitlement);

  let effectivePersonaId: CoachPersonaId | undefined;
  if (parsed.data.personaId) {
    const resolved = resolvePersonaForUser(coachAccess.tier, parsed.data.personaId, coachAccess.activePersonaId);
    if (!resolved.ok) {
      return c.json({
        error: resolved.error,
        message: resolved.error === 'coach_persona_not_entitled'
          ? 'That coach is available on Virtual AI Coach or the Autopilot + Virtual AI Coach bundle.'
          : 'AI coaching personas require Autopilot or Virtual AI Coach.',
      }, 403);
    }
    effectivePersonaId = resolved.persona.id;
  } else if (coachAccess.tier !== 'none' && coachAccess.activePersonaId) {
    effectivePersonaId = coachAccess.activePersonaId;
  }

  if (parsed.data.voiceNote && coachAccess.tier === 'none') {
    return c.json({ error: 'coach_access_required', message: 'Voice coaching requires Autopilot or Virtual AI Coach.' }, 403);
  }

  const modeState: ModeState = state.mode;
  const { reply, turn } = await coach({ helpKey, defer: deferOn(c),
    env: c.env, accessToken: user.accessToken, userId: user.id, graph: state.graph, plan: state.plan, modeState,
    message: parsed.data.message, choice: parsed.data.choice as never, sessionId: parsed.data.sessionId,
    personaId: effectivePersonaId,
  });
  let today: Awaited<ReturnType<typeof buildUserState>> | undefined;
  // Said to be under 18 in chat: the whole account is stopped now (accountStop.ts). Hang up any
  // open call; the reply with the help lines goes out either way, and nothing else is done or counted.
  if (reply.adultsOnly) {
    await accountStopCalls(c.env, user.id)
      .then((written) => endStoppedCalls(c.env, user.id, written.liveCallIds))
      .catch((error: unknown) => console.error('APM stopped account calls not read', error instanceof Error ? error.name : 'error'));
  }
  if (turn.modeRequest && !reply.adultsOnly) {
    // Deep Work ended early / Executive Review closed: the same deterministic
    // transition rules apply, and the client gets the rebuilt Today with it.
    const changed = await changeMode(c.env, user.accessToken, user.id, turn.modeRequest);
    if (changed.ok) today = await stateWithPlanProposals(c.env, user.accessToken, user.id);
  }
  // The age never reaches analytics: a stopped account's turn is not counted at all.
  if (!reply.adultsOnly) await recordAnalyticsEvent(c.env, user.accessToken, user.id, 'coaching_turn', { mode: reply.mode, phase: reply.phase, engine: reply.engine, step: reply.step });
  const voiceNoteUrl = parsed.data.voiceNote && reply.step !== 'safety_stop' && !reply.adultsOnly && reply.turnId && effectivePersonaId
    ? `/v1/apm/coach/turns/${reply.turnId}/audio?personaId=${encodeURIComponent(effectivePersonaId)}`
    : null;
  return c.json({
    ...reply,
    ...(parsed.data.voiceNote !== undefined ? { voiceNoteUrl } : {}),
    ...(effectivePersonaId ? { aiDisclosureLine: COACH_AI_DISCLOSURE_LINE } : {}),
    modeState: today?.mode ?? state.mode,
    ...(today ? { today } : {}),
  });
}

app.post('/v1/apm/coach/executive-review/tool', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({
    tool: z.enum(THINKING_TOOL_KEYS),
    goalId: z.string().uuid().optional(),
    projectId: z.string().uuid().optional(),
    evidenceId: z.string().uuid().optional(),
    decision: z.string().trim().max(400).optional(),
    alternative: z.string().trim().max(300).optional(),
    availableTime: z.string().trim().max(240).optional(),
    stakeholder: z.string().trim().max(240).optional(),
    dependency: z.string().trim().max(300).optional(),
    plannedFor: z.string().trim().max(120).optional(),
    winSummary: z.string().trim().max(400).optional(),
    winEvidence: z.string().trim().max(400).optional(),
    precedingSteps: z.union([z.string().trim().max(800), z.array(z.string().trim().max(240)).max(5)]).optional(),
    hypothesis: z.string().trim().max(400).optional(),
    repeatableStep: z.string().trim().max(300).optional(),
    outcome: z.string().trim().max(400).optional(),
    knownFact: z.string().trim().max(400).optional(),
    assumption: z.string().trim().max(400).optional(),
    smallestTest: z.string().trim().max(400).optional(),
    evidenceCriteria: z.string().trim().max(400).optional(),
  }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);

  const state = await buildUserState(c.env, user.accessToken, user.id);
  const yearPlan = await latestYearPlan(c.env, user.id).catch(() => null);
  const result = runThinkingTool(parsed.data, {
    graph: state.graph,
    plan: state.plan,
    modeState: state.mode,
    yearPlan,
  });
  if (!result.ok) {
    const status = result.error === 'executive_review_required'
      ? 409
      : result.error === 'reference_not_found'
        ? 404
        : 400;
    return c.json({ error: result.error, message: result.message }, status);
  }
  if (result.safetyStop) {
    await recordAudit(
      c.env,
      user.id,
      { actor: 'system', type: 'coaching.safety_stop' },
      { level: result.safety.level, signals: result.safety.signals },
      'executive_review_tool',
      parsed.data.tool,
    ).catch((error: unknown) => console.error('APM thinking-tool safety-stop audit failed', { message: error instanceof Error ? error.message : String(error) }));
  } else if (result.boundaryNote) {
    // The not-therapy note names 988: help shown, so it is counted.
    await recordHelpShown(c.env as ApiEnv, user.id, { level: 'therapy_scope' }, { type: 'executive_review_tool', id: parsed.data.tool }, { defer: deferOn(c) });
  }
  await recordAnalyticsEvent(c.env, user.accessToken, user.id, 'executive_review_tool_preview', {
    tool: parsed.data.tool,
    safetyStop: result.safetyStop,
  });
  return c.json({
    ...result,
    disclosure: coachSessionDisclosure('executive_review'),
  });
});

// ---------------------------------------------------------------- Part 3: Where your next sale comes from
const nextSaleBodyLimit = bodyLimit({
  maxSize: 16 * 1024,
  onError: (c) => c.json({ error: 'payload_too_large' }, 413),
});

const salesOpportunityBodySchema = z.object({
  requestId: z.string().uuid().optional(),
  expectedVersion: z.number().int().min(1).optional(),
  alias: z.string().trim().min(1).max(120),
  relationshipKind: z.enum(SALES_RELATIONSHIP_KINDS),
  offer: z.string().trim().min(1).max(160),
  status: z.enum(SALES_OPPORTUNITY_STATUSES).default('open'),
  signalType: z.enum(SALES_BUYER_SIGNAL_TYPES),
  latestBuyerAction: z.string().trim().min(2).max(300),
  evidenceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  nextStep: z.string().trim().max(300).optional(),
  nextStepDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  goalId: z.string().uuid().optional(),
  sourceKind: z.enum(SALES_EVIDENCE_SOURCE_KINDS).default('member_entered'),
  linkedRadarItemId: z.string().trim().min(1).max(200).optional(),
  linkedCommitmentId: z.string().uuid().optional(),
  linkedSourceConnectionId: z.string().uuid().optional(),
  sourceLabel: z.string().trim().min(1).max(140).optional(),
}).strict();

async function buildNextSalePayload(env: ApiEnv, accessToken: string, userId: string) {
  const state = await buildUserState(env, accessToken, userId);
  const timezone = state.graph.identity.timezone;
  const asOfDate = localToday(state.graph, new Date());
  let stored;
  try {
    stored = await readNextSaleState(env, userId);
  } catch {
    stored = {
      enabled: Boolean(state.graph.salesRoleEnabled),
      settingsVersion: 0,
      opportunities: [],
      recordsComplete: false,
    };
  }
  const view = buildNextSaleView({
    enabled: stored.enabled,
    asOfDate,
    timezone,
    opportunities: stored.opportunities,
    connections: state.graph.connections,
    radarItems: state.graph.radarItems,
    commitments: state.graph.commitments,
    goals: state.graph.goals,
    recordsComplete: stored.recordsComplete,
  });
  return { state, stored, view, asOfDate };
}

function resolveOwnedEvidenceRefs(
  graph: Awaited<ReturnType<typeof buildUserState>>['graph'],
  input: { goalId?: string; linkedRadarItemId?: string; linkedCommitmentId?: string; linkedSourceConnectionId?: string },
): { ok: true } | { ok: false; message: string } {
  if (input.goalId && !graph.goals.some((g) => g.id === input.goalId)) {
    return { ok: false, message: 'That goal is not on your account.' };
  }
  if (input.linkedCommitmentId && !graph.commitments.some((cm) => cm.id === input.linkedCommitmentId)) {
    return { ok: false, message: 'That promise is not on your account.' };
  }
  if (input.linkedRadarItemId && !graph.radarItems.some((r) => r.id === input.linkedRadarItemId)) {
    return { ok: false, message: 'That Radar item is not on your account.' };
  }
  if (input.linkedSourceConnectionId && !graph.connections.some((cn) => cn.id === input.linkedSourceConnectionId)) {
    return { ok: false, message: 'That connected account is not on your account.' };
  }
  return { ok: true };
}

app.get('/v1/apm/coach/next-sale', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const { stored, view } = await buildNextSalePayload(c.env, user.accessToken, user.id);
  return c.json({
    ...view,
    settingsVersion: stored.settingsVersion,
    disclosure: coachSessionDisclosure('standard'),
  });
});

app.put('/v1/apm/coach/next-sale/settings', nextSaleBodyLimit, async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ enabled: z.boolean() }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  try {
    await setNextSaleEnabled(c.env, user.id, parsed.data.enabled);
  } catch (error) {
    return loopFailure(c, asLoopError(error));
  }
  await recordAnalyticsEvent(c.env, user.accessToken, user.id, 'next_sale_settings_updated', {
    enabled: parsed.data.enabled,
  });
  const { stored, view } = await buildNextSalePayload(c.env, user.accessToken, user.id);
  return c.json({
    ...view,
    settingsVersion: stored.settingsVersion,
    disclosure: coachSessionDisclosure('standard'),
  });
});

app.post('/v1/apm/coach/next-sale/opportunities', nextSaleBodyLimit, async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = salesOpportunityBodySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success || !parsed.data.requestId) return c.json({ error: 'invalid_request' }, 400);

  const state = await buildUserState(c.env, user.accessToken, user.id);
  const timezone = state.graph.identity.timezone;
  const asOfDate = localToday(state.graph, new Date());

  const safetyText = [parsed.data.alias, parsed.data.offer, parsed.data.latestBuyerAction, parsed.data.nextStep ?? ''].join(' ');
  const safety = assessSafety(safetyText);
  if (safety.level === 'crisis' || safety.level === 'medical') {
    await recordAudit(
      c.env,
      user.id,
      { actor: 'system', type: 'coaching.safety_stop' },
      { level: safety.level, signals: safety.signals },
      'next_sale_opportunity',
      parsed.data.requestId,
    ).catch(() => undefined);
    return c.json({
      safetyStop: true,
      safety: {
        level: safety.level,
        message: safety.level === 'crisis' ? CRISIS_MESSAGE : medicalMessage(safety.signals),
        resources: safety.level === 'crisis' ? crisisResources(timezone) : medicalResources(timezone, safety.signals),
      },
      disclosure: coachSessionDisclosure('standard'),
    });
  }

  const validated = validateSalesOpportunityInput(parsed.data, asOfDate);
  if (!validated.ok) return c.json({ error: 'invalid_request', message: validated.message }, 400);

  const refCheck = resolveOwnedEvidenceRefs(state.graph, validated.value);
  if (!refCheck.ok) return c.json({ error: 'reference_not_found', message: refCheck.message }, 404);

  let saved;
  try {
    saved = await createSalesOpportunity(c.env, user.id, parsed.data.requestId, validated.value);
  } catch (error) {
    return loopFailure(c, asLoopError(error));
  }
  const { stored, view } = await buildNextSalePayload(c.env, user.accessToken, user.id);
  return c.json({
    safetyStop: false,
    opportunity: saved.opportunity,
    replayed: saved.replayed,
    view: { ...view, settingsVersion: stored.settingsVersion },
    disclosure: coachSessionDisclosure('standard'),
  }, saved.replayed ? 200 : 201);
});

app.patch('/v1/apm/coach/next-sale/opportunities/:id', nextSaleBodyLimit, async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const opportunityId = c.req.param('id');
  if (!z.string().uuid().safeParse(opportunityId).success) return c.json({ error: 'invalid_request' }, 400);
  const parsed = salesOpportunityBodySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);

  const state = await buildUserState(c.env, user.accessToken, user.id);
  const timezone = state.graph.identity.timezone;
  const asOfDate = localToday(state.graph, new Date());

  const safetyText = [parsed.data.alias, parsed.data.offer, parsed.data.latestBuyerAction, parsed.data.nextStep ?? ''].join(' ');
  const safety = assessSafety(safetyText);
  if (safety.level === 'crisis' || safety.level === 'medical') {
    await recordAudit(
      c.env,
      user.id,
      { actor: 'system', type: 'coaching.safety_stop' },
      { level: safety.level, signals: safety.signals },
      'next_sale_opportunity',
      opportunityId,
    ).catch(() => undefined);
    return c.json({
      safetyStop: true,
      safety: {
        level: safety.level,
        message: safety.level === 'crisis' ? CRISIS_MESSAGE : medicalMessage(safety.signals),
        resources: safety.level === 'crisis' ? crisisResources(timezone) : medicalResources(timezone, safety.signals),
      },
      disclosure: coachSessionDisclosure('standard'),
    });
  }

  const validated = validateSalesOpportunityInput(parsed.data, asOfDate);
  if (!validated.ok) return c.json({ error: 'invalid_request', message: validated.message }, 400);

  const refCheck = resolveOwnedEvidenceRefs(state.graph, validated.value);
  if (!refCheck.ok) return c.json({ error: 'reference_not_found', message: refCheck.message }, 404);

  let updated;
  try {
    updated = await updateSalesOpportunity(c.env, user.id, opportunityId, parsed.data.expectedVersion, validated.value);
  } catch (error) {
    return loopFailure(c, asLoopError(error));
  }
  const { stored, view } = await buildNextSalePayload(c.env, user.accessToken, user.id);
  return c.json({
    safetyStop: false,
    opportunity: updated.opportunity,
    view: { ...view, settingsVersion: stored.settingsVersion },
    disclosure: coachSessionDisclosure('standard'),
  });
});

app.delete('/v1/apm/coach/next-sale/opportunities/:id', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const opportunityId = c.req.param('id');
  if (!z.string().uuid().safeParse(opportunityId).success) return c.json({ error: 'invalid_request' }, 400);
  try {
    await deleteSalesOpportunity(c.env, user.id, opportunityId);
  } catch (error) {
    return loopFailure(c, asLoopError(error));
  }
  const { stored, view } = await buildNextSalePayload(c.env, user.accessToken, user.id);
  return c.json({
    deleted: true,
    view: { ...view, settingsVersion: stored.settingsVersion },
    disclosure: coachSessionDisclosure('standard'),
  });
});


app.get('/v1/apm/coach/turns/:turnId/audio', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const turnId = c.req.param('turnId');
  if (!z.string().uuid().safeParse(turnId).success) return c.json({ error: 'invalid_request' }, 400);

  const { graph } = await buildUserState(c.env, user.accessToken, user.id);
  const coachAccess = await fetchCoachAccessSummary(c.env, user.accessToken, user.id, graph.entitlement);
  if (coachAccess.tier === 'none') {
    return c.json({ error: 'coach_access_required', message: 'Voice notes require Autopilot or Virtual AI Coach.' }, 403);
  }

  const turns = await supabaseRest<Array<{ id: string; role: string; content: string }>>(
    c.env,
    user.accessToken,
    `/rest/v1/coaching_turns?id=eq.${encodeURIComponent(turnId)}&user_id=eq.${encodeURIComponent(user.id)}&role=eq.assistant&select=id,role,content&limit=1`,
  );
  const turn = turns[0];
  if (!turn) return c.json({ error: 'not_found' }, 404);

  try {
    const result = await synthesizeVoiceNote({
      env: c.env,
      userId: user.id,
      accessTier: coachAccess.tier,
      requestedPersonaId: c.req.query('personaId') ?? null,
      preferredPersonaId: coachAccess.activePersonaId,
      text: turn.content,
      turnId: turn.id,
    });
    if (!result.ok) return c.json({ error: result.error, message: result.message }, result.status);
    return new Response(result.audio, {
      status: 200,
      headers: {
        'content-type': result.contentType,
        'cache-control': 'private, max-age=86400',
        'x-apm-coach-persona': result.personaId,
        'x-apm-voice-chars': String(result.spokenChars),
        'x-apm-voice-truncated': result.truncated ? 'true' : 'false',
      },
    });
  } catch (error) {
    if (error instanceof CoachMediaRefused) {
      const mapped = coachMediaRefusalResponse(error.reason);
      return c.json(mapped.body, mapped.status);
    }
    throw error;
  }
});

app.post('/v1/apm/coach/clips', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({
    kind: z.enum(['weekly_debrief', 'milestone']),
    personaId: z.enum(COACH_PERSONA_IDS as [CoachPersonaId, ...CoachPersonaId[]]).optional(),
    scriptText: z.string().trim().max(1200).optional(),
    summaryText: z.string().trim().max(1200).optional(),
    nextAdjustment: z.string().trim().max(400).optional(),
  }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);

  const { graph } = await buildUserState(c.env, user.accessToken, user.id);
  const coachAccess = await fetchCoachAccessSummary(c.env, user.accessToken, user.id, graph.entitlement);
  try {
    const created = await createDynamicClip({
      env: c.env,
      userId: user.id,
      accessTier: coachAccess.tier,
      requestedPersonaId: parsed.data.personaId,
      preferredPersonaId: coachAccess.activePersonaId,
      kind: parsed.data.kind,
      scriptText: parsed.data.scriptText,
      summaryText: parsed.data.summaryText,
      nextAdjustment: parsed.data.nextAdjustment,
      requestUrl: c.req.url,
    });
    if (!created.ok) return c.json({ error: created.error, message: created.message }, created.status);
    return c.json({
      clipId: created.clipId,
      status: created.status,
      provider: created.provider,
      personaId: created.personaId,
      expiresAt: created.expiresAt,
      aiDisclosureLine: created.aiDisclosureLine,
    }, 202);
  } catch (error) {
    if (error instanceof CoachMediaRefused) {
      const mapped = coachMediaRefusalResponse(error.reason);
      return c.json(mapped.body, mapped.status);
    }
    throw error;
  }
});

app.get('/v1/apm/coach/clips/:id', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const clipId = c.req.param('id');
  if (!z.string().uuid().safeParse(clipId).success) return c.json({ error: 'invalid_request' }, 400);
  const row = await getDynamicClipForUser({ env: c.env, accessToken: user.accessToken, userId: user.id, clipId });
  if (!row) return c.json({ error: 'not_found' }, 404);
  return c.json(serializeDynamicClip(row));
});

app.get('/v1/apm/coach/clips/:id/media', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const clipId = c.req.param('id');
  if (!z.string().uuid().safeParse(clipId).success) return c.json({ error: 'invalid_request' }, 400);
  const row = await getDynamicClipForUser({ env: c.env, accessToken: user.accessToken, userId: user.id, clipId });
  if (!row) return c.json({ error: 'not_found' }, 404);
  if (row.status !== 'ready' || !row.r2_key || !row.r2_key.startsWith(`clips/${user.id}/`)) {
    return c.json({ error: 'clip_not_ready', status: row.status }, 409);
  }
  if (Date.parse(row.expires_at) <= Date.now()) {
    return c.json({ error: 'clip_expired' }, 410);
  }
  if (!c.env.COACH_MEDIA_BUCKET) {
    return c.json({ error: 'media_storage_unavailable' }, 503);
  }
  const object = await c.env.COACH_MEDIA_BUCKET.get(row.r2_key);
  if (!object || !object.body) return c.json({ error: 'not_found' }, 404);
  return new Response(object.body, {
    status: 200,
    headers: {
      'content-type': object.httpMetadata?.contentType ?? 'video/mp4',
      'cache-control': 'private, max-age=3600',
    },
  });
});

// Live coach call (voice on ElevenLabs, video on Tavus). Created only here, on the person's tap;
// clientRequestId makes a retried tap return the same call instead of a second billed one.
app.post('/v1/apm/coach/live/start', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({
    personaId: z.enum(COACH_PERSONA_IDS as [CoachPersonaId, ...CoachPersonaId[]]).optional(),
    mode: z.enum(['voice', 'video']).default('voice'),
    clientRequestId: z.string().regex(/^[A-Za-z0-9_-]{8,80}$/),
    /** plan_year: Cindy opens the call as the Plan your year session (same minutes, same caps). */
    purpose: z.enum(['coaching', 'plan_year']).optional(),
    /** The live-call notice this build carries; builds up to 1.0.4 send none. */
    noticeVersion: z.string().max(40).optional(),
  }).strict().safeParse((await c.req.json().catch(() => ({}))) ?? {});
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  const state = await buildUserState(c.env, user.accessToken, user.id);
  const coachAccess = await fetchCoachAccessSummary(c.env, user.accessToken, user.id, state.graph.entitlement);
  try {
    const started = await startLiveCall({
      env: c.env,
      userId: user.id,
      accessTier: coachAccess.tier,
      callMode: parsed.data.mode,
      clientRequestId: parsed.data.clientRequestId,
      requestedPersonaId: parsed.data.personaId,
      preferredPersonaId: coachAccess.activePersonaId,
      operatingMode: state.mode.mode,
      graph: state.graph,
      ...(parsed.data.purpose ? { purpose: parsed.data.purpose } : {}),
      ...(parsed.data.noticeVersion ? { noticeVersion: parsed.data.noticeVersion } : {}),
      callbackUrl: `${new URL(c.req.url).origin}/v1/webhooks/tavus`,
    });
    if (!started.ok) {
      const { ok: _ok, status, ...body } = started;
      return c.json(body, status);
    }
    const { ok: _ok, ...body } = started;
    return c.json(body);
  } catch (error) {
    if (error instanceof CoachMediaRefused) {
      const mapped = coachMediaRefusalResponse(error.reason);
      return c.json(mapped.body, mapped.status);
    }
    throw error;
  }
});

// The one-tap notice before a member's first live call (her ruling 4 Dec 2026). GET says whether
// the current version is accepted; POST stores the acceptance (time + version) server-side.
app.get('/v1/apm/coach/live/notice', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const accepted = await liveNoticeAccepted(c.env, user.id);
  if (accepted === 'unknown') return c.json({ error: 'live_notice_unreadable' }, 503);
  return c.json({ noticeVersion: COACH_LIVE_NOTICE_VERSION, accepted });
});
app.post('/v1/apm/coach/live/notice', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ noticeVersion: z.string().max(40) }).strict().safeParse((await c.req.json().catch(() => ({}))) ?? {});
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  const saved = await acceptLiveNotice(c.env, user.id, parsed.data.noticeVersion);
  if (!saved.ok) return c.json({ error: saved.error, noticeVersion: COACH_LIVE_NOTICE_VERSION }, saved.status);
  return c.json({ noticeVersion: parsed.data.noticeVersion, accepted: true, acceptedAt: saved.acceptedAt });
});

// The notice seen once before a model may read a typed coach message for age. GET says whether to
// show it; POST stores the tap for the current version only. With the reader off there is nothing to
// show: the record is neither read nor written.
app.get('/v1/apm/coach/chat/notice', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  if (!coachChatAgeReaderOn(c.env)) return c.json({ noticeVersion: COACH_CHAT_AGE_NOTICE_VERSION, required: false, accepted: false });
  const accepted = await chatNoticeAccepted(c.env, user.id);
  if (accepted === 'unknown') return c.json({ error: 'chat_notice_unreadable' }, 503);
  return c.json({ noticeVersion: COACH_CHAT_AGE_NOTICE_VERSION, required: true, accepted });
});
app.post('/v1/apm/coach/chat/notice', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  if (!coachChatAgeReaderOn(c.env)) return c.json({ error: 'chat_notice_not_needed' }, 409);
  const parsed = z.object({ noticeVersion: z.string().max(40) }).strict().safeParse((await c.req.json().catch(() => ({}))) ?? {});
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  const saved = await acceptChatNotice(c.env, user.id, parsed.data.noticeVersion);
  if (!saved.ok) return c.json({ error: saved.error, noticeVersion: COACH_CHAT_AGE_NOTICE_VERSION }, saved.status);
  return c.json({ noticeVersion: COACH_CHAT_AGE_NOTICE_VERSION, accepted: true, acceptedAt: saved.acceptedAt });
});

// Hang-up. The app sends no call length: the server ends the vendor session and reads the
// vendor's own record. 202 = the vendor has not closed it yet; its callback or the cron settles it.
app.post('/v1/apm/coach/live/:callId/end', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const callId = c.req.param('callId');
  if (!z.string().uuid().safeParse(callId).success) return c.json({ error: 'invalid_request' }, 400);
  const parsed = z.object({ safetyTriggered: z.boolean().optional() }).strict().safeParse((await c.req.json().catch(() => ({}))) ?? {});
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  const ended = await endLiveCall({ env: c.env, userId: user.id, callId, safetyTriggered: parsed.data.safetyTriggered });
  if (!ended.found) return c.json({ error: 'not_found' }, 404);
  const { found: _found, ...body } = ended;
  return c.json(body, ended.settled ? 200 : 202);
});
// "Report this" on a coach reply (App Review; migration 0066): stored with an audit row.
app.post('/v1/apm/coach/report', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({
    turnId: z.string().uuid(),
    reason: z.enum(['harmful', 'wrong', 'inappropriate', 'other']),
    note: z.string().trim().max(500).optional(),
  }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  try {
    const result = await supabaseRest<{ reportId: string; replayed: boolean }>(c.env, user.accessToken, '/rest/v1/rpc/apm_report_coach_reply', {
      method: 'POST', body: JSON.stringify({ p_turn_id: parsed.data.turnId, p_reason: parsed.data.reason, p_note: parsed.data.note ?? null }),
    });
    return c.json(result, result.replayed ? 200 : 201);
  } catch (error) {
    if (/report_turn_not_found/.test(restErrorMessage(error) ?? '')) return c.json({ error: 'not_found', message: 'That reply is no longer there to report.' }, 404);
    throw error;
  }
});
// "Report this" on a plan item or a Radar item (App Review 1.2; migration 0099): ids and a reason, never text.
app.post('/v1/apm/content/report', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({
    kind: z.enum(['plan_item', 'radar_item', 'action_proposal']),
    ref: z.string().min(1).max(200).regex(/^[^\x00-\x1f\x7f]+$/),
    reason: z.enum(['harmful', 'wrong', 'inappropriate', 'other']),
  }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  try {
    const result = await supabaseRest<{ reportId: string; replayed: boolean }>(c.env, user.accessToken, '/rest/v1/rpc/apm_report_content', {
      method: 'POST', body: JSON.stringify({ p_kind: parsed.data.kind, p_ref: parsed.data.ref, p_reason: parsed.data.reason }),
    });
    return c.json(result, result.replayed ? 200 : 201);
  } catch (error) {
    if (restErrorMessage(error) === 'report_invalid_ref') return c.json({ error: 'invalid_request' }, 400);
    if (error instanceof SupabaseRestError && error.status === 404) {
      console.error('NAMED STOP [CONTENT_REPORT_MIGRATION_MISSING] apply services/api/migrations/0099_content_reports.sql');
      return c.json({ error: 'unavailable', message: 'The report did not send. Try again later.' }, 503);
    }
    throw error;
  }
});
// App Review demo sign-in (docs/33 §8): off (404) unless APP_REVIEW_EMAIL and APP_REVIEW_CODE are set.
// Every sign-in by email asks this route first, so the burst limit here is per caller only: a
// shared bucket let any stranger (or plain sign-in traffic) use it up and lock the reviewer out.
// Wrong codes are counted durably, per device and per day, in reviewLogin (migration 0108).
app.post('/v1/auth/review-login', async (c) => {
  const ip = c.req.header('cf-connecting-ip') ?? 'unknown';
  if (!(await limiterAllows(c.env.RECONCILE_LIMITER, `review-login:${ip}`, 6))) return c.json({ error: 'rate_limited' }, 429);
  const result = await reviewLogin(c.env as ApiEnv, await c.req.json().catch(() => null), { ip });
  return c.json(result.body, result.status);
});
app.post('/v1/apm/coach/:sessionId/close', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  await closeCoachingSession({ env: c.env, accessToken: user.accessToken, userId: user.id, sessionId: c.req.param('sessionId') });
  return c.json({ ok: true });
});

// Multiple connected calendars / inboxes are Autopilot's (0065). The database is the
// enforcement (a trigger refuses the second live account); these answers only turn its
// refusal into a plain upgrade note instead of a failed OAuth round trip.
function multiAccountRefusal(c: any) {
  return c.json({
    error: 'multi_account_requires_autopilot',
    requiredPlan: 'autopilot',
    requiredPlanName: PLAN_PRICES.autopilot.displayName,
    message: `${PLAN_PRICES.autopilot.displayName} runs more than one calendar or inbox at once, work and personal.`,
  }, 403);
}
function connectionErrorMessage(error: unknown): string {
  return restErrorMessage(error) ?? (error instanceof Error ? error.message : '');
}
function connectionFailure(c: any, error: unknown) {
  if (error instanceof ConnectorStop) return c.json({ error: 'connection_needs_reauth' }, 409);
  const message = connectionErrorMessage(error);
  if (message === 'connection_multi_account_requires_autopilot') return multiAccountRefusal(c);
  if (message === 'connection_paused') return c.json({ error: 'connection_paused' }, 409);
  if (message === 'connection_not_found') return c.json({ error: 'not_found' }, 404);
  if (message === 'connection_invalid_label') return c.json({ error: 'invalid_label' }, 400);
  throw error;
}
function hasMultiAccount(entitlement: SubscriptionEntitlement | undefined): boolean {
  return Boolean(entitlement && entitlementIsUsable(entitlement) && planHasCapability(entitlement.plan as ProductPlan, 'multi_account'));
}

app.post('/v1/connections/oauth/start', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  // access 'act' is a separate, explicit consent for provider write scopes (Autopilot).
  // intent 'add' = another account of this kind (Autopilot only); 'reconnect' = the same one.
  // client 'web' = the browser app, whose consent finishes on its own /oauth/complete page.
  const parsed = z.object({ provider: providerSchema, kind: integrationKindSchema, access: z.enum(['read','act']).default('read'), intent: z.enum(['add','reconnect']).default('reconnect'), client: z.enum(['app','web']).default('app') }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  if (parsed.data.provider === 'google' && parsed.data.kind === 'email') return c.json({ error: 'outlook_mail_required' }, 400);
  const stop = connectorConfigStop(c.env, parsed.data.provider);
  if (stop) return c.json({ error: stop }, 503);
  if (parsed.data.intent === 'add') {
    const graph = await getLifeGraph(c.env, user.accessToken, user.id);
    const live = graph.connections.filter((item) => item.kind === parsed.data.kind && item.provider !== 'device' && item.status !== 'disconnected' && !item.pausedAt);
    if (live.length > 0 && !hasMultiAccount(graph.entitlement)) return multiAccountRefusal(c);
  }
  // Mail gives only subscription alerts today, on Executive Suite and Autopilot. Nobody else is
  // asked for their mail; an inbox already connected can still be reconnected.
  if (parsed.data.kind === 'email') {
    const graph = await getLifeGraph(c.env, user.accessToken, user.id);
    if (!suiteEntitled(graph.entitlement) && !graph.connections.some((item) => item.kind === 'email' && item.status !== 'disconnected') && !await mailReadEnabled(c.env, user.accessToken)) {
      return c.json({ error: 'mail_needs_executive_suite' }, 403);
    }
  }
  const { provider, kind, access, client } = parsed.data;
  return c.json(await startConnectorFlow(c.env, user.id, provider, kind, access, client), 200, { 'cache-control': 'no-store' });
});

// The provider's redirect carries no APM session, so it links nothing (finding 5): it parks the
// code and hands a one-time secret to the client that finished consent.
app.get('/v1/oauth/:provider/callback', (c) => {
  const provider = providerSchema.safeParse(c.req.param('provider'));
  if (!provider.success) return c.notFound();
  return connectorCallback(c.env, provider.data, new URL(c.req.url));
});

// The link is made here, for the signed-in user who started the flow, and no one else.
app.post('/v1/connections/oauth/complete', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ state: z.string().max(64), handoff: z.string().max(128) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  const done = await completeConnectorFlow(c.env, user.id, parsed.data);
  if (!done.ok) return c.json({ error: done.error }, done.status, { 'cache-control': 'no-store' });
  await audit(c.env, user.accessToken, user.id, 'integration.connected', { provider: done.provider, kind: done.kind }, 'integration_connection', done.connectionId);
  return c.json({ connectionId: done.connectionId }, 200, { 'cache-control': 'no-store' });
});

app.get('/v1/connections/oauth/result/:state', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const state = z.uuid().safeParse(c.req.param('state'));
  if (!state.success) return c.json({ error: 'invalid_request' }, 400);
  const result = await connectorFlowResult(c.env, user.id, state.data);
  return c.json(result, 200, { 'cache-control': 'no-store' });
});

app.post('/v1/calendar/device/sync', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ from: z.string().datetime(), to: z.string().datetime(), events: z.array(deviceCalendarEventSchema).max(5000)
    // Every occurrence needs its own id (a recurring EventKit event repeats its eventIdentifier).
    .refine((events) => new Set(events.map((event) => event.externalEventId)).size === events.length, { message: 'duplicate externalEventId' }) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  const result = await syncDeviceCalendar({ env: c.env, accessToken: user.accessToken, userId: user.id, ...parsed.data });
  await recordAnalyticsEvent(c.env, user.accessToken, user.id, 'calendar_synced', { provider: 'device', count: result.count });
  return c.json({ ...result, ...(await buildUserState(c.env, user.accessToken, user.id)) });
});

// "Remove phone calendar events" and unticking a calendar (issue #82): the phone's events
// have no connection to disconnect, so this is how they leave our server without deleting the
// account. Empty body: every stored phone event goes. keepCalendarIds: only those stay.
app.post('/v1/calendar/device/clear', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ keepCalendarIds: z.array(z.string().min(1).max(500)).max(500).optional() }).strict()
    .safeParse(await c.req.text().then((text) => (text.trim() ? JSON.parse(text) : {})).catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  await clearDeviceCalendar({ env: c.env, accessToken: user.accessToken, keepCalendarIds: parsed.data.keepCalendarIds });
  return c.json({ ok: true });
});

app.post('/v1/calendar/connections/:id/sync', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  let result: Awaited<ReturnType<typeof syncCloudCalendar>>;
  try { result = await syncCloudCalendar({ env: c.env, accessToken: user.accessToken, userId: user.id, connectionId: c.req.param('id') }); }
  catch (error) { return connectionFailure(c, error); }
  await recordAnalyticsEvent(c.env, user.accessToken, user.id, 'calendar_synced', { provider: result.provider, count: result.count });
  return c.json({ ...result, ...(await buildUserState(c.env, user.accessToken, user.id)) });
});

app.post('/v1/email/connections/:id/sync', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  if (!(await paidRouteAllowed(c.env, user.id))) return c.json(PAID_RATE_LIMITED, 429);
  const parsed = z.object({ maxMessages: z.number().int().min(1).max(50).optional() }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  let result: Awaited<ReturnType<typeof syncEmailSignals>>;
  try { result = await syncEmailSignals({ env: c.env, accessToken: user.accessToken, userId: user.id, connectionId: c.req.param('id'), maxMessages: parsed.data.maxMessages }); }
  catch (error) {
    if (error instanceof PaidCallRefused) return c.json(paidRefusal(error.reason), 429);
    return connectionFailure(c, error);
  }
  await recordAnalyticsEvent(c.env, user.accessToken, user.id, 'email_synced', { provider: result.provider, messagesProcessed: result.messagesProcessed, signalsStored: result.signalsStored });
  return c.json({ ...result, ...(await buildUserState(c.env, user.accessToken, user.id)) });
});

// Account management (0065). Each is a governed RPC: ownership, the plan limit and the
// audit event are checked in the database. Disconnect works on every plan.
const connectionIdSchema = z.string().uuid();
app.patch('/v1/connections/:id', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const id = connectionIdSchema.safeParse(c.req.param('id'));
  const parsed = z.object({ label: z.string().trim().min(1).max(40).regex(/^[^\p{Cc}]+$/u).nullable() }).strict().safeParse(await c.req.json().catch(() => null));
  if (!id.success || !parsed.success) return c.json({ error: 'invalid_request' }, 400);
  try { await supabaseRest(c.env, user.accessToken, '/rest/v1/rpc/apm_connection_set_label', { method: 'POST', body: JSON.stringify({ p_connection_id: id.data, p_label: parsed.data.label }) }); }
  catch (error) { return connectionFailure(c, error); }
  return c.json(await buildUserState(c.env, user.accessToken, user.id));
});
for (const [path, fn] of [['primary', 'apm_connection_set_primary'], ['reactivate', 'apm_connection_reactivate'], ['disconnect', 'apm_connection_disconnect']] as const) {
  app.post(`/v1/connections/:id/${path}`, async (c) => {
    const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
    const id = connectionIdSchema.safeParse(c.req.param('id'));
    if (!id.success) return c.json({ error: 'invalid_request' }, 400);
    try { await supabaseRest(c.env, user.accessToken, `/rest/v1/rpc/${fn}`, { method: 'POST', body: JSON.stringify({ p_connection_id: id.data }) }); }
    catch (error) { return connectionFailure(c, error); }
    return c.json(await buildUserState(c.env, user.accessToken, user.id));
  });
}

app.put('/v1/permissions/:domain/:actionType', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const domain = z.enum(['calendar','email','routine','life_graph','purchase','notification','connector','appointment','subscription']).safeParse(c.req.param('domain'));
  const parsed = z.object({ autonomyLevel: z.union([z.literal(0),z.literal(1),z.literal(2),z.literal(3),z.literal(4),z.literal(5)]), constraints: z.record(z.string(), z.unknown()).optional(), enabled: z.boolean().optional() }).safeParse(await c.req.json().catch(() => null));
  if (!domain.success || !parsed.success) return c.json({ error: 'invalid_request' }, 400);

  const { graph } = await buildUserState(c.env, user.accessToken, user.id);
  const entitlement = graph.entitlement;
  const ceiling = entitlement && entitlementIsUsable(entitlement)
    ? maxAutonomyForPlan(entitlement.plan, domain.data as ActionDomain)
    : 0;

  const requestedLevel = parsed.data.enabled === false ? 0 : parsed.data.autonomyLevel;
  if (requestedLevel > ceiling) {
    return c.json({
      error: 'plan_autonomy_ceiling',
      currentPlan: entitlement?.plan === 'household' ? 'autopilot' : entitlement?.plan ?? 'beta',
      requestedLevel,
      maxAutonomyLevel: ceiling,
      maxAutonomyLabel: autonomyLabels[ceiling],
    }, 403);
  }

  let permission;
  try {
    permission = await upsertPermission(c.env, user.accessToken, user.id, { domain: domain.data, actionType: c.req.param('actionType'), autonomyLevel: requestedLevel as AutonomyLevel, constraints: parsed.data.constraints, enabled: requestedLevel > 0 && parsed.data.enabled !== false });
  } catch (error) {
    const body = JSON.stringify((error as { body?: unknown })?.body ?? '');
    if (/permission_above_plan_ceiling/.test(body)) return c.json({ error: 'plan_autonomy_ceiling', requestedLevel, maxAutonomyLevel: ceiling, maxAutonomyLabel: autonomyLabels[ceiling] }, 403);
    if (/permission_invalid_request/.test(body)) return c.json({ error: 'invalid_request' }, 400);
    throw error;
  }
  // Audited inside apm_set_permission (0064), in the same transaction as the write.
  return c.json({ permission });
});

app.post('/v1/actions/prepare', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ domain: z.enum(['calendar','email','routine','life_graph','notification','connector']), actionType: z.string().min(3).max(120), payload: z.record(z.string(), z.unknown()), reason: z.string().min(3).max(1000), idempotencyKey: z.string().min(8).max(200) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success || parsed.data.idempotencyKey.startsWith(SUITE_PROPOSAL_PREFIX) || 'suiteProposal' in parsed.data.payload) return c.json({ error: 'invalid_request' }, 400);
  const { graph } = await buildUserState(c.env, user.accessToken, user.id);
  const permission = graph.permissions.find((p) => p.domain === parsed.data.domain && p.actionType === parsed.data.actionType && p.enabled);
  try {
    // Idempotent on the key: a retry returns the stored action unchanged (and is never reset).
    const { action, replayed } = await prepareAction({ env: c.env, accessToken: user.accessToken, userId: user.id, ...parsed.data, permission, entitlement: graph.entitlement });
    return c.json({ action, replayed }, replayed ? 200 : 201);
  } catch (error) {
    if (error instanceof ConnectorStop) return c.json({ error: 'connection_needs_reauth' }, 409);
    const mapped = actionErrorResponse(error);
    if (mapped) return c.json({ error: mapped.error }, mapped.status);
    throw error;
  }
});

app.post('/v1/actions/:id/approve', bodyLimit({ maxSize: 8192 }), async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const { graph } = await buildUserState(c.env, user.accessToken, user.id);
  const action = graph.actions.find((candidate) => candidate.id === c.req.param('id'));
  if (!action) return c.json({ error: 'not_found' }, 404);
  if (action.status !== 'prepared' && action.status !== 'approved') return c.json({ error: 'invalid_action_state' }, 409);
  // An Autopilot stop (payment asked / no emailed route) is the user's to finish; approval never executes it.
  if (action.payload && typeof action.payload === 'object' && 'stoppedReason' in action.payload) return c.json({ error: 'needs_user' }, 409);
  const raw = await c.req.text();
  const edit = z.object({ body: replyBody.optional() }).strict().safeParse(raw ? (() => {
    try { return JSON.parse(raw); } catch { return null; }
  })() : {});
  if (!edit.success || (edit.data.body !== undefined && action.payload.suiteProposal !== 'reply')) return c.json({ error: 'invalid_request' }, 400);
  const connectorInput = { env: c.env, accessToken: user.accessToken, userId: user.id };
  const permission = graph.permissions.find((p) => p.domain === action.domain && p.actionType === action.actionType && p.enabled);
  try {
    // The claim is atomic in the database: of two concurrent approvals only one executes.
    const executed = action.idempotencyKey.startsWith(SUITE_PROPOSAL_PREFIX)
      ? await approveSuiteProposal(action, graph, connectorInput, undefined, edit.data.body)
      : await approveAndMaybeExecuteAction({ ...connectorInput, action: action as ActionRecord, permission, entitlement: graph.entitlement });
    return c.json({ action: executed });
  } catch (error) {
    if (error instanceof ConnectorStop) return c.json({ error: 'connection_needs_reauth' }, 409);
    const mapped = actionErrorResponse(error);
    if (mapped) return c.json({ error: mapped.error }, mapped.status);
    throw error;
  }
});

app.post('/v1/actions/:id/undo', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const graph = await getLifeGraph(c.env, user.accessToken, user.id);
  const action = graph.actions.find((item) => item.id === c.req.param('id')
    && /^(?:autopilot:)?suite:(?:calendar_fix|clear_day):/.test(item.idempotencyKey));
  if (!action) return c.json({ error: 'not_found' }, 404);
  if (action.status !== 'verified') return c.json({ error: 'invalid_action_state' }, 409);
  try {
    // An Autopilot move is undone through its execution: the ledger target, checked against the live event.
    if (action.idempotencyKey.startsWith('autopilot:')) {
      const executionId = await serviceRpc<string | null>(c.env, 'apm_service_autopilot_execution_for_action', { p_user_id: user.id, p_action_id: action.id });
      if (!executionId) return c.json({ error: 'not_found' }, 404);
      await undoStandingExecution({ env: c.env, accessToken: user.accessToken, userId: user.id, executionId, graph });
      return c.json({ undone: true });
    }
    await executeSuiteCalendarMove(action.payload, graph, { env: c.env, accessToken: user.accessToken, userId: user.id }, new Date(), true);
    await serviceRpc(c.env, 'apm_service_record_suite_undo', { p_user_id: user.id, p_action_id: action.id });
    return c.json({ undone: true });
  } catch (error) {
    if (error instanceof ConnectorStop) return c.json({ error: 'connection_needs_reauth' }, 409);
    const mapped = actionErrorResponse(error) ?? autopilotErrorResponse(error);
    if (mapped) return c.json({ error: mapped.error }, mapped.status);
    throw error;
  }
});

app.post('/v1/actions/:id/reject', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const id = z.uuid().safeParse(c.req.param('id'));
  if (!id.success) return c.json({ error: 'invalid_request' }, 400);
  try {
    await serviceRpc(c.env, 'apm_service_reject_suite_proposal', { p_user_id: user.id, p_action_id: id.data });
    return c.json({ rejected: true });
  } catch (error) {
    if (error instanceof ConnectorStop) return c.json({ error: 'connection_needs_reauth' }, 409);
    const mapped = actionErrorResponse(error);
    if (mapped) return c.json({ error: mapped.error }, mapped.status);
    throw error;
  }
});

app.get('/v1/calendar/flexible-events', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  return c.json({ eventIds: await movableEventIds({ env: c.env, userId: user.id }, false) });
});

async function autopilotContext(env: ApiEnv, accessToken: string, userId: string) {
  const graph = await getLifeGraph(env, accessToken, userId);
  const entitled = hasAutopilotAccess(graph.entitlement);
  const state = await getAutopilotState(env, accessToken, userId, entitled);
  return { graph, entitled, state };
}

function autopilotResponse(state: Awaited<ReturnType<typeof getAutopilotState>>, graph: Awaited<ReturnType<typeof getLifeGraph>>, emailActions: boolean) {
  return {
    autopilot: state,
    permissions: Object.values(standingActionClasses).map((policy) => {
      const permission = graph.permissions.find((p) => p.domain === policy.domain && p.actionType === policy.actionType);
      return { actionClass: policy.actionClass, domain: policy.domain, autonomyLevel: permission?.enabled ? permission.autonomyLevel : 0 };
    }),
    // Email actions off: not offered. A rule she already wrote stays listed, so she can revoke it.
    supported: Object.values(standingActionClasses).flatMap((policy) => {
      if (policy.connector !== 'email' || emailActions) return [policy];
      return state.rules.some((rule) => rule.actionClass === policy.actionClass && rule.status !== 'revoked') ? [{ ...policy, available: false }] : [];
    }),
    neverStanding: forbiddenStandingActions,
  };
}

function autopilotFailure(c: any, error: unknown) {
  const mapped = autopilotErrorResponse(error);
  if (!mapped) throw error;
  return c.json(mapped.reason ? { error: mapped.error, reason: mapped.reason } : { error: mapped.error }, mapped.status);
}

app.get('/v1/autopilot', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const { graph, state } = await autopilotContext(c.env, user.accessToken, user.id);
  return c.json(autopilotResponse(state, graph, emailActionsEnabled(c.env)));
});

app.post('/v1/autopilot/rules', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const body = await c.req.json().catch(() => null);
  const parsed = autopilotGrantSchema.safeParse(body);
  // The account the rule acts on (0065); omitted = the primary account of its kind.
  const account = z.object({ connectionId: z.string().uuid().optional() }).safeParse(body ?? {});
  if (!parsed.success || !account.success) return c.json({ error: 'invalid_request' }, 400);
  const problems = validateStandingConstraints(parsed.data.actionClass, parsed.data.constraints as Record<string, unknown>);
  if (problems.length) return c.json({ error: 'invalid_constraints', problems }, 400);
  const graph = await getLifeGraph(c.env, user.accessToken, user.id);
  if (!hasAutopilotAccess(graph.entitlement)) return c.json({ error: 'autopilot_required' }, 403);
  try {
    const rule = await grantAutopilotRule(c.env, user.accessToken, { ...parsed.data, connectionId: account.data.connectionId });
    await recordAnalyticsEvent(c.env, user.accessToken, user.id, 'autopilot_rule_granted', { actionClass: rule.actionClass });
    return c.json({ rule }, 201);
  } catch (error) { return autopilotFailure(c, error); }
});

app.patch('/v1/autopilot/rules/:id', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = autopilotUpdateSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  const { entitled, state } = await autopilotContext(c.env, user.accessToken, user.id);
  if (!entitled) return c.json({ error: 'autopilot_required' }, 403);
  const rule = state.rules.find((candidate) => candidate.id === c.req.param('id'));
  if (!rule) return c.json({ error: 'not_found' }, 404);
  if (parsed.data.constraints) {
    const problems = validateStandingConstraints(rule.actionClass, parsed.data.constraints);
    if (problems.length) return c.json({ error: 'invalid_constraints', problems }, 400);
  }
  try {
    return c.json({ rule: await updateAutopilotRule(c.env, user.accessToken, rule.id, parsed.data as { expectedVersion: number; constraints?: any; expiresAt?: string }) });
  } catch (error) { return autopilotFailure(c, error); }
});

for (const [path, status] of [['pause', 'paused'], ['resume', 'active']] as const) {
  app.post(`/v1/autopilot/rules/:id/${path}`, async (c) => {
    const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
    const parsed = autopilotVersionSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
    // Pausing is owner-only in the database and never needs the entitlement.
    try {
      return c.json({ rule: await setAutopilotRuleStatus(c.env, user.accessToken, c.req.param('id'), status, parsed.data.expectedVersion) });
    } catch (error) { return autopilotFailure(c, error); }
  });
}

app.post('/v1/autopilot/rules/:id/revoke', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ reason: z.string().trim().max(300).optional() }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  try {
    return c.json({ rule: await revokeAutopilotRule(c.env, user.accessToken, c.req.param('id'), parsed.data.reason) });
  } catch (error) { return autopilotFailure(c, error); }
});

app.put('/v1/autopilot/pause', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ paused: z.boolean() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  try {
    return c.json(await setAutopilotMasterPause(c.env, user.accessToken, parsed.data.paused));
  } catch (error) { return autopilotFailure(c, error); }
});

app.post('/v1/autopilot/rules/:id/run', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const body = await c.req.json().catch(() => null);
  const base = z.object({ ...autopilotRunBaseSchema, payload: z.record(z.string(), z.unknown()) }).safeParse(body);
  if (!base.success) return c.json({ error: 'invalid_request' }, 400);
  const { graph, entitled, state } = await autopilotContext(c.env, user.accessToken, user.id);
  if (!entitled) return c.json({ error: 'autopilot_required' }, 403);
  const rule = state.rules.find((candidate) => candidate.id === c.req.param('id'));
  if (!rule) return c.json({ error: 'not_found' }, 404);
  const payload = autopilotRunPayloadSchemas[rule.actionClass].safeParse(base.data.payload);
  if (!payload.success) return c.json({ error: 'invalid_request' }, 400);
  const policy = standingActionClasses[rule.actionClass];
  const permission = graph.permissions.find((p) => p.domain === policy.domain && p.actionType === policy.actionType && p.enabled);
  try {
    const result = await runStandingRule({
      env: c.env, accessToken: user.accessToken, userId: user.id, rule, state, permission, entitlement: graph.entitlement,
      idempotencyKey: base.data.idempotencyKey, reason: base.data.reason, payload: payload.data, graph,
    });
    if (!result.replayed) {
      await recordAnalyticsEvent(c.env, user.accessToken, user.id, result.stopped ? 'autopilot_stopped' : 'autopilot_executed', { actionClass: rule.actionClass });
    }
    return c.json(result, result.replayed ? 200 : result.stopped ? 202 : 201);
  } catch (error) { return autopilotFailure(c, error); }
});

app.post('/v1/autopilot/executions/:id/undo', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  try {
    const graph = await getLifeGraph(c.env, user.accessToken, user.id);
    const execution = await undoStandingExecution({ env: c.env, accessToken: user.accessToken, userId: user.id, executionId: c.req.param('id'), graph });
    return c.json({ execution });
  } catch (error) { return autopilotFailure(c, error); }
});

// The daily done-list: what Autopilot did today (user's local day unless ?day=),
// each with Undo or a clear "can't undo". Owner-only, so it survives downgrade.
app.get('/v1/autopilot/done', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const requested = c.req.query('day');
  if (requested !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(requested)) return c.json({ error: 'invalid_request' }, 400);
  const graph = requested ? undefined : await getLifeGraph(c.env, user.accessToken, user.id);
  const day = requested ?? localMoment(new Date(), graph?.identity.timezone || 'UTC').date;
  try {
    return c.json({ day, items: await getAutopilotDoneList(c.env, user.accessToken, day) });
  } catch (error) { return autopilotFailure(c, error); }
});

app.put('/v1/autopilot/flexible-events/:eventId', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ flexible: z.boolean() }).safeParse(await c.req.json().catch(() => null));
  const eventId = z.string().uuid().safeParse(c.req.param('eventId'));
  if (!parsed.success || !eventId.success) return c.json({ error: 'invalid_request' }, 400);
  try {
    return c.json(await setAutopilotEventFlexible(c.env, user.accessToken, eventId.data, parsed.data.flexible));
  } catch (error) { return autopilotFailure(c, error); }
});

app.get('/v1/privacy/autopilot', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  return c.json(await getAutopilotExportState(c.env, user.accessToken));
});

app.post('/v1/push/register', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ expoPushToken: z.string().min(10).max(500), deviceId: z.string().max(300).optional(), platform: z.enum(['ios','android','web']).optional() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  try { await registerPushSubscription(c.env, user.accessToken, user.id, parsed.data); }
  catch (error) { if (error instanceof Error && error.message === 'service_unavailable') return c.json({ error: 'service_unavailable' }, 503); throw error; }
  return c.json({ ok: true });
});

app.post('/v1/push/unregister', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ expoPushToken: z.string().min(10).max(500) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  await unregisterPushSubscription(c.env, user.accessToken, user.id, parsed.data.expoPushToken);
  return c.json({ ok: true });
});

app.post('/v1/push/evaluate', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const { graph, mode } = await buildUserState(c.env, user.accessToken, user.id);
  const hold = workPushHold(graph, mode, new Date());
  return c.json(await notifyRadarItems({ env: c.env, accessToken: user.accessToken, userId: user.id, radarItems: graph.radarItems, timezone: graph.identity.timezone, ...(hold ? { hold } : {}) }));
});

const hhmmSchema = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/);
app.get('/v1/notifications/preferences', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const rows = await supabaseRest<Array<Record<string, unknown>>>(c.env, user.accessToken, `/rest/v1/notification_preferences?user_id=eq.${encodeURIComponent(user.id)}&select=enabled,quiet_hours,lock_screen_detail,minimum_severity,morning_push_enabled,wake_time&limit=1`);
  return c.json({ preferences: rows[0] ?? null });
});
app.put('/v1/notifications/preferences', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({
    enabled: z.boolean().optional(),
    morningPushEnabled: z.boolean().optional(),
    wakeTime: hhmmSchema.optional(),
    lockScreenDetail: z.enum(['minimal', 'normal']).optional(),
    quietHours: z.union([z.object({ start: hhmmSchema, end: hhmmSchema }), z.object({})]).optional(),
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  const patch: Record<string, unknown> = { user_id: user.id, updated_at: new Date().toISOString() };
  if (parsed.data.enabled !== undefined) patch.enabled = parsed.data.enabled;
  if (parsed.data.morningPushEnabled !== undefined) patch.morning_push_enabled = parsed.data.morningPushEnabled;
  if (parsed.data.wakeTime) patch.wake_time = parsed.data.wakeTime;
  if (parsed.data.lockScreenDetail) patch.lock_screen_detail = parsed.data.lockScreenDetail;
  if (parsed.data.quietHours) patch.quiet_hours = parsed.data.quietHours;
  const rows = await supabaseRest<Array<Record<string, unknown>>>(c.env, user.accessToken, '/rest/v1/notification_preferences?on_conflict=user_id&select=enabled,quiet_hours,lock_screen_detail,minimum_severity,morning_push_enabled,wake_time', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify([patch]),
  });
  await audit(c.env, user.accessToken, user.id, 'notification_preferences.updated', { fields: Object.keys(patch).filter((key) => key !== 'user_id' && key !== 'updated_at') }, 'notification_preferences', user.id);
  return c.json({ preferences: rows[0] ?? null });
});

app.get('/v1/trust/model-routes', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  return c.json({ routes: await listModelRoutes(c.env, user.accessToken) });
});
app.get('/v1/trust/media-providers', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  return c.json({ providers: await listMediaProviderPolicies(c.env, user.accessToken) });
});
app.get('/v1/trust/activity', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  // A malformed limit falls back to the default instead of a NaN that PostgREST rejects.
  const limit = z.coerce.number().int().min(1).max(250).catch(100).parse(c.req.query('limit') ?? 100);
  return c.json({ events: await getAuditEvents(c.env, user.accessToken, user.id, limit) });
});

app.get('/v1/privacy/life-os', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  return c.json(await getLifeOsExportState(c.env, user.accessToken, user.id));
});

app.post('/v1/privacy/export', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const job = await requestDataRightsJob(c.env, user.accessToken, user.id, 'export');
  const state = await buildUserState(c.env, user.accessToken, user.id);
  const retainedLifeOs = await getLifeOsExportState(c.env, user.accessToken, user.id);
  const lifeGraph = {
    ...state.graph,
    lifeRelationships: retainedLifeOs.lifeRelationships,
    lifeAdminItems: retainedLifeOs.lifeAdminItems,
  };
  const autopilot = await getAutopilotExportState(c.env, user.accessToken);
  const dailyLoop = await getDailyLoopExportState(c.env, user.accessToken);
  // The complete record: every registered user-owned table, every row (coaching
  // transcripts, notifications, attempts, usage…). The views above are convenience.
  const tables = await getDataRightsExport(c.env, user.accessToken);
  const activity = tables.audit_events ?? [];
  await completeDataExportJob(c.env, user.id, job.id);
  return c.json({ job: { ...job, status: 'complete' }, export: { generatedAt: new Date().toISOString(), tables, lifeGraph, autopilot, dailyLoop, activity } });
});
app.post('/v1/privacy/delete', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ confirmation: z.literal('DELETE') }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'confirmation_required' }, 400);
  // Audited in the database (0043). The cron's erasure processor (dataRights.ts) revokes
  // connectors, purges, deletes the auth identity and records the erasure receipt.
  const job = await requestDataRightsJob(c.env, user.accessToken, user.id, 'delete');
  return c.json({ job, status: job.status, note: 'Your account and data are deleted by the server within 24 hours; you will be signed out.' }, 202);
});

app.get('/v1/households', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  return c.json({ error: 'household_waitlist_only', message: 'Household OS is not active yet. Use the Household interest list instead.' }, 409);
});
app.post('/v1/households', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  return c.json({ error: 'household_waitlist_only', message: 'Household OS is not active yet. Joining the interest list does not grant Household access.' }, 409);
});
app.post('/v1/households/:id/items', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  return c.json({ error: 'household_waitlist_only', message: 'Household OS is not active yet.' }, 409);
});

app.post('/v1/analytics/event', async (c) => {
  const user = await requireUser(c); if (!user) return c.json({ error: 'unauthorized' }, 401);
  const parsed = z.object({ eventName: z.enum([...CLIENT_ANALYTICS_EVENT_NAMES, ...INTAKE_ANALYTICS_EVENTS]), properties: z.record(z.string(), z.union([z.string(),z.number(),z.boolean(),z.null()])).optional() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'invalid_request' }, 400);
  const eventName = parsed.data.eventName;
  // First-run drop-off events carry ids and timings only, never answer content (docs/34 §6.1): refused, not trimmed.
  if ((INTAKE_ANALYTICS_EVENTS as readonly string[]).includes(eventName)) {
    if (intakeAnalyticsProblem(parsed.data.properties ?? {})) return c.json({ error: 'invalid_request', message: 'Intake analytics carry ids and timings only.' }, 400);
    await recordAnalyticsEvent(c.env, user.accessToken, user.id, eventName, parsed.data.properties ?? {});
    return c.json({ ok: true });
  }
  // Per-event allow-list: no free text from the client ever reaches analytics_events.
  await recordAnalyticsEvent(c.env, user.accessToken, user.id, eventName, sanitizeAnalyticsProperties(eventName as (typeof CLIENT_ANALYTICS_EVENT_NAMES)[number], parsed.data.properties ?? {}));
  return c.json({ ok: true });
});

app.onError((error, c) => {
  if (error instanceof AccountStopped) return c.json(accountStoppedBody(error.stop), 403);
  if (error instanceof AccountStopUnknown) return c.json(STOP_UNKNOWN_BODY, 503);
  if (error instanceof AgeConfirmationRequired) return c.json(AGE_REQUIRED_BODY, 403);
  const requestId = c.res.headers.get('x-request-id') ?? 'unknown';
  console.error('APM API error', { requestId, name: error.name, message: error.message });
  return c.json({ error: 'internal_error', requestId }, 500);
});

export default app;
