import { MEDIA_TIMEOUT_MS, timedFetch } from '../../net/timedFetch';
import { createElement, useEffect, useState } from 'react';
import { Image, Platform, View } from 'react-native';
import { COACH_AI_DISCLOSURE_LINE } from '@apm/policy';
import type { CoachReportReason } from '../../api/apmApi';
import { radius, spacing, useThemedStyles, type Theme } from '../../theme';
import { Body, Button, Card, CardTitle, Chip, Label, Muted, Pill, Row, Stack } from '../ui';
import { ReportThis } from '../ReportThis';

export interface CoachClipPlayerProps {
  title: string;
  coachName: string;
  /** Layer 1 public R2 clip URL or Layer 3 authenticated media URL. */
  videoUrl?: string | null;
  /** Optional portrait fallback when media is unavailable or audio-only. */
  posterUrl?: string | null;
  /** Optional Bearer token when videoUrl is an authenticated Worker clip stream. */
  accessToken?: string;
  /** Closed-caption transcript (always shown or expandable for accessibility). */
  transcript?: string;
  /** R-PRF-02 AI disclosure line. */
  aiDisclosureLine?: string;
  /** Optional report callback for moderation compliance (App Review 1.2). */
  onReport?: (reason: CoachReportReason) => Promise<unknown>;
  onClose?: () => void;
}

/**
 * Inline talking-photo player for Layer 1 cached R2 clips and Layer 3 dynamic Weekly Debrief
 * or milestone clips. Renders HTML5 <video> on web and degrades cleanly to a captioned card
 * if video media is unavailable, muted, or fails to stream.
 */
export function CoachClipPlayer({
  title,
  coachName,
  videoUrl,
  posterUrl,
  accessToken,
  transcript,
  aiDisclosureLine,
  onReport,
  onClose,
}: CoachClipPlayerProps) {
  const s = useThemedStyles(clipStyles);
  const [muted, setMuted] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(null);
  const [mediaFailed, setMediaFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl: string | undefined;
    setMediaFailed(false);

    if (!videoUrl) {
      setResolvedSrc(null);
      return () => { active = false; };
    }

    // Authenticated Worker clip streams need the Bearer header on web, so fetch as a Blob URL.
    const needsAuthHeader = Platform.OS === 'web' && Boolean(accessToken) && videoUrl.includes('/v1/apm/coach/clips/');
    if (needsAuthHeader && accessToken) {
      void timedFetch(videoUrl, { headers: { authorization: `Bearer ${accessToken}`, accept: 'video/mp4' } }, MEDIA_TIMEOUT_MS)
        .then(async (res) => {
          if (!res.ok) throw new Error('clip_fetch_failed');
          const blob = await res.blob();
          objectUrl = URL.createObjectURL(blob);
          if (active) setResolvedSrc(objectUrl);
        })
        .catch(() => {
          if (active) {
            setResolvedSrc(null);
            setMediaFailed(true);
          }
        });
    } else {
      setResolvedSrc(videoUrl);
    }

    return () => {
      active = false;
      if (objectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [accessToken, videoUrl]);

  const canRenderWebVideo = Platform.OS === 'web' && Boolean(resolvedSrc) && !mediaFailed;

  return (
    <Card tone="feature">
      <Row justify="space-between" wrap gap="xs">
        <Label tone="accent">{coachName}</Label>
        <Pill>AI coaching persona</Pill>
      </Row>
      <CardTitle>{title}</CardTitle>

      {canRenderWebVideo ? (
        <View style={s.videoFrame}>
          {createElement('video', {
            src: resolvedSrc,
            poster: posterUrl ?? undefined,
            controls: true,
            playsInline: true,
            muted,
            onError: () => setMediaFailed(true),
            style: { width: '100%', maxHeight: 320, borderRadius: radius.md, display: 'block' },
          })}
        </View>
      ) : (
        <View style={s.fallbackFrame}>
          {posterUrl ? (
            <Image
              source={{ uri: posterUrl }}
              style={s.posterImage}
              accessibilityLabel={`${coachName}, AI coaching persona`}
            />
          ) : null}
          <Body muted>
            {mediaFailed
              ? 'Video clip could not play right now. The full transcript is ready below.'
              : resolvedSrc
                ? 'Video playback is ready in the mobile player. Transcript is shown below.'
                : 'Talking-photo video is not available for this clip yet. Read the coaching summary below.'}
          </Body>
        </View>
      )}

      <Row wrap gap="xs">
        <Chip
          label={muted ? 'Unmute' : 'Mute'}
          icon={muted ? 'volume-x' : 'volume-2'}
          role="button"
          selected={muted}
          onPress={() => setMuted((v) => !v)}
        />
        {transcript ? (
          <Chip
            label={showCaptions ? 'Hide captions' : 'Show captions'}
            icon="file-text"
            role="button"
            selected={showCaptions}
            onPress={() => setShowCaptions((v) => !v)}
          />
        ) : null}
      </Row>

      {transcript && showCaptions ? (
        <View style={s.captionBox}>
          <Stack gap="xxs">
            <Label>Captions</Label>
            <Body>{transcript}</Body>
          </Stack>
        </View>
      ) : null}

      <Muted>{aiDisclosureLine || COACH_AI_DISCLOSURE_LINE}</Muted>

      <Row justify="space-between" wrap gap="xs">
        {onReport ? <ReportThis what="reply" send={onReport} /> : null}
        {onClose ? <Button label="Close clip" variant="ghost" onPress={onClose} /> : null}
      </Row>
    </Card>
  );
}

const clipStyles = ({ colors }: Theme) => ({
  videoFrame: {
    borderRadius: radius.md,
    overflow: 'hidden' as const,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surfaceMuted,
  },
  fallbackFrame: {
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surfaceMuted,
  },
  posterImage: {
    width: 72,
    height: 72,
    borderRadius: radius.pill,
  },
  captionBox: {
    borderRadius: radius.md,
    padding: spacing.md,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.line,
  },
});
