import type { IntegrationKind, IntegrationProvider } from '@apm/domain';
import type { ApiEnv } from '../env';
import { decryptConnectorCredential, encryptConnectorCredential } from '../crypto';
import { SERVICE_ROLE_TOKEN, supabaseRest } from '../db';

/** No call to a calendar or mail provider may hang a request or the schedule: each one gives up. */
export const PROVIDER_TIMEOUT_MS = 20_000;
export const providerFetch = (url: string, init: RequestInit = {}) => fetch(url, { ...init, signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS) });

/** A provider saying "too many requests": nothing asks it again before the time it gave. */
export class ProviderBusy extends Error {
  constructor(message: string, readonly retryAfterMs: number) { super(message); }
}
const BUSY_WAIT_MS = 60 * 60_000;
const BUSY_WAIT_MAX_MS = 24 * 60 * 60_000;

/** Retry-After is seconds or a date. Without a usable one, an hour; never more than a day. */
function retryAfter(header: string | null): number {
  if (!header) return BUSY_WAIT_MS;
  const seconds = Number(header);
  const wait = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - Date.now();
  return wait > 0 ? Math.min(wait, BUSY_WAIT_MAX_MS) : BUSY_WAIT_MS;
}

/** The error for a provider read that failed. Graph says busy with 429; Google with 429, or 403 and a rate reason. */
export async function providerReadError(response: Response, code: string): Promise<Error> {
  const body = response.status === 403
    ? await response.json().catch(() => null) as { error?: { errors?: Array<{ reason?: string }> } } | null
    : null;
  const busy = response.status === 429
    || Boolean(body?.error?.errors?.some(({ reason }) => reason === 'rateLimitExceeded' || reason === 'userRateLimitExceeded'));
  const message = `${code}:${response.status}`;
  return busy ? new ProviderBusy(message, retryAfter(response.headers.get('retry-after'))) : new Error(message);
}

export interface ConnectorTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  tokenType?: string;
  scope?: string;
}

interface ConnectionSecretRow {
  id: string;
  provider: IntegrationProvider;
  kind: IntegrationKind;
  encrypted_credentials: string | null;
  credential_iv: string | null;
  paused_at?: string | null;
  status?: string;
}

/**
 * Read consent is the default. `act` is a separate, explicit consent (docs/22:
 * connecting one capability never implies another) that adds the provider write
 * scopes Autopilot classes check for in the database (migration 0033).
 */
export function oauthScopes(provider: 'google' | 'microsoft', kind: IntegrationKind, access: 'read' | 'act' = 'read'): string[] {
  if (provider === 'google') {
    if (kind === 'email') throw new Error('outlook_mail_required');
    const base = ['openid', 'email', 'https://www.googleapis.com/auth/calendar.events.readonly'];
    return access === 'act' ? [...base, 'https://www.googleapis.com/auth/calendar.events'] : base;
  }
  const base = kind === 'calendar'
    ? ['openid', 'profile', 'email', 'offline_access', 'User.Read', 'Calendars.Read']
    : ['openid', 'profile', 'email', 'offline_access', 'User.Read', 'Mail.Read'];
  if (access !== 'act') return base;
  return kind === 'calendar' ? [...base, 'Calendars.ReadWrite'] : [...base, 'Mail.ReadWrite', 'Mail.Send'];
}

