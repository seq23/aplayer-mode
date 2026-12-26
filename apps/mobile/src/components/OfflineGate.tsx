import { StyleSheet, View } from 'react-native';
import { useGlobalSearchParams, usePathname } from 'expo-router';
import { SavedToday } from './SavedToday';
import { Body, Button, Card, CardTitle, Screen } from './ui';
import { needsAccount } from '../content/offline';
import { useSession } from '../state/session';
import { useTheme } from '../theme';
import { TryAgain, useTryAgain } from './tryAgain';

/**
 * Over every screen that needs the account while the sign-in cannot be checked (the server has not
 * answered, or was not reached): never the signed-out page. The navigator stays mounted underneath,
 * so she is left where she was when the answer arrives. It shows the plan and words kept on this
 * phone, read only and dated.
 */
export function OfflineGate() {
  const { offline, stillTrying, retrySession } = useSession();
  const { colors } = useTheme();
  const pathname = usePathname();
  const { plan } = useGlobalSearchParams<{ plan?: string }>();
  const retry = useTryAgain(!(offline || stillTrying));
  if (!(offline || stillTrying) || !needsAccount(pathname, plan)) return null;
  return (
    <View accessibilityViewIsModal style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg }]}>
      <Screen fullBleed eyebrow="A Player Mode" title={offline ? "You're offline" : 'Still trying to connect'}>
        <Card tone="warning">
          <CardTitle>You have not been signed out.</CardTitle>
          <Body muted>
            {offline
              ? 'APM could not reach its server to check your sign-in. Check your connection and try again.'
              : 'APM is still waiting for its server to check your sign-in. It carries on by itself when the answer arrives.'}
          </Body>
        </Card>
        <TryAgain retry={retry} icon="refresh-cw" onPress={retrySession} />
        <SavedToday />
      </Screen>
    </View>
  );
}
