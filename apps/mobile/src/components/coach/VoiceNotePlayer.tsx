import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import type { CoachPersonaId } from '@apm/policy';
import { resolveApiMediaUrl } from '../../api/apmApi';
import { getOrFetchVoiceNote, playVoiceNoteUri, type AudioPlaybackHandle } from '../../media/audioCache';
import { isSpeechInputSupported, startSpeechInput, type SpeechSessionHandle } from '../../media/speechInput';
import { radius, spacing, useThemedStyles, type Theme } from '../../theme';
import { Button, Chip, Muted, Pill, Row, Stack } from '../ui';

export interface VoiceNoteBarProps {
  /** Server-returned relative path (e.g. /v1/apm/coach/turns/:id/audio?personaId=...). */
  voiceNoteUrl: string;
  turnId: string;
  personaId?: CoachPersonaId;
  accessToken: string;
  autoplay: boolean;
  isLatest?: boolean;
  onToggleAutoplay?: (next: boolean) => void;
}

/**
 * Layer 2 voice-note playback bar with local device cache ($0 replay) and autoplay toggle.
 * Degrades cleanly to the text transcript if audio cannot play on this device/browser.
 */
export function VoiceNoteBar({
  voiceNoteUrl,
  turnId,
  personaId,
  accessToken,
  autoplay,
  isLatest = false,
  onToggleAutoplay,
}: VoiceNoteBarProps) {
  const s = useThemedStyles(voiceStyles);
  const [status, setStatus] = useState<'idle' | 'loading' | 'playing' | 'unavailable'>('idle');
  const [cached, setCached] = useState(false);
  const [muted, setMuted] = useState(false);
  const handleRef = useRef<AudioPlaybackHandle | null>(null);
  const autoPlayedRef = useRef(false);

  const stop = useCallback(() => {
    handleRef.current?.stop();
    handleRef.current = null;
    setStatus((prev) => (prev === 'playing' ? 'idle' : prev));
  }, []);

  const play = useCallback(async () => {
    const resolved = resolveApiMediaUrl(voiceNoteUrl);
    if (!resolved) {
      setStatus('unavailable');
      return;
    }
    stop();
    setStatus('loading');
    try {
      const result = await getOrFetchVoiceNote({
        url: resolved,
        turnId,
        personaId,
        accessToken,
      });
      setCached(true);
      const handle = await playVoiceNoteUri(result.uri, {
        muted,
        onEnded: () => {
          handleRef.current = null;
          setStatus('idle');
        },
        onError: () => {
          handleRef.current = null;
          setStatus('unavailable');
        },
      });
      if (!handle) {
        setStatus('unavailable');
        return;
      }
      handleRef.current = handle;
      setStatus('playing');
    } catch {
      setStatus('unavailable');
    }
  }, [accessToken, muted, personaId, stop, turnId, voiceNoteUrl]);

  useEffect(() => {
    if (isLatest && autoplay && !autoPlayedRef.current) {
      autoPlayedRef.current = true;
      void play();
    }
  }, [autoplay, isLatest, play]);

  useEffect(() => () => {
    handleRef.current?.stop();
    handleRef.current = null;
  }, []);

  const toggleMute = () => {
    setMuted((prev) => {
      const next = !prev;
      handleRef.current?.setMuted(next);
      return next;
    });
  };

  return (
    <View style={s.bar}>
      <Stack gap="xs">
        <Row wrap gap="xs" justify="space-between">
          <Row wrap gap="xs">
            <Button
              label={status === 'playing' ? 'Stop voice note' : status === 'loading' ? 'Loading audio…' : cached ? 'Replay voice note' : 'Play voice note'}
              icon={status === 'playing' ? 'square' : 'volume-2'}
              variant="secondary"
              busy={status === 'loading'}
              onPress={() => {
                if (status === 'playing') stop();
                else void play();
              }}
            />
            <Chip
              label={muted ? 'Muted' : 'Sound on'}
              icon={muted ? 'volume-x' : 'volume-2'}
              role="button"
              selected={!muted}
              onPress={toggleMute}
            />
            {onToggleAutoplay ? (
              <Chip
                label={autoplay ? 'Auto-play on' : 'Auto-play off'}
                role="checkbox"
                selected={autoplay}
                onPress={() => onToggleAutoplay(!autoplay)}
              />
            ) : null}
          </Row>
          {cached ? <Pill tone="success">Cached on device</Pill> : null}
        </Row>
        {status === 'unavailable' ? (
          <Muted>Voice playback is unavailable on this device right now. Full text is shown above.</Muted>
        ) : null}
      </Stack>
    </View>
  );
}

export interface VoiceInControlProps {
  disabled?: boolean;
  onTranscript: (text: string) => void;
}

/**
 * Layer 2 on-device Voice-In microphone button wired directly into the coach composer.
 * Falls back cleanly to typing when on-device speech recognition is unavailable.
 */
export function VoiceInControl({ disabled = false, onTranscript }: VoiceInControlProps) {
  const [listening, setListening] = useState(false);
  const [note, setNote] = useState<string>();
  const sessionRef = useRef<SpeechSessionHandle | null>(null);
  const supported = isSpeechInputSupported();

  useEffect(() => () => {
    sessionRef.current?.stop();
    sessionRef.current = null;
  }, []);

  const toggle = async () => {
    setNote(undefined);
    if (listening) {
      sessionRef.current?.stop();
      sessionRef.current = null;
      setListening(false);
      return;
    }
    const handle = await startSpeechInput({
      onTranscript: (text) => {
        if (text.trim()) onTranscript(text.trim());
      },
      onEnd: () => {
        sessionRef.current = null;
        setListening(false);
      },
      onError: () => {
        sessionRef.current = null;
        setListening(false);
        setNote('Voice dictation stopped. You can keep typing in the box.');
      },
    });
    if (!handle) {
      setNote('On-device voice input is not available on this device. Type your reply above.');
      return;
    }
    sessionRef.current = handle;
    setListening(true);
  };

  if (!supported) {
    return <Muted>Type your reply above. On-device voice input turns on automatically on supported phones and browsers.</Muted>;
  }

  return (
    <Stack gap="xxs">
      <Button
        label={listening ? 'Stop listening' : 'Speak reply (on-device)'}
        icon={listening ? 'mic-off' : 'mic'}
        variant={listening ? 'accent' : 'secondary'}
        disabled={disabled}
        accessibilityLabel={listening ? 'Stop voice dictation' : 'Dictate your reply with on-device speech recognition'}
        onPress={() => void toggle()}
      />
      {note ? <Muted>{note}</Muted> : null}
    </Stack>
  );
}

const voiceStyles = ({ colors }: Theme) => ({
  bar: {
    borderRadius: radius.md,
    padding: spacing.sm,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.line,
  },
});
