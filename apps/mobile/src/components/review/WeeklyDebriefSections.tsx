import { useState } from 'react';
import * as Crypto from 'expo-crypto';
import type { Goal } from '@apm/domain';
import type {
  DebriefPromiseItem,
  DebriefPromisesCheck,
  DebriefPromiseSuggestion,
  DebriefQuarterCheck,
  DebriefTeamNote,
  QuarterGoalCheck,
  TeamDeliveryItem,
} from '@apm/planning';
import {
  Body,
  Button,
  Card,
  CardTitle,
  Chip,
  Divider,
  EmptyState,
  ErrorState,
  KeyValue,
  Label,
  LinkButton,
  Muted,
  Pill,
  Row,
  SectionTitle,
  Small,
  Stack,
  TextField,
} from '../ui';
import {
  confirmDebriefPromise,
  confirmDebriefQuarterProgress,
  createDebriefPromise,
  saveDebriefTeamFeedback,
  updateDebriefPromise,
  type DebriefSafetyStopResponse,
  type WeeklyDebriefView,
} from '../../api/apmApi';
import { plainError } from '../../api/errors';
import { shortDate, SOURCE_WORDS, wordFor } from '../../content/words';
import {
  formatMinutesEstimateLabel,
  parseMinutesEstimate,
  validateManualPromiseInput,
  validateRenegotiateInput,
} from './weeklyDebriefState';

interface DebriefUpdateCallbacks {
  accessToken: string;
  onDebriefUpdated: (debrief: WeeklyDebriefView) => void;
  onSafetyStop: (stop: DebriefSafetyStopResponse['safety']) => void;
  onReload: () => void;
}

// ---------------------------------------------------------------------------
// Part 2B-1 · Promises check ("What did you promise, and to whom?")
// ---------------------------------------------------------------------------

interface PromisesCheckSectionProps extends DebriefUpdateCallbacks {
  check: DebriefPromisesCheck;
  activeGoals: Goal[];
}

