import { useState } from 'react';
import type { CoachingInterviewContext } from '@apm/domain';
import { coachSessionDisclosure } from '@apm/policy';
import {
  INTERVIEW_FIELD_LIMIT, interviewFieldResolved, interviewQuestions, interviewReadback,
  interviewStateKey, interviewValue, interviewValueKey, interviewValueProblem,
  type AnswerValue, type IntakeAnswers, type InterviewField,
} from '@apm/planning';
import { Body, Button, Card, ErrorState, Label, LinkButton, Muted, ProgressBar, Screen, TextField } from '../ui';
import { CrisisLineButtons } from '../coach/CrisisLineButtons';
import { plainError } from '../../api/errors';

export function InterviewDisclosure() {
  return <Card tone="muted">
    <Label>Cindy Mercer · AI coach</Label>
    <Body>{coachSessionDisclosure('standard').text}</Body>
    <CrisisLineButtons />
  </Card>;
}

export function CoachingInterview({ answers, business, patch, onConfirm, onPause, editing = false }: {
  answers: IntakeAnswers;
  business: boolean;
  patch: (values: Record<string, AnswerValue>) => void;
  onConfirm: (context: CoachingInterviewContext) => void | Promise<void>;
  onPause: () => void | Promise<void>;
  editing?: boolean;
}) {
  const [edit, setEdit] = useState<InterviewField>();
  const [notice, setNotice] = useState<string>();
  const questions = interviewQuestions(answers, business);
  const remaining = questions.filter(({ id }) => !interviewFieldResolved(answers, id));
  const question = questions.find(({ id }) => id === edit) ?? remaining[0];
  const state = question ? answers[interviewStateKey(question.id)] : undefined;
  const followUp = state === 'follow_up';
  const raw = question ? answers[interviewValueKey(question.id)] ?? interviewValue(answers, question.id) : undefined;
  const value = typeof raw === 'string' ? raw : '';
  function record(id: InterviewField, text: string, next: 'answered' | 'skipped' | 'follow_up') {
    patch({ [interviewValueKey(id)]: text, [interviewStateKey(id)]: next });
    setNotice(undefined);
    if (next !== 'follow_up') setEdit(undefined);
  }
  return (
    <Screen fullBleed={!editing} title="Your interview with Cindy">
      <InterviewDisclosure />
      <Muted>Keep it about your own plans. Use role labels and leave out names, contact details, payment details and private records.</Muted>
      {notice ? <ErrorState message={notice} /> : null}
      {question ? <>
        <ProgressBar done={questions.length - remaining.length} total={questions.length} label="Interview progress" />
        <Card key={question.id}>
          <Label>{question.label}</Label>
          <Body>{followUp ? question.followUp : question.question}</Body>
          <TextField value={value} accessibilityLabel={question.label} maxLength={INTERVIEW_FIELD_LIMIT} onChangeText={(text) => {
            // Ordinary shorthand drafts survive pause. Recognizable contact/payment patterns are never synced.
            if (text && interviewValueProblem(text) === 'private') {
              setNotice('Leave out contact, payment and other private details.');
              return;
            }
            setNotice(undefined);
            patch({ [interviewValueKey(question.id)]: text, [interviewStateKey(question.id)]: followUp ? 'follow_up' : 'draft' });
          }} />
          <Button label="Continue" onPress={() => {
            const problem = interviewValueProblem(value);
            if (problem === 'private') { setNotice('Leave out contact, payment and other private details.'); return; }
            if (problem === 'unclear') {
              if (followUp) setNotice('Add one concrete detail or choose “I don’t know yet”.');
              else record(question.id, '', 'follow_up');
              return;
            }
            record(question.id, value.trim(), 'answered');
          }} />
          <LinkButton label="I don’t know yet" onPress={() => record(question.id, '', 'skipped')} />
        </Card>
      </> : <>
        <Card tone="accent">
          <Label>What Cindy will remember</Label>
          <Body>Check the details you want Cindy to use in future text coaching.</Body>
          {questions.map(({ id, label }) => <Card key={id}>
            <Label>{label}</Label>
            <Body>{interviewValue(answers, id) ?? 'Skipped'}</Body>
            <LinkButton label={`Edit ${label.toLowerCase()}`} onPress={() => {
              // A new edit has its own single follow-up allowance.
              patch({ [interviewValueKey(id)]: interviewValue(answers, id) ?? '', [interviewStateKey(id)]: 'draft' });
              setEdit(id);
            }} />
          </Card>)}
        </Card>
        <Button label="Confirm coaching context" onPress={async () => {
          try { await onConfirm(interviewReadback(answers, business)); }
          catch (error) { setNotice(plainError(error, 'Your coaching context could not be saved. Try again.')); }
        }} />
      </>}
      <LinkButton label="Finish later" onPress={onPause} />
    </Screen>
  );
}
