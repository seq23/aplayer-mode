import type {
  AccountabilityPolicy,
  CoachingStyle,
  CoachingInterviewContext,
  Evidence,
  Goal,
  LifeGraphSnapshot,
  NextAction,
  OperatingMode,
  OperatingModeKey,
  AreaKey,
  IntakeProfile,
  PersonalOS,
  PillarName,
  PillarSetting,
  Role,
  Track,
  ActiveTrackKey,
  UserIdentity,
  WeeklyCadence,
} from '@apm/domain';
import { AREA_PILLAR, TRACK_DISPLAY_NAMES, toAreaKey } from '@apm/domain';
import type { ApiEnv } from './env';
import { TRACK_LIBRARY } from './coach/tracks';
import { serviceRpc, supabaseRest } from './db';
import { planHasCapability } from '@apm/policy';
import { getPlatformState } from './platformRepository';

export interface OnboardingPayload {
  displayName: string;
  roles: string[];
  primaryGoal: string;
  currentSeason?: string;
  becoming?: string;
  /** The goal's area (legacy pillar keys are mapped before they get here). */
  pillar?: AreaKey;
}

export interface MethodologyIntakePayload extends OnboardingPayload {
  timezone?: string;
  goalOutcome?: string;
  goalTargetDate?: string;
  firstNextAction?: string;
  northStar?: string;
  values: string[];
  nonNegotiables: string[];
  failurePatterns: string[];
  bodyContext?: string;
  workMoneyContext?: string;
  mindSpiritLearningContext?: string;
  weeklyCadence: WeeklyCadence;
  coachingStyle: CoachingStyle;
  accountability: AccountabilityPolicy;
  /** Critical AREAS (field name kept for older clients). */
  criticalPillars: AreaKey[];
  minimumFloors: Partial<Record<AreaKey, string>>;
  activeAreas?: AreaKey[];
  pillarsEnabled?: PillarName[];
  intakeProfile?: IntakeProfile;
  coachingInterview?: CoachingInterviewContext;
  idempotencyKey?: string;
  trackKeys: ActiveTrackKey[];
  activeMode?: OperatingModeKey;
  morningSequence?: string[];
  schedulingPreference?: PersonalOS['schedulingPreference'];
  hardBoundaries?: string[];
  scoringConfig?: PersonalOS['scoringConfig'];
  foregroundProjectName?: string;
  foregroundProjectObjective?: string;
  reviewGateDays?: 30 | 60 | 90;
}

interface ProfileRow {
  coaching_interviews?: { context: CoachingInterviewContext } | null;
  sales_focus_settings?: { enabled: boolean } | null;
  user_id: string;
  display_name: string;
  timezone: string | null;
  current_season: string | null;
  becoming: string | null;
}

interface RoleRow {
  id: string;
  name: string;
  active: boolean;
  provenance_kind: Role['provenance']['kind'];
  source_type: Role['provenance']['sourceType'];
  source_ref: string | null;
  confidence: number | null;
  created_at: string;
}

interface GoalRow {
  id: string;
  title: string;
  outcome: string | null;
  status: Goal['status'];
  health: Goal['health'];
  pillar: AreaKey | null;
  target_date: string | null;
  priority: number;
  provenance_kind: Goal['provenance']['kind'];
  source_type: Goal['provenance']['sourceType'];
  source_ref: string | null;
  confidence: number | null;
  created_at: string;
}

interface NextActionRow {
  id: string;
  project_id: string | null;
  goal_id: string | null;
  commitment_id: string | null;
  title: string;
  status: NextAction['status'];
  estimated_minutes: number | null;
}

interface EvidenceRow {
  id: string;
  kind: Evidence['kind'];
  summary: string;
  source_type: Evidence['sourceType'];
  source_ref: string | null;
  related_goal_id: string | null;
  related_commitment_id: string | null;
  related_action_id: string | null;
  created_at: string;
}

interface PersonalOSRow {
  user_id: string;
  north_star: string | null;
  core_values: string[];
  non_negotiables: string[];
  failure_patterns: string[];
  body_context: string | null;
  work_money_context: string | null;
  mind_spirit_learning_context: string | null;
  weekly_cadence: WeeklyCadence;
  coaching_style: CoachingStyle;
  accountability: AccountabilityPolicy;
  active_mode: OperatingModeKey;
  foreground_goal_id: string | null;
  morning_sequence: string[];
  scheduling_preference: PersonalOS['schedulingPreference'];
  hard_boundaries: string[];
  scoring_config: PersonalOS['scoringConfig'];
  stabilization_started_at: string | null;
  track_settings?: PersonalOS['trackSettings'] | null;
  pillars_enabled?: PillarName[] | null;
  intake_profile?: IntakeProfile | null;
  body_referral_at?: string | null;
  body_referral_source?: string | null;
  clinician_cleared_at?: string | null;
  installed_at: string;
  updated_at: string;
}

