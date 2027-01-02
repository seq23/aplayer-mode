import type {
  ActionRecord,
  AutopilotActionClass,
  AutopilotDoneItem,
  AutopilotExecution,
  AutopilotRule,
  AutopilotRuleConstraints,
  AutopilotState,
  AutonomyLevel,
  DailyPlan,
  CoachingInterviewContext,
  LifeAdminItem,
  LifeAdminKind,
  LifeAdminRecurrence,
  LifeGraphSnapshot,
  LifeRelationship,
  OperatingModeKey,
  Permission,
  AreaKey,
  ActiveTrackKey,
  SalesBuyerSignalType,
  SalesEvidenceSourceKind,
  SalesOpportunity,
  SalesOpportunityStatus,
  SalesRelationshipKind,
} from '@apm/domain';
import type {
  DailyAgenda,
  DebriefPromisesCheck,
  DebriefQuarterCheck,
  DebriefTeamNote,
  IntakeInstallPayload,
  InterviewField,
  NextSaleView,
  OnePagePlan,
  YearPlanInput,
} from '@apm/planning';
import type { BillingChannel, BillingPeriod, CoachAccessTier, CoachBillingPlan, CoachPersonaAvailability, CoachPersonaId, CoachSessionDisclosure, coachPlanCatalog, LiveCallPurpose } from '@apm/policy';
import { ApiError, networkError } from './errors';
import { PREVIEW } from '../preview/flag';
import { previewRequest } from '../preview/server';

/** The first-run install payload (packages/planning toInstallPayload). */
export type ApiIntakeInstallInput = IntakeInstallPayload;


export interface ModeDefinitionView { key: OperatingModeKey; name: string; purpose: string; rules: string[]; exitProtocol: string; todayEffect: string }
export interface ModeStateView {
  mode: OperatingModeKey;
  startedAt?: string;
  endsAt?: string;
  focus?: string;
  recoveryLockedUntil?: string;
  resume?: { mode: OperatingModeKey; endsAt?: string; focus?: string };
  definition: ModeDefinitionView;
  recoveryLocked: boolean;
  canExit: boolean;
  todayEffect?: { mode: OperatingModeKey; summary: string; heldBlocks: Array<{ id: string; title: string }>; heldUntil?: string };
}
/** The BHPC daily loop for the user's local today (services/api/src/dailyLoop.ts). */
export interface TodayLoopView {
  date: string;
  agenda: DailyAgenda;
  dayState: { state: 'normal' | 'recovery' | 'missed_yesterday'; reason: string };
  locked: boolean;
  checkedIn: boolean;
  closed: boolean;
  dayStart: 'guided' | 'hard';
  day?: { mood?: number; verdict?: 'full_day' | 'mvd' | 'miss'; computedVerdict?: 'full_day' | 'mvd' | 'miss'; carryForward?: string; insight?: string; note?: string; replans: Array<{ reason: string; detail?: string; at: string }> };
  continuity: Array<{ day: string; verdict?: 'full_day' | 'mvd' | 'miss'; symbol: string }>;
  showContinuity: boolean;
  closePreview: { pillarReview: PillarReviewInput[]; computedVerdict: 'full_day' | 'mvd' | 'miss'; evidence: string[] };
  phase?: 'first_hour' | 'executing';
  redacted: boolean;
  drift: { drifting: boolean; daysAway: number; acknowledged: boolean; message?: string };
  firstWeek?: { day: number; objective: string; success: string; loop: string; rules: string[]; locked: boolean };
  coachingCheckIn: { due: boolean; afterDays: number; daysSince: number; message?: string };
  weeklyReview: { due: boolean; weekStart: string; reviewDay: string };
  bodyReferral?: { since: string; source?: string };
}
export interface WeeklyDebriefView {
  weekStart: string;
  weekEnd: string;
  executionScore: { counted: number; fullDays: number; mvdDays: number; misses: number; unclosed: number; of: number; percent: number };
  foregroundFocus: { label?: string; daysWithForegroundDone: number; of: number };
  friction: string[];
  trackSignals: Array<{ code: string; message: string }>;
  diary: Array<{ kind: string; body: string; localDay: string }>;
  diaryQuestion: string;
  executiveReview: { open: string; close: string };
  adjustmentPrompt: string;
  /** APM's proposed one adjustment, from the week's misses (older servers omit it). */
  suggestedAdjustment?: { text: string; reason: string };
  /** Part 2B: promises check (older reviews/servers may omit it). */
  promisesCheck?: DebriefPromisesCheck;
  /** Part 2B: quarter check against latest active year plan (older reviews/servers may omit it). */
  quarterCheck?: DebriefQuarterCheck;
  /** Part 2D: weekly team note with private member estimates (older reviews/servers may omit it). */
  teamNote?: DebriefTeamNote;
  /** Optimistic concurrency version of this week's saved review (0 if not saved yet). */
  reviewVersion?: number;
  savedAdjustment?: string;
}

export interface DebriefSafetyStopResponse {
  safetyStop: true;
  safety: {
    level: 'crisis' | 'medical';
    signals: string[];
    message: string;
    resources: Array<{ label: string; detail: string; action?: { kind: 'call' | 'text' | 'url'; value: string } }>;
  };
  disclosure?: string;
}
export type OsChangeInput =
  | { field: 'morning_sequence' | 'hard_boundaries' | 'non_negotiables' | 'core_values'; value: string[] }
  | { field: 'coaching_firmness'; value: 'gentle' | 'direct' | 'high_pressure' }
  | { field: 'day_start'; value: 'guided' | 'hard' }
  | { field: 'coaching_reminder_days'; value: number }
  | { field: 'show_seven_day_snapshot'; value: boolean }
  | { field: 'review_day' | 'recovery_day'; value: string }
  | { field: 'north_star'; value: string }
  | { field: 'pillar'; value: { name: AreaKey; critical: boolean; minimumFloor?: string } }
  | { field: 'tracks'; value: ActiveTrackKey[] }
  | { field: 'track_settings'; value: { hardStop?: string; homeTouchpoint?: string; movementFloor?: string; bufferMonths?: number; bufferTarget?: number; highInterestDebt?: boolean; debtOrder?: string[] } };
export interface PillarReviewInput { pillar: AreaKey; score: 'hit' | 'partial' | 'miss'; completed?: string }
export interface NotificationPreferences {
  enabled: boolean;
  morning_push_enabled: boolean;
  wake_time: string;
  lock_screen_detail: 'minimal' | 'normal';
  quiet_hours: { start?: string; end?: string };
  minimum_severity: string;
}
export interface TodayState { graph: LifeGraphSnapshot; plan: DailyPlan; mode?: ModeStateView; today?: TodayLoopView }
export type ReplanReason = 'external_change' | 'safety' | 'permission' | 'mood' | 'discomfort';
export interface NewGoalInput { title: string; outcome?: string; pillar?: AreaKey; targetDate?: string }
export interface CreatedGoalState extends TodayState {
  goalId: string;
  arbitration: { winnerId?: string; ranked: Array<{ id: string; score: number }> } | null;
  recommendedForegroundGoalId: string | null;
}

export type ModeChangeRequest =
  | { action: 'exit' }
  | { action?: 'enter'; mode: 'standard' | 'high_pressure' | 'executive_review' | 'recovery' }
  | { action?: 'enter'; mode: 'sprint'; days: number }
  | { action?: 'enter'; mode: 'deep_work'; minutes: number; focus: string };

export type CoachChoice = 'close_and_launch' | 'go_deeper' | 'sequence_done' | 'stay_in_block' | 'end_block_early' | 'im_safe' | 'need_help_now' | 'open_today' | 'end_session';
export interface CoachPromptView { kind: 'question' | 'choice' | 'confirm'; text: string; options: Array<{ id: CoachChoice; label: string }> }
export interface CoachReplyView {
  confirmedContext?: Array<{ field: InterviewField; value: string }>;
  sessionId: string;
  mode: OperatingModeKey;
  phase: 'exploring' | 'closure_offered' | 'morning_sequence' | 'closed' | 'safety_stop';
  /** The account said it is under 18: coaching has stopped; only help, the age words and deletion remain. */
  adultsOnly?: boolean;
  step: string;
  engine: 'scripted' | 'model' | 'safety_check';
  /** Set when the check that read the words was the under-18 one. */
  ageCheck?: boolean;
  /** A model was asked, even if its answer was not used: the scripted label then never says no model saw the words. */
  modelSaw?: boolean;
  reply: string;
  /** The stored assistant turn, so the person can report this exact reply (App Review 1.2 / docs/35). */
  turnId?: string;
  prompt: CoachPromptView;
  nextMove?: string;
  morningSequence?: string[];
  review?: { opening: string; items: Array<{ area: string; text: string }>; closing: string; directive: string };
  safety?: { level: 'crisis' | 'medical' | 'therapy_scope' | 'none'; resources: Array<{ label: string; detail: string; action?: { kind: 'call' | 'text' | 'url'; value: string } }> };
  boundaryNote?: string;
  trackChallenges: string[];
  modeState?: ModeStateView;
  /** Present when the turn changed the mode: the rebuilt server Today state. */
  today?: TodayState;
  /** Active Virtual AI Coach persona for this reply (when entitled). */
  personaId?: CoachPersonaId;
  /** Required R-PRF-02 AI persona disclosure line. */
  aiDisclosureLine?: string;
  /** First reply of every new chat: AI coach, not a therapist or clinician, and 988 (the mindset line in Recovery). */
  disclosure?: CoachSessionDisclosure;
  /** Relative Worker path to stream Layer 2 voice-note MP3 when voiceNote: true. */
  voiceNoteUrl?: string | null;
}

