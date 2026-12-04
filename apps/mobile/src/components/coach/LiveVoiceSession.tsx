import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, View } from 'react-native';
import { COACH_AI_DISCLOSURE_LINE, type CoachAccessTier, type CoachPersonaId } from '@apm/policy';
import type { CoachPersonaRosterItem } from '../../api/apmApi';
import { hangUpCoachCall, joinCoachCall, startCoachCall, type AvatarSessionConnection } from '../../media/avatarSession';
import { plainError } from '../../api/errors';
import { openExternal } from '../../links/external';
import { formatCallClock, formatRemainingMinutes } from '../../media/liveVoiceClient';
import { radius, spacing, useThemedStyles, type Theme } from '../../theme';
import { Body, Button, Card, CardTitle, Chip, ErrorState, Fill, Label, Muted, Pill, Row, Small, Stack } from '../ui';
import { personaInitials } from './roster';

export interface LiveVoiceSessionProps {
  tier: CoachAccessTier;
  persona: CoachPersonaRosterItem;
  accessToken: string;
  liveVoiceSecondsRemaining: number;
  onBalanceChange?: (remainingSeconds: number) => void;
  onUpgradeToBundle?: () => void;
  onClose?: () => void;
}

/**
 * Layer 4 live real-time voice coaching session (docs/39 §4).
 * Enforces monthly minute cap, single-call timeout, R-PRF-02 AI disclosure,
 * immediate safety stop with 988 support, and graceful depletion fallback.
 */