interface PillarSettingRow {
  name: AreaKey;
  pillar?: PillarName | null;
  active: boolean;
  critical: boolean;
  minimum_floor: string | null;
}

interface TrackRow {
  id: string;
  key: ActiveTrackKey;
  name: string;
  active: boolean;
  foreground: boolean;
  provenance_kind: Track['provenance']['kind'];
  source_type: Track['provenance']['sourceType'];
  source_ref: string | null;
  confidence: number | null;
  created_at: string;
}

interface ModeRow {
  id: string;
  key: OperatingModeKey;
  name: string;
  active: boolean;
  provenance_kind: OperatingMode['provenance']['kind'];
  source_type: OperatingMode['provenance']['sourceType'];
  source_ref: string | null;
  confidence: number | null;
  created_at: string;
}

const qs = (value: string) => encodeURIComponent(value);

export async function getLifeGraph(
  env: ApiEnv,
  accessToken: string,
  userId: string,
): Promise<LifeGraphSnapshot> {
  const filter = `user_id=eq.${qs(userId)}`;

  const [
    profiles,
    roleRows,
    goalRows,
    actionRows,
    evidenceRows,
    personalOSRows,
    pillarRows,
    trackRows,
    modeRows,
    platform,
  ] = await Promise.all([
    supabaseRest<ProfileRow[]>(env, accessToken, `/rest/v1/user_profiles?${filter}&select=user_id,display_name,timezone,current_season,becoming,coaching_interviews(context),sales_focus_settings(enabled)&limit=1`),
    supabaseRest<RoleRow[]>(env, accessToken, `/rest/v1/roles?${filter}&select=*&order=created_at.asc`),
    supabaseRest<GoalRow[]>(env, accessToken, `/rest/v1/goals?${filter}&select=*&order=priority.asc,created_at.desc`),
    supabaseRest<NextActionRow[]>(env, accessToken, `/rest/v1/next_actions?${filter}&select=*&order=created_at.desc`),
    supabaseRest<EvidenceRow[]>(env, accessToken, `/rest/v1/evidence?${filter}&select=*&order=created_at.desc`),
    supabaseRest<PersonalOSRow[]>(env, accessToken, `/rest/v1/personal_os?${filter}&select=*&limit=1`),
    supabaseRest<PillarSettingRow[]>(env, accessToken, `/rest/v1/pillar_settings?${filter}&select=*&order=name.asc`),
    supabaseRest<TrackRow[]>(env, accessToken, `/rest/v1/tracks?${filter}&select=*&order=created_at.asc`),
    supabaseRest<ModeRow[]>(env, accessToken, `/rest/v1/operating_modes?${filter}&select=*&order=created_at.asc`),
    getPlatformState(env, accessToken, userId),
  ]);

  const profile = profiles[0];
  const identity: UserIdentity = {
    userId,
    displayName: profile?.display_name ?? '',
    timezone: profile?.timezone ?? undefined,
    currentSeason: profile?.current_season ?? undefined,
    becoming: profile?.becoming ?? undefined,
  };

  const roles: Role[] = roleRows.map((row) => ({
    id: row.id,
    userId,
    name: row.name,
    active: row.active,
    provenance: {
      kind: row.provenance_kind,
      sourceType: row.source_type,
      sourceRef: row.source_ref ?? undefined,
      confidence: row.confidence ?? undefined,
      createdAt: new Date(row.created_at).toISOString(),
    },
  }));

  const goals: Goal[] = goalRows.map((row) => ({
    id: row.id,
    userId,
    title: row.title,
    outcome: row.outcome ?? undefined,
    status: row.status,
    health: row.health,
    pillar: row.pillar ?? undefined,
    targetDate: row.target_date ?? undefined,
    priority: row.priority,
    provenance: {
      kind: row.provenance_kind,
      sourceType: row.source_type,
      sourceRef: row.source_ref ?? undefined,
      confidence: row.confidence ?? undefined,
      createdAt: new Date(row.created_at).toISOString(),
    },
  }));

  const nextActions: NextAction[] = actionRows.map((row) => ({
    id: row.id,
    userId,
    projectId: row.project_id ?? undefined,
    goalId: row.goal_id ?? undefined,
    commitmentId: row.commitment_id ?? undefined,
    title: row.title,
    status: row.status,
    estimatedMinutes: row.estimated_minutes ?? undefined,
  }));

  const evidence: Evidence[] = evidenceRows.map((row) => ({
    id: row.id,
    userId,
    kind: row.kind,
    summary: row.summary,
    sourceType: row.source_type,
    sourceRef: row.source_ref ?? undefined,
    relatedGoalId: row.related_goal_id ?? undefined,
    relatedCommitmentId: row.related_commitment_id ?? undefined,
    relatedActionId: row.related_action_id ?? undefined,
    createdAt: new Date(row.created_at).toISOString(),
  }));

  const pillarSettings: PillarSetting[] = pillarRows.map((row) => ({
    userId,
    name: toAreaKey(row.name, row.minimum_floor ?? undefined) ?? row.name,
    pillar: row.pillar ?? AREA_PILLAR[toAreaKey(row.name, row.minimum_floor ?? undefined) ?? row.name] ?? 'mind',
    active: row.active,
    critical: row.critical,
    minimumFloor: row.minimum_floor ?? undefined,
  }));

  const tracks: Track[] = trackRows.map((row) => ({
    id: row.id,
    userId,
    key: row.key,
    // Display names come from the ONE shared map; the stored name is never shown.
    name: TRACK_DISPLAY_NAMES[row.key] ?? row.name,
    active: row.active,
    foreground: row.foreground,
    provenance: {
      kind: row.provenance_kind,
      sourceType: row.source_type,
      sourceRef: row.source_ref ?? undefined,
      confidence: row.confidence ?? undefined,
      createdAt: new Date(row.created_at).toISOString(),
    },
  }));

  const modes: OperatingMode[] = modeRows.map((row) => ({
    id: row.id,
    userId,
    key: row.key,
    name: row.name,
    active: row.active,
    provenance: {
      kind: row.provenance_kind,
      sourceType: row.source_type,
      sourceRef: row.source_ref ?? undefined,
      confidence: row.confidence ?? undefined,
      createdAt: new Date(row.created_at).toISOString(),
    },
  }));

  const lifeOsEnabled = Boolean(
    platform.entitlement
    && (platform.entitlement.status === 'active' || platform.entitlement.status === 'trialing')
    && platform.entitlement.plan !== 'household'
    && planHasCapability(platform.entitlement.plan, 'life_os_domains'),
  );

  const osRow = personalOSRows[0];
  const personalOS: PersonalOS | undefined = osRow
    ? {
        userId,
        northStar: osRow.north_star ?? undefined,
        values: osRow.core_values ?? [],
        nonNegotiables: osRow.non_negotiables ?? [],
        failurePatterns: osRow.failure_patterns ?? [],
        bodyContext: osRow.body_context ?? undefined,
        workMoneyContext: osRow.work_money_context ?? undefined,
        mindSpiritLearningContext: osRow.mind_spirit_learning_context ?? undefined,
        weeklyCadence: osRow.weekly_cadence ?? { heavyDays: [], lightDays: [] },
        coachingStyle: osRow.coaching_style ?? { firmness: 'direct' },
        accountability: osRow.accountability ?? { dayStart: 'guided' },
        activeMode: osRow.active_mode,
        foregroundGoalId: osRow.foreground_goal_id ?? undefined,
        morningSequence: osRow.morning_sequence ?? [],
        schedulingPreference: osRow.scheduling_preference ?? 'ordered_stack',
        hardBoundaries: osRow.hard_boundaries ?? [],
        scoringConfig: osRow.scoring_config ?? { enabled: true, showSevenDaySnapshot: true },
        stabilizationStartedAt: osRow.stabilization_started_at ?? undefined,
        trackSettings: osRow.track_settings ?? {},
        pillarsEnabled: osRow.pillars_enabled ?? ['mind', 'body', 'spirit'],
        ...(osRow.intake_profile ? { intakeProfile: osRow.intake_profile } : {}),
        ...(osRow.body_referral_at ? { bodyReferral: { since: osRow.body_referral_at, ...(osRow.body_referral_source ? { source: osRow.body_referral_source } : {}) } } : {}),
        ...(osRow.clinician_cleared_at ? { clinicianClearedAt: osRow.clinician_cleared_at } : {}),
        installedAt: new Date(osRow.installed_at).toISOString(),
        updatedAt: new Date(osRow.updated_at).toISOString(),
      }
    : undefined;

  return {
    identity,
    ...(profiles[0]?.coaching_interviews?.context ? { coachingInterview: profiles[0].coaching_interviews.context } : {}),
    salesRoleEnabled: Boolean(profiles[0]?.sales_focus_settings?.enabled),
    roles,
    pillarSettings,
    tracks,
    modes,
    personalOS,
    goals,
    milestones: platform.milestones,
    projects: platform.projects,
    commitments: platform.commitments,
    nextActions,
    routines: platform.routines,
    people: platform.people,
    lifeRelationships: lifeOsEnabled ? platform.lifeRelationships : [],
    lifeAdminItems: lifeOsEnabled ? platform.lifeAdminItems : [],
    preferences: platform.preferences,
    rules: platform.rules,
    radarItems: [],
    evidence,
    connections: platform.connections,
    calendarEvents: platform.calendarEvents,
    messageSignals: platform.messageSignals,
    permissions: platform.permissions,
    actions: platform.actions,
    dayRecords: platform.dayRecords,
    goalPlans: platform.goalPlans,
    planCompletions: platform.planCompletions,
    diaryEntries: platform.diaryEntries,
    weeklyReviews: platform.weeklyReviews,
    osChanges: platform.osChanges,
    entitlement: platform.entitlement,
  };
}

