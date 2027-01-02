import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRadarItems } from '../.test-dist/index.js';

const now = new Date('2026-10-06T12:00:00.000Z');

function goal(overrides = {}) {
  return {
    id: 'goal-1',
    userId: 'user-1',
    title: 'Finish the launch',
    status: 'active',
    health: 'unknown',
    priority: 1,
    provenance: {
      kind: 'stated',
      sourceType: 'manual',
      createdAt: now.toISOString(),
      confidence: 1,
    },
    ...overrides,
  };
}

function action(overrides = {}) {
  return {
    id: 'action-1',
    userId: 'user-1',
    goalId: 'goal-1',
    title: 'Write the launch page',
    status: 'open',
    ...overrides,
  };
}

function graph(goals, nextActions) {
  return {
    identity: { userId: 'user-1', displayName: 'Test User' },
    roles: [],
    goals,
    milestones: [],
    projects: [],
    commitments: [],
    nextActions,
    routines: [],
    people: [],
    lifeRelationships: [],
    lifeAdminItems: [],
    preferences: [],
    rules: [],
    radarItems: [],
    evidence: [],
  };
}

test('surfaces an active goal that has no executable next action', () => {
  const result = buildRadarItems(graph([goal()], []), { now });
  assert.equal(result.length, 1);
  assert.equal(result[0]?.type, 'slipping');
  assert.ok(result[0]?.reasonCodes.includes('goal.no_open_next_action'));
  assert.equal(result[0]?.relatedGoalId, 'goal-1');
});

test('surfaces a near deadline even when a next action exists', () => {
  const result = buildRadarItems(
    graph([goal({ targetDate: '2026-10-08' })], [action()]),
    { now },
  );
  assert.equal(result.length, 1);
  assert.equal(result[0]?.type, 'upcoming');
  assert.equal(result[0]?.severity, 'high');
  assert.ok(result[0]?.reasonCodes.includes('goal.deadline_near'));
});

test('does not invent a warning for a healthy executable goal with no near deadline', () => {
  const result = buildRadarItems(
    graph([goal({ health: 'on_track' })], [action()]),
    { now },
  );
  assert.deepEqual(result, []);
});


test('surfaces a Life OS bill before it becomes a miss', () => {
  const state = graph([goal({ health: 'on_track' })], [action()]);
  state.lifeAdminItems = [{
    id: 'life-1',
    userId: 'user-1',
    kind: 'bill',
    title: 'Pay insurance premium',
    status: 'open',
    importance: 4,
    dueAt: '2026-10-08T12:00:00.000Z',
    recurrence: { frequency: 'monthly', interval: 1 },
    details: {},
    provenance: { kind: 'stated', sourceType: 'manual', createdAt: now.toISOString(), confidence: 1 },
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  }];
  const result = buildRadarItems(state, { now });
  const item = result.find((candidate) => candidate.id === 'radar:life_os:life-1');
  assert.ok(item);
  assert.equal(item.type, 'recurring');
  assert.ok(item.reasonCodes.includes('life_os.kind.bill'));
});

test('surfaces an upcoming birthday from the relationship graph', () => {
  const state = graph([goal({ health: 'on_track' })], [action()]);
  state.people = [{
    id: 'person-1',
    userId: 'user-1',
    name: 'Avery',
    provenance: { kind: 'stated', sourceType: 'manual', createdAt: now.toISOString(), confidence: 1 },
  }];
  state.lifeRelationships = [{
    id: 'relationship-1',
    userId: 'user-1',
    personId: 'person-1',
    birthday: '1990-10-12',
    provenance: { kind: 'stated', sourceType: 'manual', createdAt: now.toISOString(), confidence: 1 },
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  }];
  const result = buildRadarItems(state, { now });
  const item = result.find((candidate) => candidate.reasonCodes.includes('relationship.birthday_upcoming'));
  assert.ok(item);
  assert.match(item.headline, /Avery/);
});


