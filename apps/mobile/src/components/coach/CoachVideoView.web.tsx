// The Tavus video call on the web app: the Daily room in an iframe that may use the camera and
// microphone only for itself (allow= names no other origin). Removing the iframe leaves the room.
import { createElement } from 'react';
import { StyleSheet, View } from 'react-native';
import { videoRoomUrl } from '../../media/avatarSession';

export interface CoachVideoViewProps {
  url: string;
  onFailed: () => void;
}

export function allowVideoNavigation(url: string): boolean {
  return Boolean(videoRoomUrl({ url }));
}

export function CoachVideoView({ url, onFailed }: CoachVideoViewProps) {
  if (!allowVideoNavigation(url)) {
    onFailed();
    return null;
  }
  return (
    <View style={styles.fill}>
      {createElement('iframe', {
        src: url,
        title: 'Live video call with your AI coach',
        allow: 'camera; microphone; autoplay; fullscreen',
        referrerPolicy: 'no-referrer',
        style: { border: 0, width: '100%', height: '100%', background: '#1E1C19' },
      })}
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1, backgroundColor: '#1E1C19' } });
