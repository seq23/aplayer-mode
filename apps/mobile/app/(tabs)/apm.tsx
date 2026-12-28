import { interviewQuestions } from '@apm/planning';
import { useCallback, useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import type { OperatingModeKey } from '@apm/domain';
import { COACHING_TONE_LABELS } from '@apm/planning';
import { CINDY_PERSONA_ID, COACH_AI_DISCLOSURE_LINE, coachSessionDisclosure, type CoachPersonaId, type CoachSessionDisclosure, type LiveCallPurpose } from '@apm/policy';
import {
  AnswerCard,
  Body,
  Button,
  Card,
  CardTitle,
  ChoiceRow,
  Disclosure,
  Divider,
  ErrorState,
  Heading,
  Label,
  LinkButton,
  ListItem,
  ListRow,
  Muted,
  Pill,
  Row,
  Screen,
  TextField,
  uiStyles,
} from '../../src/components/ui';
import {
  closeCoachSession,
  fetchCoachPersonas,
  reportCoachReply,
  reportContent,
  sendCoachMessage,
  setCoachPersona,
  type CoachChoice,
  type CoachPersonaRosterItem,
  type CoachPersonasResponse,
  type CoachReplyView,
  type ModeChangeRequest,
} from '../../src/api/apmApi';
import { plainError } from '../../src/api/errors';
import { externalUrl, openExternal, type ExternalTarget } from '../../src/links/external';
import { ReportThis } from '../../src/components/ReportThis';
import { CoachRosterGrid } from '../../src/components/coach/CoachRosterGrid';
import { CoachClipPlayer } from '../../src/components/coach/CoachClipPlayer';
import { CrisisLineButtons } from '../../src/components/coach/CrisisLineButtons';
import { ExecutiveReviewTools } from '../../src/components/coach/ExecutiveReviewTools';
import { VoiceInControl, VoiceNoteBar } from '../../src/components/coach/VoiceNotePlayer';
import { LiveCallSession } from '../../src/components/coach/LiveCallSession';
import { visibleRosterForTier } from '../../src/components/coach/roster';
import { formatRemainingMinutes } from '../../src/media/liveVoiceClient';
import { coachAccessTier } from '../../src/billing/access';
import { useLifeGraph } from '../../src/state/lifeGraph';
import { useSession } from '../../src/state/session';
import { useDraft } from '../../src/state/useDraft';
import { coachEngineLine } from '../../src/content/coachEngine';
import { AI_REMINDER_LINE, useAiReminders } from '../../src/state/aiReminder';

const MODE_ORDER: OperatingModeKey[] = ['standard', 'high_pressure', 'executive_review', 'sprint', 'recovery', 'deep_work'];
const MODE_LABEL: Record<OperatingModeKey, string> = {
  standard: 'Standard', high_pressure: 'High-Pressure Coaching', executive_review: 'Executive Review', sprint: 'Sprint', recovery: 'Recovery', deep_work: 'Deep Work',
};
const SPRINT_DAYS = [3, 7, 14];
const BLOCK_MINUTES = [25, 50, 90, 120];

type ChatTurn = {
  role: 'user' | 'apm';
  text: string;
  turnId?: string;
  personaId?: CoachPersonaId;
  confirmedContext?: CoachReplyView['confirmedContext'];
  voiceNoteUrl?: string | null;
};

/** The line that opens a chat in every role: AI coach, not a therapist or clinician, with Call 988 and Text 988 one tap away. */
function CoachDisclosureLine({ disclosure, divider = true }: { disclosure: CoachSessionDisclosure; divider?: boolean }) {
  return (
    <View style={uiStyles.stackSm}>
      <Muted>{disclosure.text}</Muted>
      <CrisisLineButtons />
      {divider ? <Divider /> : null}
    </View>
  );
}

/** A safety resource's action as a link the phone and the web build can both open. */
function safetyTarget(action: { kind: 'call' | 'text' | 'url'; value: string }): ExternalTarget {
  return action.kind === 'url' ? { kind: 'web', url: action.value } : { kind: action.kind, number: action.value };
}

function formatWhen(value?: string): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
}

