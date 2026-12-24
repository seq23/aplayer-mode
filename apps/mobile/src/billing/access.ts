// Can this account run the daily loop or Virtual AI Coach? Mirrors the server's
// entitlementIsUsable (services/api/src/entitlement.ts), computeCoachAccessTier
// (services/api/src/billing.ts), and private.apm_has_core_access (0044) so the app
// never offers a button the server will refuse: a new account with no plan sees "pick a
// plan", never a check-in that fails (docs/35 E5).
import { neverHadPlan, type SubscriptionEntitlement } from '@apm/domain';
import type { CoachAccessTier, CoachPersonaId } from '@apm/policy';

export interface CoachAddonState {
  status: 'active' | 'trialing' | 'past_due' | 'cancelled' | 'expired';
  store: 'app_store' | 'google_play' | 'web' | null;
  period: 'monthly' | 'annual' | null;
  periodEnd: string | null;
  renews: boolean;
  cancelAtPeriodEnd: boolean;
  billingIssue: boolean;
}

export interface CoachAccessState {
  tier: CoachAccessTier;
  standalone: boolean;
  duplicateWarning: boolean;
  liveVoiceSecondsRemaining: number;
  dynamicClipsRemaining: number;
  voiceNotesRemainingToday: number;
  activePersonaId: CoachPersonaId | null;
  voiceAutoplay: boolean;
  coachAddon: CoachAddonState | null;
}

export interface AccessSubject {
  entitlement?: SubscriptionEntitlement;
  coachAccess?: CoachAccessState | null;
}

export function hasDailyLoopAccess(entitlement: SubscriptionEntitlement | undefined, now = new Date()): boolean {
  if (!entitlement || (entitlement.status !== 'active' && entitlement.status !== 'trialing')) return false;
  if (entitlement.plan === 'beta') {
    return !entitlement.provider && Boolean(entitlement.currentPeriodEnd) && Date.parse(entitlement.currentPeriodEnd!) > now.getTime();
  }
  return true;
}

/** True when Group 2 Virtual AI Coach add-on is currently active or trialing and not expired. */
export function hasCoachAddonAccess(coachAccess: CoachAccessState | null | undefined, now = new Date()): boolean {
  const addon = coachAccess?.coachAddon;
  if (!addon || (addon.status !== 'active' && addon.status !== 'trialing')) return false;
  if (addon.periodEnd && Date.parse(addon.periodEnd) <= now.getTime()) return false;
  return true;
}

/**
 * Effective Virtual AI Coach tier mirroring server computeCoachAccessTier:
 *   - 'full_coach' -> Group 2 Virtual AI Coach (standalone or stacked) OR Group 1 Autopilot + Coach Bundle
 *   - 'cindy_only' -> Tier 3 Autopilot only (Cindy Mercer + 15 live voice min/mo)
 *   - 'none'       -> Tier 1 / Tier 2 / no plan (default APM text coach only)
 */
export function coachAccessTier(subject: AccessSubject | null | undefined, now = new Date()): CoachAccessTier {
  const serverTier = subject?.coachAccess?.tier;
  if (serverTier === 'none' || serverTier === 'cindy_only' || serverTier === 'full_coach') {
    return serverTier;
  }
  const osUsable = hasDailyLoopAccess(subject?.entitlement, now);
  const osBundle = osUsable && subject?.entitlement?.plan === 'autopilot' && Boolean(subject?.entitlement?.includesVirtualCoach);
  const osAutopilot = osUsable && subject?.entitlement?.plan === 'autopilot';
  const addonActive = hasCoachAddonAccess(subject?.coachAccess, now);
  if (addonActive || osBundle) return 'full_coach';
  if (osAutopilot) return 'cindy_only';
  return 'none';
}

/** True when the user holds Virtual AI Coach alone (no active Executive OS plan). */
export function isStandaloneCoachUser(subject: AccessSubject | null | undefined, now = new Date()): boolean {
  if (subject?.coachAccess?.standalone === true) return true;
  return hasCoachAddonAccess(subject?.coachAccess, now) && !hasDailyLoopAccess(subject?.entitlement, now);
}

