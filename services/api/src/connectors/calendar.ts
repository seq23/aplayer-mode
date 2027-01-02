import type { CalendarEvent, IntegrationProvider } from '@apm/domain';
import type { ApiEnv } from '../env';
import { accountIsStopped } from '../accountStop';
import { SERVICE_ROLE_TOKEN, serviceRpc, supabaseRest } from '../db';
import { getValidConnectorToken, handleConnectorFailure, ProviderBusy, providerFetch, providerReadError } from './oauth';

export interface NormalizedCalendarEventInput {
  provider: string;
  externalEventId: string;
  calendarExternalId?: string;
  title: string;
  location?: string;
  startsAt: string;
  endsAt: string;
  timezone?: string;
  allDay: boolean;
  availability: CalendarEvent['availability'];
  recurrence?: Record<string, unknown>;
  organizer?: Record<string, unknown>;
  attendees?: unknown[];
  sourceVersion?: string;
  deleted?: boolean;
}

function googleDate(value: { dateTime?: string; date?: string; timeZone?: string }): { at: string; allDay: boolean; timezone?: string } {
  if (value.dateTime) return { at: new Date(value.dateTime).toISOString(), allDay: false, timezone: value.timeZone };
  if (value.date) return { at: `${value.date}T00:00:00.000Z`, allDay: true, timezone: value.timeZone };
  throw new Error('google_event_missing_time');
}

export async function fetchGoogleEvents(token: string, from: string, to: string): Promise<NormalizedCalendarEventInput[]> {
  let pageToken: string | undefined;
  const events: NormalizedCalendarEventInput[] = [];
  do {
    const params = new URLSearchParams({
      timeMin: from,
      timeMax: to,
      singleEvents: 'true',
      orderBy: 'startTime',
      maxResults: '2500',
      ...(pageToken ? { pageToken } : {}),
    });
    const response = await providerFetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${params.toString()}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw await providerReadError(response, 'google_calendar_sync_failed');
    const data = await response.json() as {
      items?: Array<{
        id: string; eventType?: string; status?: string; summary?: string; location?: string; start?: { dateTime?: string; date?: string; timeZone?: string };
        end?: { dateTime?: string; date?: string; timeZone?: string }; transparency?: string; recurrence?: string[]; etag?: string;
        organizer?: Record<string, unknown>; attendees?: unknown[]; recurringEventId?: string; attendeesOmitted?: boolean;
      }>;
      nextPageToken?: string;
    };
    // An answer with no list is not an empty calendar: nothing stored may be removed for it.
    if (!Array.isArray(data.items)) throw new Error('google_calendar_sync_failed:no_list');
    for (const item of data.items) {
      if (!item.start || !item.end) continue;
      const start = googleDate(item.start);
      const end = googleDate(item.end);
      events.push({
        provider: 'google', externalEventId: item.id, title: item.summary ?? '', location: item.location,
        startsAt: start.at, endsAt: end.at, timezone: start.timezone ?? end.timezone, allDay: start.allDay,
        // A working location says where she works, not that she is busy: it keeps Google's own
        // transparency (free), so an every-weekday location never blocks a whole day. It still
        // cannot be moved (providerEventType below).
        availability: ['focusTime', 'outOfOffice'].includes(item.eventType ?? '') ? 'out_of_office' : item.transparency === 'transparent' ? 'free' : 'busy',
        recurrence: { rules: item.recurrence ?? [], ...(item.recurringEventId ? { series: item.recurringEventId } : {}) }, organizer: { ...(item.organizer ?? {}), providerEventType: item.eventType ?? 'default' }, attendees: item.attendeesOmitted ? [{}] : item.attendees ?? [],
        sourceVersion: item.etag, deleted: item.status === 'cancelled',
      });
    }
    pageToken = data.nextPageToken;
  } while (pageToken);
  return events;
}

