import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import type { LifeAdminItem, LifeAdminKind, LifeRelationship } from '@apm/domain';
import { Body, Button, Card, CardTitle, ChoiceRow, ErrorState, Fill, KeyValue, Muted, Pill, Row, Screen, SectionTitle, TextField, uiStyles } from '../../src/components/ui';
import { useLifeGraph } from '../../src/state/lifeGraph';
import { useFormDraft } from '../../src/state/useDraft';
import { PLAN_PRICES } from '@apm/policy';
import { dayWords, LIFE_KIND_WORDS, LIFE_STATUS_WORDS, repeatWords, wordFor } from '../../src/content/words';
import { plainError } from '../../src/api/errors';

const kinds = (Object.entries(LIFE_KIND_WORDS) as Array<[LifeAdminKind, string]>).map(([id, label]) => ({ id, label }));

const recurringKinds = new Set<LifeAdminKind>(['bill','subscription','health_routine','recurring_obligation','family_obligation']);
function parseDateOnly(value: string): { year: number; month: number; day: number } | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year
    || parsed.getUTCMonth() !== month - 1
    || parsed.getUTCDate() !== day
  ) return undefined;
  return { year, month, day };
}

function zonedParts(value: Date, timezone?: string) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(value);
    const read = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value);
    return {
      year: read('year'),
      month: read('month'),
      day: read('day'),
      hour: read('hour'),
      minute: read('minute'),
      second: read('second'),
    };
  } catch {
    return {
      year: value.getUTCFullYear(),
      month: value.getUTCMonth() + 1,
      day: value.getUTCDate(),
      hour: value.getUTCHours(),
      minute: value.getUTCMinutes(),
      second: value.getUTCSeconds(),
    };
  }
}

function localDateTimeToIso(
  dateOnly: string,
  time: { hour: number; minute: number; second: number },
  timezone?: string,
): string {
  const date = parseDateOnly(dateOnly);
  if (!date) throw new Error('Enter a real calendar date in YYYY-MM-DD format.');
  const desiredAsUtc = Date.UTC(date.year, date.month - 1, date.day, time.hour, time.minute, time.second);
  let candidate = desiredAsUtc;

  for (let pass = 0; pass < 3; pass += 1) {
    const observed = zonedParts(new Date(candidate), timezone);
    const observedAsUtc = Date.UTC(
      observed.year,
      observed.month - 1,
      observed.day,
      observed.hour,
      observed.minute,
      observed.second,
    );
    candidate -= observedAsUtc - desiredAsUtc;
  }

  return new Date(candidate).toISOString();
}

function dateToIso(value: string, timezone?: string): string | undefined {
  if (!value.trim()) return undefined;
  return localDateTimeToIso(value.trim(), { hour: 12, minute: 0, second: 0 }, timezone);
}

