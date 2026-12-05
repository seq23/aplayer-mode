// The Tavus video call inside the app (iOS/Android). Tavus calls are Daily rooms; the Daily
// React Native SDK does not support Expo 58 yet, so the room opens in a WebView locked to
// tavus.daily.co: only that host may load, and only it is granted the camera and microphone.
// Unmounting the view leaves the room; the call screen also asks the server to end the session.
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useTheme } from '../../theme';
import { WebView } from 'react-native-webview';
import { isTavusRoomHost, TAVUS_ROOM_ORIGIN } from '../../media/avatarSession';

export interface CoachVideoViewProps {
  url: string;
  onFailed: () => void;
}

/** Only the Tavus room host loads in the call view; anything else is refused (never opened). */
export function allowVideoNavigation(url: string): boolean {
  if (url === 'about:blank') return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && isTavusRoomHost(parsed.hostname);
  } catch {
    return false;
  }
}

export function CoachVideoView({ url, onFailed }: CoachVideoViewProps) {
  const [loading, setLoading] = useState(true);
  const { colors } = useTheme();
  return (
    <View style={[styles.fill, { backgroundColor: colors.callSurface }]}>
      <WebView
        source={{ uri: url }}
        style={[styles.fill, { backgroundColor: colors.callSurface }]}
        originWhitelist={[TAVUS_ROOM_ORIGIN]}
        onShouldStartLoadWithRequest={(req) => allowVideoNavigation(req.url)}
        // iOS 15+: the room's own host gets the camera and mic without a second web prompt
        // (the app-level prompt with the usage string still shows once); any other host is asked.
        mediaCapturePermissionGrantType="grantIfSameHostElsePrompt"
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        allowsAirPlayForMediaPlayback={false}
        allowsBackForwardNavigationGestures={false}
        javaScriptEnabled
        domStorageEnabled
        // Android: the WebView's camera/mic request is granted only for a page from the room host.
        // react-native-webview asks for the Android runtime permission first if it is missing.
        setSupportMultipleWindows={false}
        incognito
        onLoadEnd={() => setLoading(false)}
        onError={() => onFailed()}
        onHttpError={(e) => {
          if (e.nativeEvent.statusCode >= 400) onFailed();
        }}
        onRenderProcessGone={() => onFailed()}
        onContentProcessDidTerminate={() => onFailed()}
        accessibilityLabel="Live video call with your AI coach"
      />
      {loading ? (
        <View style={styles.loading} pointerEvents="none">
          <ActivityIndicator color={colors.onCall} accessibilityLabel="Connecting the video call" />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  loading: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
});