export function PromisesCheckSection({
  check,
  activeGoals,
  accessToken,
  onDebriefUpdated,
  onSafetyStop,
  onReload,
}: PromisesCheckSectionProps) {
  const [sectionError, setSectionError] = useState<string>();
  const [staleConflict, setStaleConflict] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Manual promise form
  const [addingPromise, setAddingPromise] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newRecipient, setNewRecipient] = useState('');
  const [newDueDate, setNewDueDate] = useState('');
  const [newGoalId, setNewGoalId] = useState<string | undefined>(undefined);
  const [newProtected, setNewProtected] = useState(false);
  const [manualRequestId, setManualRequestId] = useState<string>(() => Crypto.randomUUID());

  // Renegotiate editor (one promise at a time)
  const [renegotiatingId, setRenegotiatingId] = useState<string | null>(null);
  const [revisedDueDate, setRevisedDueDate] = useState('');
  const [repairNote, setRepairNote] = useState('');
  const [confirmedRepair, setConfirmedRepair] = useState(false);

  // Suggestion confirmation recipient inputs
  const [suggestionRecipients, setSuggestionRecipients] = useState<Record<string, string>>({});

  const handleError = (cause: unknown, fallback: string) => {
    const msg = plainError(cause, fallback);
    setSectionError(msg);
    if (/another device|Reload/i.test(msg)) setStaleConflict(true);
  };

  const submitManualPromise = async () => {
    const validation = validateManualPromiseInput({ title: newTitle, recipientLabel: newRecipient, dueDate: newDueDate });
    if (validation) { setSectionError(validation); return; }
    setBusyId('manual'); setSectionError(undefined); setStaleConflict(false);
    try {
      const res = await createDebriefPromise(
        {
          requestId: manualRequestId,
          title: newTitle.trim(),
          recipientLabel: newRecipient.trim(),
          ...(newDueDate.trim() ? { dueDate: newDueDate.trim() } : {}),
          ...(newGoalId ? { goalId: newGoalId } : {}),
          protectedBoundary: newProtected,
        },
        accessToken,
      );
      if ('safetyStop' in res && res.safetyStop) { onSafetyStop(res.safety); return; }
      onDebriefUpdated(res.debrief);
      setNewTitle(''); setNewRecipient(''); setNewDueDate(''); setNewGoalId(undefined); setNewProtected(false);
      setManualRequestId(Crypto.randomUUID());
      setAddingPromise(false);
    } catch (cause) {
      handleError(cause, 'Could not save that promise. Try again.');
    } finally {
      setBusyId(null);
    }
  };

  const handlePromiseOutcome = async (promise: DebriefPromiseItem, outcome: 'done' | 'still_open') => {
    if (busyId) return;
    setBusyId(promise.id); setSectionError(undefined); setStaleConflict(false);
    try {
      const res = await updateDebriefPromise(
        promise.id,
        { expectedVersion: promise.version, outcome },
        accessToken,
      );
      if ('safetyStop' in res && res.safetyStop) { onSafetyStop(res.safety); return; }
      onDebriefUpdated(res.debrief);
      if (renegotiatingId === promise.id) setRenegotiatingId(null);
    } catch (cause) {
      handleError(cause, 'Could not update that promise. Try again.');
    } finally {
      setBusyId(null);
    }
  };

  const submitRenegotiate = async (promise: DebriefPromiseItem) => {
    if (busyId) return;
    const validation = validateRenegotiateInput({ revisedDueDate, repairNote, confirmedRepair });
    if (validation) { setSectionError(validation); return; }
    setBusyId(promise.id); setSectionError(undefined); setStaleConflict(false);
    try {
      const res = await updateDebriefPromise(
        promise.id,
        {
          expectedVersion: promise.version,
          outcome: 'renegotiate',
          ...(revisedDueDate.trim() ? { revisedDueDate: revisedDueDate.trim() } : {}),
          ...(repairNote.trim() ? { repairNote: repairNote.trim() } : {}),
          confirmedRepair: true,
        },
        accessToken,
      );
      if ('safetyStop' in res && res.safetyStop) { onSafetyStop(res.safety); return; }
      onDebriefUpdated(res.debrief);
      setRenegotiatingId(null); setRevisedDueDate(''); setRepairNote(''); setConfirmedRepair(false);
    } catch (cause) {
      handleError(cause, 'Could not save that repair. Try again.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmSuggestion = async (item: DebriefPromiseSuggestion, owner: 'user' | 'other') => {
    if (busyId) return;
    const recipient = (suggestionRecipients[item.commitmentId] ?? item.suggestedRecipient ?? '').trim();
    if (owner === 'user' && !recipient) {
      setSectionError('Name who was promised before confirming this suggestion (an alias like "school office" works).');
      return;
    }
    setBusyId(item.commitmentId); setSectionError(undefined); setStaleConflict(false);
    try {
      const res = await confirmDebriefPromise(
        item.commitmentId,
        {
          expectedVersion: item.version,
          owner,
          ...(owner === 'user' ? { recipientLabel: recipient } : {}),
        },
        accessToken,
      );
      if ('safetyStop' in res && res.safetyStop) { onSafetyStop(res.safety); return; }
      onDebriefUpdated(res.debrief);
    } catch (cause) {
      handleError(cause, 'Could not update that suggestion. Try again.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Stack gap="sm">
      <SectionTitle>{check.prompt}</SectionTitle>
      {sectionError ? (
        <ErrorState
          message={sectionError}
          onRetry={staleConflict ? () => { setStaleConflict(false); setSectionError(undefined); onReload(); } : undefined}
          retryLabel="Reload debrief"
        />
      ) : null}

      {check.protectedBoundaries.length > 0 ? (
        <Card tone="muted">
          <Label>Protected time</Label>
          {check.protectedBoundaries.map((line) => (
            <Body key={line} muted>{`• ${line}`}</Body>
          ))}
        </Card>
      ) : null}

      {check.promises.length === 0 ? (
        <Card>
          <EmptyState
            icon="check-circle"
            title="No open promises recorded for this week."
            body="Add anything you promised someone (a role or alias like “school office” or “shop manager” works). Nothing is sent to anyone here."
          />
        </Card>
      ) : (
        check.promises.map((item) => {
          const isDone = item.state === 'done';
          const isEditingRepair = renegotiatingId === item.id;
          return (
            <Card key={item.id} tone={item.overdue ? 'warning' : isDone ? 'muted' : 'default'}>
              <Row wrap gap="xs">
                {item.overdue ? <Pill tone="warning">Overdue</Pill> : null}
                {isDone ? <Pill tone="success">Done</Pill> : null}
                {item.state === 'renegotiated' ? <Pill tone="accent">Renegotiated</Pill> : null}
                {item.protectedBoundary ? <Pill tone="neutral">Protected boundary</Pill> : null}
              </Row>
              <CardTitle>{item.title}</CardTitle>
              <KeyValue label="Promised to" value={item.recipient ?? 'Recipient not named'} />
              <KeyValue label="Due" value={item.dueLocalDay ? shortDate(item.dueLocalDay) : 'Date unknown'} />
              {item.goalTitle ? <KeyValue label="Goal" value={item.goalTitle} /> : null}
              {item.repairNote ? <Body muted>{`Repair plan: ${item.repairNote}`}</Body> : null}

              {isDone ? (
                <Muted>Marked done. Completed promises stay closed.</Muted>
              ) : (
                <Stack gap="xs">
                  <Row wrap gap="xs">
                    <Button
                      label="Done"
                      variant="secondary"
                      busy={busyId === item.id}
                      disabled={busyId !== null}
                      onPress={() => void handlePromiseOutcome(item, 'done')}
                    />
                    <Button
                      label="Still open"
                      variant="ghost"
                      disabled={busyId !== null}
                      onPress={() => void handlePromiseOutcome(item, 'still_open')}
                    />
                    <Button
                      label="Renegotiate"
                      variant="secondary"
                      disabled={busyId !== null}
                      onPress={() => {
                        setRenegotiatingId(isEditingRepair ? null : item.id);
                        setRevisedDueDate(item.dueLocalDay ?? '');
                        setRepairNote(item.repairNote ?? '');
                        setConfirmedRepair(false);
                        setSectionError(undefined);
                      }}
                    />
                  </Row>

                  {isEditingRepair ? (
                    <Card tone="muted">
                      <Label>Record your repair</Label>
                      <Muted>This records your own revised date or repair step. APM never contacts the recipient.</Muted>
                      <TextField
                        label="Revised date (YYYY-MM-DD, optional)"
                        value={revisedDueDate}
                        onChangeText={setRevisedDueDate}
                        placeholder="2026-12-22"
                      />
                      <TextField
                        label="How you will repair or renegotiate"
                        value={repairNote}
                        onChangeText={setRepairNote}
                        multiline
                        placeholder="e.g. Send the outline Friday morning and tell the manager personally"
                      />
                      <Chip
                        label="I own this repair (APM sends nothing)"
                        selected={confirmedRepair}
                        onPress={() => setConfirmedRepair((v) => !v)}
                      />
                      <Row wrap gap="xs">
                        <Button
                          label="Save repair"
                          variant="secondary"
                          busy={busyId === item.id}
                          disabled={busyId !== null}
                          onPress={() => void submitRenegotiate(item)}
                        />
                        <LinkButton label="Cancel" onPress={() => setRenegotiatingId(null)} />
                      </Row>
                    </Card>
                  ) : null}
                </Stack>
              )}
            </Card>
          );
        })
      )}

      {check.suggestions.length > 0 ? (
        <Card tone="muted">
          <Label>Possible promises from your sources</Label>
          <Muted>These stay suggestions until you confirm they are yours and who was promised.</Muted>
          <Divider />
          <Stack gap="sm">
            {check.suggestions.map((item) => (
              <Stack key={item.commitmentId} gap="xs">
                <Body strong>{item.title}</Body>
                <Small tone="inkMuted">
                  {`Source: ${wordFor(SOURCE_WORDS, item.sourceType)}${item.dueLocalDay ? ` · Due ${shortDate(item.dueLocalDay)}` : ''}`}
                </Small>
                <TextField
                  label="Who was promised (name or alias)"
                  value={suggestionRecipients[item.commitmentId] ?? item.suggestedRecipient ?? ''}
                  onChangeText={(text) => setSuggestionRecipients((prev) => ({ ...prev, [item.commitmentId]: text }))}
                  placeholder="e.g. Shop manager or School office"
                />
                <Row wrap gap="xs">
                  <Button
                    label="Confirm as my promise"
                    variant="secondary"
                    busy={busyId === item.commitmentId}
                    disabled={busyId !== null}
                    onPress={() => void handleConfirmSuggestion(item, 'user')}
                  />
                  <Button
                    label="Not mine"
                    variant="ghost"
                    disabled={busyId !== null}
                    onPress={() => void handleConfirmSuggestion(item, 'other')}
                  />
                </Row>
              </Stack>
            ))}
          </Stack>
        </Card>
      ) : null}

      {addingPromise ? (
        <Card>
          <Label>Add a promise</Label>
          <TextField
            label="What did you promise?"
            value={newTitle}
            onChangeText={setNewTitle}
            placeholder="e.g. One-page trial outline"
          />
          <TextField
            label="To whom (name or alias)"
            value={newRecipient}
            onChangeText={setNewRecipient}
            placeholder="e.g. Maple shop manager or School office"
          />
          <TextField
            label="Due date (YYYY-MM-DD, optional)"
            value={newDueDate}
            onChangeText={setNewDueDate}
            placeholder="Leave blank if date is unknown"
          />
          {activeGoals.length > 0 ? (
            <Stack gap="xs">
              <Label>Link to a goal (optional)</Label>
              <Row wrap gap="xs">
                <Chip
                  label="No goal link"
                  selected={newGoalId === undefined}
                  onPress={() => setNewGoalId(undefined)}
                  role="radio"
                />
                {activeGoals.map((g) => (
                  <Chip
                    key={g.id}
                    label={g.title}
                    selected={newGoalId === g.id}
                    onPress={() => setNewGoalId(g.id)}
                    role="radio"
                  />
                ))}
              </Row>
            </Stack>
          ) : null}
          <Chip
            label="Family or protected-time commitment"
            selected={newProtected}
            onPress={() => setNewProtected((v) => !v)}
          />
          <Row wrap gap="xs">
            <Button
              label="Save promise"
              variant="secondary"
              busy={busyId === 'manual'}
              disabled={busyId !== null}
              onPress={() => void submitManualPromise()}
            />
            <LinkButton label="Cancel" onPress={() => { setAddingPromise(false); setSectionError(undefined); }} />
          </Row>
        </Card>
      ) : (
        <Button
          label="Add a promise"
          icon="plus"
          variant="secondary"
          onPress={() => { setAddingPromise(true); setSectionError(undefined); }}
        />
      )}
    </Stack>
  );
}

// ---------------------------------------------------------------------------
// Part 2B-2 · Quarter check (year plan milestones)
// ---------------------------------------------------------------------------

interface QuarterCheckSectionProps extends DebriefUpdateCallbacks {
  quarter: DebriefQuarterCheck;
  onOpenPlanYear: () => void;
}

export function QuarterCheckSection({
  quarter,
  accessToken,
  onDebriefUpdated,
  onSafetyStop,
  onOpenPlanYear,
}: QuarterCheckSectionProps) {
  const [sectionError, setSectionError] = useState<string>();
  const [busyGoalId, setBusyGoalId] = useState<string | null>(null);
  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);
  const [summary, setSummary] = useState('');
  const [sourceLabel, setSourceLabel] = useState('');
  const [markComplete, setMarkComplete] = useState(false);
  const [requestId, setRequestId] = useState<string>(() => Crypto.randomUUID());

  const submitProgress = async (goal: QuarterGoalCheck) => {
    if (!quarter.yearPlanId || !quarter.quarterIndex || busyGoalId) return;
    if (!summary.trim() || !sourceLabel.trim()) {
      setSectionError('Enter what moved and where the evidence came from.');
      return;
    }
    setBusyGoalId(goal.goalId); setSectionError(undefined);
    try {
      const res = await confirmDebriefQuarterProgress(
        {
          requestId,
          yearPlanId: quarter.yearPlanId,
          quarterIndex: quarter.quarterIndex,
          goalId: goal.goalId,
          summary: summary.trim(),
          sourceLabel: sourceLabel.trim(),
          milestoneCompleted: markComplete,
        },
        accessToken,
      );
      if ('safetyStop' in res && res.safetyStop) { onSafetyStop(res.safety); return; }
      onDebriefUpdated(res.debrief);
      setEditingGoalId(null); setSummary(''); setSourceLabel(''); setMarkComplete(false);
      setRequestId(Crypto.randomUUID());
    } catch (cause) {
      setSectionError(plainError(cause, 'Could not record progress. Try again.'));
    } finally {
      setBusyGoalId(null);
    }
  };

  return (
    <Stack gap="sm">
      <SectionTitle>Quarter check</SectionTitle>
      {sectionError ? <ErrorState message={sectionError} /> : null}

      {quarter.status !== 'active' ? (
        <Card tone="muted">
          <Label>{quarter.status === 'plan_ended' ? 'Previous year plan ended' : 'Year plan'}</Label>
          <Body>{quarter.message ?? 'No current year plan yet. Your promises check still works.'}</Body>
          <LinkButton label="Plan your year" onPress={onOpenPlanYear} />
        </Card>
      ) : (
        <>
          <Card tone="accent">
            <Label>{`${quarter.quarterLabel} · ${shortDate(quarter.quarterStartDate!)} to ${shortDate(quarter.quarterEndDate!)}`}</Label>
            {quarter.hoursPerWeek ? (
              <Body muted>{`Weekly rhythm: ${quarter.hoursPerWeek} hours a week committed in your year plan.`}</Body>
            ) : null}
            {quarter.crossesQuarterBoundary ? (
              <Muted>{`This week crosses into ${quarter.quarterLabel}. Only evidence from ${shortDate(quarter.evidenceWindowStart!)} onward counts toward this quarter’s milestones.`}</Muted>
            ) : null}
          </Card>

          {quarter.goals.length === 0 ? (
            <Card>
              <Body muted>None of the goals in your current year plan are active right now.</Body>
              <LinkButton label="Review your year plan" onPress={onOpenPlanYear} />
            </Card>
          ) : (
            quarter.goals.map((goal) => {
              const editing = editingGoalId === goal.goalId;
              return (
                <Card key={goal.goalId}>
                  <Row wrap gap="xs">
                    <Pill tone={goal.milestoneCompleted ? 'success' : goal.hasProgressInWindow ? 'accent' : 'neutral'}>
                      {goal.milestoneCompleted ? 'Milestone complete' : goal.hasProgressInWindow ? 'Progress confirmed' : 'No progress logged this week'}
                    </Pill>
                  </Row>
                  <CardTitle>{goal.goalTitle}</CardTitle>
                  <KeyValue label={`${quarter.quarterLabel} milestone`} value={goal.milestone} />
                  {goal.progressInWindow.length > 0 ? (
                    <Stack gap="xs">
                      {goal.progressInWindow.map((item) => (
                        <Body key={item.id}>
                          {`• ${item.summary} (${item.sourceLabel} · ${shortDate(item.localDay)})`}
                        </Body>
                      ))}
                    </Stack>
                  ) : (
                    <Body muted>No verified or confirmed milestone progress recorded in this quarter window yet.</Body>
                  )}
                  {goal.dailyStepsInWindow > 0 ? (
                    <Muted>{`${goal.dailyStepsInWindow} daily ${goal.dailyStepsInWindow === 1 ? 'step' : 'steps'} logged this week. Daily steps keep momentum; confirm milestone progress separately.`}</Muted>
                  ) : null}

                  {editing ? (
                    <Card tone="muted">
                      <Label>Confirm quarter progress</Label>
                      <TextField
                        label="What moved?"
                        value={summary}
                        onChangeText={setSummary}
                        placeholder="e.g. One shop trial started"
                      />
                      <TextField
                        label="Source"
                        value={sourceLabel}
                        onChangeText={setSourceLabel}
                        placeholder="e.g. From your trial checklist"
                      />
                      <Chip
                        label="Mark this quarter milestone complete"
                        selected={markComplete}
                        onPress={() => setMarkComplete((v) => !v)}
                      />
                      <Row wrap gap="xs">
                        <Button
                          label="Save progress"
                          variant="secondary"
                          busy={busyGoalId === goal.goalId}
                          disabled={busyGoalId !== null}
                          onPress={() => void submitProgress(goal)}
                        />
                        <LinkButton label="Cancel" onPress={() => { setEditingGoalId(null); setSectionError(undefined); }} />
                      </Row>
                    </Card>
                  ) : (
                    <LinkButton
                      label="Record confirmed progress"
                      onPress={() => {
                        setEditingGoalId(goal.goalId);
                        setSummary(''); setSourceLabel(''); setMarkComplete(false);
                        setRequestId(Crypto.randomUUID());
                        setSectionError(undefined);
                      }}
                    />
                  )}
                </Card>
              );
            })
          )}
        </>
      )}
    </Stack>
  );
}

// ---------------------------------------------------------------------------
// Part 2D · Weekly team note ("What your team did for you")
// ---------------------------------------------------------------------------

interface WeeklyTeamNoteSectionProps {
  teamNote: DebriefTeamNote;
  accessToken: string;
  onDebriefUpdated: (debrief: WeeklyDebriefView) => void;
  onReload: () => void;
  onOpenActivity: () => void;
}

export function WeeklyTeamNoteSection({
  teamNote,
  accessToken,
  onDebriefUpdated,
  onReload,
  onOpenActivity,
}: WeeklyTeamNoteSectionProps) {
  const [sectionError, setSectionError] = useState<string>();
  const [staleConflict, setStaleConflict] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingMinutesId, setEditingMinutesId] = useState<string | null>(null);
  const [minutesText, setMinutesText] = useState('');
  const [showDrilldown, setShowDrilldown] = useState(false);

  const displayed = showDrilldown ? teamNote.deliveries : teamNote.visibleDeliveries;

  const saveMinutes = async (item: TeamDeliveryItem) => {
    if (busyId) return;
    const parsed = parseMinutesEstimate(minutesText);
    if (!parsed.ok) { setSectionError(parsed.message); return; }
    setBusyId(item.id); setSectionError(undefined); setStaleConflict(false);
    try {
      const res = await saveDebriefTeamFeedback(
        item.id,
        { expectedVersion: item.version, estimatedMinutesSaved: parsed.value },
        accessToken,
      );
      onDebriefUpdated(res.debrief);
      setEditingMinutesId(null);
      setMinutesText('');
    } catch (cause) {
      const msg = plainError(cause, 'Could not save that estimate. Try again.');
      setSectionError(msg);
      if (/another device|Reload/i.test(msg)) setStaleConflict(true);
    } finally {
      setBusyId(null);
    }
  };

  const toggleUseful = async (actionId: string, expectedVersion: number, markedUseful: boolean) => {
    if (busyId) return;
    setBusyId(actionId); setSectionError(undefined); setStaleConflict(false);
    try {
      const res = await saveDebriefTeamFeedback(
        actionId,
        { expectedVersion, markedUseful },
        accessToken,
      );
      onDebriefUpdated(res.debrief);
    } catch (cause) {
      const msg = plainError(cause, 'Could not update that item. Try again.');
      setSectionError(msg);
      if (/another device|Reload/i.test(msg)) setStaleConflict(true);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Stack gap="sm">
      <SectionTitle>{teamNote.title}</SectionTitle>
      {sectionError ? (
        <ErrorState
          message={sectionError}
          onRetry={staleConflict ? () => { setStaleConflict(false); setSectionError(undefined); onReload(); } : undefined}
          retryLabel="Reload debrief"
        />
      ) : null}

      <Card tone={teamNote.state === 'empty' ? 'muted' : 'accent'}>
        <Label>{teamNote.state === 'estimated' ? 'Minutes saved · your estimate' : 'Team deliveries'}</Label>
        <CardTitle>
          {teamNote.state === 'estimated' && teamNote.summaryLine
            ? teamNote.summaryLine
            : teamNote.headline}
        </CardTitle>
        {teamNote.state !== 'empty' ? (
          <Muted>
            Private to you. Estimates reflect time saved net of your review and correction; unrated deliveries stay uncounted.
          </Muted>
        ) : null}
        {teamNote.totalDeliveries > 0 ? (
          <Row wrap gap="sm">
            {teamNote.remainingCount > 0 ? (
              <LinkButton
                label={showDrilldown ? 'Show top 3' : `Show all ${teamNote.totalDeliveries} deliveries`}
                onPress={() => setShowDrilldown((v) => !v)}
              />
            ) : null}
            <LinkButton
              label={teamNote.remainingCount > 0 ? `See ${teamNote.remainingCount} more in Activity` : 'Open Activity'}
              onPress={onOpenActivity}
            />
          </Row>
        ) : (
          <LinkButton label="Open Activity" onPress={onOpenActivity} />
        )}
      </Card>

      {displayed.map((item) => {
        const editing = editingMinutesId === item.id;
        return (
          <Card key={item.id}>
            <Row wrap gap="xs">
              <Pill tone="accent">{item.role}</Pill>
              <Pill tone={item.deliveryKind === 'verified_action' ? 'success' : 'neutral'}>{item.outcomeLabel}</Pill>
            </Row>
            <Body strong>{item.summary}</Body>
            <KeyValue label="Date" value={shortDate(item.localDay)} />
            <KeyValue label="Your time estimate" value={formatMinutesEstimateLabel(item.estimatedMinutesSaved)} />

            {editing ? (
              <Stack gap="xs">
                <TextField
                  label="Minutes saved net of review (0–600, blank to clear)"
                  value={minutesText}
                  onChangeText={setMinutesText}
                  keyboardType="number-pad"
                  placeholder="e.g. 12 (or 0)"
                />
                <Row wrap gap="xs">
                  <Button
                    label="Save estimate"
                    variant="secondary"
                    busy={busyId === item.id}
                    disabled={busyId !== null}
                    onPress={() => void saveMinutes(item)}
                  />
                  <LinkButton label="Cancel" onPress={() => { setEditingMinutesId(null); setSectionError(undefined); }} />
                </Row>
              </Stack>
            ) : (
              <Row wrap gap="sm">
                <LinkButton
                  label={item.estimatedMinutesSaved === null ? 'Estimate minutes saved' : 'Edit estimate'}
                  onPress={() => {
                    setEditingMinutesId(item.id);
                    setMinutesText(item.estimatedMinutesSaved === null ? '' : String(item.estimatedMinutesSaved));
                    setSectionError(undefined);
                  }}
                />
                {item.deliveryKind === 'preparation' ? (
                  <LinkButton
                    label="Unmark useful"
                    muted
                    onPress={() => void toggleUseful(item.id, item.version, false)}
                  />
                ) : null}
              </Row>
            )}
          </Card>
        );
      })}

      {teamNote.preparedCandidates.length > 0 ? (
        <Card tone="muted">
          <Label>Prepared work waiting on your mark</Label>
          <Muted>Drafts and briefs only count as team preparation after you mark them useful.</Muted>
          <Divider />
          <Stack gap="sm">
            {teamNote.preparedCandidates.map((cand) => (
              <Stack key={cand.id} gap="xs">
                <Row wrap gap="xs">
                  <Pill tone="neutral">{cand.role}</Pill>
                  <Pill tone="neutral">{cand.outcomeLabel}</Pill>
                </Row>
                <Body>{cand.summary}</Body>
                <Small tone="inkMuted">{shortDate(cand.localDay)}</Small>
                <Button
                  label="Mark useful"
                  variant="secondary"
                  busy={busyId === cand.id}
                  disabled={busyId !== null}
                  onPress={() => void toggleUseful(cand.id, cand.version, true)}
                />
              </Stack>
            ))}
          </Stack>
        </Card>
      ) : null}
    </Stack>
  );
}
