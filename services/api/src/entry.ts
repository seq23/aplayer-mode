import { expireConnectorFlows } from './connectors/oauthFlow';
import app from './index';
import type { ApiEnv } from './env';
import { runMorningTrigger } from './morningTrigger';
import { runBillingSweep } from './billing';
import { runPartnerReports } from './partner';
import { runDataRightsErasures } from './dataRights';
import { handleForwardedEmail, sweepForwarding, type ForwardedMessage } from './mailForwarding';
import { runIntakeMaintenance } from './intakeRepository';
import { runSuiteProposals } from './proposalProducers';
import { runCalendarRefresh } from './connectors/calendar';
import { runRenewalReminders } from './renewalReminders';
import { reapStaleLiveCalls } from './coach/liveCalls';
import { runVoiceCapAlert } from './coach/voiceCapAlert';

declare const __APM_BUILD_SHA__: string;
declare const __APM_RUNTIME_ENVIRONMENT__: string;

const BUILD_SHA = typeof __APM_BUILD_SHA__ === 'string' ? __APM_BUILD_SHA__ : 'development';
const RUNTIME_ENVIRONMENT =
  typeof __APM_RUNTIME_ENVIRONMENT__ === 'string' ? __APM_RUNTIME_ENVIRONMENT__ : 'development';

/**
 * Worker entry wrapper.
 *
 * The core Hono app remains provider-agnostic. The deployment boundary adds
 * immutable build and environment identity to the public health contract so
 * external evidence cannot certify an older Worker or the wrong Worker target.
 */
