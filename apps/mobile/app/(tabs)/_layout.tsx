import { Redirect, Tabs } from 'expo-router';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSession } from '../../src/state/session';
import { LoadingState, Screen, TabIcon, TabLabel, type IconName } from '../../src/components/ui';
import { typeScale, useTheme } from '../../src/theme';

/** One icon set (Feather) for the tab bar. */
const TAB_ICONS: Record<string, IconName> = { today: 'sun', radar: 'compass', goals: 'target', apm: 'message-circle' };

export default function TabsLayout() {
  const { status } = useSession();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  // The bar is as much taller as the label's line grows, so larger text is never cut off.
  const labelGrowth = Math.round(typeScale.tab.line * (Math.min(Math.max(fontScale, 1), typeScale.tab.maxScale) - 1));

  // A link straight to a tab, before the sign-in is read: never a blank page.
  if (status === 'loading') return <Screen fullBleed eyebrow="A Player Mode" title="Opening your APM…"><LoadingState label="Opening your APM" /></Screen>;
  if (status !== 'signed_in') return <Redirect href="/welcome" />;

  return (
    <Tabs
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.inkMuted,
        // Room for the icon pill and a label with descenders, above the home indicator.
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.line, height: 62 + labelGrowth + insets.bottom, paddingTop: 6 },
        tabBarLabel: ({ color, children }) => <TabLabel color={color}>{children}</TabLabel>,
        tabBarIcon: ({ focused }) => <TabIcon icon={TAB_ICONS[route.name] ?? 'circle'} focused={focused} />,
        sceneStyle: { backgroundColor: colors.bg },
      })}
    >
      <Tabs.Screen name="today" options={{ title: 'Today', tabBarAccessibilityLabel: 'Today' }} />
      <Tabs.Screen name="radar" options={{ title: 'Radar', tabBarAccessibilityLabel: 'Radar' }} />
      <Tabs.Screen name="goals" options={{ title: 'Goals', tabBarAccessibilityLabel: 'Goals' }} />
      <Tabs.Screen name="apm" options={{ title: 'Coach', tabBarAccessibilityLabel: 'Coach' }} />
    </Tabs>
  );
}
