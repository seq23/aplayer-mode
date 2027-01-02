import type { CalendarEvent, Commitment, Goal, LifeAdminItem, LifeGraphSnapshot, LifeRelationship, RadarItem } from '@apm/domain';

import { trackRadarItems } from './tracks.js';

const DAY_MS = 86_400_000;

export interface RadarBuildOptions {
  now?: Date;
  maxItems?: number;
}

const severityRank: Record<RadarItem['severity'], number> = { critical: 0, high: 1, medium: 2, low: 3 };

function goalImportance(goal: Goal): number {
  return Math.max(0.4, Math.min(1, 1 - (goal.priority - 1) * 0.1));
}

/**
 * The one day count on Radar: whole calendar days in the member's time zone, never elapsed hours.
 * 0 is today, 1 is tomorrow, below 0 is past. `timezone` is required so that no caller drops it.
 */
function daysUntilDate(targetDate: string | undefined, now: Date, timezone: string | undefined): number | undefined {
  if (!targetDate) return undefined;
  const target = new Date(targetDate);
  if (Number.isNaN(target.getTime())) return undefined;
  // YYYY-MM-DD, or noon UTC (how a day with no time is saved), names a day: never shifted into a zone.
  // UTC midnight is a real moment (6 PM in Chicago in winter), so it is read in the member's zone.
  const namesDay = targetDate.length === 10 || target.toISOString().endsWith('T12:00:00.000Z');
  return Math.round((dayIndex(target, namesDay ? 'UTC' : timezone) - dayIndex(now, timezone)) / DAY_MS);
}

/**
 * A time that has gone by is overdue the same day. A day picked with no time is not, until it ends.
 * Those are stored as YYYY-MM-DD, noon UTC (email and the API's dueDate) or local noon (the app, and
 * the API's dueDate where noon UTC is already the next day).
 */
function timeHasPassed(targetDate: string, now: Date, timezone: string | undefined): boolean {
  const target = new Date(targetDate);
  if (targetDate.length === 10 || target >= now) return false;
  const utc = target.toISOString().slice(11);
  return utc !== '12:00:00.000Z' && localClock(target, timezone) !== '12:00:00';
}

function score(item: RadarItem): number {
  return item.importance * 0.28 + item.urgency * 0.28 + item.goalAlignment * 0.22 + item.consequence * 0.22;
}

function sourceType(source: string): RadarItem['sourceRefs'][number]['sourceType'] {
  if (source === 'gmail' || source === 'outlook' || source === 'calendar' || source === 'conversation' || source === 'manual') return source;
  return 'system';
}

function makeGoalItem(
  goal: Goal,
  now: Date,
  input: Pick<RadarItem, 'type' | 'headline' | 'summary' | 'severity' | 'urgency' | 'consequence'> & { rule: string; extraReasons?: string[] },
): RadarItem {
  const createdAt = now.toISOString();
  return {
    id: `radar:${input.rule}:${goal.id}`, userId: goal.userId, type: input.type, headline: input.headline, summary: input.summary,
    status: 'open', severity: input.severity, confidence: 1, importance: goalImportance(goal), urgency: input.urgency,
    goalAlignment: 1, consequence: input.consequence,
    sourceRefs: [{ sourceType: 'system', sourceRef: goal.id, label: `Life Graph goal: ${goal.title}` }],
    reasonCodes: [input.rule, ...(input.extraReasons ?? [])], relatedGoalId: goal.id, createdAt, firstRelevantAt: createdAt,
  };
}

