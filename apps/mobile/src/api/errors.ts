// Plain-language API errors (docs/35 E4). A person never sees an error code, an HTTP
// status or a request id; those stay on the error object for code and support.

/** Server error codes → what the person reads. Anything unknown falls back by status. */
const CODE_COPY: Record<string, string> = {
  unauthorized: 'Your sign-in expired. Sign in again; nothing you saved is lost.',
  entitlement_required: 'Your plan does not include this yet. Pick a plan in Settings → Your plan.',
  life_os_required: 'This part needs Executive Suite or Autopilot. See Settings → Your plan.',
  plan_autonomy_ceiling: 'Your plan does not allow that much autonomy. See Settings → Your plan.',
  install_in_progress: 'Your OS is already installing. Give it a moment.',
  mail_needs_executive_suite: 'APM reads Outlook Mail only for subscription alerts, on Executive Suite and Autopilot, so it won’t ask for your mail on this plan.',
  mail_forwarding_consent_required: 'Read the words on this screen and agree first. Nothing was turned on.',
  mail_forwarding_off: 'Forwarding email to APM is not switched on yet.',
  mail_forwarding_plan_required: 'Forwarding email is on Executive Suite and Autopilot. See Settings → Your plan.',
  mail_forwarding_email_unconfirmed: 'Confirm your sign-in email first. APM only accepts mail forwarded from it.',
  outlook_mail_required: 'Mail works with Outlook Mail only for now; Gmail can’t be connected yet.',
  connection_needs_reauth: 'Reconnect this account in Connections, then try again.',
  google_oauth_client_secret_missing: 'Google Calendar can’t be connected yet. Try again later.',
  microsoft_oauth_client_secret_missing: 'Outlook can’t be connected yet. Try again later.',
  connector_oauth_failed: 'The account didn’t connect. Try again.',
  undo_slot_taken: 'The old time is taken now, so the event stayed at its new time. Nothing was double-booked.',
  connector_provider_unavailable: 'Google or Microsoft didn’t answer, so nothing was connected. Try again in a minute.',
  oauth_session_mismatch: 'This link was started from a different A Player Mode account, so nothing was connected. Start again from Settings → Connections.',
  oauth_flow_expired: 'That connection link expired or was already used. Start again from Settings → Connections.',
  invalid_oauth_state: 'That connection link expired or was already used. Start again from Settings → Connections.',
  oauth_cancelled: 'The connection was cancelled. Nothing changed.',
  google_connector_not_configured: 'Google Calendar can’t be connected yet. Try again later.',
  microsoft_connector_not_configured: 'Outlook can’t be connected yet. Try again later.',
  proposal_stale: 'The source changed since this was prepared. This proposal is no longer available.',
  action_not_authorized: 'Check your plan and Settings → Privacy → Autonomy before approving this action.',
  invalid_request: 'Something in that was not quite right. Check it and try again.',
  confirmation_required: 'Confirm first, then try again.',
  rate_limited: 'Too many tries. Wait a minute and try again.',
  service_unavailable: 'APM is busy right now. Try again in a minute.',
  age_confirmation_required: 'A Player Mode is for adults. Confirm you are 18 or older to continue.',
  health_data_consent_required: 'This needs your consent to health data. Turn it on in Settings → Privacy → Consumer health data.',
  policy_version_outdated: 'The health data policy changed. Read the current version, then agree again.',
  coach_access_required: 'Virtual AI Coach features require Autopilot or Virtual AI Coach. See Settings → Your plan.',
  coach_persona_not_entitled: 'Unlock every AI coach with Virtual AI Coach or the Autopilot + Virtual AI Coach bundle.',
  live_voice_minutes_depleted: 'You have used this month’s live voice minutes. Text coaching keeps working, and live minutes reset next month.',
  live_voice_not_configured: 'Live voice coaching is unavailable right now. Text coaching keeps working.',
  voice_notes_daily_cap: 'You reached today’s voice-note limit. Text coaching keeps working, and voice notes reset tomorrow.',
  dynamic_clips_monthly_cap: 'You reached this month’s video recap limit. Your written weekly debrief is ready below.',
  live_notice_required: 'Read the short notice about live calls first.',
  live_notice_unreadable: 'Live calls are unavailable for a moment. Text coaching keeps working.',
  notice_not_saved: 'Your answer did not save, so no call started. Try again.',
  notice_version_changed: 'The live-call notice changed. Update A Player Mode to read the new one.',
  live_video_capacity: 'Video calls are full right now, and no minutes were used. Try a voice call, or use text coaching.',
  call_in_progress: 'Your last call is still closing. Try again in a few seconds.',
  call_starting: 'Your call is connecting. One moment.',
  call_already_ended: 'That call has ended. Start a new one.',
  provider_out_of_minutes: 'Live calls are paused for now. Text coaching keeps working.',
  provider_unavailable: 'The call service did not answer, so no minutes were used. Try again in a minute.',
  provider_not_configured: 'Live calls are unavailable right now. Text coaching keeps working.',
  coach_media_monthly_cap: 'You reached this month’s voice and video allowance. Text coaching keeps working.',
  coach_media_disabled: 'Voice and video coaching is paused right now. Text coaching keeps working.',
  safety_stop_blocks_media: 'Coaching media paused so you can focus on support right now.',
  executive_review_required: 'Thinking tools are available inside Executive Review. Switch to Executive Review first.',
  reference_not_found: 'That goal, project, or win is no longer on this account. Pick another and try again.',
  invalid_reference: 'That project belongs to a different goal. Pick a matching goal or project.',
  action_not_executable: 'Write one physical step you can actually do, like "Send the one-page sample".',
  request_reused: 'That save was already used for another step. Close and try again.',
  stale_edit: 'This item changed on another device. Reload to see the latest version.',
  commitment_already_done: 'That promise is already marked done and cannot be reopened.',
  action_not_eligible: 'Only verified or prepared team deliveries can be updated here.',
  sales_role_not_enabled: 'Turn on your selling role first to use Where your next sale comes from.',
};