function microsoftAvailability(showAs?: string): CalendarEvent['availability'] {
  if (showAs === 'free') return 'free';
  if (showAs === 'tentative') return 'tentative';
  if (showAs === 'oof' || showAs === 'workingElsewhere') return 'out_of_office';
  return 'busy';
}

export async function fetchMicrosoftEvents(token: string, from: string, to: string): Promise<NormalizedCalendarEventInput[]> {
  let url: string | undefined = `https://graph.microsoft.com/v1.0/me/calendarView?startDateTime=${encodeURIComponent(from)}&endDateTime=${encodeURIComponent(to)}&$top=1000&$select=id,subject,location,start,end,isAllDay,showAs,recurrence,organizer,attendees,changeKey,isCancelled,isOrganizer,type,categories`;
  const events: NormalizedCalendarEventInput[] = [];
  let pages = 0;
  while (url && pages < 20) {
    pages += 1;
    const response = await providerFetch(url, { headers: { authorization: `Bearer ${token}`, Prefer: 'outlook.timezone="UTC"' } });
    if (!response.ok) throw await providerReadError(response, 'microsoft_calendar_sync_failed');
    const data = await response.json() as {
      value?: Array<{
        id: string; subject?: string; location?: { displayName?: string }; start?: { dateTime?: string; timeZone?: string };
        end?: { dateTime?: string; timeZone?: string }; isAllDay?: boolean; showAs?: string; categories?: string[]; recurrence?: Record<string, unknown> | null;
        organizer?: Record<string, unknown>; attendees?: unknown[]; changeKey?: string; isCancelled?: boolean; isOrganizer?: boolean; type?: string; '@odata.etag'?: string;
      }>;
      '@odata.nextLink'?: string;
    };
    if (!Array.isArray(data.value)) throw new Error('microsoft_calendar_sync_failed:no_list');
    for (const item of data.value) {
      if (!item.start?.dateTime || !item.end?.dateTime) continue;
      events.push({
        provider: 'microsoft', externalEventId: item.id, title: item.subject ?? '', location: item.location?.displayName,
        startsAt: new Date(`${item.start.dateTime}${item.start.dateTime.endsWith('Z') ? '' : 'Z'}`).toISOString(),
        endsAt: new Date(`${item.end.dateTime}${item.end.dateTime.endsWith('Z') ? '' : 'Z'}`).toISOString(),
        timezone: item.start.timeZone, allDay: item.isAllDay ?? false, availability: item.categories?.some((category) => category.toLowerCase() === 'focus time') ? 'out_of_office' : microsoftAvailability(item.showAs),
        // `self` mirrors Google's organizer.self so Autopilot can tell the user's own meetings from invitations.
        recurrence: item.recurrence ?? (item.type === 'singleInstance' ? {} : { series: true }), organizer: { ...(item.organizer ?? {}), self: item.isOrganizer === true, providerEventType: item.type ?? 'singleInstance' }, attendees: item.attendees ?? [], sourceVersion: item['@odata.etag'] ?? item.changeKey,
        deleted: item.isCancelled ?? false,
      });
    }
    url = data['@odata.nextLink'];
  }
  if (url) throw new Error('calendar_window_incomplete');
  return events;
}

function calendarRows(events: NormalizedCalendarEventInput[]) {
  return events.map((event) => ({
    provider: event.provider, external_event_id: event.externalEventId, calendar_external_id: event.calendarExternalId ?? null,
    title: event.title, location: event.location ?? null, starts_at: event.startsAt, ends_at: event.endsAt,
    timezone: event.timezone ?? null, all_day: event.allDay, availability: event.availability,
    recurrence: event.recurrence ?? {}, organizer: event.organizer ?? {}, attendees: event.attendees ?? [],
    source_version: event.sourceVersion ?? null, deleted: event.deleted ?? false,
  }));
}

/** The stored window: a week back, ninety days ahead. */
const syncWindow = (now: number) => ({ from: new Date(now - 7 * 86_400_000).toISOString(), to: new Date(now + 90 * 86_400_000).toISOString() });