export interface ProductPlanCard {
  plan: 'beta' | 'chief_of_staff' | 'life_os' | 'autopilot' | 'household';
  displayName: string;
  promise: string;
  publicAvailability: 'beta' | 'available' | 'waitlist';
  capabilities: string[];
  maxAutonomyLevel: AutonomyLevel;
  maxAutonomyLabel: string;
  priceLabel: string;
  highlights: string[];
  /** Paid tiers only (ADR-0004 / ADR-0005). */
  monthlyUsdCents?: number;
  annualUsdCents?: number;
  monthlyPriceLabel?: string;
  annualPriceLabel?: string;
  packages?: { monthly: string; annual: string };
}

export interface LifeRelationshipInput {
  personId?: string;
  personName?: string;
  relationship?: string;
  email?: string;
  phone?: string;
  birthday?: string;
  nextContactAt?: string;
  cadenceDays?: number | null;
  notes?: string;
}

export interface LifeAdminInput {
  personId?: string;
  kind: LifeAdminKind;
  title: string;
  status?: LifeAdminItem['status'];
  importance?: LifeAdminItem['importance'];
  dueAt?: string;
  startsAt?: string;
  endsAt?: string;
  recurrence?: LifeAdminRecurrence;
  amountMinor?: number | null;
  currency?: string | null;
  details?: Record<string, unknown>;
}

export interface CoachAccessView {
  tier: CoachAccessTier;
  standalone: boolean;
  duplicateWarning: boolean;
  liveVoiceSecondsRemaining: number;
  dynamicClipsRemaining: number;
  voiceNotesRemainingToday: number;
  activePersonaId: CoachPersonaId | null;
  voiceAutoplay: boolean;
  /** Server switches: live calls / video recaps are shown and sold only while true (missing = off). */
  liveCalls?: boolean;
  /** Live VIDEO calls (Tavus): their own switch, off unless the server says true. */
  liveVideo?: boolean;
  videoRecaps?: boolean;
  coachAddon: {
    status: 'active' | 'trialing' | 'past_due' | 'cancelled' | 'expired';
    store: 'app_store' | 'google_play' | 'web' | null;
    period: 'monthly' | 'annual' | null;
    periodEnd: string | null;
    renews: boolean;
    cancelAtPeriodEnd: boolean;
    billingIssue: boolean;
  } | null;
}

/** One coach plan card: monthly, and its one longer period (bundle every 6 months, coach alone yearly). */
export type CoachPlanCard = ReturnType<typeof coachPlanCatalog>[number];

export interface ProductPlanResponse {
  /** What works today; absent on an older server, read as off. */
  features?: { mailRead: boolean; emailActions: boolean };
  entitlement: {
    userId: string;
    plan: ProductPlanCard['plan'];
    status: 'active' | 'trialing' | 'past_due' | 'cancelled' | 'expired';
    provider?: string;
    currentPeriodEnd?: string;
    /** false = she never had a plan (displayName is then "No plan yet"). Absent on an older server. */
    hasPlan?: boolean;
    /** True when Group 1 holds the Autopilot + Virtual AI Coach bundle (migration 0110). */
    includesVirtualCoach?: boolean;
    displayName: string;
    promise: string;
    capabilities: string[];
    maxAutonomyLevel: AutonomyLevel;
    maxAutonomyLabel: string;
    storeProductId?: string;
  };
  /** Server-computed Virtual AI Coach access & remaining quotas. */
  coachAccess?: CoachAccessView;
  /** Group 1 Bundle + Group 2 Virtual AI Coach offerings. */
  coachPlans?: CoachPlanCard[];
  /** Store or web (card) subscription state as the verified RevenueCat webhook last wrote it; null when not billed. */
  billing: {
    store: 'app_store' | 'google_play' | 'web';
    period: 'monthly' | 'annual' | 'six_month' | null;
    founding: boolean;
    periodEnd: string | null;
    renews: boolean;
    cancelAtPeriodEnd: boolean;
    billingIssue: boolean;
    pendingPlan: 'chief_of_staff' | 'life_os' | 'autopilot' | 'autopilot_coach' | null;
  } | null;
  plans: ProductPlanCard[];
}

/** The server's decision of which RevenueCat offering this user may see (Founding 100 is server-side). */
export interface BillingOfferingResponse {
  offering: 'default' | 'founding';
  offeringId: string;
  /** Group 2 Virtual AI Coach offering id (`coach_addon`). */
  coachOfferingId?: string;
  /** Live calls and video recaps are sold only while these production switches are on (missing = off). */
  coachLive?: { liveCalls: boolean; liveVideo?: boolean; videoRecaps: boolean };
  founding: boolean;
  reservedUntil: string | null;
  appUserId: string;
  /** Live Founding 100 count from the server (0062); null when unknown. Never invented. */
  spotsLeft?: number | null;
  coachProducts?: Array<{
    productId: string;
    store: BillingChannel;
    plan: CoachBillingPlan;
    period: BillingPeriod;
    offer: 'standard';
    entitlementScope: 'os_tier' | 'coach_addon';
  }>;
}

export interface CoachPersonaClipsView {
  introUrl: string | null;
  portraitUrl: string | null;
  modes: Record<OperatingModeKey, string | null>;
  milestones: { day1: string | null; day7: string | null; day30: string | null };
}

export interface CoachPersonaRosterItem {
  id: CoachPersonaId;
  displayName: string;
  tagline: string;
  coachingEdge: string;
  tierAvailability: CoachPersonaAvailability;
  allowed: boolean;
  aiDisclosureLine: string;
  clips: CoachPersonaClipsView | null;
}

export interface CoachPersonasResponse {
  tier: CoachAccessTier;
  standalone: boolean;
  duplicateWarning: boolean;
  activePersonaId: CoachPersonaId | null;
  voiceAutoplay: boolean;
  aiDisclosureLine: string;
  quotas: {
    liveVoiceSecondsRemaining: number;
    dynamicClipsRemaining: number;
    voiceNotesRemainingToday: number;
    limits: {
      voiceNotesPerDay: number;
      voiceNoteMaxChars: number;
      dynamicClipsPerMonth: number;
      liveVoiceMinutesPerMonth: number;
      liveVoiceMaxCallSeconds: number;
    } | null;
  };
  personas: CoachPersonaRosterItem[];
}

export type DynamicClipKind = 'weekly_debrief' | 'milestone';
export type DynamicClipStatus = 'queued' | 'rendering' | 'ready' | 'failed';

export interface DynamicClipStartResponse {
  clipId: string;
  status: DynamicClipStatus;
  provider: 'd_id' | 'heygen';
  personaId: CoachPersonaId;
  expiresAt: string;
  aiDisclosureLine: string;
}

export interface DynamicClipStatusResponse {
  clipId: string;
  personaId: CoachPersonaId;
  kind: DynamicClipKind;
  status: DynamicClipStatus;
  provider: 'd_id' | 'heygen';
  transcript: string;
  mediaUrl: string | null;
  expiresAt: string;
  createdAt: string;
  aiDisclosureLine: string;
}

/** How the app joins a live call: a Daily room (Tavus video) or a one-call WebRTC token (ElevenLabs voice). */
export type LiveCallJoin =
  | { kind: 'daily_room'; url: string; token?: string }
  | { kind: 'elevenlabs_webrtc'; conversationToken: string; dynamicVariables: Record<string, string> };