function commitmentItem(commitment: Commitment, graph: LifeGraphSnapshot, now: Date): RadarItem | null {
  if (['verified','closed','dismissed','corrected'].includes(commitment.status) || !commitment.dueAt) return null;
  const timezone = graph.identity.timezone;
  const days = daysUntilDate(commitment.dueAt, now, timezone);
  if (days === undefined || days > 7) return null;
  // An ask read from a hand-forwarded email that the member never touched leaves Radar a week after its
  // date: nothing tells the app it was answered (docs/42). The commitment itself stays on their list.
  if (commitment.provenance.sourceRef?.startsWith('fwd:') && commitment.status === 'understood' && days < -7) return null;
  const goal = commitment.goalId ? graph.goals.find((candidate) => candidate.id === commitment.goalId) : undefined;
  const overdue = days < 0 || (days === 0 && timeHasPassed(commitment.dueAt, now, timezone));
  const soon = days <= 1;
  const ownedByUser = commitment.owner === 'user';
  // A title is the member's own words and often starts with a verb ("Send the signed slip"), so the
  // state goes first and the title follows: never "<title> is overdue".
  const headline = overdue
    ? `Overdue: ${commitment.title}`
    : days === 0
      ? `Due today: ${commitment.title}`
      : days === 1
        ? `Due tomorrow: ${commitment.title}`
        : `Due in ${days} days: ${commitment.title}`;
  const label = commitment.provenance.sourceType === 'gmail' ? 'Gmail' : commitment.provenance.sourceType === 'outlook' ? 'Outlook' : 'Life Graph';
  return {
    id: `radar:commitment:${commitment.id}`, userId: commitment.userId,
    type: ownedByUser ? (overdue || soon ? 'promised' : 'upcoming') : 'waiting',
    headline,
    summary: ownedByUser ? 'APM still sees this commitment as open.' : 'This is still waiting on someone else and the due point is approaching.',
    status: 'open', severity: overdue ? 'critical' : soon ? 'high' : 'medium', confidence: commitment.provenance.confidence ?? 0.9,
    importance: goal ? goalImportance(goal) : 0.7, urgency: overdue ? 1 : soon ? 0.9 : 0.65,
    goalAlignment: goal ? 1 : 0.6, consequence: overdue ? 0.9 : 0.7,
    sourceRefs: [{ sourceType: sourceType(commitment.provenance.sourceType), sourceRef: commitment.provenance.sourceRef, label }],
    reasonCodes: [overdue ? 'commitment.overdue' : 'commitment.due_soon', ownedByUser ? 'commitment.user_owned' : 'commitment.waiting_on_other'],
    relatedGoalId: commitment.goalId, relatedProjectId: commitment.projectId, relatedCommitmentId: commitment.id,
    createdAt: now.toISOString(), firstRelevantAt: now.toISOString(),
  };
}

function lifeImportance(item: LifeAdminItem): number {
  return Math.max(0.4, Math.min(1, 0.4 + (item.importance - 1) * 0.15));
}

function lifeAdminLeadDays(kind: LifeAdminItem['kind']): number {
  if (kind === 'trip') return 14;
  if (kind === 'bill' || kind === 'subscription' || kind === 'recurring_obligation' || kind === 'family_obligation') return 7;
  if (kind === 'appointment') return 3;
  if (kind === 'meal_plan' || kind === 'shopping') return 2;
  return 1;
}

function lifeAdminItemRadar(item: LifeAdminItem, now: Date, timezone?: string): RadarItem | null {
  if (['completed','cancelled','paused'].includes(item.status)) return null;
  const relevantAt = item.dueAt ?? item.startsAt;
  if (!relevantAt) return null;
  const days = daysUntilDate(relevantAt, now, timezone);
  if (days === undefined || days > lifeAdminLeadDays(item.kind)) return null;

  const overdue = days < 0 || (days === 0 && item.dueAt !== undefined && timeHasPassed(item.dueAt, now, timezone));
  const dueNow = days <= 0;
  const dueTomorrow = days === 1;
  const kindLabel = item.kind.replaceAll('_', ' ');
  const headline = overdue
    ? `Overdue: ${item.title}`
    : dueNow
      ? `Today: ${item.title}`
      : dueTomorrow
        ? `Tomorrow: ${item.title}`
        : `In ${days} days: ${item.title}`;

  const recurring = Boolean(item.recurrence?.frequency);
  return {
    id: `radar:life_os:${item.id}`,
    userId: item.userId,
    type: recurring ? 'recurring' : overdue || dueNow ? 'urgent' : 'upcoming',
    headline,
    summary: `APM is tracking this ${kindLabel} so it does not have to live in your head.`,
    status: 'open',
    severity: overdue ? (item.importance >= 4 ? 'critical' : 'high') : days <= 1 ? 'high' : 'medium',
    confidence: item.provenance.confidence ?? 1,
    importance: lifeImportance(item),
    urgency: overdue || dueNow ? 1 : dueTomorrow ? 0.9 : 0.7,
    goalAlignment: 0.55,
    consequence: Math.max(0.55, lifeImportance(item)),
    sourceRefs: [{ sourceType: 'system', sourceRef: item.id, label: `Life areas · ${kindLabel}` }],
    reasonCodes: [overdue ? 'life_os.overdue' : 'life_os.upcoming', `life_os.kind.${item.kind}`, ...(recurring ? ['life_os.recurring'] : [])],
    createdAt: now.toISOString(),
    firstRelevantAt: now.toISOString(),
  };
}

