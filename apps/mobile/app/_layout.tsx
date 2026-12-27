import { useState } from 'react';
import { Stack, usePathname, type ErrorBoundaryProps } from 'expo-router';
import { useEffect } from 'react';
import { Platform, StatusBar } from 'react-native';
import { applyRobots } from '../src/web/robots';
import { SessionProvider } from '../src/state/session';
import { LifeGraphProvider } from '../src/state/lifeGraph';
import { IntakeProvider } from '../src/intake/store';
import { ConsentProvider } from '../src/state/consent';
import { ConsentGate } from '../src/components/consent/ConsentViews';
import { AccountMenu } from '../src/components/AccountMenu';
import { OfflineGate } from '../src/components/OfflineGate';
import { ErrorState, Screen } from '../src/components/ui';
import * as WebBrowser from 'expo-web-browser';

// Web: completes the Google sign-in popup (no-op on native).
WebBrowser.maybeCompleteAuthSession();
import { ThemeProvider, useTheme } from '../src/theme';
import { noteAppOpened } from '../src/askForRating';
import { capturePartnerRef } from '../src/billing/partnerRef';
import { TryAgain, TRY_AGAIN_SHOWN_MS, useTryAgain } from '../src/components/tryAgain';

// Website: keep a partner link's code before any screen can redirect the address away (docs/43).
capturePartnerRef();

// A screen that throws again brings up a fresh copy of the page below, so the tap is remembered here.
let crashRetriedAt = 0;

/** Any screen that throws lands here, never on a blank page. It reads nothing saved: that may be what broke. */
export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  const [tried] = useState(() => Date.now() - crashRetriedAt < 3_000);
  const shown = useTryAgain(false);
  // Redrawing swaps this whole screen, so the button shows it is working first and the screen is redrawn after.
  const again = {
    tried: tried || shown.tried,
    trying: shown.trying,
    run: (attempt: () => unknown) => shown.run(() => new Promise((done) => setTimeout(done, TRY_AGAIN_SHOWN_MS)).then(() => { crashRetriedAt = Date.now(); return attempt(); })),
  };
  return (
    <Screen title="Something went wrong" fullBleed>
      <ErrorState message="This screen did not open. Try again; if it keeps happening, close the app and open it again." action={<TryAgain retry={again} still="We tried again and it still did not open." variant="secondary" icon="refresh-cw" onPress={retry} />} />
    </Screen>
  );
}

export default function RootLayout() {
  return (
    <ThemeProvider>
      <SessionProvider>
        <LifeGraphProvider>
          <IntakeProvider>
            <ConsentProvider>
              <ThemedStack />
            </ConsentProvider>
            {/* Over everything above: the sign-in could not be checked, which is not the same as signed out. */}
            <OfflineGate />
          </IntakeProvider>
        </LifeGraphProvider>
      </SessionProvider>
    </ThemeProvider>
  );
}

/** The navigator in the current scheme: Stone header and content, Ink title in Outfit, no shadow. */
function ThemedStack() {
  const { colors, scheme, type } = useTheme();
  // Web: only the front door is indexable; sign-up, account, billing and signed-in routes get noindex.
  const pathname = usePathname();
  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') applyRobots(pathname, document as never);
  }, [pathname]);
  // The rating ask waits a day from the first open (src/ratingPrompt.ts); never asks on app open.
  useEffect(() => {
    void noteAppOpened();
  }, []);
  const { maxFontSizeMultiplier: _scale, ...titleFont } = type.cardTitle;
  return (
    <>
        <StatusBar barStyle={scheme === 'dark' ? 'light-content' : 'dark-content'} />
        <Stack
          screenOptions={{
            headerShadowVisible: false,
            headerTintColor: colors.ink,
            headerStyle: { backgroundColor: colors.bg },
            headerTitleStyle: { ...titleFont, color: colors.ink },
            contentStyle: { backgroundColor: colors.bg },
            headerBackButtonDisplayMode: 'minimal',
          }}
        >
          <Stack.Screen name="index" options={{ headerShown: false }} />
          <Stack.Screen name="welcome" options={{ headerShown: false }} />
          {/* 18+ and the health-data choice come before the setup questions (server migration 0093). */}
          <Stack.Screen name="age" options={{ headerShown: false }} />
          <Stack.Screen name="join" options={{ headerShown: false }} />
          <Stack.Screen name="health-consent" options={{ headerShown: false }} />
          {/* The one setup route: no header, no swipe-back; Android back is handled in-screen (docs/34 §6). */}
          <Stack.Screen name="intake" options={{ headerShown: false, gestureEnabled: false, fullScreenGestureEnabled: false }} />
          <Stack.Screen name="account" options={{ headerShown: false }} />
          <Stack.Screen name="+not-found" options={{ headerShown: false }} />
          <Stack.Screen name="oauth/complete" options={{ headerShown: false }} />
          <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Today' }} />
          <Stack.Screen name="settings/index" options={{ title: 'Settings' }} />
          <Stack.Screen name="settings/coaching" options={{ title: 'Coaching' }} />
          <Stack.Screen name="settings/plan" options={{ title: 'Your plan' }} />
          <Stack.Screen name="settings/life" options={{ title: 'Life areas' }} />
          <Stack.Screen name="settings/autopilot" options={{ title: 'Autopilot' }} />
          <Stack.Screen name="settings/notifications" options={{ title: 'Notifications' }} />
          <Stack.Screen name="settings/privacy/index" options={{ title: 'Privacy & AI' }} />
          <Stack.Screen name="settings/privacy/forwarding" options={{ title: 'Forwarded email' }} />
          <Stack.Screen name="settings/privacy/how-ai-works" options={{ title: 'How APM Uses AI' }} />
          <Stack.Screen name="settings/privacy/providers" options={{ title: 'AI Providers' }} />
          <Stack.Screen name="settings/privacy/data" options={{ title: 'Your Data' }} />
          <Stack.Screen name="settings/privacy/connections" options={{ title: 'Connections' }} />
          <Stack.Screen name="settings/privacy/autonomy" options={{ title: 'Permissions & Autonomy' }} />
          <Stack.Screen name="settings/privacy/activity" options={{ title: 'APM Activity' }} />
          <Stack.Screen name="settings/privacy/export-delete" options={{ title: 'Export & Delete' }} />
          <Stack.Screen name="settings/privacy/health-data" options={{ title: 'Consumer health data' }} />
          <Stack.Screen name="radar/why" options={{ title: 'Why APM saw this' }} />
          {/* Every pushed route has a human title (an unregistered route shows its file name). */}
          <Stack.Screen name="diary" options={{ title: 'Diary' }} />
          <Stack.Screen name="plan-year" options={{ title: 'Plan your year' }} />
          <Stack.Screen name="next-sale" options={{ title: 'Where your next sale comes from' }} />
          <Stack.Screen name="billing/return" options={{ title: 'Your plan' }} />
          <Stack.Screen name="review" options={{ title: 'Weekly debrief' }} />
          <Stack.Screen name="settings/os" options={{ title: 'Change my plan' }} />
        </Stack>
        {/* Top right of every signed-in page: email, plan, Sign out. Under the consent screens. */}
        <AccountMenu />
        <ConsentGate />
    </>
  );
}
