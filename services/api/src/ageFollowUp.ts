/**
 * An under-18 check that did not finish: a call whose words were not all read, or a mark that did
 * not save. It is never treated as an adult answer. The account, the call and the time are kept in
 * the database (never the words, migration 0138) and the owner is emailed once a day to look
 * (RUNBOOK). The email names no account: the age fact goes nowhere but the database.
 */
import { sendOwnerAlert } from './coach/voiceCapAlert';
import { serviceRpc } from './db';
import type { ApiEnv } from './env';

export type AgeFollowUp = 'call_unread' | 'mark_unsaved';

export const AGE_FOLLOW_UP_EMAIL = {
  call_unread: {
    subject: "A Player Mode: a call's age was not read",
    text: 'A live call was not fully read for the age of the person who called, so it is not counted as an adult. See private.age_follow_ups (RUNBOOK, "Age follow-ups").',
  },
  mark_unsaved: {
    subject: 'A Player Mode: an under-18 mark did not save',
    text: 'Somebody said they are under 18 and the mark could not be saved, so the account may still be open. See private.age_follow_ups and the Worker log line "APM under-18 flag not saved" (RUNBOOK, "Age follow-ups").',
  },
};

/** True once the row is saved. The email is sent either way. */
export async function noteAgeFollowUp(env: ApiEnv, userId: string, kind: AgeFollowUp, callId = ''): Promise<boolean> {
  let saved = true;
  try {
    await serviceRpc(env, 'apm_service_age_follow_up', { p_user_id: userId, p_kind: kind, p_call_id: callId, p_done: false });
  } catch (error) {
    saved = false;
    console.error('NAMED STOP [AGE_FOLLOW_UP_NOT_SAVED]', { kind, message: error instanceof Error ? error.message : String(error) });
  }
  await sendOwnerAlert(env, `age-${kind}-${new Date().toISOString().slice(0, 10)}`, AGE_FOLLOW_UP_EMAIL[kind], fetch);
  return saved;
}

/** A later resend read the whole call. A failure leaves the row, which only asks somebody to look. */
export async function clearCallAgeFollowUp(env: ApiEnv, userId: string, callId: string): Promise<void> {
  await serviceRpc(env, 'apm_service_age_follow_up', { p_user_id: userId, p_kind: 'call_unread', p_call_id: callId, p_done: true }).catch(() => undefined);
}