export interface LiveCallStartResponse {
  callId: string;
  mode: 'voice' | 'video';
  provider: string;
  personaId: CoachPersonaId;
  join: LiveCallJoin;
  maxDurationSeconds: number;
  balanceAfterReserveSeconds: number;
  aiDisclosureLine: string;
  replayed: boolean;
}

/** settled=false (HTTP 202): the vendor has not closed the call yet; the server settles it shortly. */
export interface LiveCallEndResponse {
  callId: string;
  settled: boolean;
  pending?: boolean;
  replayed?: boolean;
  chargedSeconds?: number;
  remainingSeconds?: number;
}

export interface MediaProviderPolicyView {
  provider_id: string;
  display_name: string;
  purposes: string[];
  data_classes_allowed: string[];
  training_allowed: boolean | null;
  retention: string;
  policy_notes: string;
  last_policy_reviewed_at: string;
}

export interface ApiIntakeDraft {
  bankVersion: number;
  version: number;
  answers: Record<string, string | number | boolean | string[]>;
  answeredAt: Record<string, number>;
  cursor: string;
  status?: 'open' | 'installed' | 'pending_edit';
  updatedAt: number;
  installedVersion?: number | null;
}

export interface IntakeSynthesisResult {
  source: 'deterministic' | 'model';
  fallbackReason?: string;
  proposal: {
    trackKeys: string[];
    floors: Record<string, string>;
    extracted: { boundaries: string[]; deadlines: string[]; commitments: string[]; radarSeeds: string[] };
    suggestedAreas: Array<{ label: string; area: string; by: string }>;
  };
}


const baseUrl = process.env.EXPO_PUBLIC_APM_API_URL?.replace(/\/$/, '');
/** The API origin (api.aplayermode.com in a build), or undefined when not configured. */
export function apiBaseUrl(): string | undefined { return baseUrl; }

// The free web preview answers every call from its own sample server (src/preview/server.ts):
// no network, so nothing is read from or written to the production API.
export function isApmApiConfigured(): boolean { return PREVIEW || Boolean(baseUrl); }

/** Every API call gives up after this long, so no screen can spin forever (docs/35 E2). */
export const REQUEST_TIMEOUT_MS = 20_000;
let requestTimeoutMs = REQUEST_TIMEOUT_MS;
/** Test hook: a shorter ceiling so the timeout can be proven without waiting 20 s. */
export function setRequestTimeoutMs(ms: number): void { requestTimeoutMs = ms; }

/**
 * Supplies a fresh access token after a 401 (the session layer registers it). An app
 * resumed after an hour in the background holds an expired token until the auth client's
 * own refresh lands; one refresh-and-retry hides that from the person (docs/35 E3).
 */
let refreshAccessToken: (() => Promise<string | undefined>) | undefined;
export function setAccessTokenRefresher(refresher: (() => Promise<string | undefined>) | undefined): void { refreshAccessToken = refresher; }

async function send(url: string, options: RequestInit, accessToken: string): Promise<Response> {
  const headers = new Headers(options.headers);
  headers.set('accept', 'application/json');
  headers.set('authorization', `Bearer ${accessToken}`);
  if (options.body) headers.set('content-type', 'application/json');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), requestTimeoutMs);
  try { return await fetch(url, { ...options, headers, signal: controller.signal }); }
  catch (cause) { throw networkError(cause); }
  finally { clearTimeout(timer); }
}

async function request<T>(path: string, accessToken: string, options: RequestInit = {}): Promise<T> {
  if (PREVIEW) return previewRequest<T>(path, options);
  if (!baseUrl) throw new Error('EXPO_PUBLIC_APM_API_URL is not configured');
  if (!accessToken) throw new ApiError(401, { error: 'unauthorized' });
  let response = await send(`${baseUrl}${path}`, options, accessToken);
  if (response.status === 401 && refreshAccessToken) {
    const fresh = await refreshAccessToken().catch(() => undefined);
    if (fresh && fresh !== accessToken) response = await send(`${baseUrl}${path}`, options, fresh);
  }
  if (!response.ok) {
    const requestId = response.headers.get('x-request-id') ?? undefined;
    const body = await response.json().catch(() => ({})) as { error?: string; message?: string; fallback?: unknown; problems?: unknown };
    throw new ApiError(response.status, body, requestId);
  }
  return response.json() as Promise<T>;
}

export async function fetchLifeGraph(accessToken: string): Promise<LifeGraphSnapshot> {
  return (await request<{ graph: LifeGraphSnapshot }>('/v1/me/life-graph', accessToken)).graph;
}
export async function fetchTodayState(accessToken: string): Promise<TodayState> { return request<TodayState>('/v1/me/today', accessToken); }
export async function fetchRetainedLifeOsState(accessToken: string): Promise<{ lifeRelationships: LifeRelationship[]; lifeAdminItems: LifeAdminItem[] }> {
  return request<{ lifeRelationships: LifeRelationship[]; lifeAdminItems: LifeAdminItem[] }>('/v1/privacy/life-os', accessToken);
}
/** Saves the name the person typed to the identity Today greets with (user_profiles.display_name). */
export async function saveDisplayName(displayName: string, accessToken: string): Promise<{ displayName: string }> {
  return request('/v1/profile/name', accessToken, { method: 'PUT', body: JSON.stringify({ displayName }) });
}

export async function fetchProductPlan(accessToken: string): Promise<ProductPlanResponse> {
  return request<ProductPlanResponse>('/v1/product/plan', accessToken);
}
export async function fetchBillingOffering(accessToken: string): Promise<BillingOfferingResponse> {
  return request<BillingOfferingResponse>('/v1/billing/offering', accessToken);
}
export type BillingReconcileResponse =
  | { reconciled: true; outcomes: string[] }
  | { reconciled: false; reason: 'not_configured' | 'no_active_subscription' | 'unavailable' | 'rate_limited' };
/**
 * Ask the server to read THIS account's subscription from RevenueCat and apply it (the webhook's
 * safety net after a card checkout). The app never says what was bought; the server asks RevenueCat.
 */
export async function reconcileBilling(accessToken: string): Promise<BillingReconcileResponse> {
  return request<BillingReconcileResponse>('/v1/billing/reconcile', accessToken, { method: 'POST', body: '{}' });
}
/** Web (card) subscribers: the RevenueCat customer-portal link for the signed-in user, or null with a reason. */
export async function fetchWebBillingPortal(accessToken: string) {
  return request<{ url: string | null; reason?: 'not_configured' | 'no_web_subscription' | 'unavailable' }>('/v1/billing/web/portal', accessToken);
}
export async function fetchHouseholdInterest(accessToken: string) {
  return request<{ interested: boolean; updatedAt?: string }>('/v1/product/household-interest', accessToken);
}
export async function setHouseholdInterest(interested: boolean, accessToken: string) {
  return request<{ interested: boolean; updatedAt: string }>('/v1/product/household-interest', accessToken, {
    method: 'PUT',
    body: JSON.stringify({ interested }),
  });
}
export async function createLifeRelationship(input: LifeRelationshipInput, accessToken: string): Promise<TodayState> {
  return request<TodayState>('/v1/life-os/relationships', accessToken, { method: 'POST', body: JSON.stringify(input) });
}
export async function updateLifeRelationship(relationshipId: string, input: Partial<LifeRelationshipInput>, accessToken: string): Promise<TodayState> {
  return request<TodayState>(`/v1/life-os/relationships/${encodeURIComponent(relationshipId)}`, accessToken, { method: 'PATCH', body: JSON.stringify(input) });
}
export async function createLifeOsItem(input: LifeAdminInput, accessToken: string): Promise<TodayState> {
  return request<TodayState>('/v1/life-os/items', accessToken, { method: 'POST', body: JSON.stringify(input) });
}
export async function updateLifeOsItem(itemId: string, input: Partial<LifeAdminInput>, accessToken: string): Promise<TodayState> {
  return request<TodayState>(`/v1/life-os/items/${encodeURIComponent(itemId)}`, accessToken, { method: 'PATCH', body: JSON.stringify(input) });
}
export async function completeLifeOsItem(itemId: string, accessToken: string): Promise<TodayState> {
  return request<TodayState>(`/v1/life-os/items/${encodeURIComponent(itemId)}/complete`, accessToken, { method: 'POST' });
}