export async function saveOnboarding(
  env: ApiEnv,
  accessToken: string,
  userId: string,
  input: OnboardingPayload,
): Promise<LifeGraphSnapshot> {
  await supabaseRest<void>(env, accessToken, '/rest/v1/rpc/apm_save_onboarding', {
    method: 'POST',
    body: JSON.stringify({
      p_display_name: input.displayName,
      p_roles: input.roles,
      p_primary_goal: input.primaryGoal,
      p_current_season: input.currentSeason ?? null,
      p_becoming: input.becoming ?? null,
      p_pillar: input.pillar ?? null,
    }),
  });
  return getLifeGraph(env, accessToken, userId);
}

export async function saveMethodologyIntake(
  env: ApiEnv,
  accessToken: string,
  userId: string,
  input: MethodologyIntakePayload,
): Promise<LifeGraphSnapshot> {
  // One governed SECURITY DEFINER write (0043): clients have no direct write access to
  // personal_os, tracks or pillar_settings, so nothing here can skip the Week-1 lock,
  // the body referral stop or the OS change flow.
  await supabaseRest<void>(env, accessToken, '/rest/v1/rpc/apm_save_methodology_intake', {
    method: 'POST',
    body: JSON.stringify({
      p_payload: {
        ...(input.coachingInterview ? { coaching_interview: input.coachingInterview } : {}),
        display_name: input.displayName,
        roles: input.roles,
        primary_goal: input.primaryGoal,
        goal_outcome: input.goalOutcome ?? null,
        goal_target_date: input.goalTargetDate ?? null,
        current_season: input.currentSeason ?? null,
        becoming: input.becoming ?? null,
        timezone: input.timezone ?? null,
        pillar: input.pillar ?? null,
        first_next_action: input.firstNextAction ?? null,
        north_star: input.northStar ?? null,
        values: input.values,
        non_negotiables: input.nonNegotiables,
        failure_patterns: input.failurePatterns,
        body_context: input.bodyContext ?? null,
        work_money_context: input.workMoneyContext ?? null,
        mind_spirit_learning_context: input.mindSpiritLearningContext ?? null,
        weekly_cadence: input.weeklyCadence,
        coaching_style: input.coachingStyle,
        accountability: input.accountability,
        critical_pillars: input.criticalPillars,
        minimum_floors: input.minimumFloors,
        ...(input.activeAreas ? { active_areas: input.activeAreas } : {}),
        ...(input.pillarsEnabled ? { pillars_enabled: input.pillarsEnabled } : {}),
        ...(input.intakeProfile ? { intake_profile: input.intakeProfile } : {}),
        // The full Track set, named from the one display-name map (@apm/domain).
        tracks: input.trackKeys.map((key) => ({ key, name: TRACK_LIBRARY[key].name })),
        active_mode: input.activeMode ?? 'standard',
        morning_sequence: (input.morningSequence ?? []).slice(0, 5),
        scheduling_preference: input.schedulingPreference ?? 'ordered_stack',
        hard_boundaries: input.hardBoundaries ?? [],
        scoring_config: input.scoringConfig ?? { enabled: true, showSevenDaySnapshot: true },
      },
    }),
  });

  const graphAfterBase = await getLifeGraph(env, accessToken, userId);
  const foregroundGoal = graphAfterBase.goals.find((goal) => goal.priority === 1 && goal.status === 'active');
  if (foregroundGoal) {
    await supabaseRest(env, accessToken, `/rest/v1/projects?user_id=eq.${qs(userId)}&foreground=eq.true`, {
      method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ foreground: false, updated_at: new Date().toISOString() }),
    });
    await supabaseRest(env, accessToken, '/rest/v1/projects?on_conflict=id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify([{
        user_id: userId,
        goal_id: foregroundGoal.id,
        title: input.foregroundProjectName ?? foregroundGoal.title,
        objective: input.foregroundProjectObjective ?? foregroundGoal.outcome ?? foregroundGoal.title,
        status: 'active',
        foreground: true,
        review_gate_days: input.reviewGateDays ?? 30,
        review_gate_at: new Date(Date.now() + (input.reviewGateDays ?? 30) * 86_400_000).toISOString().slice(0, 10),
      }]),
    });
  }

  return getLifeGraph(env, accessToken, userId);
}

