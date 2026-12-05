// The Tavus video call on the web app: the Daily room in an iframe that may use the camera and
// microphone only for itself (allow= with no origin list means the iframe's own origin only).
// Removing the iframe leaves the room.
import { createElement, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { videoRoomUrl } from '../../media/avatarSession';
import { useTheme } from '../../theme';

export interface CoachVideoViewProps {
  url: string;
  onFailed: () => void;
}

export function allowVideoNavigation(url: string): boolean {
  return Boolean(videoRoomUrl({ url }));
}

export function CoachVideoView({ url, onFailed }: CoachVideoViewProps) {
  const { colors } = useTheme();
  const allowed = allowVideoNavigation(url);
  useEffect(() => {
    if (!allowed) onFailed();
  }, [allowed, onFailed]);
  if (!allowed) return null;
  return (
    <View style={[styles.fill, { backgroundColor: colors.callSurface }]}>
      {createElement('iframe', {
        src: url,
        title: 'Live video call with your AI coach',
        allow: 'camera; microphone; autoplay; fullscreen',
        referrerPolicy: 'no-referrer',
        style: { border: 0, width: '100%', height: '100%', background: colors.callSurface },
      })}
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