function localDateParts(now: Date, timezone?: string): { year: number; month: number; day: number } {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone || 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const value = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value);
    return { year: value('year'), month: value('month'), day: value('day') };
  } catch {
    return { year: now.getUTCFullYear(), month: now.getUTCMonth() + 1, day: now.getUTCDate() };
  }
}

/** A calendar day as a number of milliseconds, so two days subtract with no clock change between them. */
function dayIndex(at: Date, timezone?: string): number {
  const parts = localDateParts(at, timezone);
  return Date.UTC(parts.year, parts.month - 1, parts.day);
}

function localClock(at: Date, timezone?: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: timezone || 'UTC', hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(at);
  } catch {
    return at.toISOString().slice(11, 19);
  }
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function birthdayDaysUntil(birthday: string, now: Date, timezone?: string): number | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthday);
  if (!match) return undefined;
  const birthMonth = Number(match[2]);
  const birthDay = Number(match[3]);
  if (!birthMonth || !birthDay) return undefined;

  const local = localDateParts(now, timezone);
  const todayIndex = Date.UTC(local.year, local.month - 1, local.day);
  const dayThisYear = Math.min(birthDay, lastDayOfMonth(local.year, birthMonth));
  let candidateIndex = Date.UTC(local.year, birthMonth - 1, dayThisYear);
  if (candidateIndex < todayIndex) {
    const nextYear = local.year + 1;
    const dayNextYear = Math.min(birthDay, lastDayOfMonth(nextYear, birthMonth));
    candidateIndex = Date.UTC(nextYear, birthMonth - 1, dayNextYear);
  }
  return Math.round((candidateIndex - todayIndex) / DAY_MS);
}

