import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import * as Crypto from 'expo-crypto';
import {
  CINDY_PERSONA_ID,
  COACH_AI_DISCLOSURE_LINE,
  coachPersonaById,
  coachSessionDisclosure,
  isActiveCoachId,
} from '@apm/policy';
import {
  Body,
  Button,
  Card,
  CardTitle,
  ErrorState,
  KeyValue,
  Label,
  LoadingState,
  Muted,
  Screen,
  SectionTitle,
  TextField,
} from '../src/components/ui';
import {
  completeWeeklyReview,
  fetchCoachClipStatus,
  fetchWeeklyDebrief,
  reportContent,
  requestCoachClip,
  resolveApiMediaUrl,
  type DebriefSafetyStopResponse,
  type DynamicClipStatusResponse,
  type WeeklyDebriefView,
} from '../src/api/apmApi';
import { CoachAvatar, CoachCharacterNotice } from '../src/components/coach/CoachAvatar';
import { CoachClipPlayer } from '../src/components/coach/CoachClipPlayer';
import { CrisisLineButtons } from '../src/components/coach/CrisisLineButtons';
import {
  PromisesCheckSection,
  QuarterCheckSection,
  WeeklyTeamNoteSection,
} from '../src/components/review/WeeklyDebriefSections';
import { coachAccessTier } from '../src/billing/access';
import { useLifeGraph } from '../src/state/lifeGraph';
import { useSession } from '../src/state/session';
import { dropSent, keepDraft, readDraft, unsentDrafts } from '../src/state/keptCopy';
import { plainError } from '../src/api/errors';
import * as haptics from '../src/haptics';
import { debriefLines, recapGoalLine, shortDate } from '../src/content/words';
import { externalUrl, openExternal } from '../src/links/external';
import { resourceButton } from '../src/links/resourceButton';
import { TryAgain, useTryAgain } from '../src/components/tryAgain';

const MAX_CLIP_POLLS = 15;
const CLIP_POLL_MS = 2500;

