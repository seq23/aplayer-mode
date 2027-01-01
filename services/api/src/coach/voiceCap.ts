/**
 * Who is paying, from our own billing records (0135): the month's shared ElevenLabs limit grows with
 * each paying member (policy COACH_MEDIA_LIMITS.liveVoiceBudget). A failed or unclear read is never
 * "someone pays": nobody is counted, so the base limit applies, and `checked` is false so it can be
 * reported as "couldn't check".
 */
import { requireSupabaseConfig, type ApiEnv, type PayingMembers } from '../env';

export interface VoiceBudgetRead extends PayingMembers {
  /** This month's recorded ElevenLabs use, or null when it could not be read. */
  usedMicroUsd: number | null;
  checked: boolean;
}

const count = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;

async function readBudget(env: ApiEnv, fetcher: typeof fetch): Promise<{ coach?: unknown; autopilot?: unknown; usedMicroUsd?: unknown } | null> {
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
    if (answer && count(answer.coach) && count(answer.autopilot) && count(answer.usedMicroUsd)) {
      return { coach: answer.coach, autopilot: answer.autopilot, usedMicroUsd: answer.usedMicroUsd, checked: true };
    }
  } catch {
    // Falls through to "couldn't check".
  }
  console.warn("coach voice limit: couldn't check who is paying; the base limit applies");
  return { coach: 0, autopilot: 0, usedMicroUsd: null, checked: false };
}
