import { router, useLocalSearchParams } from 'expo-router';
import { AccountPanel } from '../src/components/intake/AccountPanel';
import { Screen } from '../src/components/ui';

/** "I already have an account": straight to Today, or to the next unanswered question if setup is unfinished. */
export default function AccountScreen() {
  // Only the one word the plan screen's guard sends is honoured: never a path read from the link.
  const { next } = useLocalSearchParams<{ next?: string }>();
  return (
    <Screen fullBleed>
      <AccountPanel
        title="Welcome back"
        sub="Sign in the way you saved your plan. No passwords."
        onDone={() => router.replace(next === 'plan' ? '/settings/plan' : '/')}
        onLater={() => (router.canGoBack() ? router.back() : router.replace('/welcome'))}
        laterLabel="Back"
      />
    </Screen>
  );
}