function relationshipRadar(relationship: LifeRelationship, graph: LifeGraphSnapshot, now: Date): RadarItem[] {
  const person = graph.people.find((candidate) => candidate.id === relationship.personId);
  const name = person?.name ?? 'Someone important';
  const items: RadarItem[] = [];

  if (relationship.birthday) {
    const days = birthdayDaysUntil(relationship.birthday, now, graph.identity.timezone);
    if (days !== undefined) {
      if (days <= 21) {
        items.push({
          id: `radar:relationship_birthday:${relationship.id}`,
          userId: relationship.userId,
          type: 'upcoming',
          headline: days === 0 ? `${name}'s birthday is today` : `${name}'s birthday is in ${days} day${days === 1 ? '' : 's'}`,
          summary: 'APM is surfacing this early enough to decide what, if anything, you want to do.',
          status: 'open',
          severity: days <= 3 ? 'high' : 'medium',
          confidence: relationship.provenance.confidence ?? 1,
          importance: 0.75,
          urgency: days <= 3 ? 0.9 : days <= 7 ? 0.75 : 0.55,
          goalAlignment: 0.5,
          consequence: 0.65,
          sourceRefs: [{ sourceType: 'system', sourceRef: relationship.id, label: 'Life areas · relationship' }],
          reasonCodes: ['relationship.birthday_upcoming'],
          createdAt: now.toISOString(),
          firstRelevantAt: now.toISOString(),
        });
      }
    }
  }

  if (relationship.nextContactAt) {
    const days = daysUntilDate(relationship.nextContactAt, now, graph.identity.timezone);
    if (days !== undefined && days <= 7) {
      const overdue = days < 0;
      items.push({
        id: `radar:relationship_contact:${relationship.id}`,
        userId: relationship.userId,
        type: overdue ? 'urgent' : 'recurring',
        headline: overdue ? `Reconnect with ${name}` : days === 0 ? `Reconnect with ${name} today` : `Reconnect with ${name} ${days === 1 ? 'tomorrow' : `in ${days} days`}`,
        summary: relationship.cadenceDays ? `You asked APM to help protect this relationship on roughly a ${relationship.cadenceDays}-day cadence.` : 'You asked APM to keep this relationship from drifting.',
        status: 'open',
        severity: overdue ? 'high' : 'medium',
        confidence: relationship.provenance.confidence ?? 1,
        importance: 0.7,
        urgency: overdue ? 0.9 : days <= 1 ? 0.8 : 0.6,
        goalAlignment: 0.5,
        consequence: 0.6,
        sourceRefs: [{ sourceType: 'system', sourceRef: relationship.id, label: 'Life areas · relationship' }],
        reasonCodes: [overdue ? 'relationship.contact_overdue' : 'relationship.contact_upcoming'],
        createdAt: now.toISOString(),
        firstRelevantAt: now.toISOString(),
      });
    }
  }

  return items;
}

function overlaps(a: CalendarEvent, b: CalendarEvent): boolean {
  if (a.allDay || b.allDay || a.availability === 'free' || b.availability === 'free') return false;
  return Date.parse(a.startsAt) < Date.parse(b.endsAt) && Date.parse(b.startsAt) < Date.parse(a.endsAt);
}

/** Which account an event came from: the user's label ("Work"), else the account, else the provider. */
function calendarAccountLabel(graph: LifeGraphSnapshot, event: CalendarEvent): string {
  const connection = event.connectionId ? (graph.connections ?? []).find((item) => item.id === event.connectionId) : undefined;
  return connection?.label ?? connection?.accountLabel ?? event.provider;
}

function calendarConflictItems(graph: LifeGraphSnapshot, now: Date): RadarItem[] {
  const horizon = now.getTime() + 7 * DAY_MS;
  const events = (graph.calendarEvents ?? [])
    .filter((event) => !event.deleted && Date.parse(event.endsAt) >= now.getTime() && Date.parse(event.startsAt) <= horizon)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const items: RadarItem[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < events.length; i += 1) {
    for (let j = i + 1; j < events.length; j += 1) {
      if (Date.parse(events[j]!.startsAt) >= Date.parse(events[i]!.endsAt)) break;
      const a = events[i]!;
      const b = events[j]!;
      // The same invitation on two connected calendars (work and personal) is one meeting, not a conflict.
      if (a.provider === b.provider && a.externalEventId === b.externalEventId) continue;
      if (!overlaps(a, b)) continue;
      const key = [a.id, b.id].sort().join(':');
      if (seen.has(key)) continue;
      seen.add(key);
      const startsInHours = (Math.min(Date.parse(a.startsAt), Date.parse(b.startsAt)) - now.getTime()) / 3_600_000;
      items.push({
        id: `radar:calendar_conflict:${key}`, userId: graph.identity.userId, type: 'conflict',
        headline: `Calendar conflict: ${a.title || 'event'} and ${b.title || 'event'}`,
        summary: 'Two busy calendar events overlap. APM will not silently move either one.', status: 'open',
        severity: startsInHours <= 24 ? 'high' : 'medium', confidence: 1, importance: 0.75,
        urgency: startsInHours <= 24 ? 0.95 : 0.7, goalAlignment: 0.6, consequence: 0.75,
        sourceRefs: [
          { sourceType: 'calendar', sourceRef: a.externalEventId, label: calendarAccountLabel(graph, a) },
          { sourceType: 'calendar', sourceRef: b.externalEventId, label: calendarAccountLabel(graph, b) },
        ],
        reasonCodes: ['calendar.busy_overlap'], createdAt: now.toISOString(), firstRelevantAt: now.toISOString(),
      });
    }
  }
  return items;
}

