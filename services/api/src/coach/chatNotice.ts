/**
 * The notice a member sees once before a model may read a typed coach message for age (0139).
 * Nothing is read for a member who has not seen it, or when the record cannot be read.
 */
import { COACH_CHAT_AGE_NOTICE_VERSION } from '@apm/policy';
import { serviceRpc } from '../db';
import type { ApiEnv } from '../env';

export async function chatNoticeAccepted(env: ApiEnv, userId: string): Promise<boolean | 'unknown'> {
  try {
    const accepted = await serviceRpc<unknown>(env, 'apm_service_coach_chat_notice_accepted', { p_user_id: userId, p_notice_version: COACH_CHAT_AGE_NOTICE_VERSION });
    return accepted === true || accepted === false ? accepted : 'unknown';
  } catch {
    return 'unknown';
  }
}

/** Stores the tap for the CURRENT version only; an old or forged version is refused. */
export async function acceptChatNotice(env: ApiEnv, userId: string, noticeVersion: string): Promise<{ ok: true; acceptedAt: string } | { ok: false; status: 409 | 503; error: string }> {
  if (noticeVersion !== COACH_CHAT_AGE_NOTICE_VERSION) return { ok: false, status: 409, error: 'notice_version_changed' };
  try {
    const saved = await serviceRpc<{ accepted?: boolean; acceptedAt?: string }>(env, 'apm_service_coach_accept_chat_notice', { p_user_id: userId, p_notice_version: noticeVersion });
    return saved?.accepted === true && typeof saved.acceptedAt === 'string' ? { ok: true, acceptedAt: saved.acceptedAt } : { ok: false, status: 503, error: 'chat_notice_not_saved' };
  } catch {
    return { ok: false, status: 503, error: 'chat_notice_not_saved' };
  }
}
