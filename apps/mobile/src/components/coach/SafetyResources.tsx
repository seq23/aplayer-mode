import { View } from 'react-native';
import { externalUrl, openExternal } from '../../links/external';
import { resourceButton } from '../../links/resourceButton';
import { Body, Button, CardTitle, uiStyles } from '../ui';
import { CrisisLineButtons } from './CrisisLineButtons';

type ResourceAction = { kind: 'call' | 'text' | 'url'; value: string };

/** One safety action as a button: a real tel:, sms: or web link on the web build, one tap on the phone. */
export function ResourceActionButton({ action }: { action: ResourceAction }) {
  const button = resourceButton(action);
  if (!button) return null;
  return <Button label={button.label} variant="secondary" webHref={externalUrl(button.target)} onPress={() => void openExternal(button.target)} />;
}

/**
 * The help on a safety stop, the same on every screen that can raise one: Call 988 and Text 988
 * first, then each resource the screen returned with its own button.
 */
export function SafetyResources({ level, resources }: { level: string; resources: ReadonlyArray<{ label: string; detail: string; action?: ResourceAction }> }) {
  return (
    <>
      <CrisisLineButtons urgent={level === 'crisis'} />
      {resources.map((resource) => (
        <View key={resource.label} style={uiStyles.stackSm}>
          <CardTitle>{resource.label}</CardTitle>
          <Body>{resource.detail}</Body>
          {resource.action ? <ResourceActionButton action={resource.action} /> : null}
        </View>
      ))}
    </>
  );
}