export default function ApmScreen() {
  const { graph, todayPlan, todayLoop, modeState, coachAccess, setOperatingMode, applyTodayState, isDurable } = useLifeGraph();
  const { accessToken } = useSession();
  const [busyMode, setBusyMode] = useState<string>();
  const [error, setError] = useState<string>();
  const draft = useDraft('coach', '', 'Reply to APM', (text) => text);
  const message = draft.value;
  const [sessionId, setSessionId] = useState<string>();
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [last, setLast] = useState<CoachReplyView>();
  const [coachingBusy, setCoachingBusy] = useState(false);
  const reminders = useAiReminders(turns.length, last?.phase !== 'closed' && last?.phase !== 'safety_stop');
  const [pending, setPending] = useState<'sprint' | 'deep_work'>();
  const [focus, setFocus] = useState('');
  const [roster, setRoster] = useState<CoachPersonasResponse>();
  const [busyPersonaId, setBusyPersonaId] = useState<CoachPersonaId>();
  const [activePersonaId, setActivePersonaId] = useState<CoachPersonaId | null>(null);
  const [voiceAutoplay, setVoiceAutoplay] = useState(true);
  const [liveVoiceSeconds, setLiveVoiceSeconds] = useState<number>(0);
  const [showLiveVoice, setShowLiveVoice] = useState(false);
  /** plan_year when the call was opened from Plan your year: the coach opens as that session. */
  const [livePurpose, setLivePurpose] = useState<LiveCallPurpose>('coaching');
  /** The server's line for this chat (first reply); before it arrives, the same line for the active mode. */
  const [disclosure, setDisclosure] = useState<CoachSessionDisclosure>();
  const params = useLocalSearchParams<{ call?: string }>();
  const [previewClip, setPreviewClip] = useState<{ title: string; coachName: string; videoUrl: string | null; posterUrl: string | null; transcript: string; clipRef: string }>();

  // Deep Work: APM names the one task (today's priority); the person only confirms or edits it.
  const suggestedFocus = todayLoop?.agenda.firstHour.priority?.title ?? todayLoop?.agenda.foregroundPriority?.label ?? todayPlan?.numberOneMove?.title ?? '';

  const activeMode: OperatingModeKey = modeState?.mode ?? graph.personalOS?.activeMode ?? todayPlan?.mode ?? 'standard';
  const definition = modeState?.definition;

  const tier = roster?.tier ?? coachAccessTier({ entitlement: graph.entitlement, coachAccess });
  const hasVoiceCoach = tier === 'cindy_only' || tier === 'full_coach';
  // Live calls are offered only while the server's production switch is on (missing = off).
  const liveCallsOn = coachAccess?.liveCalls === true;
  const liveVideoOn = liveCallsOn && coachAccess?.liveVideo === true;
  const visiblePersonas = visibleRosterForTier(tier, roster?.personas);
  const currentPersona: CoachPersonaRosterItem | undefined = hasVoiceCoach
    ? (visiblePersonas.find((p) => p.id === (activePersonaId ?? roster?.activePersonaId ?? coachAccess?.activePersonaId ?? CINDY_PERSONA_ID)) ?? visiblePersonas[0])
    : undefined;

  useEffect(() => {
    if (!accessToken || !hasVoiceCoach) {
      setRoster(undefined);
      setShowLiveVoice(false);
      setPreviewClip(undefined);
      return;
    }
    let active = true;
    void fetchCoachPersonas(accessToken)
      .then((res) => {
        if (!active) return;
        setRoster(res);
        setActivePersonaId(res.activePersonaId);
        setVoiceAutoplay(res.voiceAutoplay);
        setLiveVoiceSeconds(res.quotas.liveVoiceSecondsRemaining);
      })
      .catch(() => {
        // Degrade cleanly to text coaching if persona metadata cannot load.
      });
    return () => { active = false; };
  }, [accessToken, hasVoiceCoach]);

  useEffect(() => {
    if (coachAccess && !roster) {
      setActivePersonaId(coachAccess.activePersonaId);
      setVoiceAutoplay(coachAccess.voiceAutoplay);
      setLiveVoiceSeconds(coachAccess.liveVoiceSecondsRemaining);
    }
  }, [coachAccess, roster]);

  const resetCoach = useCallback(() => { setSessionId(undefined); setTurns([]); setLast(undefined); setDisclosure(undefined); }, []);

  // Plan your year → "Talk it through with your coach on a call" lands here with ?call=plan_year.
  useEffect(() => {
    if (params.call === 'plan_year') { setLivePurpose('plan_year'); setShowLiveVoice(true); }
  }, [params.call]);

  const changeMode = async (request: ModeChangeRequest, key: string) => {
    if (!isDurable || busyMode) return;
    setBusyMode(key); setError(undefined);
    try {
      await setOperatingMode(request);
      if (sessionId && accessToken) await closeCoachSession(sessionId, accessToken).catch(() => undefined);
      resetCoach(); setPending(undefined); setFocus('');
    } catch (cause) {
      setError(plainError(cause, 'The mode did not change. Try again.'));
    } finally { setBusyMode(undefined); }
  };

  const selectPersona = async (personaId: CoachPersonaId) => {
    if (!accessToken || !hasVoiceCoach || busyPersonaId) return;
    setBusyPersonaId(personaId);
    setError(undefined);
    try {
      const saved = await setCoachPersona({ personaId, voiceAutoplay }, accessToken);
      setActivePersonaId(saved.personaId);
      setVoiceAutoplay(saved.voiceAutoplay);
      resetCoach();
      setPreviewClip(undefined);
    } catch (cause) {
      setError(plainError(cause, 'Could not switch coaches right now. Try again.'));
    } finally {
      setBusyPersonaId(undefined);
    }
  };

  const toggleAutoplay = async (next: boolean) => {
    setVoiceAutoplay(next);
    if (!accessToken || !currentPersona) return;
    await setCoachPersona({ personaId: currentPersona.id, voiceAutoplay: next }, accessToken).catch(() => undefined);
  };

  const openIntroClip = (persona: CoachPersonaRosterItem) => {
    setPreviewClip({
      title: `Meet ${persona.displayName}`,
      coachName: persona.displayName,
      videoUrl: persona.clips?.introUrl ?? null,
      posterUrl: persona.clips?.portraitUrl ?? null,
      transcript: `${persona.displayName}: ${persona.coachingEdge}`,
      clipRef: `intro:${persona.id}`,
    });
  };

  const openModeClip = () => {
    if (!currentPersona) return;
    const modeUrl = currentPersona.clips?.modes?.[activeMode] ?? null;
    if (!modeUrl) return;
    setPreviewClip({
      title: `${MODE_LABEL[activeMode]} briefing`,
      coachName: currentPersona.displayName,
      videoUrl: modeUrl,
      posterUrl: currentPersona.clips?.portraitUrl ?? null,
      transcript: definition?.purpose ?? `${MODE_LABEL[activeMode]} coaching mode.`,
      clipRef: `mode:${currentPersona.id}:${activeMode}`,
    });
  };

  const send = async (input: { message?: string; choice?: CoachChoice }, label?: string) => {
    if (!accessToken || coachingBusy) return;
    if (input.choice === 'open_today') { resetCoach(); router.navigate('/(tabs)/today'); return; }
    setCoachingBusy(true); setError(undefined);
    const shown = input.message ?? label;
    if (shown) setTurns((current) => [...current, { role: 'user', text: shown }]);
    try {
      const result = await sendCoachMessage(
        {
          ...input,
          sessionId,
          ...(hasVoiceCoach && currentPersona ? { personaId: currentPersona.id, voiceNote: true } : {}),
        },
        accessToken,
      );
      if (input.message) draft.sent(input.message);
      setSessionId(result.sessionId);
      setLast(result);
      if (result.disclosure) setDisclosure(result.disclosure);
      setTurns((current) => [
        ...current,
        {
          role: 'apm',
          text: [result.reply, result.prompt.kind === 'question' && !result.prompt.options.length ? result.prompt.text : ''].filter(Boolean).join('\n'),
          ...(result.confirmedContext ? { confirmedContext: result.confirmedContext } : {}),
          ...(result.turnId ? { turnId: result.turnId } : {}),
          ...(result.personaId ? { personaId: result.personaId } : {}),
          ...(result.voiceNoteUrl !== undefined ? { voiceNoteUrl: result.voiceNoteUrl } : {}),
        },
      ]);
      if (result.today) applyTodayState(result.today);
    } catch (cause) {
      // A failed send never eats what she typed: the words go back in the box (docs/35 E9).
      if (input.message) {
        setTurns((current) => current.slice(0, -1));
        const unsent = input.message;
        draft.update((now) => (now.trim() && now !== unsent ? `${unsent}\n${now}` : unsent));
      }
      setError(plainError(cause, 'APM coaching is unavailable right now. Your message is still in the box.'));
    } finally { setCoachingBusy(false); }
  };

  const submitMessage = () => {
    const text = message.trim();
    if (!text) return;
    draft.type(text);
    draft.show('');
    void send({ message: text });
  };

  const close = async () => {
    if (sessionId && accessToken) await closeCoachSession(sessionId, accessToken).catch(() => undefined);
    resetCoach();
  };

  const safety = last?.phase === 'safety_stop' ? last.safety : undefined;
  const awaitingOptions = last?.prompt.options.length ? last.prompt : undefined;
  const activeModeClipUrl = hasVoiceCoach ? currentPersona?.clips?.modes?.[activeMode] ?? null : null;

  return (
    <Screen eyebrow="Coach" title="Stuck? Talk it through." subtitle="One question at a time. APM ends a session with the one thing to do next.">
      {/* Strict tier gating (docs/39 §2.2):
          - tier === 'none' (Tier 1 / Tier 2): ZERO talking photos, ZERO coach previews, ZERO voice controls.
          - tier === 'cindy_only' (Tier 3 Autopilot): Cindy Mercer ONLY + 15 min/mo live voice + Cindy voice notes.
          - tier === 'full_coach' (Virtual AI Coach / Bundle): the active coaches (today Cindy only, ACTIVE_COACH_IDS) + all 4 media layers + 60 min/mo live voice. */}
      {hasVoiceCoach ? (
        <CoachRosterGrid
          tier={tier}
          personas={roster?.personas}
          activePersonaId={currentPersona?.id ?? null}
          busyPersonaId={busyPersonaId}
          onSelectPersona={(id) => void selectPersona(id)}
          onPreviewIntro={openIntroClip}
          onExploreBundle={tier === 'cindy_only' ? () => router.push('/settings/plan') : undefined}
          liveCalls={liveCallsOn}
        />
      ) : null}

      {hasVoiceCoach && previewClip ? (
        <CoachClipPlayer
          title={previewClip.title}
          coachName={previewClip.coachName}
          videoUrl={previewClip.videoUrl}
          posterUrl={previewClip.posterUrl}
          transcript={previewClip.transcript}
          aiDisclosureLine={COACH_AI_DISCLOSURE_LINE}
          onReport={accessToken ? (reason) => reportContent({ kind: 'plan_item', ref: previewClip.clipRef, reason }, accessToken) : undefined}
          onClose={() => setPreviewClip(undefined)}
        />
      ) : null}

      {hasVoiceCoach && liveCallsOn && showLiveVoice && currentPersona && accessToken ? (
        <LiveCallSession
          key={`${currentPersona.id}:${livePurpose}`}
          purpose={livePurpose}
          tier={tier}
          persona={currentPersona}
          accessToken={accessToken}
          liveSecondsRemaining={liveVoiceSeconds}
          videoOn={liveVideoOn}
          onBalanceChange={setLiveVoiceSeconds}
          onUpgradeToBundle={tier === 'cindy_only' ? () => router.push('/settings/plan') : undefined}
          onClose={() => { setShowLiveVoice(false); setLivePurpose('coaching'); }}
        />
      ) : null}

      {/* One clear primary (docs/35 U8): the current mode and one way into coaching. Everything else is tucked below. */}
      <Card tone="feature">
        <Row justify="space-between" wrap gap="xs">
          <Label tone="accent">{hasVoiceCoach && currentPersona ? `Coaching with ${currentPersona.displayName}` : 'Current mode'}</Label>
          {modeState?.recoveryLocked ? <Pill tone="warning">Mandatory recovery day</Pill> : null}
          {hasVoiceCoach ? (
            <Pill tone={liveVoiceSeconds > 0 ? 'accent' : 'warning'}>{formatRemainingMinutes(liveVoiceSeconds)}</Pill>
          ) : null}
        </Row>
        <Heading>{definition?.name ?? MODE_LABEL[activeMode]}</Heading>
        {definition ? <Body muted>{definition.purpose}</Body> : null}
        {/* Mode (what today needs) is not the coaching style she picked in setup (how APM talks to her): show both. */}
        {graph.personalOS?.coachingStyle?.firmness ? <Body>{`Your coaching style: ${COACHING_TONE_LABELS[graph.personalOS.coachingStyle.firmness]}. The mode above is what today needs; your style is how APM talks to you, in every mode.`}</Body> : null}
        {modeState?.endsAt ? <Pill>{`${activeMode === 'recovery' ? 'Full agenda resumes' : 'Ends'} ${formatWhen(modeState.endsAt)}`}</Pill> : null}
        {modeState?.focus ? <Body>Focus: {modeState.focus}</Body> : null}
        {modeState?.todayEffect ? <Body muted>Today: {modeState.todayEffect.summary}</Body> : null}
        {!turns.length ? (
          <>
            <CoachDisclosureLine disclosure={coachSessionDisclosure(activeMode)} divider={false} />
            <Body muted>{activeMode === 'executive_review' ? 'Executive Review sorts what is already in your head. No new ideas, no questions.' : activeMode === 'deep_work' ? 'You are in a focus block. Coaching is here if you need it; otherwise stay on the task.' : 'A few short questions, then you are back to your morning plan with one clear next step.'}</Body>
            <Button label={coachingBusy ? 'Starting…' : activeMode === 'executive_review' ? 'Run Executive Review' : 'Start coaching'} large icon="message-circle" busy={coachingBusy} onPress={() => send({})} />
          </>
        ) : null}
        {hasVoiceCoach && currentPersona && (liveCallsOn || activeModeClipUrl) ? (
          <Row wrap gap="xs">
            {liveCallsOn ? <Button
              label={showLiveVoice ? 'Hide live calls' : liveVoiceSeconds > 0 ? `Live call (${Math.floor(liveVoiceSeconds / 60)} min)` : 'Live minutes used'}
              icon="phone"
              variant="secondary"
              onPress={() => { setLivePurpose('coaching'); setShowLiveVoice((v) => !v); }}
            /> : null}
            {activeModeClipUrl ? (
              <Button label="Watch mode briefing" icon="play-circle" variant="ghost" onPress={openModeClip} />
            ) : null}
          </Row>
        ) : null}
      </Card>

      {turns.length ? (
        <Card>
          <CoachDisclosureLine disclosure={disclosure ?? coachSessionDisclosure(activeMode)} />
          {turns.map((turn, index) => (
            <View key={`${turn.role}-${index}`} style={uiStyles.stackSm}>
              <Label tone={turn.role === 'apm' ? 'accent' : 'inkMuted'}>
                {turn.role === 'apm' ? (hasVoiceCoach && currentPersona ? `${currentPersona.displayName} (AI)` : 'APM') : 'You'}
              </Label>
              {index === turns.length - 1 && turn.confirmedContext?.length ? <Card tone="muted">
                <Label>From your confirmed interview</Label>
                {turn.confirmedContext.map(({ field, value }) => <Body key={field}>
                  {interviewQuestions({}, true).find(({ id }) => id === field)?.label} · {value}
                </Body>)}
              </Card> : null}
              <Body>{turn.text}</Body>
              {hasVoiceCoach && turn.role === 'apm' && turn.voiceNoteUrl && turn.turnId && accessToken ? (
                <VoiceNoteBar
                  voiceNoteUrl={turn.voiceNoteUrl}
                  turnId={turn.turnId}
                  personaId={turn.personaId ?? currentPersona?.id}
                  accessToken={accessToken}
                  autoplay={voiceAutoplay}
                  isLatest={index === turns.length - 1}
                  onToggleAutoplay={(next) => void toggleAutoplay(next)}
                />
              ) : null}
              {turn.role === 'apm' && turn.turnId && accessToken ? <ReportThis what="reply" send={(reason) => reportCoachReply({ turnId: turn.turnId!, reason }, accessToken)} /> : null}
              {reminders.some((at) => Math.min(at, turns.length) === index + 1) ? <View accessibilityLiveRegion="polite"><Muted>{AI_REMINDER_LINE}</Muted></View> : null}
              {index < turns.length - 1 ? <Divider /> : null}
            </View>
          ))}

          {last?.morningSequence && last.phase === 'morning_sequence' ? (
            <Card tone="accent"><Label>Your morning steps</Label>{last.morningSequence.map((step, index) => <Body key={step}>{index + 1}. {step}</Body>)}</Card>
          ) : null}

          {safety ? (
            <Card tone="danger">
              <Label tone="danger">Support right now</Label>
              {safety.resources.map((resource) => (
                <View key={resource.label} style={uiStyles.stackSm}>
                  <CardTitle>{resource.label}</CardTitle>
                  <Body>{resource.detail}</Body>
                  {resource.action ? <Button label={resource.action.kind === 'url' ? 'Open' : resource.action.kind === 'text' ? `Text ${resource.action.value}` : `Call ${resource.action.value}`} variant="destructive" webHref={externalUrl(safetyTarget(resource.action))} onPress={() => void openExternal(safetyTarget(resource.action!))} /> : null}
                </View>
              ))}
            </Card>
          ) : null}

          {awaitingOptions ? (
            <View style={uiStyles.stackSm}>
              <CardTitle>{awaitingOptions.text}</CardTitle>
              {awaitingOptions.options.map((option) => <Button key={option.id} label={option.label} variant={option.id === 'go_deeper' || option.id === 'stay_in_block' ? 'secondary' : 'primary'} onPress={() => void send({ choice: option.id }, option.label)} />)}
            </View>
          ) : null}

          {last?.phase !== 'safety_stop' && last?.phase !== 'closed' ? (
            <>
              <TextField value={message} onChangeText={draft.type} accessibilityLabel="Your reply to APM" placeholder={last?.phase === 'morning_sequence' ? 'Tell APM when you are done…' : 'Answer APM…'} multiline />
              {hasVoiceCoach ? (
                <VoiceInControl disabled={coachingBusy} onTranscript={draft.type} />
              ) : null}
              <Button label={coachingBusy ? 'Thinking…' : 'Send'} icon="send" busy={coachingBusy} disabled={!message.trim() && !coachingBusy} disabledReason={coachingBusy ? undefined : 'Type a reply first.'} onPress={submitMessage} />
            </>
          ) : null}
          {sessionId ? <Button label={last?.phase === 'closed' || last?.phase === 'safety_stop' ? 'Start a new session' : 'Close coaching session'} variant="ghost" onPress={() => void close()} /> : null}
          {last && coachEngineLine(last) ? <Muted>{coachEngineLine(last)}</Muted> : null}
        </Card>
      ) : null}

      {activeMode === 'executive_review' && Boolean(last?.review) && last?.phase !== 'safety_stop' && last?.phase !== 'closed' && accessToken ? (
        <ExecutiveReviewTools
          key={sessionId ?? 'executive-review-tools'}
          graph={graph}
          accessToken={accessToken}
          onActionSaved={(state) => applyTodayState(state)}
          onOpenToday={() => router.navigate('/(tabs)/today')}
        />
      ) : null}

      {error ? <ErrorState message={error} /> : null}

      {/* Plan your year sits below the chat, so a conversation always follows the mode card directly. */}
      <Card>
        <Label tone="accent">Executive coach</Label>
        <CardTitle>Plan your year</CardTitle>
        <Body muted>An honest look back, up to three goals for the next 12 months, and one page you can keep. Any month you like; about 25 minutes.</Body>
        <Button label="Plan your year" icon="map" variant="secondary" onPress={() => router.push('/plan-year')} />
      </Card>

      {/* Part 3: one entry in Executive Coach ONLY for members who explicitly enable a selling role. */}
      {graph.salesRoleEnabled ? (
        <Card>
          <Label tone="accent">Executive coach</Label>
          <CardTitle>Where your next sale comes from</CardTitle>
          <Body muted>One confirmed buyer signal, its source and date, and one next step you own. No forecasts or automated sending.</Body>
          <Button label="Open next sale" icon="compass" variant="secondary" onPress={() => router.push('/next-sale')} />
        </Card>
      ) : null}

      {/* Tier 1 / Tier 2 opt-in link only: zero talking photos, zero previews, zero voice controls. */}
      {tier === 'none' ? (
        <LinkButton label="Add Cindy, your AI coach →" onPress={() => router.push('/settings/plan')} />
      ) : null}

      <Disclosure icon="sliders" title="Other modes" summary="Sprint, Deep Work, Recovery and more. You switch; APM never does it behind your back.">
        <Body muted>You choose the mode. APM never turns up the pressure on its own.</Body>
        {definition?.rules.length ? <Label>{`${definition.name} rules`}</Label> : null}
        {definition?.rules.map((rule) => <Body key={rule} muted>• {rule}</Body>)}
        {definition ? <Body muted>How it ends: {definition.exitProtocol}</Body> : null}
        {modeState?.canExit ? (
          <Button
            label={busyMode === 'exit' ? 'Saving…' : activeMode === 'sprint' ? 'Declare sprint complete' : activeMode === 'recovery' ? 'Declare my return (resumes tomorrow)' : activeMode === 'deep_work' ? 'End the block early' : `Exit ${MODE_LABEL[activeMode]}`}
            variant="secondary"
            onPress={() => void changeMode({ action: 'exit' }, 'exit')}
          />
        ) : null}
        {MODE_ORDER.filter((mode) => mode !== activeMode).map((mode) => (
          <AnswerCard
            key={mode}
            role="button"
            label={busyMode === mode ? 'Saving…' : MODE_LABEL[mode]}
            selected={pending === mode}
            onPress={() => {
              if (mode === 'sprint' || mode === 'deep_work') { setPending(mode); return; }
              void changeMode({ mode }, mode);
            }}
          />
        ))}
        {pending === 'sprint' ? (
          <View style={uiStyles.stackSm}>
            <Label>Sprint length (max 14 days, recovery day after)</Label>
            <ChoiceRow options={SPRINT_DAYS.map((days) => ({ id: days, label: `${days} days` }))} onChange={(days) => void changeMode({ mode: 'sprint', days }, 'sprint')} />
          </View>
        ) : null}
        {pending === 'deep_work' ? (
          <View style={uiStyles.stackSm}>
            <Label>{suggestedFocus ? `The one task for this block: ${suggestedFocus}` : 'The one task for this block'}</Label>
            <TextField accessibilityLabel="Change the task (optional)" value={focus} onChangeText={setFocus} placeholder={suggestedFocus ? 'Change it (optional)' : 'e.g. Draft the intro section'} />
            <ChoiceRow options={BLOCK_MINUTES.map((minutes) => ({ id: minutes, label: `${minutes} minutes` }))} onChange={(minutes) => void changeMode({ mode: 'deep_work', minutes, focus: (focus.trim() || suggestedFocus).slice(0, 300) }, 'deep_work')} />
          </View>
        ) : null}
      </Disclosure>

      <Disclosure icon="book-open" title="Your rulebook" summary="Diary, weekly debrief, changing your plan, Tracks and the core laws">
        <ListRow icon="edit-3" title="Diary" detail="File it without coaching" onPress={() => router.push('/diary')} />
        <ListRow icon="bar-chart-2" title="Weekly debrief" detail="Review the week on your review day" onPress={() => router.push('/review')} />
        {accessToken ? <ListRow icon="message-circle" title="Coaching context" detail="Review or update what Cindy remembers." onPress={() => router.push('/settings/coaching')} /> : null}
        <ListRow icon="tool" title="Change my plan" detail="Change a rule without redoing the setup" onPress={() => router.push('/settings/os')} />
        <Label>Your background tracks</Label>
        {graph.tracks.some((track) => track.active) ? graph.tracks.filter((track) => track.active).map((track) => <ListItem key={track.id} title={track.name} detail="Shapes every plan and coaching answer, quietly" />) : <Muted>No Tracks yet. Finish setup and APM picks the ones that fit you.</Muted>}
        <Label>Core laws</Label>
        {['Never Miss Twice', 'Continuity > Intensity', 'No Catch-Up', 'No Mid-Day Negotiation', 'Zeros Are Allowed', 'Minimum Viable Day'].map((law) => <ListItem key={law} title={law} />)}
      </Disclosure>

      <Muted>Coaching is behavioral and decision-focused. It is not therapy, medical, legal or financial advice.</Muted>
    </Screen>
  );
}