export function buildOAuthAuthorizationUrl(input: {
  env: ApiEnv;
  provider: 'google' | 'microsoft';
  kind: IntegrationKind;
  codeChallenge: string;
  state: string;
  redirectUri?: string;
  access?: 'read' | 'act';
}): string {
  const scopes = oauthScopes(input.provider, input.kind, input.access ?? 'read');
  if (input.provider === 'google') {
    if (!input.env.GOOGLE_OAUTH_CLIENT_ID) throw new Error('Google OAuth is not configured');
    const redirectUri = input.redirectUri ?? input.env.GOOGLE_OAUTH_REDIRECT_URI;
    if (!redirectUri) throw new Error('Google OAuth redirect URI is not configured');
    const params = new URLSearchParams({
      client_id: input.env.GOOGLE_OAUTH_CLIENT_ID,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: scopes.join(' '),
      state: input.state,
      code_challenge: input.codeChallenge,
      code_challenge_method: 'S256',
      access_type: 'offline',
      // select_account: a second account of the same company can be chosen, not silently reused.
      prompt: 'consent select_account',
      include_granted_scopes: 'true',
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  if (!input.env.MICROSOFT_OAUTH_CLIENT_ID) throw new Error('Microsoft OAuth is not configured');
  const redirectUri = input.redirectUri ?? input.env.MICROSOFT_OAUTH_REDIRECT_URI;
  if (!redirectUri) throw new Error('Microsoft OAuth redirect URI is not configured');
  const tenant = input.env.MICROSOFT_TENANT ?? 'common';
  const params = new URLSearchParams({
    client_id: input.env.MICROSOFT_OAUTH_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: scopes.join(' '),
    // Without this Microsoft reuses the account already signed in, so a second one reconnects the first.
    prompt: 'select_account',
    state: input.state,
    code_challenge: input.codeChallenge,
    code_challenge_method: 'S256',
    response_mode: 'query',
  });
  return `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/authorize?${params.toString()}`;
}

async function exchangeGoogle(env: ApiEnv, code: string, codeVerifier: string, redirectUri?: string): Promise<ConnectorTokens> {
  if (!env.GOOGLE_OAUTH_CLIENT_ID || !env.GOOGLE_OAUTH_CLIENT_SECRET) throw new Error('Google OAuth is not configured');
  const resolvedRedirect = redirectUri ?? env.GOOGLE_OAUTH_REDIRECT_URI;
  if (!resolvedRedirect) throw new Error('Google OAuth redirect URI is not configured');
  const response = await providerFetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_OAUTH_CLIENT_ID,
      client_secret: env.GOOGLE_OAUTH_CLIENT_SECRET,
      redirect_uri: resolvedRedirect,
      grant_type: 'authorization_code',
      code_verifier: codeVerifier,
    }),
  });
  if (!response.ok) throw new Error(`google_token_exchange_failed:${response.status}`);
  const data = await response.json() as { access_token: string; refresh_token?: string; expires_in?: number; token_type?: string; scope?: string };
  return { accessToken: data.access_token, refreshToken: data.refresh_token, expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : undefined, tokenType: data.token_type, scope: data.scope };
}