export async function installIntake(input: ApiIntakeInstallInput, accessToken: string): Promise<TodayState> {
  return request<TodayState>('/v1/methodology/intake', accessToken, { method: 'PUT', body: JSON.stringify(input) });
}
/** Answers given after install: body safety at once, the rest from Day 8 (`held: 'week_one'` before). */
export async function updateIntakeProfile(intakeProfile: unknown, accessToken: string): Promise<TodayState & { held?: 'week_one' }> {
  return request<TodayState & { held?: 'week_one' }>('/v1/intake/profile', accessToken, { method: 'PUT', body: JSON.stringify({ intakeProfile }) });
}
export async function fetchIntakeDraft(accessToken: string): Promise<ApiIntakeDraft | null> {
  return (await request<{ draft: ApiIntakeDraft | null }>('/v1/intake/draft', accessToken)).draft;
}
export async function saveIntakeDraft(draft: ApiIntakeDraft, accessToken: string): Promise<ApiIntakeDraft | null> {
  const { status: _status, installedVersion: _installed, ...body } = draft;
  void _status; void _installed;
  return (await request<{ draft: ApiIntakeDraft | null }>('/v1/intake/draft', accessToken, { method: 'PUT', body: JSON.stringify(body) })).draft;
}
export function saveCoachingInterview(
  context: CoachingInterviewContext, base: CoachingInterviewContext | null, accessToken: string,
): Promise<{ context: CoachingInterviewContext }> {
  return request('/v1/intake/coaching-interview', accessToken, { method: 'PUT', body: JSON.stringify({ context, base }) });
}
export async function mergeAnonymousIntakeDraft(anonymousAccessToken: string, accessToken: string): Promise<{ outcome: string; draft: ApiIntakeDraft | null }> {
  return request('/v1/intake/draft/merge', accessToken, { method: 'POST', body: JSON.stringify({ anonymousAccessToken }) });
}
export async function synthesizeIntake(input: { catchAll?: string; games: string[]; ownership?: boolean; trackKeys: string[]; floors: Record<string, string>; suggestedAreas?: string[] }, accessToken: string): Promise<IntakeSynthesisResult> {
  return request<IntakeSynthesisResult>('/v1/intake/synthesis', accessToken, { method: 'POST', body: JSON.stringify(input) });
}
/** Product analytics: event ids and timings only (the server refuses anything else for intake events). */
export async function trackEvent(eventName: string, properties: Record<string, string | number | boolean | null>, accessToken: string): Promise<void> {
  await request('/v1/analytics/event', accessToken, { method: 'POST', body: JSON.stringify({ eventName, properties }) });
}
export async function persistOperatingMode(modeRequest: ModeChangeRequest, accessToken: string): Promise<TodayState> {
  return request<TodayState>('/v1/methodology/mode', accessToken, { method: 'POST', body: JSON.stringify(modeRequest) });
}
export async function persistActionCompletion(actionId: string, accessToken: string): Promise<TodayState> {
  return request<TodayState>(`/v1/next-actions/${encodeURIComponent(actionId)}/complete`, accessToken, { method: 'POST' });
}

export interface SaveNextActionRequest {
  requestId: string;
  title: string;
  goalId?: string;
  projectId?: string;
  estimatedMinutes?: number;
}

export interface SaveNextActionResponse extends TodayState {
  action: LifeGraphSnapshot['nextActions'][number];
  replayed: boolean;
}

export async function saveNextAction(input: SaveNextActionRequest, accessToken: string): Promise<SaveNextActionResponse> {
  return request<SaveNextActionResponse>('/v1/next-actions', accessToken, { method: 'POST', body: JSON.stringify(input) });
}
export async function closeDay(verdict: 'full_day' | 'mvd' | 'miss', note: string | undefined, accessToken: string): Promise<TodayState> {
  return request<TodayState>('/v1/methodology/day/close', accessToken, { method: 'POST', body: JSON.stringify({ verdict, note }) });
}

/** The 1–10 score is health data: sent only with the health-data consent (server 0094). */
export async function checkInToday(mood: number | undefined, accessToken: string): Promise<TodayState> {
  return request<TodayState>('/v1/today/check-in', accessToken, { method: 'POST', body: JSON.stringify(mood === undefined ? {} : { mood }) });
}
export async function completeAgendaAction(input: { planId: string; actionKey: string; note?: string }, accessToken: string): Promise<TodayState> {
  return request<TodayState>('/v1/today/actions/complete', accessToken, { method: 'POST', body: JSON.stringify(input) });
}
export async function replanToday(input: { reason: ReplanReason; detail?: string }, accessToken: string): Promise<TodayState & { message?: string }> {
  return request<TodayState & { message?: string }>('/v1/today/replan', accessToken, { method: 'POST', body: JSON.stringify(input) });
}
export async function createGoal(input: NewGoalInput, accessToken: string): Promise<CreatedGoalState> {
  return request<CreatedGoalState>('/v1/goals', accessToken, { method: 'POST', body: JSON.stringify(input) });
}
/** Plan your year (services/api POST /v1/year-plan): the session's answers; the server re-checks every rule. */
export type YearPlanRequestBody = YearPlanInput & { requestId: string; confirmPivot?: true };
export interface StoredYearPlanView { id: string; startDate: string; plan: YearPlanInput; goalIds: string[]; createdAt: string; onePage: OnePagePlan }
export interface YearPlanResponse { yearPlan: StoredYearPlanView }
export async function fetchYearPlan(accessToken: string): Promise<StoredYearPlanView | null> {
  return (await request<{ yearPlan: StoredYearPlanView | null }>('/v1/year-plan', accessToken)).yearPlan ?? null;
}
export async function saveYearPlan(body: YearPlanRequestBody, accessToken: string): Promise<YearPlanResponse & TodayState> {
  return request<YearPlanResponse & TodayState>('/v1/year-plan', accessToken, { method: 'POST', body: JSON.stringify(body) });
}
export async function setForegroundGoal(goalId: string, accessToken: string): Promise<TodayState> {
  return request<TodayState>(`/v1/goals/${encodeURIComponent(goalId)}/foreground`, accessToken, { method: 'POST' });
}
export async function reviewPlanGate(planId: string, input: { gate: 'foundation' | 'build'; stillAligned: boolean }, accessToken: string): Promise<TodayState> {
  return request<TodayState>(`/v1/goal-plans/${encodeURIComponent(planId)}/gate-review`, accessToken, { method: 'POST', body: JSON.stringify(input) });
}
export async function decideGoalPlan(planId: string, input: { decision: 'promote' | 'maintain' | 'park'; reason: string }, accessToken: string): Promise<TodayState> {
  return request<TodayState>(`/v1/goal-plans/${encodeURIComponent(planId)}/decision`, accessToken, { method: 'POST', body: JSON.stringify(input) });
}

export async function closeToday(input: { pillarReview: PillarReviewInput[]; verdict?: 'full_day' | 'mvd' | 'miss'; note?: string; carryForward?: string }, accessToken: string) {
  return request<TodayState & { verdict: string; computedVerdict: string; insight: string; carryForward: string | null }>('/v1/today/close', accessToken, { method: 'POST', body: JSON.stringify(input) });
}
export async function fetchNotificationPreferences(accessToken: string) {
  return request<{ preferences: NotificationPreferences | null }>('/v1/notifications/preferences', accessToken);
}
export async function saveNotificationPreferences(input: { enabled?: boolean; morningPushEnabled?: boolean; wakeTime?: string; lockScreenDetail?: 'minimal' | 'normal'; quietHours?: { start: string; end: string } | Record<string, never> }, accessToken: string) {
  return request<{ preferences: NotificationPreferences | null }>('/v1/notifications/preferences', accessToken, { method: 'PUT', body: JSON.stringify(input) });
}