test('keeps a birthday reminder active through the full local birthday date', () => {
  const late = new Date('2026-10-12T23:30:00.000Z');
  const state = graph([goal({ health: 'on_track' })], [action()]);
  state.identity.timezone = 'UTC';
  state.people = [{
    id: 'person-2',
    userId: 'user-1',
    name: 'Jordan',
    provenance: { kind: 'stated', sourceType: 'manual', createdAt: late.toISOString(), confidence: 1 },
  }];
  state.lifeRelationships = [{
    id: 'relationship-2',
    userId: 'user-1',
    personId: 'person-2',
    birthday: '1990-10-12',
    provenance: { kind: 'stated', sourceType: 'manual', createdAt: late.toISOString(), confidence: 1 },
    createdAt: late.toISOString(),
    updatedAt: late.toISOString(),
  }];
  const result = buildRadarItems(state, { now: late });
  const item = result.find((candidate) => candidate.reasonCodes.includes('relationship.birthday_upcoming'));
  assert.ok(item);
  assert.match(item.headline, /today/i);
});


test('Life OS lead windows use local calendar days instead of elapsed hours', () => {
  const state = graph([goal({ health: 'on_track' })], [action()]);
  state.identity.timezone = 'America/Los_Angeles';
  state.lifeAdminItems = [{
    id: 'life-local-radar',
    userId: 'user-1',
    kind: 'bill',
    title: 'Pay local bill',
    status: 'open',
    importance: 4,
    dueAt: '2026-10-07T19:00:00.000Z',
    recurrence: {},
    details: {},
    provenance: { kind: 'stated', sourceType: 'manual', createdAt: now.toISOString(), confidence: 1 },
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  }];

  const dayBefore = buildRadarItems(state, { now: new Date('2026-10-06T15:00:00.000Z') });
  const beforeItem = dayBefore.find((candidate) => candidate.id === 'radar:life_os:life-local-radar');
  assert.ok(beforeItem);
  assert.match(beforeItem.headline, /tomorrow/i);

  const deadline = state.lifeAdminItems[0];
  for (const [dueAt, at, headline] of [
    ['2026-10-07T17:00:00.000Z', '2026-10-07T16:00:00.000Z', 'Today: Pay local bill'],
    ['2026-10-07T17:00:00.000Z', '2026-10-07T20:00:00.000Z', 'Overdue: Pay local bill'],
    ['2026-10-07T12:00:00.000Z', '2026-10-07T20:00:00.000Z', 'Today: Pay local bill'],
  ]) {
    state.lifeAdminItems = [{ ...deadline, dueAt }];
    const item = buildRadarItems(state, { now: new Date(at) }).find((candidate) => candidate.id === 'radar:life_os:life-local-radar');
    assert.equal(item?.headline, headline);
  }

  state.lifeAdminItems = [deadline];
  const dayAfter = buildRadarItems(state, { now: new Date('2026-10-08T15:00:00.000Z') });
  const afterItem = dayAfter.find((candidate) => candidate.id === 'radar:life_os:life-local-radar');
  assert.ok(afterItem);
  assert.match(afterItem.headline, /overdue/i);
});

test('calendar conflicts are found across connected accounts and name each account; a shared invite is not a conflict (0065)', () => {
  const base = graph([], []);
  const event = (id, connectionId, externalEventId, start, end, title) => ({
    id, userId: 'user-1', connectionId, provider: 'google', externalEventId, title, startsAt: start, endsAt: end,
    allDay: false, availability: 'busy', recurrence: {}, organizer: {}, attendees: [], deleted: false,
  });
  const snapshot = {
    ...base,
    connections: [
      { id: 'conn-work', userId: 'user-1', provider: 'google', kind: 'calendar', label: 'Work', isPrimary: true, status: 'connected', scopes: [] },
      { id: 'conn-personal', userId: 'user-1', provider: 'google', kind: 'calendar', label: 'Personal', isPrimary: false, status: 'connected', scopes: [] },
    ],
    calendarEvents: [
      event('w1', 'conn-work', 'board', '2026-10-06T15:00:00.000Z', '2026-10-06T16:00:00.000Z', 'Board prep'),
      event('p1', 'conn-personal', 'dentist', '2026-10-06T15:30:00.000Z', '2026-10-06T16:30:00.000Z', 'Dentist'),
      event('w2', 'conn-work', 'shared', '2026-10-07T15:00:00.000Z', '2026-10-07T16:00:00.000Z', 'Parent evening'),
      event('p2', 'conn-personal', 'shared', '2026-10-07T15:00:00.000Z', '2026-10-07T16:00:00.000Z', 'Parent evening'),
    ],
  };
  const conflicts = buildRadarItems(snapshot, { now, maxItems: 20 }).filter((item) => item.reasonCodes.includes('calendar.busy_overlap'));
  assert.equal(conflicts.length, 1, 'work vs personal is a conflict; the same invite on both is not');
  assert.deepEqual(conflicts[0].sourceRefs.map((ref) => ref.label).sort(), ['Personal', 'Work']);
});