const CALENDAR_LOAD_MS = 6 * 60 * 60 * 1000;

export function calendarBusyDays(graph: Pick<LifeGraphSnapshot, 'calendarEvents' | 'identity'>, now: Date) {
  const days = new Map<string, { events: CalendarEvent[]; busyMs: number }>();
  const localDay = (at: number) => {
    const { year, month, day } = localDateParts(new Date(at), graph.identity.timezone);
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  };
  const horizon = now.getTime() + 7 * DAY_MS;
  for (const event of graph.calendarEvents ?? []) {
    const start = Date.parse(event.startsAt), end = Date.parse(event.endsAt);
    if (event.deleted || event.allDay || event.availability === 'free' || !Number.isFinite(start) || !Number.isFinite(end) || start >= end || end <= now.getTime() || start >= horizon) continue;
    const day = localDay(start);
    if (localDay(end) !== day) continue;
    if (!days.has(day)) days.set(day, { events: [], busyMs: 0 });
    days.get(day)!.events.push(event);
  }
  for (const entry of days.values()) {
    let last = now.getTime();
    for (const event of entry.events.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))) {
      const end = Date.parse(event.endsAt);
      entry.busyMs += Math.max(0, end - Math.max(last, Date.parse(event.startsAt)));
      last = Math.max(last, end);
    }
  }
  return days;
}

function calendarOverloadItems(graph: LifeGraphSnapshot, now: Date): RadarItem[] {
  return [...calendarBusyDays(graph, now)].filter(([, entry]) => entry.events.length >= 3 && entry.busyMs >= CALENDAR_LOAD_MS)
    .map(([day, entry]) => ({
      id: `radar:calendar_overload:${day}`, userId: graph.identity.userId, type: 'conflict',
      headline: 'A crowded calendar day',
      summary: `${day} has at least six hours of busy time across three or more blocks.`,
      status: 'open', severity: 'medium', confidence: 1, importance: 0.75, urgency: 0.7,
      goalAlignment: 0.6, consequence: 0.75, reasonCodes: ['calendar.overload'],
      sourceRefs: entry.events.map((event) => ({ sourceType: 'calendar', sourceRef: event.id, label: event.title })),
      createdAt: now.toISOString(), firstRelevantAt: now.toISOString(),
    }));
}