async function exchangeMicrosoft(env: ApiEnv, code: string, codeVerifier: string, redirectUri?: string): Promise<ConnectorTokens> {
  if (!env.MICROSOFT_OAUTH_CLIENT_ID || !env.MICROSOFT_OAUTH_CLIENT_SECRET) throw new Error('Microsoft OAuth is not configured');
  const resolvedRedirect = redirectUri ?? env.MICROSOFT_OAUTH_REDIRECT_URI;
  if (!resolvedRedirect) throw new Error('Microsoft OAuth redirect URI is not configured');
  const tenant = env.MICROSOFT_TENANT ?? 'common';
  const response = await providerFetch(`https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.MICROSOFT_OAUTH_CLIENT_ID,
      client_secret: env.MICROSOFT_OAUTH_CLIENT_SECRET,
      redirect_uri: resolvedRedirect,
      grant_type: 'authorization_code',
      code_verifier: codeVerifier,
    }),
  });
  if (!response.ok) throw new Error(`microsoft_token_exchange_failed:${response.status}`);
  const data = await response.json() as { access_token: string; refresh_token?: string; expires_in?: number; token_type?: string; scope?: string };
  return { accessToken: data.access_token, refreshToken: data.refresh_token, expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : undefined, tokenType: data.token_type, scope: data.scope };
}

async function externalIdentity(provider: 'google' | 'microsoft', token: string): Promise<{ id: string; label?: string }> {
  const url = provider === 'google' ? 'https://openidconnect.googleapis.com/v1/userinfo' : 'https://graph.microsoft.com/v1.0/me?$select=id,displayName,mail,userPrincipalName';
  const response = await providerFetch(url, { headers: { authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error(`${provider}_identity_failed:${response.status}`);
  const data = await response.json() as Record<string, unknown>;
  if (provider === 'google') return { id: String(data.sub ?? ''), label: typeof data.email === 'string' ? data.email : undefined };
  return { id: String(data.id ?? ''), label: typeof data.mail === 'string' ? data.mail : typeof data.userPrincipalName === 'string' ? data.userPrincipalName : typeof data.displayName === 'string' ? data.displayName : undefined };
}

export async function exchangeAndStoreOAuthConnection(input: {
  env: ApiEnv;
  accessToken: string;
  userId: string;
  provider: 'google' | 'microsoft';
  kind: IntegrationKind;
  code: string;
  codeVerifier: string;
  redirectUri?: string;
}): Promise<{ connectionId: string; accountLabel?: string }> {
  if (input.provider === 'google' && input.kind === 'email') throw new Error('outlook_mail_required');
  const tokens = input.provider === 'google'
    ? await exchangeGoogle(input.env, input.code, input.codeVerifier, input.redirectUri)
    : await exchangeMicrosoft(input.env, input.code, input.codeVerifier, input.redirectUri);
  if (!tokens.refreshToken || !tokens.accessToken) throw new Error('connector_oauth_offline_access_missing');
  const identity = await externalIdentity(input.provider, tokens.accessToken);
  if (!identity.id) throw new Error('connector_identity_missing');
  const encrypted = await encryptConnectorCredential(input.env, tokens);
  const scopes = tokens.scope?.split(' ').filter(Boolean) ?? oauthScopes(input.provider, input.kind);
  const rows = await supabaseRest<Array<{ id: string }>>(input.env, input.accessToken, '/rest/v1/integration_connections?on_conflict=user_id,provider,kind,external_account_id&select=id', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: JSON.stringify([{
      user_id: input.userId,
      provider: input.provider,
      kind: input.kind,
      account_label: identity.label ?? null,
      external_account_id: identity.id,
      status: 'connected',
      scopes,
      encrypted_credentials: encrypted.ciphertext,
      credential_iv: encrypted.iv,
      credential_version: 1,
      updated_at: new Date().toISOString(),
    }]),
  });
  const connectionId = rows[0]?.id;
  if (!connectionId) throw new Error('connection_write_failed');
  return { connectionId, accountLabel: identity.label };
}

async function loadConnectionSecret(env: ApiEnv, accessToken: string, userId: string, connectionId: string, allowPaused = false): Promise<ConnectionSecretRow> {
  const rows = await supabaseRest<ConnectionSecretRow[]>(env, accessToken, `/rest/v1/integration_connections?id=eq.${encodeURIComponent(connectionId)}&user_id=eq.${encodeURIComponent(userId)}&select=id,provider,kind,encrypted_credentials,credential_iv,paused_at,status&limit=1`);
  const row = rows[0];
  if (!row?.encrypted_credentials || !row.credential_iv) throw new Error('connection_credentials_missing');
  if (row.status === 'needs_reauth') throw new ConnectorStop(`CONNECTOR_NEEDS_REAUTH:${row.provider}`);
  if (row.status === 'disconnected') throw new Error('connection_credentials_missing');
  // A paused account (a downgrade's extra, 0065) neither syncs nor acts. Undo is the one
  // exception: reversing what APM already did on that account is always allowed.
  if (row.paused_at && !allowPaused) throw new Error('connection_paused');
  return row;
}

async function refreshGoogle(env: ApiEnv, token: ConnectorTokens): Promise<ConnectorTokens> {
  if (!token.refreshToken || !env.GOOGLE_OAUTH_CLIENT_ID || !env.GOOGLE_OAUTH_CLIENT_SECRET) throw new Error('google_refresh_unavailable');
  const response = await providerFetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.GOOGLE_OAUTH_CLIENT_ID, client_secret: env.GOOGLE_OAUTH_CLIENT_SECRET, refresh_token: token.refreshToken, grant_type: 'refresh_token' }),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({})) as { error?: string };
    if (data.error === 'invalid_grant') throw new Error('CONNECTOR_REFRESH_REVOKED');
    throw new Error(`google_refresh_failed:${response.status}`);
  }
  const data = await response.json() as { access_token: string; expires_in?: number; token_type?: string; scope?: string };
  return { ...token, accessToken: data.access_token, expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : undefined, tokenType: data.token_type ?? token.tokenType, scope: data.scope ?? token.scope };
}

async function refreshMicrosoft(env: ApiEnv, token: ConnectorTokens): Promise<ConnectorTokens> {
  if (!token.refreshToken || !env.MICROSOFT_OAUTH_CLIENT_ID || !env.MICROSOFT_OAUTH_CLIENT_SECRET) throw new Error('microsoft_refresh_unavailable');
  const tenant = env.MICROSOFT_TENANT ?? 'common';
  const response = await providerFetch(`https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.MICROSOFT_OAUTH_CLIENT_ID, client_secret: env.MICROSOFT_OAUTH_CLIENT_SECRET, refresh_token: token.refreshToken, grant_type: 'refresh_token', scope: token.scope ?? 'offline_access' }),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({})) as { error?: string };
    if (data.error === 'invalid_grant') throw new Error('CONNECTOR_REFRESH_REVOKED');
    throw new Error(`microsoft_refresh_failed:${response.status}`);
  }
  const data = await response.json() as { access_token: string; refresh_token?: string; expires_in?: number; token_type?: string; scope?: string };
  return { accessToken: data.access_token, refreshToken: data.refresh_token ?? token.refreshToken, expiresAt: data.expires_in ? Date.now() + data.expires_in * 1000 : undefined, tokenType: data.token_type, scope: data.scope ?? token.scope };
}

