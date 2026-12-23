import { router, useLocalSearchParams } from 'expo-router';
import { AgeGateView } from '../src/components/consent/ConsentViews';

/**
 * Step one of "Start": 18+ before anything is asked or any session exists. From "Join the
 * Founding 100" (next=join) it returns to the checkout; the health-data choice comes after
 * payment, before the setup questions.
 */
export default function AgeScreen() {
  const { next, plan } = useLocalSearchParams<{ next?: string; plan?: string }>();
  const join = () => router.replace(plan === undefined ? '/join' : { pathname: '/join', params: { plan } });
  return <AgeGateView onConfirmed={() => (next === 'join' ? join() : router.replace('/health-consent'))} />;
}
