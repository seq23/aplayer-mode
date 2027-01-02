import { router } from 'expo-router';
import {
  Body,
  Button,
  Card,
  CardTitle,
  Flow,
  ListItem,
  Screen,
  SectionTitle,
} from '../../../src/components/ui';

export default function HowAiWorksScreen() {
  return (
    <Screen
      title="AI helps think. Your account holds your life."
      subtitle="APM does not send everything it knows to an AI model every time."
    >
      <Card tone="accent">
        <Flow
          steps={[
            'Your private account',
            'APM picks only what this task needs',
            'A privacy check decides what may leave',
            'An approved AI model answers',
            'APM checks the answer',
            'Your APM experience updates',
          ]}
        />
      </Card>

      <SectionTitle>What APM is designed to do</SectionTitle>
      <Card>
        <ListItem title="Plain code first" detail="Dates, clashes and counts are worked out by APM itself. No AI model needed." />
        <ListItem title="Share the least" detail="An AI task gets only what it needs, never everything APM knows about you." />
        <ListItem title="Privacy decides first" detail="A model is used only if its privacy terms allow it; then reliability, quality and cost." />
        <ListItem title="Check every answer" detail="An AI answer is not trusted until APM has checked it." />
      </Card>

      <SectionTitle>Which features use AI</SectionTitle>
      <Card>
        <ListItem title="Coaching replies" detail="An approved AI model may word a coaching reply. Under each reply APM says whether a model was involved." />
        <ListItem title="Under-18 check" detail="We also use an AI model to check whether you have told your coach you are under 18: it may read a message you typed or, after a live call, the words you and your coach said, and sentences our software recognises as being about health, money, ID numbers or a child's care are left out before anything is sent." />
        <ListItem title="Subscription alerts" detail="On Executive Suite and Autopilot, an approved AI model reads subscription notices in Outlook Mail to spot a price rise or an unused plan." />
        <ListItem title="Forwarded email" detail="An email you choose to forward is read by an approved AI model, after you agree, to find requests, deadlines and subscription notices." />
      </Card>
      <Card>
        <CardTitle>No AI model</CardTitle>
        <Body>Your setup plan, today’s plan, the Radar, dates, clashes, counts, reminders, the built-in coaching steps and Autopilot’s rules are worked out by APM’s own code.</Body>
      </Card>

      <Card>
        <CardTitle>Learning is not model training.</CardTitle>
        <Body>
          What you tell APM, such as preferring workouts before noon, is stored privately in your account. It is never used to train a public AI model.
        </Body>
      </Card>

      <Button label="See current AI providers" onPress={() => router.push('/settings/privacy/providers')} />
    </Screen>
  );
}
