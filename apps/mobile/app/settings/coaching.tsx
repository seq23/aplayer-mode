import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import type { CoachingInterviewContext } from '@apm/domain';
import { INTERVIEW_FIELDS, interviewStateKey, interviewValueKey, type AnswerValue } from '@apm/planning';
import { fetchTodayState, saveCoachingInterview } from '../../src/api/apmApi';
import { errorStatus, plainError } from '../../src/api/errors';
import { CoachingInterview } from '../../src/components/intake/CoachingInterview';
import { ErrorState, LoadingState, Screen } from '../../src/components/ui';
import { useIntake } from '../../src/intake/store';
import { useSession } from '../../src/state/session';
import { TryAgain, useTryAgain } from '../../src/components/tryAgain';

const editKey = (key: string) => key.replace(/^_ci_/, '_ce_');

export default function CoachingSettings() {
  const { accessToken } = useSession();
  const { draft, patch, flush } = useIntake();
  const [saved, setSaved] = useState<{ context: CoachingInterviewContext | null; games: string[]; business: boolean }>();
  const [failure, setFailure] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const retry = useTryAgain(Boolean(saved));
  const exit = () => router.canGoBack() ? router.back() : router.replace('/settings');

  useEffect(() => {
    if (!accessToken) return;
    let active = true;
    void fetchTodayState(accessToken).then(({ graph }) => {
      if (!active) return;
      const games = graph.personalOS?.intakeProfile?.games ?? [];
      setSaved({ context: graph.coachingInterview ?? null, games, business: graph.coachingInterview?.business
        ?? (games.includes('founder') || graph.personalOS?.intakeProfile?.ownership === true) });
    }).catch((error: unknown) => {
      if (active) setFailure(plainError(error, 'Could not load your coaching context.'));
    });
    return () => { active = false; };
  }, [accessToken, attempt]);

  if (!accessToken) return <Screen title="Coaching context"><ErrorState message="Sign in to edit your coaching context." /></Screen>;
  if (!saved) return <Screen title="Coaching context">
    {failure ? <ErrorState message={failure} action={<TryAgain retry={retry} variant="secondary" icon="refresh-cw" onPress={() => { setFailure(undefined); setAttempt(attempt + 1); }} />} /> : <LoadingState label="Loading your coaching context…" />}
  </Screen>;

  const answers: Record<string, AnswerValue> = { games: saved.games };
  const base = JSON.stringify(saved.context);
  // Resumed edits are tied to the confirmed snapshot they started from.
  const resumable = draft.answers._ce_base === base;
  for (const field of INTERVIEW_FIELDS) {
    const stateKey = interviewStateKey(field);
    const valueKey = interviewValueKey(field);
    const draftState = resumable ? draft.answers[editKey(stateKey)] : undefined;
    const draftValue = resumable ? draft.answers[editKey(valueKey)] : undefined;
    if (draftState) {
      answers[stateKey] = draftState;
      answers[valueKey] = draftValue ?? '';
    } else if (saved.context) {
      answers[stateKey] = saved.context.fields[field] ? 'answered' : 'skipped';
      answers[valueKey] = saved.context.fields[field] ?? '';
    }
  }
  const updateDraft = (values: Record<string, AnswerValue>) => patch({
    _ce_base: base,
    ...(!resumable ? Object.fromEntries(INTERVIEW_FIELDS.flatMap((field) => [
      [editKey(interviewStateKey(field)), ''], [editKey(interviewValueKey(field)), ''],
    ])) : {}),
    ...Object.fromEntries(Object.entries(values).map(([key, value]) => [editKey(key), value])),
  });

  return <CoachingInterview
    answers={answers}
    business={saved.business}
    patch={updateDraft}
    editing
    onConfirm={async (context) => {
      try { await saveCoachingInterview(context, saved.context, accessToken); }
      catch (error) {
        if (errorStatus(error) !== 409) throw error;
        setSaved(undefined);
        setFailure('Your context changed on another device. Load the latest version to continue.');
        return;
      }
      patch({ _ce_base: '', ...Object.fromEntries(INTERVIEW_FIELDS.flatMap((field) => [
        [editKey(interviewStateKey(field)), ''], [editKey(interviewValueKey(field)), ''],
      ])) });
      await flush();
      exit();
    }}
    onPause={async () => { await flush(); exit(); }}
  />;
}