/** How long a calendar waits before the schedule reads it again, and how many one tick may read. */
export const CALENDAR_REFRESH_AFTER_MS = 25 * 60_000; // Under two ticks, so the second tick reads it again.
export const CALENDAR_REFRESH_PER_RUN = 20;

/**
 * The scheduled refresh (the fifteen-minute cron). The server key, but every read, token and write names
 * one member and one connection. Each account is claimed before it is read, so overlapping ticks
 * never read it twice and a failing one goes to the back of the line until it is due again.
 */
export async function runCalendarRefresh(env: ApiEnv, now = new Date()): Promise<string> {
  if (!env.SUPABASE_SECRET_KEY) return 'OUTPUT 0 calendars_refreshed NAMED STOP [CALENDAR_REFRESH_NOT_CONFIGURED]';
  const table = '/rest/v1/integration_connections';
  const cutoff = new Date(now.getTime() - CALENDAR_REFRESH_AFTER_MS).toISOString();
  const due = `or=(refresh_attempted_at.is.null,refresh_attempted_at.lt.${encodeURIComponent(cutoff)})`;
  const rows = await supabaseRest<Array<{ id: string; user_id: string; provider: string }>>(env, SERVICE_ROLE_TOKEN,
    `${table}?kind=eq.calendar&provider=in.(google,microsoft)&status=in.(connected,error)&paused_at=is.null&${due}&select=id,user_id,provider&order=refresh_attempted_at.asc.nullsfirst&limit=${CALENDAR_REFRESH_PER_RUN}`);
  let refreshed = 0;
  let failed = 0;
  // A provider that said "too many requests" is not asked again this tick.
  const busy = new Set<string>();
  for (const row of rows) {
    if (busy.has(row.provider)) continue;
    const mine = `id=eq.${encodeURIComponent(row.id)}&user_id=eq.${encodeURIComponent(row.user_id)}`;
    const input = { env, accessToken: SERVICE_ROLE_TOKEN, userId: row.user_id, connectionId: row.id };
    try {
      const claimed = await supabaseRest<unknown[]>(env, SERVICE_ROLE_TOKEN, `${table}?${mine}&${due}&select=id`, {
        method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ refresh_attempted_at: now.toISOString() }),
      });
      if (!claimed.length) continue;
      // A stopped account's calendar is not read.
      if (await accountIsStopped(env, row.user_id)) continue;
      const auth = await getValidConnectorToken(input);
      if (auth.kind !== 'calendar') continue;
      const { from, to } = syncWindow(now.getTime());
      const events = await (auth.provider === 'google'
        ? fetchGoogleEvents(auth.accessToken, from, to)
        : fetchMicrosoftEvents(auth.accessToken, from, to)).catch((error: unknown) => handleConnectorFailure(input, auth.provider, error));
      const written = await serviceRpc<number>(env, 'apm_service_replace_calendar_window', {
        p_user_id: row.user_id, p_connection_id: row.id, p_provider: auth.provider, p_from: from, p_to: to, p_events: calendarRows(events),
      });
      if (written >= 0) refreshed += 1;
    } catch (error) {
      failed += 1;
      if (error instanceof ProviderBusy) {
        busy.add(row.provider);
        // Due again only once the provider's wait has passed (never sooner than usual).
        const later = new Date(now.getTime() + Math.max(0, error.retryAfterMs - CALENDAR_REFRESH_AFTER_MS)).toISOString();
        await supabaseRest(env, SERVICE_ROLE_TOKEN, `${table}?${mine}`, {
          method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ refresh_attempted_at: later }),
        }).catch(() => undefined);
      }
      // Never silently stale: the account says it could not refresh until a read succeeds.
      await supabaseRest(env, SERVICE_ROLE_TOKEN, `${table}?${mine}&status=in.(connected,error)&last_error_code=is.null`, {
        method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ last_error_code: 'CALENDAR_REFRESH_FAILED' }),
      }).catch(() => undefined);
    }
  }
  return `OUTPUT ${refreshed} calendars_refreshed, ${failed} failed, ${rows.length} due${failed ? ' NAMED STOP [CALENDAR_REFRESH_FAILED]' : ''}`;
}