/** True when the user has either an active Executive OS tier OR an active Virtual AI Coach plan. */
export function hasAnyAppAccess(subject: AccessSubject | null | undefined, now = new Date()): boolean {
  return hasDailyLoopAccess(subject?.entitlement, now)
    || hasCoachAddonAccess(subject?.coachAccess, now)
    || coachAccessTier(subject, now) !== 'none';
}

export type AppLandingRoute = '/(tabs)/today' | '/(tabs)/apm' | '/intake' | '/welcome';

/** Where app/index.tsx routes a user once session & account state finish loading. */
export function landingRouteFor(input: {
  signedIn: boolean;
  hasPersonalOS: boolean;
  startedIntake: boolean;
  entitlement?: SubscriptionEntitlement;
  coachAccess?: CoachAccessState | null;
}, now = new Date()): AppLandingRoute {
  if (input.signedIn && input.hasPersonalOS) return '/(tabs)/today';
  if (input.signedIn && isStandaloneCoachUser({ entitlement: input.entitlement, coachAccess: input.coachAccess }, now)) {
    return '/(tabs)/apm';
  }
  if (input.startedIntake || input.signedIn) return '/intake';
  return '/welcome';
}

/** Calm opt-in card shown to standalone Virtual AI Coach users who open Today, Radar, or Goals. */
export function standaloneOsOptInCopy(surface: 'today' | 'radar' | 'goals'): { title: string; body: string; primaryAction: string; secondaryAction: string } {
  const detail = surface === 'today'
    ? 'Add an Executive OS plan anytime to turn on your daily agenda, check-ins, and calendar planning.'
    : surface === 'radar'
      ? 'Add an Executive OS plan anytime to turn on Radar for upcoming deadlines, commitments, and calendar overlaps.'
      : 'Add an Executive OS plan anytime to turn your goals into 90-day plans with one clear daily step.';
  return {
    title: 'Your Virtual AI Coach is ready on the Coach tab.',
    body: `${detail} Your coaching works right now without an Executive OS plan.`,
    primaryAction: 'Open Coach',
    secondaryAction: 'See Executive OS plans',
  };
}

/**
 * What the "no plan yet" card on Today says, per build. Never a dead end. `canBuyHere` is
 * true in a store build that can buy in-app AND in the web app / sideload APK (card
 * checkout, docs/33 §9): those must never be told to go to a store app.
 */
export function noPlanCopy(canBuyHere: boolean, entitlement?: SubscriptionEntitlement): { label: string; title: string; body: string; action: string } {
  // A member who had a plan is never told "Day 1 is ready" again, and one who never had a plan is
  // never told it ended.
  const status = neverHadPlan(entitlement) ? undefined : entitlement?.status;
  if (status === 'past_due') {
    return {
      label: 'Payment problem',
      title: 'Your last payment did not go through.',
      body: 'Everything you set up is saved. Open your plan to see how to fix the payment.',
      action: 'Open my plan',
    };
  }
  if (status) {
    return {
      // An active or trialing row with nothing on it did not "end"; say only what is true.
      label: status === 'expired' || status === 'cancelled' ? 'Your plan ended' : 'No plan is on',
      title: canBuyHere ? 'Pick a plan to carry on.' : 'Plans are chosen in the iPhone or Android app.',
      body: canBuyHere
        ? 'Pick a plan and your daily agenda, check-ins and coaching rhythm are back on. Everything you set up is saved.'
        : 'Everything you set up is saved to your account. Open A Player Mode on your phone, sign in the same way, and pick a plan there.',
      action: canBuyHere ? 'See plans' : 'See what each plan does',
    };
  }
  return canBuyHere
    ? {
        label: 'Day 1 is ready',
        title: 'Your OS is ready. Pick a plan to start Day 1.',
        body: 'Your daily agenda, check-ins and coaching rhythm start when you pick a plan. Everything you set up is saved.',
        action: 'See plans',
      }
    : {
        label: 'Day 1 is ready',
        title: 'Your OS is ready. Plans are chosen in the iPhone or Android app.',
        body: 'Everything you set up is saved to your account. Open A Player Mode on your phone, sign in the same way, and pick a plan there. Day 1 starts the moment you do.',
        action: 'See what each plan does',
      };
}
