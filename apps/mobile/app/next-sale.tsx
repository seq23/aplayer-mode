import { useCallback, useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import { View, type ScrollViewInstance } from 'react-native';
import * as Crypto from 'expo-crypto';
import type { SalesOpportunityStatus, SalesRelationshipKind } from '@apm/domain';
import { formatShortIsoDay, NEXT_SALE_NUMBER_QUESTIONS, NEXT_SALE_OWN_RECORDS_SOURCE, nextSaleNumber, type NextSaleNumberQuestion } from '@apm/planning';
import { coachSessionDisclosure } from '@apm/policy';
import {
  AnswerCard,
  Body,
  Button,
  Card,
  CardTitle,
  ChoiceRow,
  Disclosure,
  Divider,
  EmptyState,
  ErrorState,
  Heading,
  Label,
  LinkButton,
  LoadingState,
  Muted,
  Pill,
  Row,
  Screen,
  SectionTitle,
  TextField,
  Toast,
  uiStyles,
} from '../src/components/ui';
import {
  createNextSaleOpportunity,
  deleteNextSaleOpportunity,
  fetchNextSale,
  saveNextAction,
  setNextSaleRoleEnabled,
  updateNextSaleOpportunity,
  type NextSaleResponse,
  type NextSaleSafetyStopView,
  type SaveNextActionResponse,
} from '../src/api/apmApi';
import { errorCode, plainError } from '../src/api/errors';
import { externalUrl, openExternal, type ExternalTarget } from '../src/links/external';
import { DatePicker } from '../src/components/DatePickerField';
import { CrisisLineButtons } from '../src/components/coach/CrisisLineButtons';
import {
  createNextSaleSaveGuard,
  draftFromOpportunity,
  eligibilityBadge,
  emptyOpportunityDraft,
  NEXT_SALE_ACTION_MINUTES,
  NEXT_SALE_SIGNAL_CHOICES,
  saveNextSaleActionOnce,
  validateOpportunityDraft,
  type OpportunityFormDraft,
} from '../src/components/coach/nextSaleState';
import { useLifeGraph } from '../src/state/lifeGraph';
import { useSession } from '../src/state/session';
import { dropSent, keepDraft, readDraft } from '../src/state/keptCopy';
import * as haptics from '../src/haptics';
import { TryAgain, useTryAgain } from '../src/components/tryAgain';

function safetyTarget(action: { kind: 'call' | 'text' | 'url'; value: string }): ExternalTarget {
  return action.kind === 'url'
    ? { kind: 'web', url: action.value }
    : { kind: action.kind, number: action.value };
}

export default function NextSaleScreen() {
  const { accessToken, user } = useSession();
  const owner = user?.id;
  const { graph, applyTodayState, refresh } = useLifeGraph();

  const [data, setData] = useState<NextSaleResponse>();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();
  const retryLoad = useTryAgain(Boolean(data));
  // The data can reload while the message about what did not go through is still up.
  const retryAction = useTryAgain(!error);
  const [safetyStop, setSafetyStop] = useState<NextSaleSafetyStopView>();
  const [busyToggle, setBusyToggle] = useState(false);

  // Next-action save state (for the single recommended candidate)
  const [actionTitle, setActionTitle] = useState('');
  const [actionMinutes, setActionMinutes] = useState<number>(20);
  const [savingAction, setSavingAction] = useState(false);
  const [savedAction, setSavedAction] = useState<SaveNextActionResponse['action']>();
  const [actionError, setActionError] = useState<string>();
  const actionRequestIdRef = useRef<string | undefined>(undefined);
  const actionGuardRef = useRef(createNextSaleSaveGuard());

  // Opportunity capture / edit form state
  const [formOpen, setFormOpen] = useState(false);
  const [draft, setDraft] = useState<OpportunityFormDraft>(() => emptyOpportunityDraft(new Date().toISOString().slice(0, 10)));
  const [formError, setFormError] = useState<string>();
  const [savingOpp, setSavingOpp] = useState(false);
  const oppRequestIdRef = useRef<string | undefined>(undefined);
  const oppGuardRef = useRef(createNextSaleSaveGuard());
  const [busyOppId, setBusyOppId] = useState<string>();

  const scrollRef = useRef<ScrollViewInstance>(null);
  // After a save the form is gone and the page is shorter, so the jump waits for that: the first card holds the
  // recommendation, its source and the next step together.
  const [saves, setSaves] = useState(0);
  useEffect(() => { if (saves) scrollRef.current?.scrollTo({ y: 0, animated: false }); }, [saves]);
  // Which number on this page was asked for
  const [question, setQuestion] = useState<NextSaleNumberQuestion>();

  const syncRecommendationDraft = useCallback((next: NextSaleResponse) => {
    const suggested = next.recommendation?.suggestedNextAction;
    if (suggested) {
      setActionTitle(suggested.title);
      setActionMinutes(suggested.estimatedMinutes);
    } else {
      setActionTitle('');
      setActionMinutes(20);
    }
    setSavedAction(undefined);
    setActionError(undefined);
    actionRequestIdRef.current = undefined;
  }, []);

  const load = useCallback(async () => {
    if (!accessToken) { setLoading(false); return false; }
    setLoading(true);
    setLoadError(undefined);
    try {
      const res = await fetchNextSale(accessToken);
      setData(res);
      syncRecommendationDraft(res);
      return true;
    } catch (cause) {
      setLoadError(plainError(cause, 'Could not load Where your next sale comes from right now.'));
      return false;
    } finally {
      setLoading(false);
    }
  }, [accessToken, syncRecommendationDraft]);

  useEffect(() => { void load(); }, [load]);

  const toggleSellingRole = async (enabled: boolean) => {
    if (!accessToken || busyToggle) return;
    setBusyToggle(true);
    setError(undefined);
    setNotice(undefined);
    try {
      const next = await setNextSaleRoleEnabled(enabled, accessToken);
      setData(next);
      syncRecommendationDraft(next);
      setFormOpen(false);
      setQuestion(undefined);
      setSafetyStop(undefined);
      setNotice(enabled ? 'Selling role turned on. You can now open this from Coach.' : 'Selling role turned off. Hidden from Coach.');
      void refresh().catch(() => undefined);
    } catch (cause) {
      setError(plainError(cause, 'Could not update your selling-role setting. Try again.'));
    } finally {
      setBusyToggle(false);
    }
  };

  // The buyer form is on the phone as it is filled in, until it is saved or she cancels it.
  const oppSlot = (form: OpportunityFormDraft) => `next-sale:${form.editingId ?? 'new'}`;
  const oppBase = (form: OpportunityFormDraft) => form.expectedVersion;
  const restored = (fresh: OpportunityFormDraft) => readDraft<OpportunityFormDraft>(owner, oppSlot(fresh), oppBase(fresh)) ?? fresh;
  const typeOpp = (patch: Partial<OpportunityFormDraft>) => setDraft((d) => {
    const next = { ...d, ...patch };
    const words = [next.alias, next.offer, next.latestBuyerAction, next.nextStep].filter((w) => w.trim()).join('\n');
    keepDraft(owner, oppSlot(next), next, { label: 'Buyer conversation', words, base: oppBase(next) });
    return next;
  });
  const cancelOpportunity = () => {
    keepDraft(owner, oppSlot(draft), undefined, { label: '', words: '' });
    setFormOpen(false);
    setFormError(undefined);
  };

  const openNewOpportunity = () => {
    setDraft(restored(emptyOpportunityDraft(data?.asOfDate ?? new Date().toISOString().slice(0, 10))));
    setFormError(undefined);
    setSafetyStop(undefined);
    oppRequestIdRef.current = undefined;
    setFormOpen(true);
  };

  const openEditOpportunity = (opp: NonNullable<NextSaleResponse['opportunities']>[number]['opportunity']) => {
    setDraft(restored(draftFromOpportunity(opp)));
    setFormError(undefined);
    setSafetyStop(undefined);
    oppRequestIdRef.current = undefined;
    setFormOpen(true);
  };

  const submitOpportunity = async () => {
    if (!accessToken || !data) return;
    await oppGuardRef.current.run(async () => {
      const problem = validateOpportunityDraft(draft, data.asOfDate);
      if (problem) {
        setFormError(problem);
        return;
      }
      setSavingOpp(true);
      setFormError(undefined);
      setError(undefined);
      setNotice(undefined);
      setSafetyStop(undefined);
      try {
        const payload = {
          alias: draft.alias.trim(),
          relationshipKind: draft.relationshipKind,
          offer: draft.offer.trim(),
          status: draft.status,
          signalType: draft.signalType,
          latestBuyerAction: draft.latestBuyerAction.trim(),
          evidenceDate: draft.evidenceDate.trim(),
          ...(draft.nextStep.trim() ? { nextStep: draft.nextStep.trim() } : {}),
          ...(draft.nextStepDate.trim() ? { nextStepDate: draft.nextStepDate.trim() } : {}),
          ...(draft.goalId ? { goalId: draft.goalId } : {}),
          sourceKind: draft.sourceKind,
          ...(draft.linkedRadarItemId ? { linkedRadarItemId: draft.linkedRadarItemId } : {}),
          ...(draft.linkedCommitmentId ? { linkedCommitmentId: draft.linkedCommitmentId } : {}),
          ...(draft.linkedSourceConnectionId ? { linkedSourceConnectionId: draft.linkedSourceConnectionId } : {}),
          ...(draft.sourceLabel ? { sourceLabel: draft.sourceLabel } : {}),
        };
        const res = draft.editingId
          ? await updateNextSaleOpportunity(draft.editingId, { ...payload, expectedVersion: draft.expectedVersion }, accessToken)
          : await createNextSaleOpportunity({ ...payload, requestId: (oppRequestIdRef.current ??= Crypto.randomUUID()) }, accessToken);

        if (res.safetyStop) {
          setSafetyStop(res.safety);
          return;
        }
        const nextView: NextSaleResponse = { ...res.view, disclosure: res.disclosure };
        dropSent(owner, oppSlot(draft), draft);
        setData(nextView);
        syncRecommendationDraft(nextView);
        setFormOpen(false);
        setSaves((n) => n + 1);
        oppRequestIdRef.current = undefined;
        setNotice(draft.editingId ? 'Opportunity updated.' : 'Opportunity saved.');
        haptics.success();
      } catch (cause) {
        haptics.error();
        if (errorCode(cause) === 'stale_edit') {
          setFormError('This opportunity changed on another device. Reloading the latest version.');
          void load();
        } else {
          setFormError(plainError(cause, 'Could not save this opportunity. Try again.'));
        }
      } finally {
        setSavingOpp(false);
      }
    });
  };

  const toggleStatus = async (opp: NonNullable<NextSaleResponse['opportunities']>[number]['opportunity']) => {
    if (!accessToken || busyOppId) return;
    setBusyOppId(opp.id);
    setError(undefined);
    setNotice(undefined);
    try {
      const nextStatus: SalesOpportunityStatus = opp.status === 'open' ? 'closed' : 'open';
      const res = await updateNextSaleOpportunity(
        opp.id,
        {
          expectedVersion: opp.version,
          alias: opp.alias,
          relationshipKind: opp.relationshipKind,
          offer: opp.offer,
          status: nextStatus,
          signalType: opp.signalType,
          latestBuyerAction: opp.latestBuyerAction,
          evidenceDate: opp.evidenceDate,
          ...(opp.nextStep ? { nextStep: opp.nextStep } : {}),
          ...(opp.nextStepDate ? { nextStepDate: opp.nextStepDate } : {}),
          ...(opp.goalId ? { goalId: opp.goalId } : {}),
          sourceKind: opp.sourceKind,
          ...(opp.linkedRadarItemId ? { linkedRadarItemId: opp.linkedRadarItemId } : {}),
          ...(opp.linkedCommitmentId ? { linkedCommitmentId: opp.linkedCommitmentId } : {}),
          ...(opp.linkedSourceConnectionId ? { linkedSourceConnectionId: opp.linkedSourceConnectionId } : {}),
          sourceLabel: opp.sourceLabel,
        },
        accessToken,
      );
      if (res.safetyStop) { setSafetyStop(res.safety); return; }
      const nextView: NextSaleResponse = { ...res.view, disclosure: res.disclosure };
      setData(nextView);
      syncRecommendationDraft(nextView);
      setNotice(nextStatus === 'closed' ? `Marked ${opp.alias} closed.` : `Reopened ${opp.alias}.`);
    } catch (cause) {
      setError(plainError(cause, 'Could not update this opportunity. Try again.'));
    } finally {
      setBusyOppId(undefined);
    }
  };

  const removeOpportunity = async (oppId: string, alias: string) => {
    if (!accessToken || busyOppId) return;
    setBusyOppId(oppId);
    setError(undefined);
    setNotice(undefined);
    try {
      const res = await deleteNextSaleOpportunity(oppId, accessToken);
      const nextView: NextSaleResponse = { ...res.view, disclosure: res.disclosure };
      setData(nextView);
      syncRecommendationDraft(nextView);
      setNotice(`Removed ${alias}.`);
    } catch (cause) {
      setError(plainError(cause, 'Could not remove this opportunity. Try again.'));
    } finally {
      setBusyOppId(undefined);
    }
  };

  const confirmSaveNextAction = async () => {
    if (!accessToken || !data?.recommendation || savedAction) return;
    await actionGuardRef.current.run(async () => {
      const trimmed = actionTitle.trim();
      if (trimmed.length < 3) {
        setActionError('Write one clear follow-up step before saving.');
        return;
      }
      setSavingAction(true);
      setActionError(undefined);
      actionRequestIdRef.current ??= Crypto.randomUUID();
      try {
        const outcome = await saveNextSaleActionOnce(
          {
            requestId: actionRequestIdRef.current,
            title: trimmed,
            ...(data.recommendation?.suggestedNextAction.goalId
              ? { goalId: data.recommendation.suggestedNextAction.goalId }
              : {}),
            estimatedMinutes: actionMinutes,
          },
          (payload) => saveNextAction(payload, accessToken),
        );
        if (outcome.kind === 'refused') {
          setActionError(outcome.message);
          actionRequestIdRef.current = undefined;
          return;
        }
        setSavedAction(outcome.response.action);
        applyTodayState(outcome.response);
        setNotice('Saved to your next actions on Today.');
      } catch (cause) {
        setActionError(plainError(cause, 'Could not save this next step right now. Tap Save next action to retry.'));
      } finally {
        setSavingAction(false);
      }
    });
  };

  const disclosure = data?.disclosure ?? coachSessionDisclosure('standard');
  const activeGoals = graph.goals.filter((g) => g.status === 'active');

  if (!accessToken) {
    return (
      <Screen title="Where your next sale comes from">
        <ErrorState message="Sign in to view or record your sales follow-ups." />
      </Screen>
    );
  }

  if (loading && !data) {
    return (
      <Screen title="Where your next sale comes from">
        <LoadingState label="Reading what you recorded…" />
      </Screen>
    );
  }

  if (loadError && !data) {
    return (
      <Screen title="Where your next sale comes from">
        <ErrorState message={loadError} action={<TryAgain retry={retryLoad} variant="secondary" icon="refresh-cw" onPress={load} />} />
      </Screen>
    );
  }

  return (
    // Its own key: reusing the loading screen's ScrollView would never hand over the ref (react-native-web sets it once).
    <Screen
      key="page"
      scrollRef={scrollRef}
      title="Where your next sale comes from"
      subtitle="One confirmed buyer signal, its source and date, and one next step you own."
    >
      {/* AI coaching disclosure + 988 crisis line ALWAYS before any input */}
      <Card tone="muted">
        <Label>AI coaching notice</Label>
        <Muted>{disclosure.text}</Muted>
        <CrisisLineButtons />
      </Card>

      <Toast message={notice} />
      {error ? <ErrorState message={error} action={<TryAgain retry={retryAction} variant="secondary" icon="refresh-cw" onPress={async () => { if (await load()) setError(undefined); }} />} /> : null}

      {safetyStop ? (
        <Card tone="danger">
          <Label tone="danger">Support right now</Label>
          <Body>{safetyStop.message}</Body>
          {safetyStop.resources.map((resource) => (
            <View key={resource.label} style={uiStyles.stackSm}>
              <CardTitle>{resource.label}</CardTitle>
              <Body>{resource.detail}</Body>
              {resource.action ? (
                <Button
                  label={resource.action.kind === 'url' ? 'Open' : resource.action.kind === 'text' ? `Text ${resource.action.value}` : `Call ${resource.action.value}`}
                  variant="danger"
                  webHref={externalUrl(safetyTarget(resource.action))}
                  onPress={() => void openExternal(safetyTarget(resource.action!))}
                />
              ) : null}
            </View>
          ))}
        </Card>
      ) : null}

      {/* Off by default until the member explicitly turns on their selling role */}
      {data && !data.enabled ? (
        <Card tone="feature">
          <Label tone="accent">Optional · Selling role</Label>
          <Heading>Hidden unless you sell</Heading>
          <Body muted>
            Turn this on only if you sell a product, service, or renewal. It uses only buyer facts you enter or confirm — never automatic inbox scanning, forecasts, deal values, or automated outreach.
          </Body>
          <Button
            label={busyToggle ? 'Turning on…' : 'Enable for my selling role'}
            large
            busy={busyToggle}
            onPress={() => void toggleSellingRole(true)}
          />
          <Button label="Not for me · Go back" variant="ghost" onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/today'))} />
        </Card>
      ) : null}

      {data && data.enabled ? (
        <>
          {/* Source notices (stale, revoked, or unavailable backing store) */}
          {data.sourceNotices.map((item) => (
            <Card key={`${item.kind}-${item.label}`} tone="warning">
              <Row justify="space-between" wrap gap="xs">
                <Label>{item.kind === 'revoked' ? 'Source disconnected' : item.kind === 'stale' ? 'Source may be stale' : 'Source unavailable'}</Label>
                <Pill tone="warning">As of {formatShortIsoDay(item.asOfDate)}</Pill>
              </Row>
              <Body>{item.detail}</Body>
            </Card>
          ))}

          {/* Top card: Recommendation, Source, and One Next Action TOGETHER */}
          {data.recommendation ? (
            <Card tone="feature">
              <Row justify="space-between" wrap gap="xs">
                <Label tone="accent">Next follow-up</Label>
                <Pill tone="accent">{data.recommendation.tierLabel}</Pill>
              </Row>

              {/* Count & period first, then exact source & as-of date */}
              <Body strong>{data.recommendation.countSummaryLine}</Body>

              {/* Candidate, buyer evidence, and date */}
              <Heading>{data.recommendation.headline}</Heading>
              <Muted>{data.recommendation.evidenceLine}</Muted>
              <Body muted>{data.recommendation.sourceLine}</Body>
              {data.recommendation.sourceNotice ? (
                <Muted>{data.recommendation.sourceNotice}</Muted>
              ) : null}

              <Divider />

              {/* One member-controlled next step right alongside recommendation & source */}
              <Label>Your next step</Label>
              {data.recommendation.suggestedNextAction.goalTitle ? (
                <Muted>Linked goal: {data.recommendation.suggestedNextAction.goalTitle}</Muted>
              ) : null}
              {!savedAction ? (
                <View style={uiStyles.stackSm}>
                  <TextField
                    label="Change it if you like"
                    accessibilityLabel="Next action to save"
                    value={actionTitle}
                    onChangeText={setActionTitle}
                    placeholder="Write one clear follow-up step"
                    multiline
                  />
                  <Label>Time needed</Label>
                  <ChoiceRow<number>
                    options={NEXT_SALE_ACTION_MINUTES.map((m) => ({ id: m, label: `${m} min` }))}
                    value={actionMinutes}
                    onChange={setActionMinutes}
                  />
                  {actionError ? <ErrorState message={actionError} /> : null}
                  <Button
                    label={savingAction ? 'Saving…' : 'Save next action'}
                    variant={formOpen ? 'secondary' : 'primary'}
                    large={!formOpen}
                    busy={savingAction}
                    onPress={() => void confirmSaveNextAction()}
                  />
                  <Muted>Nothing is sent to anyone. Saving puts this single step on Today for you.</Muted>
                </View>
              ) : (
                <View style={uiStyles.stackSm}>
                  <Pill tone="success">Saved to Today</Pill>
                  <Body strong>{savedAction.title}</Body>
                  <LinkButton label="Open Today →" onPress={() => router.navigate('/(tabs)/today')} />
                </View>
              )}
            </Card>
          ) : data.emptyState ? (
            <EmptyState
              icon="compass"
              title={data.emptyState.headline}
              body={data.emptyState.detail}
              actionLabel={formOpen ? undefined : data.emptyState.actionLabel}
              onAction={formOpen ? undefined : openNewOpportunity}
            />
          ) : null}

          {/* Action button to record a new buyer conversation when recommendation is shown */}
          {data.recommendation && !formOpen ? (
            <Button
              label="Record a buyer conversation"
              icon="plus"
              variant="secondary"
              onPress={openNewOpportunity}
            />
          ) : null}

          {/* Capture / Edit Opportunity form (member-entered or member-confirmed facts only) */}
          {formOpen ? (
            <Card>
              <Row justify="space-between" wrap gap="xs">
                <CardTitle>{draft.editingId ? 'Edit buyer record' : 'Record a buyer conversation'}</CardTitle>
                <Pill tone="neutral">Member-confirmed</Pill>
              </Row>
              <Muted>
                Use a short alias or role label. Keep confidential client, patient, or student details out. No forecasts or deal values.
              </Muted>

              <TextField
                label="Buyer alias or role"
                accessibilityLabel="Buyer alias or role"
                value={draft.alias}
                onChangeText={(alias) => typeOpp({ alias })}
                placeholder="e.g. Maple shop manager"
              />

              <Label>Customer or prospect</Label>
              <ChoiceRow<SalesRelationshipKind>
                options={[
                  { id: 'prospect', label: 'Prospect' },
                  { id: 'existing_customer', label: 'Existing customer' },
                ]}
                value={draft.relationshipKind}
                onChange={(relationshipKind) => typeOpp({ relationshipKind })}
              />

              <TextField
                label="What are they considering?"
                accessibilityLabel="What are they considering?"
                value={draft.offer}
                onChangeText={(offer) => typeOpp({ offer })}
                placeholder="e.g. Inventory software trial"
              />

              <Label>Status</Label>
              <ChoiceRow<SalesOpportunityStatus>
                options={[
                  { id: 'open', label: 'Open' },
                  { id: 'closed', label: 'Closed' },
                ]}
                value={draft.status}
                onChange={(status) => typeOpp({ status })}
              />

              <Label>What is the latest from them?</Label>
              <View style={uiStyles.stackSm}>
                {NEXT_SALE_SIGNAL_CHOICES.map((opt) => (
                  <AnswerCard
                    key={opt.id}
                    role="radio"
                    label={opt.label}
                    detail={opt.detail}
                    selected={draft.signalType === opt.id}
                    onPress={() => typeOpp({ signalType: opt.id })}
                  />
                ))}
              </View>

              <TextField
                label="What did they do or say?"
                accessibilityLabel="What did they do or say?"
                value={draft.latestBuyerAction}
                onChangeText={(latestBuyerAction) => typeOpp({ latestBuyerAction })}
                placeholder="e.g. Manager accepted Tuesday trial review"
                multiline
              />

              <DatePicker
                label="When was that?"
                value={draft.evidenceDate}
                onChange={(evidenceDate) => typeOpp({ evidenceDate })}
              />

              <TextField
                label="Next step (optional)"
                accessibilityLabel="Next step"
                value={draft.nextStep}
                onChangeText={(nextStep) => typeOpp({ nextStep })}
                placeholder="e.g. Send the one-page trial outline"
              />

              <DatePicker
                label={draft.signalType === 'buyer_agreed_next_step' ? 'The date they agreed to' : 'Next-step date (optional)'}
                value={draft.nextStepDate}
                onChange={(nextStepDate) => typeOpp({ nextStepDate })}
              />

              {activeGoals.length ? (
                <Disclosure
                  title="Link a goal (optional)"
                  summary={draft.goalId ? activeGoals.find((g) => g.id === draft.goalId)?.title ?? 'Linked goal' : 'None selected'}
                >
                  <AnswerCard
                    role="radio"
                    label="No linked goal"
                    selected={!draft.goalId}
                    onPress={() => typeOpp({ goalId: undefined })}
                  />
                  {activeGoals.map((g) => (
                    <AnswerCard
                      key={g.id}
                      role="radio"
                      label={g.title}
                      selected={draft.goalId === g.id}
                      onPress={() => typeOpp({ goalId: g.id })}
                    />
                  ))}
                </Disclosure>
              ) : null}

              <Disclosure
                title="Where this came from (optional)"
                summary={draft.sourceLabel ?? NEXT_SALE_OWN_RECORDS_SOURCE}
              >
                <AnswerCard
                  role="radio"
                  label="My own note"
                  detail="Works without email or a calendar."
                  selected={draft.sourceKind === 'member_entered'}
                  onPress={() => typeOpp({ sourceKind: 'member_entered', linkedCommitmentId: undefined, linkedRadarItemId: undefined, linkedSourceConnectionId: undefined, sourceLabel: NEXT_SALE_OWN_RECORDS_SOURCE })}
                />
                {data.linkableEvidence.commitments.map((cm) => (
                  <AnswerCard
                    key={cm.id}
                    role="radio"
                    label={`Promise: ${cm.title}`}
                    detail={[cm.recipient, cm.dueDay ? `Due ${formatShortIsoDay(cm.dueDay)}` : undefined].filter(Boolean).join(' · ') || 'Your confirmed promise'}
                    selected={draft.sourceKind === 'commitment_confirmed' && draft.linkedCommitmentId === cm.id}
                    onPress={() => typeOpp({ sourceKind: 'commitment_confirmed', linkedCommitmentId: cm.id, linkedRadarItemId: undefined, sourceLabel: 'Confirmed from your promises' })}
                  />
                ))}
                {data.linkableEvidence.radarItems.map((ri) => (
                  <AnswerCard
                    key={ri.id}
                    role="radio"
                    label={`Radar: ${ri.headline}`}
                    detail={ri.sourceLabel}
                    selected={draft.sourceKind === 'radar_confirmed' && draft.linkedRadarItemId === ri.id}
                    onPress={() => typeOpp({ sourceKind: 'radar_confirmed', linkedRadarItemId: ri.id, linkedCommitmentId: undefined, sourceLabel: `Confirmed from Radar · ${ri.sourceLabel}` })}
                  />
                ))}
              </Disclosure>

              {formError ? <ErrorState message={formError} /> : null}

              <Button
                label={savingOpp ? 'Saving…' : draft.editingId ? 'Save changes' : 'Save opportunity'}
                variant="primary"
                busy={savingOpp}
                onPress={() => void submitOpportunity()}
              />
              <Button label="Cancel" variant="ghost" onPress={cancelOpportunity} />
            </Card>
          ) : null}

          {/* Questions about numbers on this page */}
          <SectionTitle>Your numbers</SectionTitle>
          <Card>
            <Body muted>Pick one. These count only what you recorded here, never your email or likes, and never a forecast.</Body>
            <ChoiceRow<NextSaleNumberQuestion>
              options={NEXT_SALE_NUMBER_QUESTIONS}
              value={question}
              onChange={setQuestion}
            />
            {question ? <Body strong>{nextSaleNumber(question, data).answer}</Body> : null}
          </Card>

          {/* All recorded opportunities (full edit, close/reopen, delete control) */}
          <SectionTitle>Your confirmed opportunities</SectionTitle>
          {data.opportunities.length === 0 ? (
            <Card tone="muted">
              <Body muted>
                0 recorded opportunities · {NEXT_SALE_OWN_RECORDS_SOURCE}, as of {data.asOfLabel}.
              </Body>
            </Card>
          ) : (
            <View style={uiStyles.stackSm}>
              {data.opportunities.map((entry) => {
                const opp = entry.opportunity;
                const badge = eligibilityBadge(entry.eligibility);
                return (
                  <Card key={opp.id} tone={entry.eligibility === 'selected' ? 'accent' : 'default'}>
                    <Row justify="space-between" wrap gap="xs">
                      <CardTitle>{opp.alias}</CardTitle>
                      <Pill tone={badge.tone}>{badge.label}</Pill>
                    </Row>
                    <Body>{opp.offer} · {entry.relationshipLabel}</Body>
                    <Body muted>{opp.latestBuyerAction} (confirmed {formatShortIsoDay(opp.evidenceDate)})</Body>
                    {opp.nextStep || opp.nextStepDate ? (
                      <Muted>
                        Next step: {[opp.nextStep, opp.nextStepDate ? formatShortIsoDay(opp.nextStepDate) : undefined].filter(Boolean).join(' · ')}
                      </Muted>
                    ) : null}
                    <Muted>Source: {opp.sourceLabel}</Muted>
                    {entry.reason ? <Muted>{entry.reason}</Muted> : null}
                    <Row wrap gap="xs">
                      <Button label="Edit" variant="secondary" onPress={() => openEditOpportunity(opp)} />
                      <Button
                        label={opp.status === 'open' ? 'Mark closed' : 'Reopen'}
                        variant="ghost"
                        busy={busyOppId === opp.id}
                        onPress={() => void toggleStatus(opp)}
                      />
                      <Button
                        label="Remove"
                        variant="ghost"
                        busy={busyOppId === opp.id}
                        onPress={() => void removeOpportunity(opp.id, opp.alias)}
                      />
                    </Row>
                  </Card>
                );
              })}
            </View>
          )}

          {/* Turn off selling role anytime */}
          <Card tone="muted">
            <CardTitle>Selling role setting</CardTitle>
            <Body muted>
              Turn this off anytime to hide Where your next sale comes from in Coach. You can export or delete all records under Settings → Privacy & AI.
            </Body>
            <Button
              label={busyToggle ? 'Saving…' : 'Turn off selling role'}
              variant="secondary"
              busy={busyToggle}
              onPress={() => void toggleSellingRole(false)}
            />
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