export async function logDiaryEntry(input: { kind: 'diary' | 'breakthrough' | 'slip'; body: string }, accessToken: string) {
  return request<TodayState & { reply: string }>('/v1/diary', accessToken, { method: 'POST', body: JSON.stringify(input) });
}
export async function setTodayPhase(phase: 'first_hour' | 'executing', accessToken: string) {
  return request<TodayState>('/v1/today/phase', accessToken, { method: 'POST', body: JSON.stringify({ phase }) });
}
export async function returnAndReset(accessToken: string) {
  return request<TodayState>('/v1/today/return', accessToken, { method: 'POST' });
}
export async function reprintToday(itemIds: string[], accessToken: string) {
  return request<TodayState & { replaced: Array<{ from: string; to?: string }>; stillInvalid: string[] }>('/v1/today/reprint', accessToken, { method: 'POST', body: JSON.stringify({ itemIds }) });
}
export async function fetchWeeklyDebrief(accessToken: string) {
  return request<{ debrief: WeeklyDebriefView; due: { due: boolean; weekStart: string; reviewDay: string }; disclosure?: CoachSessionDisclosure }>('/v1/reviews/weekly', accessToken);
}
export async function completeWeeklyReview(
  input: string | { adjustment?: string; requestId?: string; expectedVersion?: number } | undefined,
  accessToken: string,
) {
  const payload = typeof input === 'string'
    ? (input ? { adjustment: input } : {})
    : input
      ? {
          ...(input.adjustment ? { adjustment: input.adjustment } : {}),
          ...(input.requestId ? { requestId: input.requestId } : {}),
          ...(input.expectedVersion !== undefined ? { expectedVersion: input.expectedVersion } : {}),
        }
      : {};
  return request<(TodayState & { debrief: WeeklyDebriefView; replayed?: boolean; safetyStop?: false }) | DebriefSafetyStopResponse>('/v1/reviews/weekly', accessToken, { method: 'POST', body: JSON.stringify(payload) });
}
export async function createDebriefPromise(
  body: { requestId: string; title: string; recipientLabel: string; dueDate?: string; goalId?: string; protectedBoundary?: boolean },
  accessToken: string,
) {
  return request<(TodayState & { commitment: Record<string, unknown>; replayed: boolean; debrief: WeeklyDebriefView; safetyStop?: false }) | DebriefSafetyStopResponse>('/v1/reviews/weekly/promises', accessToken, { method: 'POST', body: JSON.stringify(body) });
}
export async function confirmDebriefPromise(
  commitmentId: string,
  body: { expectedVersion?: number; owner: 'user' | 'other'; recipientLabel?: string; goalId?: string; protectedBoundary?: boolean },
  accessToken: string,
) {
  return request<(TodayState & { commitment: Record<string, unknown>; debrief: WeeklyDebriefView; safetyStop?: false }) | DebriefSafetyStopResponse>(`/v1/reviews/weekly/promises/${encodeURIComponent(commitmentId)}/confirm`, accessToken, { method: 'POST', body: JSON.stringify(body) });
}
export async function updateDebriefPromise(
  commitmentId: string,
  body: { expectedVersion?: number; outcome: 'done' | 'still_open' | 'renegotiate'; revisedDueDate?: string; repairNote?: string; confirmedRepair?: boolean; goalId?: string; recipientLabel?: string },
  accessToken: string,
) {
  return request<(TodayState & { commitment: Record<string, unknown>; replayed?: boolean; debrief: WeeklyDebriefView; safetyStop?: false }) | DebriefSafetyStopResponse>(`/v1/reviews/weekly/promises/${encodeURIComponent(commitmentId)}`, accessToken, { method: 'PATCH', body: JSON.stringify(body) });
}
export async function confirmDebriefQuarterProgress(
  body: { requestId: string; yearPlanId: string; quarterIndex: 1 | 2 | 3 | 4; goalId: string; summary: string; sourceLabel: string; milestoneCompleted?: boolean },
  accessToken: string,
) {
  return request<(TodayState & { progress: Record<string, unknown>; replayed: boolean; debrief: WeeklyDebriefView; safetyStop?: false }) | DebriefSafetyStopResponse>('/v1/reviews/weekly/quarter-progress', accessToken, { method: 'POST', body: JSON.stringify(body) });
}
export async function saveDebriefTeamFeedback(
  actionId: string,
  body: { expectedVersion?: number; markedUseful?: boolean; estimatedMinutesSaved?: number | null },
  accessToken: string,
) {
  return request<TodayState & { feedback: Record<string, unknown>; debrief: WeeklyDebriefView }>(`/v1/reviews/weekly/team/${encodeURIComponent(actionId)}`, accessToken, { method: 'PUT', body: JSON.stringify(body) });
}
export async function draftOsChange(input: OsChangeInput & { reason?: string }, accessToken: string) {
  return request<TodayState & { change: { id: string } }>('/v1/os/changes', accessToken, { method: 'POST', body: JSON.stringify(input) });
}
export async function applyOsChange(changeId: string, accessToken: string) {
  return request<TodayState & { message: string }>(`/v1/os/changes/${encodeURIComponent(changeId)}/apply`, accessToken, { method: 'POST' });
}
export async function discardOsChange(changeId: string, accessToken: string) {
  return request<TodayState>(`/v1/os/changes/${encodeURIComponent(changeId)}/discard`, accessToken, { method: 'POST' });
}
// ---------------------------------------------------------------- consents (server migration 0093)
export type HealthDataDecision = 'granted' | 'declined' | 'withdrawn';
export interface ConsentState {
  ageConfirmedAt: string | null;
  healthData: { decision: HealthDataDecision; recordedAt: string; policyVersion: string } | null;
}
export interface ConsentResponse { consents: ConsentState; healthPolicyVersion: string }
export async function fetchConsents(accessToken: string): Promise<ConsentResponse> {
  return request<ConsentResponse>('/v1/consents', accessToken);
}
/** "I'm 18 or older": the server records it with its own timestamp. */
export async function confirmAdult(accessToken: string): Promise<ConsentResponse> {
  return request<ConsentResponse>('/v1/consents/age', accessToken, { method: 'POST', body: JSON.stringify({ confirmed: true }) });
}
/** The separate consumer health data consent; a grant names the policy version shown. */
export async function recordHealthDataDecision(decision: HealthDataDecision, policyVersion: string, accessToken: string): Promise<ConsentResponse> {
  return request<ConsentResponse>('/v1/consents/health-data', accessToken, { method: 'POST', body: JSON.stringify(decision === 'granted' ? { decision, policyVersion } : { decision }) });
}

export async function recordClinicianClearance(accessToken: string) {
  return request<TodayState>('/v1/body/clearance', accessToken, { method: 'POST', body: JSON.stringify({ confirm: true }) });
}

export async function sendCoachMessage(
  input: { message?: string; choice?: CoachChoice; sessionId?: string; personaId?: CoachPersonaId; voiceNote?: boolean },
  accessToken: string,
): Promise<CoachReplyView> {
  return request<CoachReplyView>('/v1/apm/coach', accessToken, { method: 'POST', body: JSON.stringify(input) });
}

export type ThinkingToolKey = 'expert_panel' | 'reverse_engineer_win' | 'first_principles';

export interface ThinkingToolRequest {
  tool: ThinkingToolKey;
  goalId?: string;
  projectId?: string;
  evidenceId?: string;
  decision?: string;
  alternative?: string;
  availableTime?: string;
  stakeholder?: string;
  dependency?: string;
  plannedFor?: string;
  winSummary?: string;
  winEvidence?: string;
  precedingSteps?: string | string[];
  hypothesis?: string;
  repeatableStep?: string;
  outcome?: string;
  knownFact?: string;
  assumption?: string;
  smallestTest?: string;
  evidenceCriteria?: string;
}

export interface ThinkingToolActionPreviewView {
  title: string;
  goalId?: string;
  goalTitle?: string;
  projectId?: string;
  estimatedMinutes: number;
  plannedFor?: string;
  sourceLabel: string;
}

export interface ExpertPanelWorksheetView {
  tool: 'expert_panel';
  aiPerspectivesNotice: string;
  decision: string;
  perspectives: Array<{
    key: 'strategy' | 'execution' | 'stakeholder';
    label: string;
    observation: string;
    grounded: boolean;
  }>;
  decisiveTradeOff: string;
}