export async function persistCalendarSnapshot(input: {
  env: ApiEnv; accessToken: string; userId: string; connectionId?: string; provider: string;
  events: NormalizedCalendarEventInput[]; from: string; to: string;
}): Promise<number> {
  // One transaction (0045): the window is replaced atomically, so a bad row can never leave
  // it empty and blind Autopilot's collision check. Duplicate ids are refused up front.
  const ids = new Set<string>();
  for (const event of input.events) {
    if (ids.has(event.externalEventId)) throw new Error('calendar_duplicate_event');
    ids.add(event.externalEventId);
  }
  const rows = calendarRows(input.events);
  return supabaseRest<number>(input.env, input.accessToken, '/rest/v1/rpc/apm_replace_calendar_window', {
    method: 'POST',
    body: JSON.stringify({ p_provider: input.provider, p_connection_id: input.connectionId ?? null, p_from: input.from, p_to: input.to, p_events: rows }),
  });
}

export async function syncCloudCalendar(input: {
  env: ApiEnv; accessToken: string; userId: string; connectionId: string; from?: string; to?: string;
}): Promise<{ provider: IntegrationProvider; count: number; from: string; to: string }> {
  const window = syncWindow(Date.now());
  const from = input.from ?? window.from;
  const to = input.to ?? window.to;
  const auth = await getValidConnectorToken(input);
  if (auth.kind !== 'calendar') throw new Error('connection_is_not_calendar');
  const events = await (auth.provider === 'google'
    ? fetchGoogleEvents(auth.accessToken, from, to)
    : fetchMicrosoftEvents(auth.accessToken, from, to)).catch((error: unknown) => handleConnectorFailure(input, auth.provider, error));
  const count = await persistCalendarSnapshot({ ...input, provider: auth.provider, events, from, to });
  await supabaseRest(input.env, input.accessToken, `/rest/v1/integration_connections?id=eq.${encodeURIComponent(input.connectionId)}&status=neq.disconnected`, {
    method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ last_sync_at: new Date().toISOString(), last_error_code: null, status: 'connected', updated_at: new Date().toISOString() }),
  });
  return { provider: auth.provider, count, from, to };
}

export async function syncDeviceCalendar(input: {
  env: ApiEnv; accessToken: string; userId: string; events: NormalizedCalendarEventInput[]; from: string; to: string;
}): Promise<{ count: number }> {
  const count = await persistCalendarSnapshot({ ...input, provider: 'device' });
  return { count };
}

/** A PostgREST `in.(...)` list: every id double-quoted, so commas and brackets in an id stay data. */
const postgrestList = (ids: string[]) => `(${ids.map((id) => `"${id.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`).join(',')})`;

/**
 * Removes the phone-calendar events stored for this user (provider 'device', no connection).
 * With `keepCalendarIds`, events from those calendars stay and every other device event goes
 * (the user unticked a calendar). Runs AS THE USER: RLS (calendar_events_delete_own) limits it
 * to their own rows; a Google or Microsoft account's events are never touched.
 */
export async function clearDeviceCalendar(input: { env: ApiEnv; accessToken: string; keepCalendarIds?: string[] }): Promise<void> {
  const keep = [...new Set(input.keepCalendarIds ?? [])];
  const filter = keep.length
    ? `&or=${encodeURIComponent(`(calendar_external_id.is.null,calendar_external_id.not.in.${postgrestList(keep)})`)}`
    : '';
  await supabaseRest(input.env, input.accessToken, `/rest/v1/calendar_events?provider=eq.device&connection_id=is.null${filter}`, {
    method: 'DELETE', headers: { Prefer: 'return=minimal' },
  });
}
