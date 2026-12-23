import { StyleSheet, View } from 'react-native';
import { Body, Button, Card, CardTitle, Screen } from './ui';
import { useSession } from '../state/session';
import { useTheme } from '../theme';

/**
 * Over the whole app while the sign-in cannot be checked (the server was not reached): never the
 * signed-out page. The navigator stays mounted underneath, so "Try again" leaves her where she
 * was. It shows no plan and stores nothing.
 */
export function OfflineGate() {
  const { offline, retrySession } = useSession();
  const { colors } = useTheme();
  if (!offline) return null;
  return (
    <View accessibilityViewIsModal style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg }]}>
      <Screen fullBleed eyebrow="A Player Mode" title="You're offline">
        <Card tone="warning">
          <CardTitle>You have not been signed out.</CardTitle>
          <Body muted>APM could not reach its server to check your sign-in. Check your connection and try again.</Body>
        </Card>
        <Button label="Try again" icon="refresh-cw" onPress={retrySession} />
      </Screen>
    </View>
  );
}
