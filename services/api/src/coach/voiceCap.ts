/**
 * Who is paying, from our own billing records (0136): the month's shared ElevenLabs limit grows with
 * each paying member (policy COACH_MEDIA_LIMITS.liveVoiceBudget). A failed or unclear read is never
 * "someone pays": nobody is counted, so the base limit applies, and `checked` is false so it can be
 * reported as "couldn't check".
 */
import { requireSupabaseConfig, type ApiEnv, type PayingMembers } from '../env';

export interface VoiceBudgetRead extends PayingMembers {
  checked: boolean;
  /** What coach voice notes have spent this month. Unread = 0, which leaves calls less room. */
  noteMicroUsd: number;
  /** Voice calls running now; one more beside them is held at the burst price. null = unread. */
  openCalls: number | null;
}

const count = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;

async function readBudget(env: ApiEnv, fetcher: typeof fetch): Promise<Partial<Record<'coach' | 'autopilot' | 'noteMicroUsd' | 'openCalls', unknown>> | null> {
  const { url } = requireSupabaseConfig(env);
  const secret = env.SUPABASE_SECRET_KEY;
  if (!secret) throw new Error('no service credential');
  const headers = new Headers({ apikey: secret, 'content-type': 'application/json' });
  if (secret.split('.').length === 3) headers.set('authorization', `Bearer ${secret}`);
  const response = await fetcher(`${url}/rest/v1/rpc/apm_service_coach_voice_budget`, { method: 'POST', headers, body: '{}' });
  if (!response.ok) throw new Error(`coach voice budget failed ${response.status}`);
  return response.json();
}

export async function payingVoiceMembers(env: ApiEnv, fetcher: typeof fetch = fetch): Promise<VoiceBudgetRead> {
  try {
    const answer = await readBudget(env, fetcher);
    if (answer && count(answer.coach) && count(answer.autopilot)) {
      return {
        coach: answer.coach, autopilot: answer.autopilot, checked: true,
        noteMicroUsd: count(answer.noteMicroUsd) ? answer.noteMicroUsd : 0,
        openCalls: count(answer.openCalls) ? answer.openCalls : null,
      };
    }
  } catch {
    // Falls through to "couldn't check".
  }
  console.warn("coach voice limit: couldn't check who is paying; the base limit applies");
  return { coach: 0, autopilot: 0, checked: false, noteMicroUsd: 0, openCalls: null };
}
