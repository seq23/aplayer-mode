// What works today, so no screen promises what is switched off. Each answer is the same switch
// the feature itself runs on, so its wording comes back by itself when the feature is turned on.
import type { ApiEnv } from './env';
import { actionDomainEnabled, actionsGloballyEnabled } from './env';
import { hasEligibleRoute } from './aiGateway';
import { emailSignalRoute } from './connectors/email';

export async function mailReadEnabled(env: ApiEnv, accessToken: string): Promise<boolean> {
  if (!env.OPENROUTER_API_KEY) return false;
  // Unreadable routes are "not on", never "on".
  return hasEligibleRoute(env, accessToken, emailSignalRoute).catch(() => false);
}

export const emailActionsEnabled = (env: ApiEnv): boolean => actionsGloballyEnabled(env) && actionDomainEnabled(env, 'email');
