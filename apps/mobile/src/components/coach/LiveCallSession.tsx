// Live coach calls (voice on ElevenLabs, video on Tavus) in the coach tab: the ready card, the
// one-tap notice, the permission card and the full-screen call. The call itself runs in
// CoachCallController (src/media/avatarSession.ts): the server gate, the hang-up and the settle
// live there, so this file only shows the phase it is in.
import { useEffect, useRef, useState } from 'react';
import { Animated, Modal, StatusBar, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { COACH_AI_DISCLOSURE_LINE, COACH_LIVE_NOTICE, type CoachAccessTier, type LiveCallPurpose } from '@apm/policy';
import type { CoachPersonaRosterItem } from '../../api/apmApi';
import { openExternal } from '../../links/external';
import { PREVIEW, PREVIEW_COPY } from '../../preview/flag';
import { startVideoOrVoice, videoFallbackLine, type CallView, type CoachCallMode } from '../../media/avatarSession';
import { callRuntimePlatform, openAppSettings } from '../../media/callRuntime';
import { formatCallClock, formatRemainingMinutes } from '../../media/liveVoiceClient';
import { useCoachCall } from '../../media/useCoachCall';
import { askForRatingAfterWin } from '../../askForRating';
import { isCompletedCindyCall } from '../../ratingPrompt';
import { radius, spacing, useTheme, useThemedStyles, type Theme } from '../../theme';
import { Body, Button, CallControl, Card, CardTitle, ErrorState, Fill, Label, Muted, Pill, Row, Small, Stack } from '../ui';
import { CoachVideoView } from './CoachVideoView';
import { CoachAvatar, CoachCharacterNotice } from './CoachAvatar';

export interface LiveCallSessionProps {
  tier: CoachAccessTier;
  persona: CoachPersonaRosterItem;
  accessToken: string;
  liveSecondsRemaining: number;
  /** The server's video switch (missing = off): the video button shows only while it is on. */
  videoOn: boolean;
  onBalanceChange?: (remainingSeconds: number) => void;
  onUpgradeToBundle?: () => void;
  onClose?: () => void;
  /** plan_year: the coach opens the call as the Plan your year session (same minutes, same caps). */
  purpose?: LiveCallPurpose;
}

const KEEP_AWAKE_TAG = 'apm-live-call';

/** What the card says after a call, by how it ended. */
export function endedLine(view: Pick<CallView, 'endedBy' | 'mode'>): string {
  switch (view.endedBy) {
    case 'background':
      return 'The call ended when you left the app, so no minutes run while you are away.';
    case 'limit':
      return 'The call reached its time limit.';
    case 'vendor_closed':
      return 'Your coach ended the call.';
    default:
      return 'Call ended.';
  }
}

export function LiveCallSession({ tier, persona, accessToken, liveSecondsRemaining, videoOn, onBalanceChange, onUpgradeToBundle, onClose, purpose }: LiveCallSessionProps) {
  const s = useThemedStyles(cardStyles);
  const voice = useCoachCall({ mode: 'voice', personaId: persona.id, purpose, accessToken, onBalance: onBalanceChange });
  const video = useCoachCall({ mode: 'video', personaId: persona.id, purpose, accessToken, onBalance: onBalanceChange });
  const [mode, setMode] = useState<CoachCallMode>('voice');
  /** Set when a video tap became a voice call (Tavus full, out of minutes or down). */
  const [fallbackCode, setFallbackCode] = useState<string | null>(null);
  const call = mode === 'video' && videoOn ? video : voice;
  const { view, controller } = call;
  const onCall = view.phase === 'connecting' || view.phase === 'live';
  const busy = view.phase === 'checking';
  const depleted = liveSecondsRemaining <= 0;

  const startCall = (next: CoachCallMode) => {
    if (voice.controller.isOpen() || video.controller.isOpen()) return;
    setMode(next);
    setFallbackCode(null);
    if (next === 'voice') return void voice.controller.start();
    void startVideoOrVoice(video.controller, voice.controller, (code) => {
      setFallbackCode(code ?? '');
      setMode('voice');
    });
  };
  // The line shows only while the voice call it describes is really starting or on.
  const fallbackLine = fallbackCode !== null && mode === 'voice' && onCall ? videoFallbackLine(fallbackCode || undefined, persona.displayName) : null;

  // A call never runs on a dark, locked phone: the screen stays awake while the call is open
  // (iOS sends a locked app to the background, which ends the call).
  useEffect(() => {
    if (!onCall) return;
    void activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => undefined);
    return () => {
      void Promise.resolve().then(() => deactivateKeepAwake(KEEP_AWAKE_TAG)).catch(() => undefined);
    };
  }, [onCall]);

  // Native 1-tap review prompt after finishing a live voice or video call with Cindy Mercer.
  const wasLiveRef = useRef(false);
  useEffect(() => {
    if (view.phase === 'live') {
      wasLiveRef.current = true;
      return;
    }
    if (isCompletedCindyCall({ personaId: persona.id, wasLive: wasLiveRef.current, phase: view.phase, endedBy: view.endedBy })) {
      wasLiveRef.current = false;
      void askForRatingAfterWin('cindy_call');
      return;
    }
    if (view.phase !== 'connecting') wasLiveRef.current = false;
  }, [persona.id, view.phase, view.endedBy]);

  return (
    <Card tone="feature">
      <Row justify="space-between" wrap gap="xs">
        <Label tone="accent">Live call</Label>
        <Pill tone={depleted ? 'warning' : 'accent'}>{formatRemainingMinutes(liveSecondsRemaining)}</Pill>
      </Row>

      <Row gap="sm" align="center">
        <CoachAvatar persona={persona} size={52} />
        <Fill>
          <CardTitle>{persona.displayName}</CardTitle>
          <Small tone="inkMuted">{persona.tagline}</Small>
        </Fill>
      </Row>

      {view.phase === 'notice' || view.phase === 'saving_notice' ? (
        <View style={s.notice} accessibilityRole="summary">
          <Stack gap="sm">
            <CardTitle>{COACH_LIVE_NOTICE.title}</CardTitle>
            {COACH_LIVE_NOTICE.lines.map((line) => <Body key={line}>{line}</Body>)}
            <Button
              label={COACH_LIVE_NOTICE.continueLabel}
              icon={view.mode === 'video' ? 'video' : 'phone'}
              large
              busy={view.phase === 'saving_notice'}
              onPress={() => controller.acceptNotice()}
            />
            <Button label={COACH_LIVE_NOTICE.backLabel} variant="ghost" onPress={() => controller.declineNotice()} />
          </Stack>
        </View>
      ) : null}

      {view.phase === 'permission_denied' ? (
        <Card tone="warning">
          <CardTitle>{view.mode === 'video' ? 'Camera or microphone is off' : 'Microphone is off'}</CardTitle>
          <Body>
            {view.mode === 'video'
              ? 'A video call needs the camera and the microphone. Turn both on for A Player Mode in Settings, then start the call again. No minutes were used.'
              : 'A voice call needs the microphone. Turn it on for A Player Mode in Settings, then start the call again. No minutes were used.'}
          </Body>
          <Row wrap gap="xs">
            {callRuntimePlatform === 'native' ? <Button label="Open Settings" icon="settings" onPress={openAppSettings} /> : null}
            <Button label="Try again" variant="secondary" onPress={() => startCall(view.mode)} />
          </Row>
        </Card>
      ) : null}

      {view.phase === 'safety_stop' ? (
        <Card tone="danger">
          <Label tone="danger">Live call stopped · Support right now</Label>
          <CardTitle>988 Suicide & Crisis Lifeline</CardTitle>
          <Body>Call or text 988 (US & Canada) for free, confidential support 24/7, or contact your local emergency services or a clinician.</Body>
          <Row wrap gap="xs">
            <Button label="Call 988" variant="destructive" onPress={() => void openExternal({ kind: 'call', number: '988' })} />
            <Button label="Text 988" variant="secondary" onPress={() => void openExternal({ kind: 'text', number: '988' })} />
          </Row>
        </Card>
      ) : null}

      {depleted && !onCall ? (
        <Card tone="warning">
          <CardTitle>Monthly live minutes used</CardTitle>
          <Body>
            {tier === 'cindy_only'
              ? 'You have used this month’s 15 live minutes with Cindy Mercer. Text coaching keeps working right away, or move to the Autopilot + Virtual AI Coach bundle for 60 minutes a month.'
              : 'You have used this month’s 60 live minutes. Text and voice-note coaching keep working, and your live minutes reset next billing month.'}
          </Body>
          {tier === 'cindy_only' && onUpgradeToBundle ? (
            <Button label="See Autopilot + Virtual AI Coach bundle" variant="accent" onPress={onUpgradeToBundle} />
          ) : null}
        </Card>
      ) : null}

      {view.phase === 'ended' ? <Muted>{endedLine(view)}</Muted> : null}

      {!depleted && ['idle', 'ended', 'checking'].includes(view.phase) ? (
        <Stack gap="xs">
          <Muted>{view.disclosure ?? persona.aiDisclosureLine ?? COACH_AI_DISCLOSURE_LINE}</Muted>
          <CoachCharacterNotice personaId={persona.id} />
          <Button
            label={busy && view.mode === 'voice' ? 'Starting the call…' : `Voice call with ${persona.displayName}`}
            icon="phone"
            large
            busy={busy && view.mode === 'voice'}
            disabled={busy}
            onPress={() => startCall('voice')}
          />
          {videoOn ? (
            <Button
              label={busy && view.mode === 'video' ? 'Starting the call…' : `Video call with ${persona.displayName}`}
              icon="video"
              variant="secondary"
              busy={busy && view.mode === 'video'}
              disabled={busy}
              onPress={() => startCall('video')}
            />
          ) : null}
        </Stack>
      ) : null}

      {view.error ? <ErrorState message={view.error} /> : null}
      {onClose && !onCall && view.phase !== 'saving_notice' ? <Button label="Close live calls" variant="ghost" onPress={onClose} /> : null}

      <CallScreen persona={persona} view={view} elapsedSeconds={call.elapsedSeconds} visible={onCall} fallbackLine={fallbackLine}
        onMute={() => controller.setMuted(!view.muted)}
        onEnd={() => void controller.hangUp('button')}
        onUrgentHelp={() => void controller.hangUp('safety')}
        onVideoFailed={() => void controller.hangUp('vendor_error')}
      />
    </Card>
  );
}