export function buildRadarItems(graph: LifeGraphSnapshot, options: RadarBuildOptions = {}): RadarItem[] {
  const now = options.now ?? new Date();
  const maxItems = Math.max(1, options.maxItems ?? 8);
  const items: RadarItem[] = [];

  for (const goal of graph.goals.filter((candidate) => candidate.status === 'active')) {
    // A live goal plan supplies an action every day, so the goal always has an executable path.
    const planned = (graph.goalPlans ?? []).some((plan) => plan.goalId === goal.id && plan.status !== 'superseded' && plan.decision !== 'park');
    const actionable = graph.nextActions.find((action) => action.goalId === goal.id && (action.status === 'open' || action.status === 'scheduled'))
      ?? (planned ? { id: `plan:${goal.id}`, title: 'today’s plan action' } : undefined);
    const remainingDays = daysUntilDate(goal.targetDate, now, graph.identity.timezone);
    if (remainingDays !== undefined && remainingDays <= 7) {
      const overdue = remainingDays < 0;
      const dueNow = remainingDays <= 1;
      const severity: RadarItem['severity'] = overdue ? 'critical' : dueNow ? 'high' : remainingDays <= 3 ? 'high' : 'medium';
      const deadlineText = overdue ? 'Past its target date' : remainingDays === 0 ? 'Due today' : remainingDays === 1 ? 'Due tomorrow' : `Due in ${remainingDays} days`;
      items.push(makeGoalItem(goal, now, {
        rule: overdue ? 'goal.deadline_overdue' : 'goal.deadline_near', extraReasons: actionable ? [] : ['goal.no_open_next_action'],
        type: dueNow || overdue ? 'urgent' : 'upcoming', headline: `${deadlineText}: ${goal.title}`,
        summary: actionable ? `The target date is close. Your current next action is “${actionable.title}.”` : 'The target date is close and APM cannot find an open next action for this goal.',
        severity, urgency: overdue || dueNow ? 1 : remainingDays <= 3 ? 0.9 : 0.7, consequence: goal.health === 'stalled' || goal.health === 'at_risk' ? 0.9 : 0.7,
      }));
      continue;
    }
    if (!actionable) {
      items.push(makeGoalItem(goal, now, {
        rule: 'goal.no_open_next_action', type: 'slipping', headline: `Needs a next move: ${goal.title}`,
        summary: 'APM cannot find an open next action for this active goal. Without one, the goal has no executable path forward.',
        severity: goal.health === 'stalled' || goal.health === 'at_risk' ? 'high' : 'medium', urgency: goal.health === 'stalled' ? 0.85 : 0.65, consequence: goal.health === 'stalled' || goal.health === 'at_risk' ? 0.85 : 0.65,
      }));
      continue;
    }
    if (goal.health === 'stalled' || goal.health === 'at_risk') {
      items.push(makeGoalItem(goal, now, {
        rule: `goal.health_${goal.health}`, type: 'slipping', headline: `${goal.health === 'stalled' ? 'Stalled' : 'At risk'}: ${goal.title}`,
        summary: `APM has an executable next action, but the goal health is marked ${goal.health.replace('_', ' ')}.`,
        severity: goal.health === 'stalled' ? 'high' : 'medium', urgency: goal.health === 'stalled' ? 0.8 : 0.65, consequence: 0.8,
      }));
    }
  }

  for (const commitment of graph.commitments ?? []) {
    const item = commitmentItem(commitment, graph, now);
    if (item) items.push(item);
  }

  for (const project of (graph.projects ?? []).filter((project) => project.status === 'active' && project.reviewGateAt)) {
    const days = daysUntilDate(project.reviewGateAt, now, graph.identity.timezone);
    if (days !== undefined && days <= 3) {
      items.push({
        id: `radar:project_gate:${project.id}`, userId: project.userId, type: 'upcoming',
        headline: `${days < 0 ? 'Review overdue' : `Review gate ${days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`}`}: ${project.title}`,
        summary: 'Use evidence to Promote, Maintain, or Park. Do not pivot because of mood or short-term volatility.', status: 'open',
        severity: days < 0 ? 'high' : 'medium', confidence: 1, importance: project.foreground ? 1 : 0.65,
        urgency: days <= 0 ? 0.9 : 0.7, goalAlignment: project.foreground ? 1 : 0.7, consequence: 0.7,
        sourceRefs: [{ sourceType: 'system', sourceRef: project.id, label: '30/60/90 review gate' }],
        reasonCodes: ['project.review_gate'], relatedGoalId: project.goalId, relatedProjectId: project.id,
        createdAt: now.toISOString(), firstRelevantAt: now.toISOString(),
      });
    }
  }

  for (const item of graph.lifeAdminItems ?? []) {
    const radarItem = lifeAdminItemRadar(item, now, graph.identity.timezone);
    if (radarItem) items.push(radarItem);
  }

  for (const relationship of graph.lifeRelationships ?? []) {
    items.push(...relationshipRadar(relationship, graph, now));
  }

  const replied = new Set((graph.actions ?? []).filter((action) => action.status === 'verified' && action.payload.suiteProposal === 'reply')
    .map((action) => JSON.stringify([action.payload.connectionId, action.payload.messageId])));
  for (const signal of graph.messageSignals ?? []) {
    if (replied.has(JSON.stringify([signal.connectionId, signal.externalMessageId]))) continue;
    // A hand-forwarded email (docs/42) has no thread; the ask in it is still owed a reply.
    const forwarded = signal.externalMessageId.startsWith('fwd:');
    if (!['request', 'follow_up'].includes(signal.signalType) || (!signal.externalThreadId && !forwarded)) continue;
    const commitment = graph.commitments.find((entry) => entry.id === signal.relatedCommitmentId);
    if (!commitment || commitment.owner !== 'user' || !['understood', 'prioritized', 'scheduled'].includes(commitment.status)) continue;
    if (commitment.provenance.sourceRef !== signal.externalMessageId
      || commitment.provenance.sourceType !== (signal.provider === 'google' ? 'gmail' : 'outlook')
      || !Number.isFinite(Date.parse(signal.observedAt)) || now.getTime() - Date.parse(signal.observedAt) > 14 * DAY_MS) continue;
    // Due within a week (or past it), the commitment's own item speaks for a forwarded ask: one card, not two.
    const days = daysUntilDate(commitment.dueAt, now, graph.identity.timezone);
    if (forwarded && days !== undefined && days <= 7) continue;
    items.push({
      id: `radar:reply_owed:${signal.id}`, userId: signal.userId, type: 'unanswered',
      headline: commitment.title,
      summary: forwarded ? 'There’s a request in an email you forwarded that may still need a reply.' : 'There’s a request in this email thread that may still need a reply.',
      status: 'open', severity: 'medium', confidence: signal.confidence,
      importance: 0.7, urgency: 0.7, goalAlignment: 0.5, consequence: 0.65,
      sourceRefs: [{ sourceType: signal.provider === 'google' ? 'gmail' : 'outlook', sourceRef: signal.externalMessageId }],
      reasonCodes: ['email.reply_owed'], relatedCommitmentId: commitment.id,
      createdAt: signal.observedAt, firstRelevantAt: signal.observedAt,
    });
  }

  if (graph.entitlement && ['life_os', 'autopilot'].includes(graph.entitlement.plan)
    && ['active', 'trialing'].includes(graph.entitlement.status)) {
    for (const signal of graph.messageSignals ?? []) {
      if (!['subscription_price_rise', 'subscription_unused'].includes(signal.signalType)
        || !signal.dueAt || Date.parse(signal.dueAt) <= now.getTime()) continue;
      const cancel = (graph.actions ?? []).find((action) => action.status === 'prepared' && action.payload.suiteProposal === 'subscription_cancel'
        && action.payload.messageId === signal.externalMessageId && action.payload.connectionId === signal.connectionId);
      items.push({
        id: `radar:subscription:${signal.id}`, userId: graph.identity.userId, type: 'recurring',
        headline: signal.signalType === 'subscription_price_rise' ? `${signal.summary} may cost more now` : `${signal.summary} may be unused`,
        summary: cancel ? 'Review the cancellation email on Today if you want to end the subscription.'
          : signal.provider === 'google' ? 'Check the email you forwarded for details.' : 'Check the notice in Outlook Mail for details.',
        status: 'open', severity: 'medium', confidence: signal.confidence,
        importance: 0.65, urgency: 0.5, goalAlignment: 0.5, consequence: 0.65,
        sourceRefs: [{ sourceType: signal.provider === 'google' ? 'gmail' : 'outlook', sourceRef: signal.externalMessageId }],
        reasonCodes: [signal.signalType === 'subscription_price_rise' ? 'subscription.price_rise' : 'subscription.unused'],
        createdAt: signal.observedAt, firstRelevantAt: signal.observedAt, expiresAt: signal.dueAt,
      });
    }
  }

  items.push(...calendarConflictItems(graph, now), ...calendarOverloadItems(graph, now));
  items.push(...trackRadarItems(graph, now));

  const unique = new Map<string, RadarItem>();
  for (const item of items) if (!unique.has(item.id)) unique.set(item.id, item);
  return [...unique.values()]
    .sort((a, b) => severityRank[a.severity] - severityRank[b.severity] || score(b) - score(a))
    .slice(0, maxItems);
}