/** BHPC Prompt #7 + Parts 2B & 2D: Execution Score, Promises & Quarter check, One Adjustment, Team Note. */
export default function WeeklyReviewScreen() {
  const { accessToken, user } = useSession();
  const owner = user?.id;
  const { graph, coachAccess, applyTodayState } = useLifeGraph();
  const [debrief, setDebrief] = useState<WeeklyDebriefView>();
  const [adjustment, setAdjustment] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string>();
  const [staleConflict, setStaleConflict] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const retryLoad = useTryAgain(Boolean(debrief));
  const [busy, setBusy] = useState(false);
  const [safetyStop, setSafetyStop] = useState<DebriefSafetyStopResponse['safety']>();
  const [clipState, setClipState] = useState<'idle' | 'rendering' | 'ready' | 'fallback'>('idle');
  const [clip, setClip] = useState<DynamicClipStatusResponse>();
  const saveRequestIdRef = useRef<string>(Crypto.randomUUID());
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  const tier = coachAccessTier({ entitlement: graph.entitlement, coachAccess });
  // Video recaps are offered only while the server's switch is on (missing = off).
  const canWatchDebrief = (tier === 'full_coach' || tier === 'cindy_only') && coachAccess?.videoRecaps === true;
  const clipsRemaining = coachAccess?.dynamicClipsRemaining ?? (canWatchDebrief ? 1 : 0);
  // A parked coach (not in ACTIVE_COACH_IDS) is never shown: anything else falls back to Cindy.
  const activePersona = coachPersonaById(isActiveCoachId(coachAccess?.activePersonaId) ? coachAccess!.activePersonaId! : CINDY_PERSONA_ID)!;
  const disclosure = coachSessionDisclosure('standard');
  const activeGoals = graph.goals.filter((g) => g.status === 'active');

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    };
  }, []);

  const load = useCallback(() => {
    if (!accessToken) return;
    setLoadFailed(false); setError(undefined); setStaleConflict(false);
    void fetchWeeklyDebrief(accessToken).then((result) => {
      setDebrief(result.debrief);
      // Words she typed and never recorded come back, unless the saved text has moved on since.
      const typed = readDraft<string>(owner, `review:${result.debrief.weekStart}`, result.debrief.savedAdjustment ?? '');
      setAdjustment((current) => current || typed || result.debrief.savedAdjustment || result.debrief.suggestedAdjustment?.text || '');
      saveRequestIdRef.current = Crypto.randomUUID();
    }).catch((cause: unknown) => {
      setLoadFailed(true);
      setError(plainError(cause, 'The debrief did not load.'));
    });
  }, [accessToken, owner]);
  useEffect(() => { load(); }, [load]);

  const startWeeklyClip = async () => {
    if (!accessToken || !debrief || !canWatchDebrief || clipState === 'rendering') return;
    if (clipsRemaining <= 0) {
      setClipState('fallback');
      return;
    }
    setClipState('rendering');
    // Existing video recap payload only: never send promise, team, or quarter details to media vendors.
    const summaryText = [
      `This week: ${debriefLines(debrief.executionScore, debrief.foregroundFocus.daysWithForegroundDone).title}.`,
      recapGoalLine(debrief.foregroundFocus.label, debrief.executionScore, debrief.foregroundFocus.daysWithForegroundDone),
      debrief.friction[0] ? `Key friction: ${debrief.friction[0]}.` : undefined,
    ].filter(Boolean).join(' ');

    try {
      const started = await requestCoachClip(
        {
          kind: 'weekly_debrief',
          personaId: activePersona.id,
          summaryText,
          nextAdjustment: adjustment.trim() || debrief.suggestedAdjustment?.text || undefined,
        },
        accessToken,
      );

      let attempts = 0;
      const poll = async () => {
        if (!mountedRef.current) return;
        attempts += 1;
        try {
          const status = await fetchCoachClipStatus(started.clipId, accessToken);
          if (!mountedRef.current) return;
          if (status.status === 'ready') {
            setClip(status);
            setClipState('ready');
            return;
          }
          if (status.status === 'failed' || attempts >= MAX_CLIP_POLLS) {
            setClipState('fallback');
            return;
          }
          pollTimerRef.current = setTimeout(() => { void poll(); }, CLIP_POLL_MS);
        } catch {
          if (mountedRef.current) setClipState('fallback');
        }
      };

      pollTimerRef.current = setTimeout(() => { void poll(); }, CLIP_POLL_MS);
    } catch {
      if (mountedRef.current) setClipState('fallback');
    }
  };

  // One record per tap: a second tap while saving, or after it is recorded, does nothing (docs/35 E11).
  // Carries requestId + expectedVersion so retries never duplicate and stale devices never overwrite.
  const finish = async () => {
    if (busy || done) return;
    if (!debrief || !accessToken) return;
    setBusy(true); setError(undefined); setStaleConflict(false);
    try {
      const res = await completeWeeklyReview(
        {
          adjustment: adjustment.trim() || undefined,
          requestId: saveRequestIdRef.current,
          expectedVersion: debrief.reviewVersion ?? 0,
        },
        accessToken,
      );
      if ('safetyStop' in res && res.safetyStop) {
        setSafetyStop(res.safety);
        return;
      }
      dropSent(owner, `review:${debrief.weekStart}`, adjustment);
      applyTodayState(res);
      setDebrief(res.debrief);
      setDone(true);
      haptics.success();
    } catch (cause) {
      haptics.error();
      const msg = plainError(cause, 'Not saved. Try again.');
      setError(msg);
      if (/another device|Reload/i.test(msg)) setStaleConflict(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title="Your week, in five minutes." subtitle={debrief?.executiveReview.open ?? "Here's what you already know that still makes you better:"}>
      {error ? (
        <ErrorState
          message={error}
          onRetry={staleConflict ? load : undefined}
          retryLabel="Reload debrief"
        />
      ) : null}

      {safetyStop ? (
        <Card tone="danger">
          <Label tone="danger">Support first</Label>
          <Body>{safetyStop.message}</Body>
          <CrisisLineButtons urgent={safetyStop.level === 'crisis'} />
          {safetyStop.resources.map((res) => {
            const button = res.action ? resourceButton(res.action) : undefined;
            return (
              <Card key={res.label} tone="muted">
                <Body strong>{res.label}</Body>
                <Body muted>{res.detail}</Body>
                {button ? (
                  <Button
                    label={button.label}
                    variant="secondary"
                    webHref={externalUrl(button.target)}
                    onPress={() => void openExternal(button.target)}
                  />
                ) : null}
              </Card>
            );
          })}
        </Card>
      ) : null}

      {debrief ? (
        <>
          {canWatchDebrief ? (
            clipState === 'ready' && clip ? (
              <CoachClipPlayer
                title="Your Weekly Debrief"
                coachName={isActiveCoachId(clip.personaId) ? coachPersonaById(clip.personaId)!.displayName : activePersona.displayName}
                videoUrl={resolveApiMediaUrl(clip.mediaUrl)}
                accessToken={accessToken ?? undefined}
                transcript={clip.transcript}
                aiDisclosureLine={clip.aiDisclosureLine || COACH_AI_DISCLOSURE_LINE}
                onReport={accessToken ? (reason) => reportContent({ kind: 'plan_item', ref: `clip:${clip.clipId}`, reason }, accessToken) : undefined}
                onClose={() => { setClipState('idle'); setClip(undefined); }}
              />
            ) : (
              <Card tone="feature">
                <CoachAvatar persona={activePersona} size={56} ring="idle" />
                <Label tone="accent">Virtual AI Coach</Label>
                <CardTitle>Watch your Weekly Debrief</CardTitle>
                <Body muted>
                  {clipState === 'rendering'
                    ? `${activePersona.displayName} is preparing your personalized video recap. You can read the written debrief below while it renders.`
                    : clipState === 'fallback'
                      ? 'Video recap is unavailable right now. Your full written debrief is ready below.'
                      : `${activePersona.displayName} walks through your week's score, main goal, and next adjustment in a short video recap.`}
                </Body>
                {clipState !== 'fallback' && clipsRemaining > 0 ? (
                  <Button
                    label={clipState === 'rendering' ? 'Preparing video recap…' : 'Watch your Weekly Debrief'}
                    icon="video"
                    variant="accent"
                    busy={clipState === 'rendering'}
                    disabled={clipState === 'rendering'}
                    onPress={() => void startWeeklyClip()}
                  />
                ) : null}
                <Muted>{COACH_AI_DISCLOSURE_LINE}</Muted>
                <CoachCharacterNotice personaId={activePersona.id} />
              </Card>
            )
          ) : null}

          <Card tone="muted">
            <Label>AI coaching notice</Label>
            <Body muted>{disclosure.text}</Body>
            <CrisisLineButtons />
          </Card>

          <Card tone="accent">
            <Label>{`How the week went · ${shortDate(debrief.weekStart)} to ${shortDate(debrief.weekEnd)}`}</Label>
            <CardTitle>{debriefLines(debrief.executionScore, debrief.foregroundFocus.daysWithForegroundDone).title}</CardTitle>
            <KeyValue label="Full days" value={String(debrief.executionScore.fullDays)} />
            <KeyValue label="Light days (they count)" value={String(debrief.executionScore.mvdDays)} />
            <KeyValue label="Misses" value={String(debrief.executionScore.misses)} />
            <KeyValue label="Not closed" value={String(debrief.executionScore.unclosed)} />
          </Card>
          <Card>
            <Label>Your main goal</Label>
            <CardTitle>{debrief.foregroundFocus.label ?? 'No main goal yet'}</CardTitle>
            <Body>{debriefLines(debrief.executionScore, debrief.foregroundFocus.daysWithForegroundDone).foreground}</Body>
          </Card>
          <Card>
            <Label>What got in the way</Label>
            {debrief.friction.map((line) => <Body key={line}>{`• ${line}`}</Body>)}
            {debrief.trackSignals.map((signal) => <Body key={signal.code} muted>{`• ${signal.message}`}</Body>)}
          </Card>
          <Card tone="muted">
            <Label>Diary</Label>
            <Body>{debrief.diaryQuestion}</Body>
            {debrief.diary.filter((entry) => entry.kind === 'breakthrough').map((entry) => <Body key={`${entry.localDay}-${entry.body}`}>{`★ ${entry.body}`}</Body>)}
            <Button label="Open the Diary" variant="secondary" onPress={() => router.push('/diary')} />
          </Card>

          {debrief.promisesCheck && accessToken ? (
            <PromisesCheckSection
              check={debrief.promisesCheck}
              activeGoals={activeGoals}
              accessToken={accessToken}
              onDebriefUpdated={(next) => { setDebrief(next); setDone(false); saveRequestIdRef.current = Crypto.randomUUID(); }}
              onSafetyStop={setSafetyStop}
              onReload={load}
            />
          ) : null}

          {debrief.quarterCheck && accessToken ? (
            <QuarterCheckSection
              quarter={debrief.quarterCheck}
              accessToken={accessToken}
              onDebriefUpdated={(next) => { setDebrief(next); setDone(false); saveRequestIdRef.current = Crypto.randomUUID(); }}
              onSafetyStop={setSafetyStop}
              onReload={load}
              onOpenPlanYear={() => router.push('/plan-year')}
            />
          ) : null}

          <SectionTitle>One adjustment for next week</SectionTitle>
          <Card>
            {debrief.suggestedAdjustment ? <Label>APM suggests</Label> : null}
            {debrief.suggestedAdjustment ? <Body muted>{`Why: ${debrief.suggestedAdjustment.reason}`}</Body> : null}
            <TextField label="Your adjustment" value={adjustment} onChangeText={(v) => { setAdjustment(v); keepDraft(owner, `review:${debrief.weekStart}`, v.trim() ? v : undefined, { label: 'Weekly review', words: v, base: debrief.savedAdjustment ?? '' }); if (done) { setDone(false); saveRequestIdRef.current = Crypto.randomUUID(); } }} multiline placeholder="e.g. Move the long walk to Saturday mornings" />
            <Body muted>{debrief.adjustmentPrompt}</Body>
            <Button label={done ? 'Debrief recorded' : busy ? 'Recording…' : 'Record the debrief'} disabled={done || busy} onPress={() => void finish()} />
            {done ? <Button label="Change my plan" variant="secondary" onPress={() => router.push('/settings/os')} /> : null}
          </Card>

          {debrief.teamNote && accessToken ? (
            <WeeklyTeamNoteSection
              teamNote={debrief.teamNote}
              accessToken={accessToken}
              onDebriefUpdated={setDebrief}
              onReload={load}
              onOpenActivity={() => router.push('/settings/privacy/activity')}
            />
          ) : null}

          <Card tone="muted"><Body>{debrief.executiveReview.close}</Body></Card>
        </>
      ) : loadFailed ? <Card><TryAgain retry={retryLoad} onPress={load} />{unsentDrafts(owner).filter((kept) => kept.slot.startsWith('review:')).map((kept) => (
        // With no connection the week does not load; what she typed for it still shows.
        <View key={kept.slot}><Label>Typed, not sent yet</Label><Body>{kept.words}</Body></View>
      ))}</Card> : <LoadingState label="Loading your week…" />}
    </Screen>
  );
}