// Gmail by forwarding (docs/42): the same signals Outlook mail writes, read from a hand-forwarded email.
function forwardedAsk({ sourceRef, dueAt, status = 'understood' }) {
  const base = graph([], []);
  base.commitments = [{
    id: 'c-fwd', userId: 'user-1', title: 'Send the signed proposal', owner: 'user', status, dueAt,
    provenance: { kind: 'observed', sourceType: 'gmail', sourceRef, createdAt: now.toISOString(), confidence: 0.9 },
  }];
  return buildRadarItems(base, { now }).filter((item) => item.relatedCommitmentId === 'c-fwd');
}

test('an untouched ask from a forwarded email leaves Radar more than 7 days after its date', () => {
  const eightDaysAgo = '2026-09-28T12:00:00.000Z';
  const sevenDaysAgo = '2026-09-29T12:00:00.000Z';
  assert.equal(forwardedAsk({ sourceRef: 'fwd:abc', dueAt: sevenDaysAgo }).length, 1);
  assert.equal(forwardedAsk({ sourceRef: 'fwd:abc', dueAt: eightDaysAgo }).length, 0);
  assert.equal(forwardedAsk({ sourceRef: 'fwd:abc', dueAt: eightDaysAgo, status: 'scheduled' }).length, 1, 'one the member touched stays');
  assert.equal(forwardedAsk({ sourceRef: 'AAMk-outlook', dueAt: eightDaysAgo }).length, 1, 'Outlook asks are unchanged');
});

test('a subscription flag from a forwarded email is named as Gmail, not Outlook', () => {
  const base = graph([], []);
  base.entitlement = { plan: 'life_os', status: 'active' };
  base.messageSignals = [{
    id: 's-fwd', userId: 'user-1', connectionId: null, provider: 'google', externalMessageId: 'fwd:abc',
    signalType: 'subscription_price_rise', summary: 'Streamly', confidence: 0.95,
    dueAt: '2026-11-06T12:00:00.000Z', observedAt: now.toISOString(),
  }];
  const [item] = buildRadarItems(base, { now }).filter((entry) => entry.id === 'radar:subscription:s-fwd');
  assert.equal(item.summary, 'Check the email you forwarded for details.');
  assert.deepEqual(item.sourceRefs, [{ sourceType: 'gmail', sourceRef: 'fwd:abc' }]);
});

// A day is the member's calendar day, not 24 elapsed hours and not the UTC date (all times below are Chicago).
const CHICAGO = 'America/Chicago';
const provenance = { kind: 'stated', sourceType: 'manual', createdAt: now.toISOString(), confidence: 1 };

function dueHeadline(dueAt, at, timezone = CHICAGO) {
  const state = graph([], []);
  state.identity.timezone = timezone;
  state.commitments = [{ id: 'c-day', userId: 'user-1', title: 'Send it', owner: 'user', status: 'scheduled', dueAt, provenance }];
  return buildRadarItems(state, { now: new Date(at) }).find((item) => item.relatedCommitmentId === 'c-day')?.headline;
}

test('due two hours from now is due today', () => {
  assert.equal(dueHeadline('2026-12-25T11:00:00-06:00', '2026-12-25T09:00:00-06:00'), 'Due today: Send it');
});

test('due at 00:30 the next day is due tomorrow, though more than 24 hours away', () => {
  assert.equal(dueHeadline('2026-12-26T00:30:00-06:00', '2026-12-25T00:10:00-06:00'), 'Due tomorrow: Send it');
});

test('overdue by one hour is overdue', () => {
  assert.equal(dueHeadline('2026-12-25T14:00:00-06:00', '2026-12-25T15:00:00-06:00'), 'Overdue: Send it');
});

