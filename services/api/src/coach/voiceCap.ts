/**
 * Whether anyone is actively paying for a Virtual AI Coach, from our own billing records (0125). The
 * shared voice-call limit is $4 until somebody is, then $9. A failed or unclear read is never "yes":
 * the lower limit applies and `checked` is false, so it can be reported as "couldn't check".
 */
import type { ApiEnv } from '../env';
import { serviceRpc } from '../db';

export async function payingCoachMember(env: ApiEnv): Promise<{ paying: boolean; checked: boolean }> {
  try {
    const answer = await serviceRpc<unknown>(env, 'apm_service_coach_paying_member_exists', {});
    if (typeof answer === 'boolean') return { paying: answer, checked: true };
  } catch {
    // Falls through to "couldn't check".
  }
  console.warn("coach voice limit: couldn't check for a paying coach member; the lower limit applies");
  return { paying: false, checked: false };
}
