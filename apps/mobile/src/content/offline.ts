// Which screens the offline screen covers (src/components/OfflineGate.tsx). Pure, so apps/mobile/test
// runs it in Node.
import { joinPlanLink } from '../billing/joinPlans';

/**
 * Screens that only show words, readable while the sign-in cannot be checked. Every screen not
 * listed waits for the check. /privacy, /terms and /support are plain files on the web host: this
 * app is never loaded for them.
 */
const OPEN_SCREENS: ReadonlySet<string> = new Set(['/welcome', '/settings/privacy', '/settings/privacy/how-ai-works']);

/** `plan` is the /join?plan= link: those pages are words only; plain /join opens a checkout. */
export function needsAccount(pathname: string, plan: unknown): boolean {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/join') return !joinPlanLink(plan);
  return !OPEN_SCREENS.has(path);
}