test('a day picked with no time is due today all that day, however it was stored', () => {
  const evening = '2026-12-25T20:00:00-06:00';
  for (const stored of ['2026-12-25', '2026-12-25T12:00:00.000Z', '2026-12-25T12:00:00-06:00']) {
    assert.equal(dueHeadline(stored, evening), 'Due today: Send it', stored);
  }
});

test('6 PM in Chicago is stored as UTC midnight: due today until six, overdue after', () => {
  const sixPm = '2026-12-26T00:00:00.000Z';
  assert.equal(dueHeadline(sixPm, '2026-12-25T17:00:00-06:00'), 'Due today: Send it');
  assert.equal(dueHeadline(sixPm, '2026-12-25T19:00:00-06:00'), 'Overdue: Send it');
});

test('a date-only email ask (saved at noon UTC) is due on its own day all day', () => {
  const stored = '2026-12-25T12:00:00.000Z';
  for (const [zone, offset] of [[CHICAGO, '-06:00'], ['America/New_York', '-05:00'], ['Pacific/Auckland', '+13:00']]) {
    for (const clock of ['00:30', '12:00', '23:30']) {
      assert.equal(dueHeadline(stored, `2026-12-25T${clock}:00${offset}`, zone), 'Due today: Send it', `${zone} ${clock}`);
    }
    assert.equal(dueHeadline(stored, `2026-12-24T23:30:00${offset}`, zone), 'Due tomorrow: Send it', zone);
  }
});

test('the day the clocks go back is one day, although it is 24 hours from 00:30 to 23:30', () => {
  assert.equal(dueHeadline('2026-11-01T23:30:00-06:00', '2026-11-01T00:30:00-05:00'), 'Due today: Send it');
});

test('a goal due today in Chicago is due today in the evening, when UTC is already on the next day', () => {
  for (const at of ['2026-12-25T17:00:00-06:00', '2026-12-25T20:00:00-06:00']) {
    const state = graph([goal({ targetDate: '2026-12-25', health: 'on_track' })], [action()]);
    state.identity.timezone = CHICAGO;
    const [item] = buildRadarItems(state, { now: new Date(at) });
    assert.equal(item.headline, 'Due today: Finish the launch', at);
  }
});

test('a review gate and a reconnect date count calendar days and say tomorrow', () => {
  const gate = (reviewGateAt) => {
    const state = graph([], []);
    state.identity.timezone = CHICAGO;
    state.projects = [{ id: 'p-1', userId: 'user-1', title: 'Pilot', status: 'active', reviewGateAt, foreground: true }];
    return buildRadarItems(state, { now: new Date('2026-12-25T10:00:00-06:00') })[0]?.headline;
  };
  assert.equal(gate('2026-12-26'), 'Review gate tomorrow: Pilot');
  assert.equal(gate('2026-12-28'), 'Review gate in 3 days: Pilot');

  const state = graph([], []);
  state.identity.timezone = CHICAGO;
  state.people = [{ id: 'person-3', userId: 'user-1', name: 'Sam', provenance }];
  state.lifeRelationships = [{ id: 'r-3', userId: 'user-1', personId: 'person-3', nextContactAt: '2026-12-26T12:00:00-06:00', provenance }];
  const [item] = buildRadarItems(state, { now: new Date('2026-12-25T10:00:00-06:00') });
  assert.equal(item.headline, 'Reconnect with Sam tomorrow');
});

// The same email through forwarding: no thread, so it needs its own rule or an undated ask never shows.
function forwardedReply({ dueAt, externalMessageId = 'fwd:abc', observedAt = now.toISOString(), status = 'understood', at = now, timezone } = {}) {
  const base = graph([], []);
  if (timezone) base.identity.timezone = timezone;
  base.commitments = [{
    id: 'c-fwd', userId: 'user-1', title: 'Send the signed proposal', owner: 'user', status, dueAt,
    provenance: { kind: 'inferred', sourceType: 'gmail', sourceRef: externalMessageId, createdAt: observedAt, confidence: 0.9 },
  }];
  base.messageSignals = [{
    id: 's-fwd', userId: 'user-1', provider: 'google', externalMessageId, signalType: 'request',
    summary: 'Send the signed proposal', confidence: 0.9, relatedCommitmentId: 'c-fwd', observedAt,
  }];
  return buildRadarItems(base, { now: at }).filter((item) => item.relatedCommitmentId === 'c-fwd');
}
const daysFromNow = (days) => new Date(now.getTime() + days * 86_400_000).toISOString();