export async function getValidConnectorToken(input: { env: ApiEnv; accessToken: string; userId: string; connectionId: string; allowPaused?: boolean }): Promise<{ provider: 'google' | 'microsoft'; kind: IntegrationKind; accessToken: string; status?: string }> {
  const row = await loadConnectionSecret(input.env, input.accessToken, input.userId, input.connectionId, input.allowPaused === true);
  if (row.provider !== 'google' && row.provider !== 'microsoft') throw new Error('oauth_provider_unsupported');
  let tokens = await decryptConnectorCredential<ConnectorTokens>(input.env, row.encrypted_credentials!, row.credential_iv!);
  if (tokens.expiresAt && tokens.expiresAt <= Date.now() + 60_000) {
    if (!tokens.refreshToken) {
      return reconnectRequired(input, row.provider, 'CONNECTOR_TOKEN_EXPIRED');
    }
    try {
      tokens = row.provider === 'google' ? await refreshGoogle(input.env, tokens) : await refreshMicrosoft(input.env, tokens);
    } catch (error) {
      return handleConnectorFailure(input, row.provider, error);
    }
    const encrypted = await encryptConnectorCredential(input.env, tokens);
    // A disconnect that landed during the refresh stays a disconnect: no token goes back on it.
    const kept = await supabaseRest<unknown[]>(input.env, input.accessToken, `/rest/v1/integration_connections?id=eq.${encodeURIComponent(row.id)}&user_id=eq.${encodeURIComponent(input.userId)}&status=neq.disconnected&select=id`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ encrypted_credentials: encrypted.ciphertext, credential_iv: encrypted.iv, status: 'connected', updated_at: new Date().toISOString() }),
    });
    if (!kept.length) throw new Error('connection_credentials_missing');
  }
  return { provider: row.provider, kind: row.kind, accessToken: tokens.accessToken, status: row.status };
}

/**
 * One provider call: a failure goes through handleConnectorFailure, and the first good call
 * after a provider outage clears the account's 'error' status, so a blip heals by itself.
 */
export async function connectorCall<T>(
  input: { env: ApiEnv; userId: string; connectionId: string }, auth: { provider: string; status?: string }, call: () => Promise<T>,
): Promise<T> {
  let result: T;
  try { result = await call(); } catch (error) { return handleConnectorFailure(input, auth.provider, error); }
  if (auth.status === 'error') {
    await supabaseRest(input.env, SERVICE_ROLE_TOKEN, `/rest/v1/integration_connections?id=eq.${encodeURIComponent(input.connectionId)}&user_id=eq.${encodeURIComponent(input.userId)}&status=eq.error`, {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'connected', last_error_code: null, updated_at: new Date().toISOString() }),
    }).catch(() => undefined);
  }
  return result;
}

export async function reconnectRequired(
  input: { env: ApiEnv; userId: string; connectionId: string }, provider: string, cause: string,
): Promise<never> {
  await supabaseRest(input.env, SERVICE_ROLE_TOKEN, `/rest/v1/integration_connections?id=eq.${encodeURIComponent(input.connectionId)}&user_id=eq.${encodeURIComponent(input.userId)}&status=in.(connected,error)`, {
    method: 'PATCH', headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ status: 'needs_reauth', last_error_code: cause, updated_at: new Date().toISOString() }),
  });
  throw new ConnectorStop(`${cause}:${provider}`);
}

export class ConnectorStop extends Error {}

export async function handleConnectorFailure(
  input: { env: ApiEnv; userId: string; connectionId: string }, provider: string, error: unknown,
): Promise<never> {
  const message = error instanceof Error ? error.message : '';
  if (message === 'CONNECTOR_REFRESH_REVOKED' || message.endsWith(':401')) {
    return reconnectRequired(input, provider, 'CONNECTOR_REFRESH_REVOKED');
  }
  const status = message.match(/:(5[0-9]{2})$/)?.[1];
  if (status) return providerUnavailable(input, provider, `PROVIDER_UNAVAILABLE:${status}`);
  throw error;
}

/** A provider outage is the provider's, not hers: the account is marked 'error' (no sign-in needed) until a good call. */
async function providerUnavailable(input: { env: ApiEnv; userId: string; connectionId: string }, provider: string, cause: string): Promise<never> {
  await supabaseRest(input.env, SERVICE_ROLE_TOKEN, `/rest/v1/integration_connections?id=eq.${encodeURIComponent(input.connectionId)}&user_id=eq.${encodeURIComponent(input.userId)}&status=in.(connected,error)`, {
    method: 'PATCH', headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ status: 'error', last_error_code: cause, updated_at: new Date().toISOString() }),
  });
  throw new ConnectorStop(`${cause}:${provider}`);
}