export default {
  /** Cloudflare Cron Trigger (wrangler.jsonc `triggers.crons`): the BHPC Morning Trigger. */
  async scheduled(controller: { scheduledTime: number; cron: string }, env: ApiEnv, ctx: { waitUntil(promise: Promise<unknown>): void }): Promise<void> {
    ctx.waitUntil(
      runMorningTrigger(env, new Date(controller.scheduledTime)).then(
        (result) => console.log('APM morning trigger', { cron: controller.cron, ...result }),
        (error: unknown) => console.error('APM morning trigger failed', { cron: controller.cron, message: error instanceof Error ? error.message : String(error) }),
      ),
    );
    // Billing safety net (docs/33): expire store entitlements whose EXPIRATION webhook never came.
    ctx.waitUntil(
      runBillingSweep(env).then(
        (result) => console.log('APM billing sweep', { cron: controller.cron, ...result }),
        (error: unknown) => console.error('APM billing sweep failed', { cron: controller.cron, message: error instanceof Error ? error.message : String(error) }),
      ),
    );
    // Live coach calls past their own limit: end at the vendor and settle from the vendor's record.
    ctx.waitUntil(
      reapStaleLiveCalls(env).then(
        (result) => console.log('APM live call reaper', { cron: controller.cron, ...result }),
        (error: unknown) => console.error('NAMED STOP [LIVE_CALL_REAPER_FAILED]', { cron: controller.cron, message: error instanceof Error ? error.message : String(error) }),
      ),
    );
    // Members share one voice-call allowance: warn the owner before it runs out (voiceCapAlert.ts).
    ctx.waitUntil(
      runVoiceCapAlert(env, new Date(controller.scheduledTime)).then(
        (result) => console.log('APM voice cap alert', { cron: controller.cron, ...result }),
        (error: unknown) => console.error('NAMED STOP [VOICE_CAP_ALERT_FAILED]', { cron: controller.cron, message: error instanceof Error ? error.message : String(error) }),
      ),
    );
    // Partner trace (partner.ts): off while there is no APM_REFERRAL_TOKEN.
    ctx.waitUntil(
      runPartnerReports(env, fetch, controller.scheduledTime).then(
        (result) => { if (result.status !== 'off') console.log('APM partner reports', { cron: controller.cron, ...result }); },
        (error: unknown) => console.error('NAMED STOP [PARTNER_REPORT_RUN_FAILED]', { cron: controller.cron, message: error instanceof Error ? error.message : String(error) }),
      ),
    );
    // Right to deletion: the privileged erasure processor (dataRights.ts, migration 0043).
    ctx.waitUntil(
      runDataRightsErasures(env).then(
        (result) => console.log('APM data-rights erasures', { cron: controller.cron, ...result }),
        (error: unknown) => console.error('APM data-rights erasures failed', { cron: controller.cron, message: error instanceof Error ? error.message : String(error) }),
      ),
    );
    // First-run intake (docs/34 §5.1, docs/09), idempotent on every tick: installed drafts after 30 days; idle anonymous users.
    ctx.waitUntil(
      runIntakeMaintenance(env).then(
        (result) => console.log('APM intake maintenance', { cron: controller.cron, ...result }),
        (error: unknown) => console.error('APM intake maintenance failed', { cron: controller.cron, message: error instanceof Error ? error.message : String(error) }),
      ),
    );
    // Connected calendars, so a meeting moved this morning is seen without anyone pressing Sync.
    ctx.waitUntil(runCalendarRefresh(env, new Date(controller.scheduledTime)).then(
      (output) => console.log(output),
      () => console.error('OUTPUT 0 calendars_refreshed NAMED STOP [CALENDAR_REFRESH_LIST_UNAVAILABLE]'),
    ));
    if (new Date(controller.scheduledTime).getUTCMinutes() === 0 && env.SUPABASE_SECRET_KEY) {
      ctx.waitUntil(expireConnectorFlows(env).catch(() => console.warn('NAMED STOP [CONNECTOR_OAUTH_CLEANUP_FAILED]')));
    }
    ctx.waitUntil(runSuiteProposals(env, new Date(controller.scheduledTime)).then(
      (output) => { if (output) console.log(output); },
      () => console.error('OUTPUT 0 suite_proposals_prepared NAMED STOP [SUITE_PROPOSALS_CANDIDATES_UNAVAILABLE]'),
    ));
    // Gmail by forwarding (docs/42): retention on every tick, switch on or off; alarms while it is on.
    if (env.SUPABASE_SECRET_KEY) {
      ctx.waitUntil(sweepForwarding(env).catch(() => console.error('NAMED STOP [MAIL_FORWARDING_SWEEP_FAILED]')));
    }
    // Annual renewal reminder (R-SUB-03, migration 0098): one daily tick; zero sent is a named stop in the line.
    ctx.waitUntil(
      runRenewalReminders(env, new Date(controller.scheduledTime)).then(
        (result) => { if (result.stop !== 'NOT_THIS_TICK') (result.stop && result.stop !== 'NONE_DUE' ? console.error : console.log)('APM renewal reminders', result.output); },
        (error: unknown) => console.error('APM renewal reminders failed', 'NAMED STOP [RENEWAL_REMINDERS_ERROR]', { cron: controller.cron, message: error instanceof Error ? error.message : String(error) }),
      ),
    );
  },

  /** Cloudflare Email Routing: a member's hand-forwarded email (docs/42). Off unless MAIL_FORWARDING_INGEST. */
  async email(message: ForwardedMessage, env: ApiEnv): Promise<void> {
    await handleForwardedEmail(message, env);
  },

  async fetch(request: Request, env: ApiEnv, ctx?: { waitUntil(promise: Promise<unknown>): void; passThroughOnException(): void }): Promise<Response> {
    // HEAD is GET without a body (RFC 9110 §9.3.2). Answer it from the GET
    // response so every route, /v1/health included, gives the same status and
    // headers. Hono strips the body for HEAD, and the health wrapper below
    // would then parse an empty body and throw: HEAD /v1/health returned 500.
    if (request.method === 'HEAD') {
      if (/^\/v1\/oauth\/(google|microsoft)\/callback$/.test(new URL(request.url).pathname)) {
        return new Response(null, { status: 405, headers: { allow: 'GET', 'cache-control': 'no-store' } });
      }
      const get = await handleGet(new Request(request, { method: 'GET' }), env);
      await get.body?.cancel();
      return new Response(null, { status: get.status, statusText: get.statusText, headers: get.headers });
    }
    return handleGet(request, env, ctx);
  },
};

async function handleGet(request: Request, env: ApiEnv, ctx?: { waitUntil(promise: Promise<unknown>): void; passThroughOnException(): void }): Promise<Response> {
    const response = await app.fetch(request, env, ctx as Parameters<typeof app.fetch>[2]);
    if (new URL(request.url).pathname !== '/v1/health' || !response.ok) return response;

    const body = (await response.clone().json()) as Record<string, unknown>;
    const headers = new Headers(response.headers);
    headers.set('content-type', 'application/json; charset=UTF-8');

    return new Response(
      JSON.stringify({ ...body, buildSha: BUILD_SHA, runtimeEnvironment: RUNTIME_ENVIRONMENT }),
      {
        status: response.status,
        statusText: response.statusText,
        headers,
      },
    );
}