test('a forwarded ask that is owed a reply shows on Radar, once', () => {
  for (const dueAt of [undefined, daysFromNow(21)]) {
    const [item, ...more] = forwardedReply({ dueAt });
    assert.deepEqual([item.id, item.headline, item.reasonCodes, more.length], ['radar:reply_owed:s-fwd', 'Send the signed proposal', ['email.reply_owed'], 0]);
    assert.equal(item.summary, 'There’s a request in an email you forwarded that may still need a reply.');
    // Someone asked; the member promised nothing. The card's label is "Needs a reply".
    assert.equal(item.type, 'unanswered');
  }
  // Due within the week, the commitment's own card carries it.
  assert.deepEqual(forwardedReply({ dueAt: daysFromNow(3) }).map((item) => item.id), ['radar:commitment:c-fwd']);
  // Long past its date and untouched, or older than two weeks, or done: nothing.
  assert.deepEqual(forwardedReply({ dueAt: daysFromNow(-8) }), []);
  assert.deepEqual(forwardedReply({ observedAt: daysFromNow(-15) }), []);
  assert.deepEqual(forwardedReply({ status: 'closed' }), []);
  // A connector message with no thread is unchanged: no reply card.
  assert.deepEqual(forwardedReply({ externalMessageId: 'AAMk-outlook' }), []);
});

// The forwarded-ask rule counts the same days as the commitment's own card. At 8 PM in Chicago the UTC
// date is already tomorrow: counted in UTC, an ask due in eight days reads seven and neither card shows.
test('at a Chicago evening a forwarded ask due in eight days still shows, and in seven its own card does', () => {
  const evening = { at: new Date('2026-10-07T01:00:00.000Z'), timezone: CHICAGO }; // 8 PM, 6 October
  const ids = (dueAt) => forwardedReply({ ...evening, dueAt }).map((item) => item.id);
  assert.deepEqual(ids('2026-10-14T12:00:00.000Z'), ['radar:reply_owed:s-fwd']);
  assert.deepEqual(ids('2026-10-13T12:00:00.000Z'), ['radar:commitment:c-fwd']);
});

// A task is named in the member's own words, often starting with a verb. "<title> is overdue" then reads
// as broken English, so every Radar line says the state first and quotes the title whole after it.
test('no Radar line runs a task that starts with a verb into "is overdue" or "is due"', () => {
  const title = 'Send the signed permission slip';
  const now = new Date('2026-12-25T10:00:00-06:00');
  const line = (dueAt, extra) => {
    const state = graph([], []);
    state.identity.timezone = 'America/Chicago';
    state.commitments = [{ id: 'c-verb', userId: state.identity.userId, title, owner: 'user', status: 'understood', dueAt, provenance: { sourceType: 'user', sourceRef: 'x' }, createdAt: now.toISOString(), updatedAt: now.toISOString(), ...extra }];
    return buildRadarItems(state, { now }).find((item) => item.relatedCommitmentId === 'c-verb').headline;
  };
  assert.equal(line('2026-12-23'), `Overdue: ${title}`);
  assert.equal(line('2026-12-25'), `Due today: ${title}`);
  assert.equal(line('2026-12-26'), `Due tomorrow: ${title}`);
  assert.equal(line('2026-12-28'), `Due in 3 days: ${title}`);

  const goalLine = (extra, actions) => {
    const state = graph([goal({ title: 'Run a 10K', health: 'on_track', ...extra })], actions ?? []);
    state.identity.timezone = 'America/Chicago';
    return buildRadarItems(state, { now })[0].headline;
  };
  const action = [{ id: 'a1', userId: 'user-1', goalId: goal().id, title: 'Jog', status: 'open' }];
  assert.equal(goalLine({ targetDate: '2026-12-20' }, action), 'Past its target date: Run a 10K');
  assert.equal(goalLine({ targetDate: '2026-12-26' }, action), 'Due tomorrow: Run a 10K');
  assert.equal(goalLine({ targetDate: undefined }), 'Needs a next move: Run a 10K');
});