export const OFFLINE_COPY = 'You seem to be offline. Check your connection and try again.';
export const TIMEOUT_COPY = 'APM is taking too long to answer. Check your connection and try again.';

/** A server `message` is shown only when it reads like a sentence (never a snake_case code). */
function isHumanSentence(text: string | undefined): text is string {
  return Boolean(text && /\s/.test(text.trim()) && !/^[a-z0-9_.:-]+$/i.test(text.trim()));
}

export function friendlyApiMessage(status: number, body: { error?: string; message?: string } = {}): string {
  if (isHumanSentence(body.message)) return body.message.trim();
  if (body.error && CODE_COPY[body.error]) return CODE_COPY[body.error]!;
  if (status === 401) return CODE_COPY.unauthorized!;
  if (status === 403) return 'That is not available on your account right now.';
  if (status === 404) return 'That is no longer there. Pull to refresh or go back.';
  if (status === 409) return 'That already changed. Refresh and try again.';
  if (status === 429) return CODE_COPY.rate_limited!;
  if (status >= 500) return 'APM had a problem on its side. Try again in a minute.';
  return 'That did not work. Try again.';
}

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly requestId?: string;
  /** A refused video call the server says a voice call can replace (Tavus full, out of minutes or down). */
  readonly fallback?: 'voice';
  /** The server's plain-language reasons a plan was refused (POST /v1/year-plan year_plan_invalid). */
  readonly problems?: string[];
  constructor(status: number, body: { error?: string; message?: string; fallback?: unknown; problems?: unknown } = {}, requestId?: string) {
    super(friendlyApiMessage(status, body));
    this.name = 'ApiError';
    this.status = status;
    if (body.error) this.code = body.error;
    if (body.fallback === 'voice') this.fallback = 'voice';
    if (Array.isArray(body.problems)) this.problems = body.problems.filter((p): p is string => typeof p === 'string' && isHumanSentence(p));
    if (requestId) this.requestId = requestId;
  }
}

/** Network failures and timeouts become plain sentences too (status 0). */
export function networkError(cause: unknown): ApiError {
  const timedOut = (cause as { name?: string } | undefined)?.name === 'AbortError';
  const error = new ApiError(0, { message: timedOut ? TIMEOUT_COPY : OFFLINE_COPY });
  return error;
}

export function errorStatus(error: unknown): number | undefined {
  return error instanceof ApiError ? error.status : undefined;
}

export function errorCode(error: unknown): string | undefined {
  return error instanceof ApiError ? error.code : undefined;
}

/** The one way a screen turns any thrown value into words for a person. */
export function plainError(error: unknown, fallback: string): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && isHumanSentence(error.message) && !/\(\d{3}\)|EXPO_PUBLIC|configured/i.test(error.message)) return error.message;
  return fallback;
}

/**
 * For the log only, never shown: the code a store SDK error carries (RevenueCat's PurchasesError:
 * PURCHASES_ERROR_CODE as a string) and its own words, so a device log names the real cause.
 */
export function errorDiagnostic(error: unknown): { code?: string; detail: string } {
  const err = (error ?? {}) as { code?: unknown; message?: unknown; underlyingErrorMessage?: unknown; userInfo?: { readableErrorCode?: unknown } };
  const code = typeof err.code === 'string' || typeof err.code === 'number' ? String(err.code) : undefined;
  const words = [err.userInfo?.readableErrorCode, err.message, err.underlyingErrorMessage].filter((w): w is string => typeof w === 'string' && w.length > 0);
  return code === undefined ? { detail: words.join(' | ').slice(0, 300) } : { code, detail: words.join(' | ').slice(0, 300) };
}