export interface ReverseEngineerWinWorksheetView {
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

export interface FirstPrinciplesWorksheetView {
  tool: 'first_principles';
  rows: Array<{
    key: 'outcome' | 'fact' | 'assumption';
    label: string;
    value: string;
    grounded: boolean;
  }>;
  testDesign: {
    smallestReversibleTest: string;
    evidenceThatCounts: string;
    evidenceBarGrounded: boolean;
    reversibleCheck: string;
  };
}

export type ThinkingToolWorksheetView =
  | ExpertPanelWorksheetView
  | ReverseEngineerWinWorksheetView
  | FirstPrinciplesWorksheetView;

export interface ThinkingToolResponse {
  ok: true;
  safetyStop: boolean;
  tool: ThinkingToolKey;
  disclosure?: CoachSessionDisclosure;
  message?: string;
  safety?: {
    level: 'none' | 'therapy_scope' | 'medical' | 'crisis';
    signals: string[];
    resources: Array<{ label: string; detail: string; action?: { kind: 'call' | 'text' | 'url'; value: string } }>;
  };
  target?: {
    kind: 'goal' | 'project' | 'decision';
    label: string;
    goalId?: string;
    goalTitle?: string;
    projectId?: string;
    projectTitle?: string;
    quarterLabel?: string;
    quarterMilestone?: string;
  };
  worksheet?: ThinkingToolWorksheetView;
  unknowns?: string[];
  actionPreview?: ThinkingToolActionPreviewView;
  boundaryNote?: string;
}

export async function runExecutiveReviewTool(
  input: ThinkingToolRequest,
  accessToken: string,
): Promise<ThinkingToolResponse> {
  return request<ThinkingToolResponse>('/v1/apm/coach/executive-review/tool', accessToken, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

// ---------------------------------------------------------------- Part 3: Where your next sale comes from
export interface NextSaleSafetyStopView {
  level: 'medical' | 'crisis';
  message: string;
  resources: Array<{ label: string; detail: string; action?: { kind: 'call' | 'text' | 'url'; value: string } }>;
}

export interface NextSaleResponse extends NextSaleView {
  settingsVersion: number;
  disclosure: CoachSessionDisclosure;
}

export interface SalesOpportunityMutationInput {
  requestId?: string;
  expectedVersion?: number;
  alias: string;
  relationshipKind: SalesRelationshipKind;
  offer: string;
  status: SalesOpportunityStatus;
  signalType: SalesBuyerSignalType;
  latestBuyerAction: string;
  evidenceDate: string;
  nextStep?: string;
  nextStepDate?: string;
  goalId?: string;
  sourceKind?: SalesEvidenceSourceKind;
  linkedRadarItemId?: string;
  linkedCommitmentId?: string;
  linkedSourceConnectionId?: string;
  sourceLabel?: string;
}

export type SalesOpportunityMutationResponse =
  | {
    safetyStop: true;
    safety: NextSaleSafetyStopView;
    disclosure: CoachSessionDisclosure;
  }
  | {
    safetyStop: false;
    opportunity: SalesOpportunity;
    replayed?: boolean;
    view: NextSaleView & { settingsVersion: number };
    disclosure: CoachSessionDisclosure;
  };

export async function fetchNextSale(accessToken: string): Promise<NextSaleResponse> {
  return request<NextSaleResponse>('/v1/apm/coach/next-sale', accessToken);
}

export async function setNextSaleRoleEnabled(
  enabled: boolean,
  accessToken: string,
): Promise<NextSaleResponse> {
  return request<NextSaleResponse>('/v1/apm/coach/next-sale/settings', accessToken, {
    method: 'PUT',
    body: JSON.stringify({ enabled }),
  });
}

export async function createNextSaleOpportunity(
  input: SalesOpportunityMutationInput & { requestId: string },
  accessToken: string,
): Promise<SalesOpportunityMutationResponse> {
  return request<SalesOpportunityMutationResponse>('/v1/apm/coach/next-sale/opportunities', accessToken, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateNextSaleOpportunity(
  id: string,
  input: SalesOpportunityMutationInput,
  accessToken: string,
): Promise<SalesOpportunityMutationResponse> {
  return request<SalesOpportunityMutationResponse>(`/v1/apm/coach/next-sale/opportunities/${encodeURIComponent(id)}`, accessToken, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function deleteNextSaleOpportunity(
  id: string,
  accessToken: string,
): Promise<{ deleted: true; view: NextSaleView & { settingsVersion: number }; disclosure: CoachSessionDisclosure }> {
  return request(`/v1/apm/coach/next-sale/opportunities/${encodeURIComponent(id)}`, accessToken, {
    method: 'DELETE',
  });
}

export async function fetchCoachPersonas(accessToken: string): Promise<CoachPersonasResponse> {
  return request<CoachPersonasResponse>('/v1/apm/coach/personas', accessToken);
}
export async function setCoachPersona(
  input: { personaId: CoachPersonaId; voiceAutoplay?: boolean },
  accessToken: string,
): Promise<{ personaId: CoachPersonaId; voiceAutoplay: boolean; updatedAt: string; aiDisclosureLine: string }> {
  return request('/v1/apm/coach/persona', accessToken, { method: 'PUT', body: JSON.stringify(input) });
}
/** Resolves an authenticated Layer 2 voice-note stream URL against the configured API origin. */
export function coachTurnAudioUrl(turnId: string, personaId?: CoachPersonaId): string | undefined {
  if (!baseUrl) return undefined;
  const query = personaId ? `?personaId=${encodeURIComponent(personaId)}` : '';
  return `${baseUrl}/v1/apm/coach/turns/${encodeURIComponent(turnId)}/audio${query}`;
}
/** Resolves a server-returned relative media path (e.g. /v1/apm/coach/turns/.../audio) against the API origin. */
export function resolveApiMediaUrl(pathOrUrl: string | null | undefined): string | undefined {
  if (!pathOrUrl) return undefined;
  if (pathOrUrl.startsWith('/')) return baseUrl ? `${baseUrl}${pathOrUrl}` : undefined;
  return pathOrUrl;
}
export async function requestCoachClip(
  input: { kind: DynamicClipKind; personaId?: CoachPersonaId; scriptText?: string; summaryText?: string; nextAdjustment?: string },
  accessToken: string,
): Promise<DynamicClipStartResponse> {
  return request<DynamicClipStartResponse>('/v1/apm/coach/clips', accessToken, { method: 'POST', body: JSON.stringify(input) });
}
export async function fetchCoachClipStatus(clipId: string, accessToken: string): Promise<DynamicClipStatusResponse> {
  return request<DynamicClipStatusResponse>(`/v1/apm/coach/clips/${encodeURIComponent(clipId)}`, accessToken);
}
export function coachClipMediaUrl(clipId: string): string | undefined {
  if (!baseUrl) return undefined;
  return `${baseUrl}/v1/apm/coach/clips/${encodeURIComponent(clipId)}/media`;
}
export async function startLiveCall(
  input: { personaId?: CoachPersonaId; mode: 'voice' | 'video'; clientRequestId: string; purpose?: LiveCallPurpose; noticeVersion?: string },
  accessToken: string,
): Promise<LiveCallStartResponse> {
  return request<LiveCallStartResponse>('/v1/apm/coach/live/start', accessToken, { method: 'POST', body: JSON.stringify(input) });
}
/** Hang-up: the call length is read by the server from the vendor, never sent by the app. */
/** Whether the member has accepted the current one-tap live-call notice (server-stored). */
export async function fetchLiveNotice(accessToken: string): Promise<{ noticeVersion: string; accepted: boolean }> {
  return request<{ noticeVersion: string; accepted: boolean }>('/v1/apm/coach/live/notice', accessToken);
}
/** Stores the acceptance on the server; the server refuses any version but the current one. */
export async function acceptLiveNotice(noticeVersion: string, accessToken: string): Promise<{ noticeVersion: string; accepted: true; acceptedAt: string }> {
  return request<{ noticeVersion: string; accepted: true; acceptedAt: string }>('/v1/apm/coach/live/notice', accessToken, { method: 'POST', body: JSON.stringify({ noticeVersion }) });
}
/** Whether to show the coach-chat age notice: required while a model may read, until the member taps it. */
export async function fetchChatNotice(accessToken: string): Promise<{ noticeVersion: string; required: boolean; accepted: boolean }> {
  return request<{ noticeVersion: string; required: boolean; accepted: boolean }>('/v1/apm/coach/chat/notice', accessToken);
}
export async function acceptChatNotice(noticeVersion: string, accessToken: string): Promise<{ noticeVersion: string; accepted: true; acceptedAt: string }> {
  return request<{ noticeVersion: string; accepted: true; acceptedAt: string }>('/v1/apm/coach/chat/notice', accessToken, { method: 'POST', body: JSON.stringify({ noticeVersion }) });
}
export async function endLiveCall(
  callId: string,
  input: { safetyTriggered?: boolean },
  accessToken: string,
): Promise<LiveCallEndResponse> {
  return request<LiveCallEndResponse>(`/v1/apm/coach/live/${encodeURIComponent(callId)}/end`, accessToken, { method: 'POST', body: JSON.stringify(input) });
}
export type CoachReportReason = 'harmful' | 'wrong' | 'inappropriate' | 'other';
/** "Report this" on a coach reply: stored server-side with an audit row (migration 0066). */
export async function reportCoachReply(input: { turnId: string; reason: CoachReportReason; note?: string }, accessToken: string): Promise<{ reportId: string }> {
  return request<{ reportId: string }>('/v1/apm/coach/report', accessToken, { method: 'POST', body: JSON.stringify(input) });
}
/** "Report this" on a plan item or a Radar item: ids and a reason, never the text (migration 0099). */
export async function reportContent(input: { kind: 'plan_item' | 'radar_item' | 'action_proposal'; ref: string; reason: CoachReportReason }, accessToken: string): Promise<{ reportId: string }> {
  return request<{ reportId: string }>('/v1/apm/content/report', accessToken, { method: 'POST', body: JSON.stringify(input) });
}
export async function closeCoachSession(sessionId: string, accessToken: string) {
  return request<{ ok: boolean }>(`/v1/apm/coach/${encodeURIComponent(sessionId)}/close`, accessToken, { method: 'POST' });
}

/** `access: 'act'` asks the provider for write scopes as a separate, explicit consent (Autopilot); the default is read-only. */
export async function startOAuthConnection(input: { provider: 'google' | 'microsoft'; kind: 'calendar' | 'email'; access?: 'read' | 'act'; intent?: 'add' | 'reconnect'; client?: 'app' | 'web' }, accessToken: string) {
  return request<{ state: string; authorizationUrl: string }>('/v1/connections/oauth/start', accessToken, { method: 'POST', body: JSON.stringify(input) });
}
/** Finishes a connect with the one-time handoff only the consenting client holds; the server checks this session started it. */
export async function completeOAuthConnection(input: { state: string; handoff: string }, accessToken: string) {
  return request<{ connectionId: string }>('/v1/connections/oauth/complete', accessToken, { method: 'POST', body: JSON.stringify(input) });
}
export async function fetchOAuthConnectionResult(state: string, accessToken: string) {
  return request<{ connectionId: string | null; error: string | null }>(`/v1/connections/oauth/result/${encodeURIComponent(state)}`, accessToken);
}
// Connected accounts (0065): label, primary, reactivate and disconnect are governed RPCs.
export async function setConnectionLabel(connectionId: string, label: string | null, accessToken: string): Promise<TodayState> {
  return request<TodayState>(`/v1/connections/${encodeURIComponent(connectionId)}`, accessToken, { method: 'PATCH', body: JSON.stringify({ label }) });
}
export async function setPrimaryConnection(connectionId: string, accessToken: string): Promise<TodayState> {
  return request<TodayState>(`/v1/connections/${encodeURIComponent(connectionId)}/primary`, accessToken, { method: 'POST' });
}
export async function reactivateConnection(connectionId: string, accessToken: string): Promise<TodayState> {
  return request<TodayState>(`/v1/connections/${encodeURIComponent(connectionId)}/reactivate`, accessToken, { method: 'POST' });
}
export async function disconnectConnection(connectionId: string, accessToken: string): Promise<TodayState> {
  return request<TodayState>(`/v1/connections/${encodeURIComponent(connectionId)}/disconnect`, accessToken, { method: 'POST' });
}
export async function syncCloudCalendar(connectionId: string, accessToken: string): Promise<TodayState> {
  return request<TodayState>(`/v1/calendar/connections/${encodeURIComponent(connectionId)}/sync`, accessToken, { method: 'POST' });
}
export async function syncEmailConnection(connectionId: string, accessToken: string, maxMessages = 25): Promise<TodayState> {
  return request<TodayState>(`/v1/email/connections/${encodeURIComponent(connectionId)}/sync`, accessToken, { method: 'POST', body: JSON.stringify({ maxMessages }) });
}
export async function syncDeviceCalendar(input: { from: string; to: string; events: Array<Record<string, unknown>> }, accessToken: string): Promise<TodayState> {
  return request<TodayState>('/v1/calendar/device/sync', accessToken, { method: 'POST', body: JSON.stringify(input) });
}
/** Removes stored phone-calendar events from our server; with keepCalendarIds, those calendars' events stay. */
export async function clearDeviceCalendarEvents(accessToken: string, keepCalendarIds?: string[]): Promise<{ ok: true }> {
  return request<{ ok: true }>('/v1/calendar/device/clear', accessToken, { method: 'POST', body: JSON.stringify(keepCalendarIds ? { keepCalendarIds } : {}) });
}

export async function setPermission(domain: string, actionType: string, autonomyLevel: AutonomyLevel, accessToken: string, constraints: Record<string, unknown> = {}): Promise<Permission> {
  return (await request<{ permission: Permission }>(`/v1/permissions/${encodeURIComponent(domain)}/${encodeURIComponent(actionType)}`, accessToken, { method: 'PUT', body: JSON.stringify({ autonomyLevel, constraints, enabled: true }) })).permission;
}
export async function prepareExternalAction(input: { domain: 'calendar' | 'email' | 'routine' | 'life_graph' | 'notification' | 'connector'; actionType: string; payload: Record<string, unknown>; reason: string; idempotencyKey: string }, accessToken: string) {
  return request<{ action: LifeGraphSnapshot['actions'][number] }>('/v1/actions/prepare', accessToken, { method: 'POST', body: JSON.stringify(input) });
}
export async function approveExternalAction(actionId: string, accessToken: string, body?: string) {
  return request<{ action: LifeGraphSnapshot['actions'][number] }>(`/v1/actions/${encodeURIComponent(actionId)}/approve`, accessToken, { method: 'POST', ...(body !== undefined ? { body: JSON.stringify({ body }) } : {}) });
}

export async function undoExternalAction(actionId: string, accessToken: string) {
  return request<{ undone: boolean }>(`/v1/actions/${encodeURIComponent(actionId)}/undo`, accessToken, { method: 'POST' });
}

export async function rejectExternalAction(actionId: string, accessToken: string) {
  return request<{ rejected: boolean }>(`/v1/actions/${encodeURIComponent(actionId)}/reject`, accessToken, { method: 'POST' });
}
export async function fetchFlexibleCalendarEvents(accessToken: string) {
  return request<{ eventIds: string[] }>('/v1/calendar/flexible-events', accessToken);
}

export async function registerPushToken(input: { expoPushToken: string; deviceId?: string; platform?: 'ios' | 'android' | 'web' }, accessToken: string) {
  return request<{ ok: boolean }>('/v1/push/register', accessToken, { method: 'POST', body: JSON.stringify(input) });
}

export async function unregisterPushToken(expoPushToken: string, accessToken: string) {
  return request<{ ok: boolean }>('/v1/push/unregister', accessToken, { method: 'POST', body: JSON.stringify({ expoPushToken }) });
}
export async function evaluateProactivePush(accessToken: string) {
  return request<{ queued: number; sent: number; suppressed: number }>('/v1/push/evaluate', accessToken, { method: 'POST' });
}

export async function fetchModelRoutes(accessToken: string) {
  return request<{ routes: Array<Record<string, unknown>> }>('/v1/trust/model-routes', accessToken);
}
export async function fetchMediaProviders(accessToken: string): Promise<{ providers: MediaProviderPolicyView[] }> {
  return request<{ providers: MediaProviderPolicyView[] }>('/v1/trust/media-providers', accessToken);
}
export async function fetchActivity(accessToken: string) {
  return request<{ events: Array<{ id: string; event_type: string; actor_type: string; object_type?: string; object_id?: string; metadata: Record<string, unknown>; created_at: string }> }>('/v1/trust/activity', accessToken);
}
export async function exportMyData(accessToken: string) {
  return request<{ job: { id: string; status: string }; export: { generatedAt: string; lifeGraph: LifeGraphSnapshot; activity: unknown[] } }>('/v1/privacy/export', accessToken, { method: 'POST' });
}
export async function requestDeletion(accessToken: string) {
  return request<{ job: { id: string; status: string }; status: string; note: string }>('/v1/privacy/delete', accessToken, { method: 'POST', body: JSON.stringify({ confirmation: 'DELETE' }) });
}

export async function fetchHouseholds(accessToken: string) {
  return request<{ households: unknown[]; members: unknown[]; items: unknown[] }>('/v1/households', accessToken);
}
export async function createHousehold(name: string, accessToken: string) {
  return request<{ householdId: string }>('/v1/households', accessToken, { method: 'POST', body: JSON.stringify({ name }) });
}

// Phase C — Autopilot standing rules. The server and database decide; these
// calls only express the user's explicit grants, pauses and revocations.
export type AutopilotDomain = 'calendar' | 'email' | 'appointment' | 'subscription';
export interface AutopilotOverview {
  autopilot: AutopilotState;
  permissions: Array<{ actionClass: AutopilotActionClass; domain: AutopilotDomain; autonomyLevel: AutonomyLevel }>;
  supported: Array<{ actionClass: AutopilotActionClass; domain: AutopilotDomain; connector: 'calendar' | 'email'; label: string; reversible: boolean; undo: string; undoLabel: string; available?: boolean }>;
  neverStanding: Array<{ match: string; reason: string }>;
}
export async function fetchAutopilot(accessToken: string): Promise<AutopilotOverview> {
  return request<AutopilotOverview>('/v1/autopilot', accessToken);
}
export async function grantAutopilotRule(input: { actionClass: AutopilotActionClass; constraints: AutopilotRuleConstraints; expiresAt: string }, accessToken: string): Promise<AutopilotRule> {
  return (await request<{ rule: AutopilotRule }>('/v1/autopilot/rules', accessToken, { method: 'POST', body: JSON.stringify(input) })).rule;
}
export async function updateAutopilotRule(ruleId: string, input: { expectedVersion: number; constraints?: AutopilotRuleConstraints; expiresAt?: string }, accessToken: string): Promise<AutopilotRule> {
  return (await request<{ rule: AutopilotRule }>(`/v1/autopilot/rules/${encodeURIComponent(ruleId)}`, accessToken, { method: 'PATCH', body: JSON.stringify(input) })).rule;
}
export async function setAutopilotRuleStatus(ruleId: string, next: 'pause' | 'resume', expectedVersion: number, accessToken: string): Promise<AutopilotRule> {
  return (await request<{ rule: AutopilotRule }>(`/v1/autopilot/rules/${encodeURIComponent(ruleId)}/${next}`, accessToken, { method: 'POST', body: JSON.stringify({ expectedVersion }) })).rule;
}
export async function revokeAutopilotRule(ruleId: string, accessToken: string, reason?: string): Promise<AutopilotRule> {
  return (await request<{ rule: AutopilotRule }>(`/v1/autopilot/rules/${encodeURIComponent(ruleId)}/revoke`, accessToken, { method: 'POST', body: JSON.stringify(reason ? { reason } : {}) })).rule;
}
export async function setAutopilotPaused(paused: boolean, accessToken: string): Promise<{ paused: boolean }> {
  return request<{ paused: boolean }>('/v1/autopilot/pause', accessToken, { method: 'PUT', body: JSON.stringify({ paused }) });
}
export async function runAutopilotRule(ruleId: string, input: { idempotencyKey: string; reason: string; payload: Record<string, unknown> }, accessToken: string): Promise<{ replayed: boolean; stopped?: 'payment_required' | 'needs_user'; execution?: AutopilotExecution; action: ActionRecord }> {
  return request(`/v1/autopilot/rules/${encodeURIComponent(ruleId)}/run`, accessToken, { method: 'POST', body: JSON.stringify(input) });
}
export async function undoAutopilotExecution(executionId: string, accessToken: string): Promise<AutopilotExecution> {
  return (await request<{ execution: AutopilotExecution }>(`/v1/autopilot/executions/${encodeURIComponent(executionId)}/undo`, accessToken, { method: 'POST' })).execution;
}
/** Today's done-list: each run with Undo or a clear "can't undo"; stops show as "needs you". */
export async function fetchAutopilotDone(accessToken: string, day?: string): Promise<{ day: string; items: AutopilotDoneItem[] }> {
  return request(`/v1/autopilot/done${day ? `?day=${encodeURIComponent(day)}` : ''}`, accessToken);
}
export async function setAutopilotEventFlexible(eventId: string, flexible: boolean, accessToken: string): Promise<{ eventId: string; flexible: boolean }> {
  return request(`/v1/autopilot/flexible-events/${encodeURIComponent(eventId)}`, accessToken, { method: 'PUT', body: JSON.stringify({ flexible }) });
}
export async function fetchRetainedAutopilotState(accessToken: string): Promise<{ rules: AutopilotRule[]; executions: AutopilotExecution[]; masterPaused: boolean }> {
  return request('/v1/privacy/autopilot', accessToken);
}

/**
 * App Review demo sign-in (docs/33 §8). Off unless the server has APP_REVIEW_EMAIL and
 * APP_REVIEW_CODE set; then it answers ONLY for that one address. Without `code` it says
 * whether to skip the email step; with the code it returns a session for that account.
 */
export type PrecheckoutClaimResponse =
  | { claimed: true; outcomes: string[]; existingAccount?: boolean }
  | { claimed: false; error: string; message?: string };
/**
 * The public Founding 100 count (GET /v1/billing/founding, no session). Never throws: anything
 * unreadable answers null, and joinOfferFor reads null as "unknown", never as a price.
 */
export async function fetchFoundingPlaces(): Promise<{ total: number; remaining: number | null; open: boolean | null } | null> {
  if (!baseUrl) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), requestTimeoutMs);
  try {
    const response = await fetch(`${baseUrl}/v1/billing/founding`, { headers: { accept: 'application/json' }, signal: controller.signal });
    if (!response.ok) return null;
    const body = await response.json() as { total?: unknown; remaining?: unknown; open?: unknown };
    return {
      total: typeof body.total === 'number' ? body.total : 100,
      remaining: typeof body.remaining === 'number' ? body.remaining : null,
      open: typeof body.open === 'boolean' ? body.open : null,
    };
  } catch { return null; }
  finally { clearTimeout(timer); }
}

/**
 * Pay first, account after (docs/33 §10): claim a paid checkout for a new account with the email
 * typed at checkout. No session exists yet; the server creates the account with id = checkout id.
 */
export async function claimPrecheckout(input: { checkoutId: string; email: string }): Promise<PrecheckoutClaimResponse> {
  if (!baseUrl) return { claimed: false, error: 'not_configured' };
  let response: Response;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), requestTimeoutMs);
    try { response = await fetch(`${baseUrl}/v1/billing/precheckout/claim`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(input), signal: controller.signal }); }
    finally { clearTimeout(timer); }
  } catch { return { claimed: false, error: 'unavailable' }; }
  const body = await response.json().catch(() => ({})) as { claimed?: boolean; outcomes?: string[]; existingAccount?: boolean; error?: string; message?: string };
  if (response.ok && body.claimed) return { claimed: true, outcomes: body.outcomes ?? [], ...(body.existingAccount ? { existingAccount: true } : {}) };
  return { claimed: false, error: body.error ?? 'unavailable', ...(body.message ? { message: body.message } : {}) };
}

/**
 * Pay first with an email that already has an account (migration 0096): once the buyer has signed
 * in with the 6-digit code, THIS session attaches the paid checkout to their existing account.
 */
export async function attachPrecheckout(checkoutId: string, accessToken: string): Promise<{ attached: true; outcomes: string[] }> {
  return request('/v1/billing/precheckout/attach', accessToken, { method: 'POST', body: JSON.stringify({ checkoutId }) });
}

/** Preview only: the finished sample account behind "I already have an account" / reset on sign-out. */
export async function previewSample(action: 'sample-account' | 'reset'): Promise<void> {
  if (PREVIEW) await previewRequest(`/v1/preview/${action}`, { method: 'POST' });
}

export async function reviewerSignIn(input: { email: string; code?: string }): Promise<{ review: true; session?: { access_token: string; refresh_token: string } } | null> {
  // The preview's sample server answers like production: the review box only for the review address.
  if (PREVIEW) return previewRequest<{ review: true } | null>('/v1/auth/review-login', { method: 'POST', body: JSON.stringify(input) });
  if (!baseUrl) return null;
  let response: Response;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), requestTimeoutMs);
    try { response = await fetch(`${baseUrl}/v1/auth/review-login`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(input), signal: controller.signal }); }
    finally { clearTimeout(timer); }
  } catch { return null; }
  if (!response.ok) return null;
  return response.json() as Promise<{ review: true; session?: { access_token: string; refresh_token: string } }>;
}