export async function setOperatingMode(
  env: ApiEnv,
  accessToken: string,
  userId: string,
  mode: OperatingModeKey,
): Promise<LifeGraphSnapshot> {
  await supabaseRest<void>(env, accessToken, '/rest/v1/rpc/apm_set_operating_mode', {
    method: 'POST',
    body: JSON.stringify({ p_mode: mode }),
  });
  return getLifeGraph(env, accessToken, userId);
}

export async function saveNextAction(
  env: ApiEnv,
  userId: string,
  input: {
    requestId: string;
    title: string;
    goalId?: string;
    projectId?: string;
    estimatedMinutes?: number;
  },
): Promise<{ action: NextAction; replayed: boolean }> {
  const result = await serviceRpc<{ action: NextActionRow; replayed: boolean }>(
    env,
    'apm_service_save_next_action',
    {
      p_user_id: userId,
      p_request_id: input.requestId,
      p_title: input.title,
      p_goal_id: input.goalId ?? null,
      p_project_id: input.projectId ?? null,
      p_estimated_minutes: input.estimatedMinutes ?? null,
    },
  );
  return {
    replayed: Boolean(result.replayed),
    action: {
      id: result.action.id,
      userId,
      projectId: result.action.project_id ?? undefined,
      goalId: result.action.goal_id ?? undefined,
      commitmentId: result.action.commitment_id ?? undefined,
      title: result.action.title,
      status: result.action.status,
      estimatedMinutes: result.action.estimated_minutes ?? undefined,
    },
  };
}