/** The full-screen call: ink in both schemes, portrait, clock, mute, hang up, urgent help. */
function CallScreen({ persona, view, elapsedSeconds, visible, fallbackLine, onMute, onEnd, onUrgentHelp, onVideoFailed }: {
  persona: CoachPersonaRosterItem;
  fallbackLine: string | null;
  view: CallView;
  elapsedSeconds: number;
  visible: boolean;
  onMute: () => void;
  onEnd: () => void;
  onUrgentHelp: () => void;
  onVideoFailed: () => void;
}) {
  const s = useThemedStyles(callStyles);
  const live = view.phase === 'live';
  const left = Math.max(0, view.maxSeconds - elapsedSeconds);
  const status = !live
    ? 'Connecting…'
    : view.mode === 'video'
      ? `Live · ${formatCallClock(left)} left in this call`
      : view.coachSpeaking
        ? `${persona.displayName} is speaking`
        : view.muted
          ? 'You are muted'
          : 'Listening';

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" supportedOrientations={['portrait']} onRequestClose={onEnd} statusBarTranslucent>
      <StatusBar barStyle="light-content" />
      <View style={s.surface}>
        <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
          <View style={s.top}>
            <Small tone="onCallMuted">{view.mode === 'video' ? 'Live video call · AI coach' : 'Live voice call · AI coach'}</Small>
            <Body strong tone="onCall">{live ? formatCallClock(elapsedSeconds) : '00:00'}</Body>
          </View>

          {view.mode === 'video' && view.videoUrl ? (
            <View style={s.video}>
              <CoachVideoView url={view.videoUrl} onFailed={onVideoFailed} />
            </View>
          ) : (
            <View style={s.center}>
              <SpeakingRing speaking={live && view.coachSpeaking}>
                <CoachAvatar persona={persona} size={168} />
              </SpeakingRing>
              <CardTitle tone="onCall">{persona.displayName}</CardTitle>
              <Body tone="onCallMuted" align="center">{status}</Body>
              {fallbackLine ? <View accessibilityRole="alert" accessibilityLiveRegion="polite"><Body tone="onCall" align="center">{fallbackLine}</Body></View> : null}
              {live ? <Small tone="onCallMuted">{`${formatCallClock(left)} left in this call`}</Small> : null}
            </View>
          )}

          {view.mode === 'video' ? <Small tone="onCallMuted">{status}</Small> : null}
          {PREVIEW ? <Small tone="onCallMuted">{PREVIEW_COPY.sampleCall}</Small> : null}
          <Small tone="onCallMuted">{view.disclosure ?? persona.aiDisclosureLine ?? COACH_AI_DISCLOSURE_LINE}</Small>
          <CoachCharacterNotice personaId={persona.id} onCall />

          <View style={s.controls}>
            {view.mode === 'voice' ? (
              <CallControl label={view.muted ? 'Unmute' : 'Mute'} icon={view.muted ? 'mic-off' : 'mic'} active={view.muted} onPress={onMute} />
            ) : null}
            <CallControl label="End call" icon="phone-off" kind="end" onPress={onEnd} accessibilityHint="Hangs up and stops the minutes" />
            <CallControl label="Urgent help" icon="life-buoy" onPress={onUrgentHelp} accessibilityHint="Ends the call and shows the 988 crisis line" />
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

/** A brass ring that breathes while the coach talks; still when reduced motion is on. */
function SpeakingRing({ speaking, children }: { speaking: boolean; children: React.ReactNode }) {
  const s = useThemedStyles(callStyles);
  const { reducedMotion } = useTheme();
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!speaking || reducedMotion) {
      pulse.setValue(speaking ? 1 : 0);
      return;
    }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0.35, duration: 700, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [speaking, reducedMotion, pulse]);
  return (
    <View style={s.ringWrap}>
      <Animated.View style={[s.ring, { opacity: pulse }]} />
      {children}
    </View>
  );
}

const cardStyles = ({ colors }: Theme) => ({
  notice: { borderRadius: radius.md, padding: spacing.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
});

const callStyles = ({ colors }: Theme) => ({
  surface: { flex: 1, backgroundColor: colors.callSurface },
  safe: { flex: 1, paddingHorizontal: spacing.lg, paddingBottom: spacing.md, gap: spacing.sm },
  top: { alignItems: 'center' as const, gap: spacing.xxs, paddingTop: spacing.sm },
  center: { flex: 1, alignItems: 'center' as const, justifyContent: 'center' as const, gap: spacing.sm },
  video: { flex: 1, borderRadius: radius.lg, overflow: 'hidden' as const, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.callLine },
  controls: { flexDirection: 'row' as const, justifyContent: 'space-evenly' as const, alignItems: 'flex-start' as const, paddingTop: spacing.sm },
  ringWrap: { width: 200, height: 200, alignItems: 'center' as const, justifyContent: 'center' as const, marginBottom: spacing.sm },
  ring: { ...StyleSheet.absoluteFill, borderRadius: radius.pill, borderWidth: 3, borderColor: colors.brass },
});