// Forwarding one email at a time to APM (docs/42). The server holds the switch and the consent record.
export interface MailForwarding {
  available: boolean;
  consented: boolean;
  on: boolean;
  address: string | null;
  mailbox: string | null;
  paused: boolean;
  unreadLast30Days: number;
  heldBackLast7Days: number;
  subscriptions: { id: string; service: string; amount: number; currency: string; cadence: string; date: string }[];
}
export async function fetchMailForwarding(accessToken: string): Promise<MailForwarding> { return request<MailForwarding>('/v1/mail-forwarding', accessToken); }
/** consentVersion on a first turn-on; newAddress kills the old address at once. */
export async function turnOnMailForwarding(input: { consentVersion?: string; newAddress?: boolean }, accessToken: string): Promise<MailForwarding> {
  return request<MailForwarding>('/v1/mail-forwarding', accessToken, { method: 'POST', body: JSON.stringify(input) });
}
export async function turnOffMailForwarding(accessToken: string): Promise<void> { await request('/v1/mail-forwarding', accessToken, { method: 'DELETE' }); }
export async function deleteForwardedSubscription(id: string, accessToken: string): Promise<void> { await request(`/v1/mail-forwarding/facts/${encodeURIComponent(id)}`, accessToken, { method: 'DELETE' }); }
