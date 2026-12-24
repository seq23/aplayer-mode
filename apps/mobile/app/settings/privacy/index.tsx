import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { router } from 'expo-router';
import { fetchMailForwarding } from '../../../src/api/apmApi';
import { useSession } from '../../../src/state/session';
import {
  Body,
  Card,
  CardTitle,
  Fill,
  Icon,
  ListRow,
  Row,
  Screen,
  SectionTitle,
  type IconName,
} from '../../../src/components/ui';

const destinations = [
  {
    title: 'Your Data',
    detail: 'See what APM knows, where it came from and what you can correct.',
    href: '/settings/privacy/data' as const,
    icon: 'database' as IconName,
  },
  {
    title: 'How APM Uses AI',
    detail: 'What AI sees, what it never sees, and why.',
    href: '/settings/privacy/how-ai-works' as const,
    icon: 'cpu' as IconName,
  },
  {
    title: 'AI Providers',
    detail: 'Which AI services APM may use, and their privacy terms.',
    href: '/settings/privacy/providers' as const,
    icon: 'server' as IconName,
  },
  {
    title: 'Connections',
    detail: 'See what external accounts are connected and exactly what APM can access.',
    href: '/settings/privacy/connections' as const,
    icon: 'link' as IconName,
  },
  {
    title: 'Permissions & Autonomy',
    detail: 'Control how much authority APM has in each domain.',
    href: '/settings/privacy/autonomy' as const,
    icon: 'sliders' as IconName,
  },
  {
    title: 'APM Activity',
    detail: 'See what APM noticed, changed, prepared or executed.',
    href: '/settings/privacy/activity' as const,
    icon: 'activity' as IconName,
  },
  {
    title: 'Consumer health data',
    detail: 'Give or withdraw consent for the health information APM uses, and read the health data policy.',
    href: '/settings/privacy/health-data' as const,
    icon: 'heart' as IconName,
  },
  {
    title: 'Export & Delete',
    detail: 'Export your APM data or start account/data deletion.',
    href: '/settings/privacy/export-delete' as const,
    icon: 'download' as IconName,
  },
] as const;

/** The forwarding row is web only, and shows only while the server offers it or the member has it on. */
function ForwardingRow() {
  const { accessToken } = useSession();
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    fetchMailForwarding(accessToken ?? '').then((state) => setShown(state.available || state.on)).catch(() => setShown(false));
  }, [accessToken]);
  if (!shown) return null;
  return (
    <ListRow title="Forward an email to APM" detail="Your private address for emails you choose to forward, and how to turn it off." icon="mail" accessibilityLabel="Open Forward an email to APM" onPress={() => router.push('/settings/privacy/forwarding')} />
  );
}

export default function PrivacyCenterScreen() {
  return (
    <Screen
      title="Your life is yours."
      subtitle="Plain-language controls for what APM knows, how AI processes it, and what APM is allowed to do."
    >
      <Card tone="accent">
        <CardTitle>APM learns you. Public AI models do not.</CardTitle>
        <Row gap="xs"><Icon name="check" size={16} tone="accent" /><Fill><Body>Your data is never sold.</Body></Fill></Row>
        <Row gap="xs"><Icon name="check" size={16} tone="accent" /><Fill><Body>Your private life never trains a public AI model.</Body></Fill></Row>
        <Row gap="xs"><Icon name="check" size={16} tone="accent" /><Fill><Body>What APM learns about you is stored only in your own account.</Body></Fill></Row>
      </Card>

      <SectionTitle>Understand & control APM</SectionTitle>
      {destinations.map((item) => (
        <ListRow key={item.title} title={item.title} detail={item.detail} icon={item.icon} accessibilityLabel={`Open ${item.title}`} onPress={() => router.push(item.href)} />
      ))}
      <ForwardingRow />
    </Screen>
  );
}