function formatDate(value?: string, timezone?: string): string {
  if (!value) return '';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  const parts = zonedParts(parsed, timezone);
  return `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

function shiftTimedRangeToDate(
  startsAt: string,
  endsAt: string | undefined,
  targetDate: string,
  timezone?: string,
): { startsAt: string; endsAt?: string } {
  const start = new Date(startsAt);
  if (Number.isNaN(start.getTime())) throw new Error('The saved start time is invalid.');
  const localStart = zonedParts(start, timezone);
  const shiftedStart = localDateTimeToIso(
    targetDate,
    { hour: localStart.hour, minute: localStart.minute, second: localStart.second },
    timezone,
  );

  if (!endsAt) return { startsAt: shiftedStart };
  const end = new Date(endsAt);
  const duration = end.getTime() - start.getTime();
  if (!Number.isFinite(duration) || duration < 0) return { startsAt: shiftedStart };
  return { startsAt: shiftedStart, endsAt: new Date(new Date(shiftedStart).getTime() + duration).toISOString() };
}

const NO_PERSON = { personName: '', relationshipLabel: '', birthday: '', nextContact: '', cadence: '' };
const NO_ITEM: {
  kind: LifeAdminKind; title: string; dueDate: string; scheduledDate: string;
  frequency: 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly'; flexible: 'fixed' | 'flexible'; amount: string; currency: string;
} = { kind: 'appointment', title: '', dueDate: '', scheduledDate: '', frequency: 'none', flexible: 'fixed', amount: '', currency: '' };

export default function LifeOsScreen() {
  const {
    graph,
    syncStatus,
    createRelationship,
    updateRelationship,
    createLifeItem,
    updateLifeItem,
    completeLifeItem,
  } = useLifeGraph();

  const entitlement = graph.entitlement;
  const hasAccess = Boolean(
    entitlement
    && ['active','trialing'].includes(entitlement.status)
    && (entitlement.plan === 'life_os' || entitlement.plan === 'autopilot'),
  );
  const timezone = graph.identity.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

  // Both forms are on the phone as they are filled in, until saved or cancelled.
  const personForm = useFormDraft('life-person', NO_PERSON, 'A person', (form) => [form.personName, form.relationshipLabel].filter((w) => w.trim()).join('\n'));
  const itemForm = useFormDraft('life-item', NO_ITEM, 'Something to handle', (form) => [form.title, form.amount].filter((w) => w.trim()).join('\n'));
  const { personName, relationshipLabel, birthday, nextContact, cadence } = personForm.form;
  const { kind, title, dueDate, scheduledDate, frequency, flexible, amount, currency } = itemForm.form;
  const editingRelationshipId = personForm.editingId;
  const editingItemId = itemForm.editingId;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const peopleById = useMemo(() => new Map(graph.people.map((person) => [person.id, person])), [graph.people]);
  const activeItems = graph.lifeAdminItems.filter((item) => !['completed','cancelled'].includes(item.status));
  const canMarkFlexible = (kind === 'meal_plan' || kind === 'shopping') && !dueDate.trim();
  const editingItem = editingItemId ? graph.lifeAdminItems.find((item) => item.id === editingItemId) : undefined;

  const beginRelationshipEdit = (relationship: LifeRelationship) => {
    const saved = peopleById.get(relationship.personId);
    personForm.edit(relationship.id, {
      personName: saved?.name ?? '',
      relationshipLabel: saved?.relationship ?? '',
      birthday: relationship.birthday ?? '',
      nextContact: formatDate(relationship.nextContactAt, timezone),
      cadence: relationship.cadenceDays ? String(relationship.cadenceDays) : '',
    });
    setError(undefined);
  };

  const beginItemEdit = (saved: LifeAdminItem) => {
    itemForm.edit(saved.id, {
      kind: saved.kind,
      title: saved.title,
      dueDate: formatDate(saved.dueAt, timezone),
      scheduledDate: formatDate(saved.startsAt, timezone),
      frequency: saved.recurrence.frequency ?? 'none',
      flexible: saved.details.flexibleSchedule === true ? 'flexible' : 'fixed',
      amount: saved.amountMinor !== undefined ? (saved.amountMinor / 100).toFixed(2) : '',
      currency: saved.currency ?? '',
    });
    setError(undefined);
  };

  const saveRelationship = async () => {
    if (busy) return;
    setBusy(true); setError(undefined);
    try {
      if (!personName.trim()) throw new Error('Add the person’s name.');
      if (birthday.trim() && !parseDateOnly(birthday.trim())) throw new Error('Birthday must be a real calendar date.');
      const cadenceDays = cadence.trim() ? Number(cadence.trim()) : undefined;
      if (cadenceDays !== undefined && (!Number.isInteger(cadenceDays) || cadenceDays < 1 || cadenceDays > 3650)) {
        throw new Error('Contact cadence must be a whole number of days.');
      }

      if (editingRelationshipId) {
        await updateRelationship(editingRelationshipId, {
          personName: personName.trim(),
          relationship: relationshipLabel.trim(),
          birthday: birthday.trim(),
          nextContactAt: nextContact.trim() ? dateToIso(nextContact, timezone) : '',
          cadenceDays: cadenceDays ?? null,
        });
      } else {
        await createRelationship({
          personName: personName.trim(),
          relationship: relationshipLabel.trim() || undefined,
          birthday: birthday.trim() || undefined,
          nextContactAt: dateToIso(nextContact, timezone),
          cadenceDays,
        });
      }
      personForm.close();
    } catch (cause) {
      setError(plainError(cause, 'Unable to save relationship.'));
    } finally {
      setBusy(false);
    }
  };

  const saveItem = async () => {
    if (busy) return;
    setBusy(true); setError(undefined);
    try {
      if (!title.trim()) throw new Error('Add a title.');
      if (dueDate.trim() && !parseDateOnly(dueDate.trim())) throw new Error('Due date must be a real calendar date.');
      if (scheduledDate.trim() && !parseDateOnly(scheduledDate.trim())) throw new Error('Scheduled date must be a real calendar date.');
      const amountMinor = amount.trim() ? Math.round(Number(amount.trim()) * 100) : undefined;
      if (amountMinor !== undefined && (!Number.isFinite(amountMinor) || amountMinor < 0)) throw new Error('Enter a valid amount.');
      const normalizedCurrency = currency.trim().toUpperCase();
      if (amountMinor !== undefined && !/^[A-Z]{3}$/.test(normalizedCurrency)) throw new Error('Add a 3-letter currency code for the amount.');
      const recurrence = frequency === 'none' ? {} : { frequency, interval: 1 } as const;

      if (editingItemId && editingItem) {
        const schedule: { dueAt?: string; startsAt?: string; endsAt?: string } = {};
        if (editingItem.startsAt || scheduledDate.trim()) {
          if (scheduledDate.trim()) {
            const shifted = editingItem.startsAt
              ? shiftTimedRangeToDate(editingItem.startsAt, editingItem.endsAt, scheduledDate.trim(), timezone)
              : { startsAt: dateToIso(scheduledDate, timezone), endsAt: undefined };
            schedule.startsAt = shifted.startsAt;
            if (editingItem.endsAt) schedule.endsAt = shifted.endsAt ?? '';
          } else {
            schedule.startsAt = '';
            if (editingItem.endsAt) schedule.endsAt = '';
          }
        }
        if (editingItem.dueAt !== undefined || dueDate.trim()) {
          schedule.dueAt = dueDate.trim() ? dateToIso(dueDate, timezone) : '';
        }

        await updateLifeItem(editingItemId, {
          kind,
          title: title.trim(),
          recurrence,
          amountMinor: amountMinor ?? null,
          currency: amountMinor !== undefined ? normalizedCurrency : '',
          details: { ...editingItem.details, flexibleSchedule: canMarkFlexible && flexible === 'flexible' && Boolean(scheduledDate.trim()) },
          ...schedule,
        });
      } else {
        await createLifeItem({
          kind,
          title: title.trim(),
          dueAt: dateToIso(dueDate, timezone),
          startsAt: dateToIso(scheduledDate, timezone),
          details: { flexibleSchedule: canMarkFlexible && flexible === 'flexible' && Boolean(scheduledDate.trim()) },
          recurrence,
          amountMinor,
          currency: amountMinor !== undefined ? normalizedCurrency : undefined,
        });
      }
      itemForm.close();
    } catch (cause) {
      setError(plainError(cause, 'Unable to save this life-area item.'));
    } finally {
      setBusy(false);
    }
  };

  const finishItem = async (itemId: string) => {
    if (busy) return;
    setBusy(true); setError(undefined);
    try {
      await completeLifeItem(itemId);
      if (editingItemId === itemId) itemForm.close();
    } catch (cause) { setError(plainError(cause, 'Unable to complete item.')); }
    finally { setBusy(false); }
  };

  const cancelItem = async (itemId: string) => {
    if (busy) return;
    setBusy(true); setError(undefined);
    try {
      await updateLifeItem(itemId, { status: 'cancelled' });
      if (editingItemId === itemId) itemForm.close();
    } catch (cause) { setError(plainError(cause, 'Unable to cancel item.')); }
    finally { setBusy(false); }
  };

  const contacted = async (relationshipId: string, cadenceDays?: number) => {
    if (!cadenceDays || busy) return;
    setBusy(true); setError(undefined);
    try {
      const next = new Date();
      next.setUTCDate(next.getUTCDate() + cadenceDays);
      await updateRelationship(relationshipId, { nextContactAt: next.toISOString() });
    } catch (cause) {
      setError(plainError(cause, 'Unable to move the relationship cadence.'));
    } finally {
      setBusy(false);
    }
  };

  if (!hasAccess) {
    return (
      <Screen title="Carry more of the mental load." subtitle={`${PLAN_PRICES.life_os.displayName} runs the recurring personal obligations that should not have to live in your head.`}>
        <Card tone="warning">
          <CardTitle>{`Life areas need ${PLAN_PRICES.life_os.displayName} or ${PLAN_PRICES.autopilot.displayName}.`}</CardTitle>
          <Body muted>{`Your current plan still runs the core APM system and all five jobs. Life areas need an active ${PLAN_PRICES.life_os.displayName} or ${PLAN_PRICES.autopilot.displayName} plan, enforced by the server and database.`}</Body>
          <Button label="View plans" onPress={() => router.push('/settings/plan')} />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen title="The stuff your brain should not have to carry." subtitle="Relationships, appointments, travel, bills, subscriptions, meals, shopping, health routines and recurring obligations feed the same Today + Radar system.">
      {error ? <ErrorState message={error} /> : null}
      {syncStatus === 'saving' ? <Pill tone="warning">Saving…</Pill> : null}

      <SectionTitle>Relationships</SectionTitle>
      <Card tone="accent">
        <CardTitle>{editingRelationshipId ? 'Correct relationship' : 'Protect a relationship'}</CardTitle>
        <Body muted>{editingRelationshipId ? 'Change it here and Radar uses the new details.' : 'Birthdays and contact cadence become proactive Radar signals. This is your own list, not a shared household one.'}</Body>
        <TextField value={personName} onChangeText={(personName) => personForm.type({ personName })} label="Person’s name" />
        <TextField value={relationshipLabel} onChangeText={(relationshipLabel) => personForm.type({ relationshipLabel })} label="Relationship (friend, parent, mentor)" />
        <TextField value={birthday} onChangeText={(birthday) => personForm.type({ birthday })} label="Birthday · YYYY-MM-DD" />
        <TextField value={nextContact} onChangeText={(nextContact) => personForm.type({ nextContact })} label="Next contact · YYYY-MM-DD" />
        <TextField value={cadence} onChangeText={(cadence) => personForm.type({ cadence })} label="Cadence in days · optional" keyboardType="number-pad" />
        <Button label={busy ? 'Saving…' : editingRelationshipId ? 'Save corrections' : 'Save relationship'} onPress={() => void saveRelationship()} />
        {editingRelationshipId ? <Button label="Cancel edit" variant="secondary" onPress={personForm.close} /> : null}
      </Card>

      {graph.lifeRelationships.length ? (
        <View style={uiStyles.stack}>
          {graph.lifeRelationships.map((relationship) => {
            const person = peopleById.get(relationship.personId);
            return (
              <Card key={relationship.id}>
                <Row justify="space-between" gap="xs">
                  <Fill><CardTitle>{person?.name ?? 'Relationship'}</CardTitle></Fill>
                  <Pill>{person?.relationship ?? 'relationship'}</Pill>
                </Row>
                <KeyValue label="Birthday" value={dayWords(relationship.birthday) || 'Not set'} />
                <KeyValue label="Next contact" value={dayWords(formatDate(relationship.nextContactAt, timezone)) || 'Not set'} />
                <KeyValue label="Cadence" value={relationship.cadenceDays ? `Every ${relationship.cadenceDays} days` : 'Not set'} />
                <Button label="Edit" variant="secondary" onPress={() => beginRelationshipEdit(relationship)} />
                {relationship.cadenceDays ? <Button label="Contacted · move cadence forward" variant="secondary" onPress={() => void contacted(relationship.id, relationship.cadenceDays)} /> : null}
              </Card>
            );
          })}
        </View>
      ) : null}

      <SectionTitle>Life administration</SectionTitle>
      <Card>
        <CardTitle>{editingItemId ? 'Correct life-area item' : 'Add something APM should carry'}</CardTitle>
        {editingItemId ? <Body muted>Change it here and Today and Radar use the new details.</Body> : null}
        <ChoiceRow options={kinds} value={kind} onChange={(next) => itemForm.type(recurringKinds.has(next) ? { kind: next } : { kind: next, frequency: 'none' })} />
        <TextField value={title} onChangeText={(title) => itemForm.type({ title })} label="What needs to be handled?" />
        {editingItem?.startsAt || kind === 'shopping' || kind === 'meal_plan' ? (
          <TextField value={scheduledDate} onChangeText={(scheduledDate) => itemForm.type({ scheduledDate })} label="Scheduled date · YYYY-MM-DD" />
        ) : null}
        <TextField value={dueDate} onChangeText={(dueDate) => itemForm.type({ dueDate })} label="Due date · YYYY-MM-DD · optional" />
        {canMarkFlexible && scheduledDate.trim() ? <>
          <Muted>Can this task move to another day on your approval?</Muted>
          <ChoiceRow options={[{ id: 'fixed', label: 'Keep it here' }, { id: 'flexible', label: 'Can move' }]} value={flexible} onChange={(flexible) => itemForm.type({ flexible })} />
        </> : null}
        {kind === 'bill' || kind === 'subscription' ? (
          <View style={uiStyles.stackSm}>
            <TextField value={amount} onChangeText={(amount) => itemForm.type({ amount })} label="Amount · optional" keyboardType="decimal-pad" />
            <TextField value={currency} onChangeText={(currency) => itemForm.type({ currency })} autoCapitalize="characters" label="Currency · e.g. USD" />
          </View>
        ) : null}
        {recurringKinds.has(kind) ? (
          <>
            <Muted>Repeat after completion</Muted>
            <ChoiceRow options={(['none','daily','weekly','monthly','yearly'] as const).map((item) => ({ id: item, label: item[0]!.toUpperCase() + item.slice(1) }))} value={frequency} onChange={(frequency) => itemForm.type({ frequency })} />
          </>
        ) : null}
        <Button label={busy ? 'Saving…' : editingItemId ? 'Save corrections' : 'Add to life areas'} onPress={() => void saveItem()} />
        {editingItemId ? <Button label="Cancel edit" variant="secondary" onPress={itemForm.close} /> : null}
      </Card>

      <SectionTitle>Open loops</SectionTitle>
      {activeItems.length ? (
        <View style={uiStyles.stack}>
          {activeItems.map((item) => (
            <Card key={item.id} tone={item.importance >= 4 ? 'warning' : 'default'}>
              <View style={uiStyles.row}>
                <Pill>{wordFor(LIFE_KIND_WORDS, item.kind)}</Pill>
                <Pill>{wordFor(LIFE_STATUS_WORDS, item.status)}</Pill>
              </View>
              <CardTitle>{item.title}</CardTitle>
              {item.startsAt ? <KeyValue label="Scheduled" value={dayWords(formatDate(item.startsAt, timezone)) || 'Not set'} /> : null}
              <KeyValue label="Due" value={dayWords(formatDate(item.dueAt, timezone)) || 'Not set'} />
              <KeyValue label="Repeat" value={repeatWords(item.recurrence)} />
              {item.amountMinor !== undefined && item.currency ? <KeyValue label="Amount" value={`${item.currency} ${(item.amountMinor / 100).toFixed(2)}`} /> : null}
              <Button label="Edit" variant="secondary" onPress={() => beginItemEdit(item)} />
              <Button label={item.recurrence.frequency ? 'Done · schedule next occurrence' : 'Mark complete'} onPress={() => void finishItem(item.id)} />
              <Button label="Cancel" variant="secondary" onPress={() => void cancelItem(item.id)} />
            </Card>
          ))}
        </View>
      ) : (
        <Card tone="muted"><Body muted>No open life-area items yet.</Body></Card>
      )}
    </Screen>
  );
}