export async function completeNextAction(
  env: ApiEnv,
  accessToken: string,
  userId: string,
  actionId: string,
): Promise<{ action: NextAction; evidence: Evidence } | null> {
  const result = await supabaseRest<{ action: NextActionRow; evidence: EvidenceRow } | null>(
    env,
    accessToken,
    '/rest/v1/rpc/apm_complete_next_action',
    { method: 'POST', body: JSON.stringify({ p_action_id: actionId }) },
  );
  if (!result) return null;
  return {
    action: {
      id: result.action.id,
      userId,
      projectId: result.action.project_id ?? undefined,
      goalId: result.action.goal_id ?? undefined,
      commitmentId: result.action.commitment_id ?? undefined,
      title: result.action.title,
      status: result.action.status,
      estimatedMinutes: result.action.estimated_minutes ?? undefined,
    },
    evidence: {
      id: result.evidence.id,
      userId,
      kind: result.evidence.kind,
      summary: result.evidence.summary,
      sourceType: result.evidence.source_type,
      sourceRef: result.evidence.source_ref ?? undefined,
      relatedGoalId: result.evidence.related_goal_id ?? undefined,
      relatedCommitmentId: result.evidence.related_commitment_id ?? undefined,
      relatedActionId: result.evidence.related_action_id ?? undefined,
      createdAt: new Date(result.evidence.created_at).toISOString(),
    },
  };
}

/**
 * The name the person typed (sign-up, the pay-first return page, Settings) saved to the identity
 * the app greets with (user_profiles.display_name, read back as identity.displayName). Written as
 * the user (RLS: own row only); an upsert, so an account the server created without a profile row
 * still gets one.
 */
export async function saveDisplayName(env: ApiEnv, accessToken: string, userId: string, displayName: string): Promise<void> {
  await supabaseRest<void>(env, accessToken, '/rest/v1/user_profiles?on_conflict=user_id', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify([{ user_id: userId, display_name: displayName, updated_at: new Date().toISOString() }]),
  });
}