export function LiveVoiceSession({
  tier,
  persona,
  accessToken,
  liveVoiceSecondsRemaining,
  onBalanceChange,
  onUpgradeToBundle,
  onClose,
}: LiveVoiceSessionProps) {
  const s = useThemedStyles(liveStyles);
  const [phase, setPhase] = useState<'ready' | 'connecting' | 'live' | 'ended' | 'safety_stop'>('ready');
  const [callId, setCallId] = useState<string>();
  const [maxSeconds, setMaxSeconds] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState<string>();
  const [transcript, setTranscript] = useState<Array<{ role: 'coach' | 'user'; text: string }>>([]);
  const [disclosure, setDisclosure] = useState<string>(persona.aiDisclosureLine || COACH_AI_DISCLOSURE_LINE);

  const socketRef = useRef<AvatarSessionConnection | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const elapsedRef = useRef(0);
  const settledRef = useRef(false);
  const activeCallIdRef = useRef<string | undefined>(undefined);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const settleCall = useCallback(async (id: string | undefined, safetyTriggered: boolean) => {
    clearTimer();
    socketRef.current?.close();
    socketRef.current = null;
    if (!id || settledRef.current) return;
    settledRef.current = true;
    try {
      // The server ends the call and reads its length from the vendor; the app sends no seconds.
      const settled = await hangUpCoachCall(id, accessToken, safetyTriggered);
      if (settled.settled && typeof settled.remainingSeconds === 'number') onBalanceChange?.(settled.remainingSeconds);
    } catch {
      // The server's 15-minute sweep ends and settles a call whose hang-up never arrived.
    }
  }, [accessToken, clearTimer, onBalanceChange]);

  useEffect(() => () => {
    const openId = activeCallIdRef.current;
    if (openId && !settledRef.current) {
      void settleCall(openId, false);
    } else {
      clearTimer();
      socketRef.current?.close();
    }
  }, [clearTimer, settleCall]);

  const startCall = async () => {
    if (phase === 'connecting' || phase === 'live' || liveVoiceSecondsRemaining <= 0) return;
    setError(undefined);
    setPhase('connecting');
    settledRef.current = false;
    elapsedRef.current = 0;
    setElapsedSeconds(0);
    setTranscript([]);

    try {
      const started = await startCoachCall({ mode: 'voice', personaId: persona.id as CoachPersonaId }, accessToken);
      setCallId(started.callId);
      activeCallIdRef.current = started.callId;
      setMaxSeconds(started.maxDurationSeconds);
      setDisclosure(started.aiDisclosureLine || COACH_AI_DISCLOSURE_LINE);
      onBalanceChange?.(started.balanceAfterReserveSeconds);

      const joined = joinCoachCall(started.join, {
        onOpen: () => {
          setPhase('live');
          timerRef.current = setInterval(() => {
            elapsedRef.current += 1;
            setElapsedSeconds(elapsedRef.current);
            if (elapsedRef.current >= started.maxDurationSeconds) {
              setPhase('ended');
              void settleCall(started.callId, false);
            }
          }, 1000);
        },
        onCoachTranscript: (text) => {
          setTranscript((prev) => [...prev.slice(-12), { role: 'coach', text }]);
        },
        onUserTranscript: (text) => {
          setTranscript((prev) => [...prev.slice(-12), { role: 'user', text }]);
        },
        onError: () => {
          setError('Live voice connection dropped. You are charged only for the time you talked.');
          setPhase('ended');
          void settleCall(started.callId, false);
        },
        onClose: () => {
          if (!settledRef.current) {
            setPhase('ended');
            void settleCall(started.callId, false);
          }
        },
      });

      if (!joined.ok) {
        setPhase('ready');
        setError('Live voice is unavailable on this device. A call that never connected uses no minutes; they show again within the hour.');
        await settleCall(started.callId, false);
        return;
      }
      socketRef.current = joined.connection;
    } catch (cause) {
      setPhase('ready');
      setError(plainError(cause, 'Could not start live voice right now. Text coaching still works.'));
    }
  };

  const endCall = async () => {
    setPhase('ended');
    await settleCall(callId ?? activeCallIdRef.current, false);
  };

  const triggerSafetyStop = async () => {
    setPhase('safety_stop');
    await settleCall(callId ?? activeCallIdRef.current, true);
  };

  const toggleMute = () => {
    setMuted((prev) => {
      const next = !prev;
      socketRef.current?.setMuted(next);
      return next;
    });
  };

  const depleted = liveVoiceSecondsRemaining <= 0;

  return (
    <Card tone="feature">
      <Row justify="space-between" wrap gap="xs">
        <Label tone="accent">Live voice coaching</Label>
        <Pill tone={depleted ? 'warning' : phase === 'live' ? 'solid' : 'accent'}>
          {phase === 'live'
            ? `Live · ${formatCallClock(elapsedSeconds)}`
            : formatRemainingMinutes(liveVoiceSecondsRemaining)}
        </Pill>
      </Row>

      <Row gap="sm" align="center">
        {persona.clips?.portraitUrl ? (
          <Image
            source={{ uri: persona.clips.portraitUrl }}
            style={s.avatar}
            accessibilityLabel={`${persona.displayName}, AI coaching persona`}
          />
        ) : (
          <View style={s.monogram} accessible accessibilityRole="image" accessibilityLabel={`${persona.displayName}, AI coaching persona`}>
            <Small strong tone="onAccent">{personaInitials(persona.displayName)}</Small>
          </View>
        )}
        <Fill>
          <CardTitle>{persona.displayName}</CardTitle>
          <Small tone="inkMuted">{persona.tagline}</Small>
        </Fill>
      </Row>

      <Muted>{disclosure}</Muted>

      {phase === 'safety_stop' ? (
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

      {depleted && phase !== 'live' ? (
        <Card tone="warning">
          <CardTitle>Monthly live voice minutes used</CardTitle>
          <Body>
            {tier === 'cindy_only'
              ? 'You have used this month’s 15 live voice minutes with Cindy Mercer. Text coaching keeps working right away, or upgrade to the Autopilot + Virtual AI Coach bundle for 60 minutes a month and all 6 AI coaches.'
              : 'You have used this month’s 60 live voice minutes. Text and voice-note coaching keep working, and your live voice minutes reset next billing month.'}
          </Body>
          {tier === 'cindy_only' && onUpgradeToBundle ? (
            <Button label="See Autopilot + Virtual AI Coach bundle" variant="accent" onPress={onUpgradeToBundle} />
          ) : null}
        </Card>
      ) : null}

      {phase === 'live' ? (
        <Stack gap="sm">
          <Small tone="inkMuted">
            {`Call limit: ${formatCallClock(Math.max(0, maxSeconds - elapsedSeconds))} remaining in this call`}
          </Small>
          {transcript.length > 0 ? (
            <View style={s.transcriptBox}>
              <Stack gap="xxs">
                {transcript.slice(-4).map((line, i) => (
                  <Body key={`${line.role}-${i}`} muted={line.role === 'user'}>
                    {`${line.role === 'coach' ? persona.displayName : 'You'}: ${line.text}`}
                  </Body>
                ))}
              </Stack>
            </View>
          ) : null}
          <Row wrap gap="xs">
            <Chip
              label={muted ? 'Unmute mic' : 'Mute mic'}
              icon={muted ? 'mic-off' : 'mic'}
              role="button"
              selected={muted}
              onPress={toggleMute}
            />
            <Button label="End call" icon="phone-off" variant="destructive" onPress={() => void endCall()} />
          </Row>
          <Button
            label="I need urgent crisis or medical help"
            variant="ghost"
            onPress={() => void triggerSafetyStop()}
          />
        </Stack>
      ) : null}

      {phase !== 'live' && phase !== 'safety_stop' && !depleted ? (
        <Button
          label={phase === 'connecting' ? 'Connecting…' : `Start live voice call with ${persona.displayName}`}
          icon="phone"
          variant="accent"
          busy={phase === 'connecting'}
          disabled={phase === 'connecting'}
          onPress={() => void startCall()}
        />
      ) : null}

      {error ? <ErrorState message={error} /> : null}
      {onClose && phase !== 'live' ? <Button label="Close live voice" variant="ghost" onPress={onClose} /> : null}
    </Card>
  );
}

const liveStyles = ({ colors }: Theme) => ({
  avatar: {
    width: 52,
    height: 52,
    borderRadius: radius.pill,
  },
  monogram: {
    width: 52,
    height: 52,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  transcriptBox: {
    borderRadius: radius.md,
    padding: spacing.md,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.line,
  },
});
