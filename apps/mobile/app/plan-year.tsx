// Plan your year (her ask 11 Dec 2026: "this should be able to happen any time a client wants").
// An executive-coach session, one question per screen: an honest look back, up to three goals
// (quarter milestones, a tiny daily habit, weekly focus blocks), the real hours a week, five
// if-then plans, then one page in the member's own words. The steps and the save live in
// src/yearPlan/flow.ts; the server re-checks every rule (POST /v1/year-plan).
import { useCallback, useEffect, useRef, useState } from 'react';
import { Share, View } from 'react-native';
import { router } from 'expo-router';
import * as Crypto from 'expo-crypto';
import type { AreaKey } from '@apm/domain';
import { BLOCKERS_QUESTION, buildOnePagePlan, LOOK_BACK_QUESTIONS, OBSTACLES, obstacleByKey, onePagePlanText, quarterWindows, type OnePagePlan } from '@apm/planning';
import type { Weekday } from '@apm/planning';
import { COACH_AI_DISCLOSURE_LINE } from '@apm/policy';
import {
  Body,
  Button,
  Card,
  CardTitle,
  Chip,
  ChoiceRow,
  Divider,
  ErrorState,
  Fill,
  KeyValue,
  Label,
  LinkButton,
  LoadingState,
  Muted,
  ProgressBar,
  QuestionTitle,
  Reason,
  Row,
  Screen,
  Stepper,
  TextField,
  uiStyles,
} from '../src/components/ui';
import { fetchYearPlan, saveYearPlan, type StoredYearPlanView } from '../src/api/apmApi';
import { plainError } from '../src/api/errors';
import { useLifeGraph } from '../src/state/lifeGraph';
import { useSession } from '../src/state/session';
import { keepDraft, readDraft } from '../src/state/keptCopy';
import * as haptics from '../src/haptics';
import { AREA_OPTIONS, areaDisplay } from '../src/content/areas';
import { shortDate } from '../src/content/words';
import {
  emptyDraft,
  emptyGoal,
  goalArea,
  ifThenObstacles,
  neededHours,
  saveYearPlanOnce,
  stepProblem,
  stepsFor,
  toPlanInput,
  toRequest,
  type GoalDraft,
  type Step,
  type YearPlanDraft,
} from '../src/yearPlan/flow';
import { TryAgain, useTryAgain } from '../src/components/tryAgain';

const WEEKDAYS: Array<{ id: Weekday; label: string }> = [
  { id: 1, label: 'Mon' }, { id: 2, label: 'Tue' }, { id: 3, label: 'Wed' }, { id: 4, label: 'Thu' }, { id: 5, label: 'Fri' }, { id: 6, label: 'Sat' }, { id: 0, label: 'Sun' },
];
const HABIT_MINUTES = [2, 5, 10].map((m) => ({ id: m, label: `${m} min` }));
const BLOCK_MINUTES = [30, 45, 60, 90, 120].map((m) => ({ id: m, label: `${m} min` }));

/** The one page the session ends on: only the member's own words, laid out to keep. */
function OnePage({ plan }: { plan: OnePagePlan }) {
  return (
    <View style={uiStyles.stack}>
      <Card tone="feature">
        <Label tone="accent">{`${shortDate(plan.startDate)} to ${shortDate(plan.endDate)}`}</Label>
        <QuestionTitle>{plan.title}</QuestionTitle>
        {plan.lookBack.map((row) => <KeyValue key={row.question} label={row.question} value={row.answer} />)}
      </Card>
      {plan.goals.map((goal, i) => (
        <Card key={goal.title}>
          <Label tone="accent">{`Goal ${i + 1} · ${areaDisplay(goal.area)}`}</Label>
          <CardTitle>{goal.title}</CardTitle>
          {goal.why ? <Body muted>{goal.why}</Body> : null}
          {goal.quarters.map((q) => <KeyValue key={q.index} label={`${q.label} · to ${shortDate(q.endDate)}`} value={q.milestone} />)}
          <Divider />
          <KeyValue label="Every day" value={goal.habit} />
          <KeyValue label="Every week" value={goal.weekly} />
        </Card>
      ))}
      <Card>
        <Label>Your weekly rhythm</Label>
        <Body>{`${plan.rhythm.needed} a week of the ${plan.rhythm.hoursPerWeek} h you have. Debrief every ${plan.rhythm.reviewDay}.`}</Body>
        <Label>When it gets hard</Label>
        {plan.ifThens.map((it) => <Body key={it.when}>{`If ${it.when}, then ${it.then}.`}</Body>)}
      </Card>
      <Muted>{plan.closing}</Muted>
    </View>
  );
}

export default function PlanYearScreen() {
  const { accessToken, user } = useSession();
  const owner = user?.id;
  const { todayLoop, coachAccess, perform } = useLifeGraph();
  const startDate = todayLoop?.date ?? new Date().toISOString().slice(0, 10);
  const [loaded, setLoaded] = useState<'loading' | 'ready' | 'failed'>('loading');
  const retry = useTryAgain(loaded === 'ready');
  const [stored, setStored] = useState<StoredYearPlanView | null>(null);
  const [inSession, setInSession] = useState(false);
  const [draft, setDraftState] = useState<YearPlanDraft>(emptyDraft);
  const [index, setIndex] = useState(0);
  const [choosingArea, setChoosingArea] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string>();
  const [problems, setProblems] = useState<string[]>([]);
  const [patience, setPatience] = useState<string>();
  // One id per save: a retry of the same plan re-sends it, so the server never creates the goals twice.
  const requestId = useRef<string | undefined>(undefined);
  const setDraft = (next: (d: YearPlanDraft) => YearPlanDraft) => { requestId.current = undefined; setPatience(undefined); setProblems([]); setDraftState(next); };

  const load = useCallback(async () => {
    // Signed out there is nothing saved to read (saving asks for a sign-in); that is not a failed read.
    if (!accessToken) { setStored(null); setLoaded('ready'); return; }
    setLoaded('loading');
    try { setStored(await fetchYearPlan(accessToken)); setLoaded('ready'); }
    catch { setLoaded('failed'); }
  }, [accessToken]);
  useEffect(() => { void load(); }, [load]);

  // The session is 25 minutes of typing: every answer is on the phone until the server has the plan.
  useEffect(() => {
    if (!inSession) return;
    const words = [...Object.values(draft.lookBack), ...draft.goals.flatMap((g) => [g.title, g.why, ...g.milestones, g.habitTitle])].filter((w) => w.trim()).join('\n');
    keepDraft(owner, 'plan-year', words ? { draft, index } : undefined, { label: 'Your 12 month plan', words });
  }, [inSession, draft, index, owner]);
  const unfinished = readDraft<{ draft: YearPlanDraft; index: number }>(owner, 'plan-year');

  const steps = stepsFor(draft);
  const step: Step = steps[Math.min(index, steps.length - 1)]!;
  const problem = stepProblem(step, draft);
  const updateGoal = (goal: number, change: Partial<GoalDraft>) => setDraft((d) => ({ ...d, goals: d.goals.map((g, i) => (i === goal ? { ...g, ...change } : g)) }));
  const go = (delta: number) => { setChoosingArea(false); setSaveError(undefined); setIndex((i) => Math.max(0, Math.min(steps.length - 1, i + delta))); };

  const save = async (confirmPivot: boolean) => {
    if (saving || problem) return;
    requestId.current ??= Crypto.randomUUID();
    setSaving(true); setSaveError(undefined); setProblems([]);
    try {
      const outcome = await saveYearPlanOnce(toRequest(draft, requestId.current, confirmPivot), (body) => perform((token) => saveYearPlan(body, token)));
      if (outcome.kind === 'patience') setPatience(outcome.message);
      else if (outcome.kind === 'refused') setProblems(outcome.problems);
      else { keepDraft(owner, 'plan-year', undefined, { label: '', words: '' }); setStored(outcome.response.yearPlan); setInSession(false); setPatience(undefined); requestId.current = undefined; haptics.success(); }
    } catch (cause) {
      haptics.error();
      setSaveError(plainError(cause, 'Your plan was not saved. Your answers are still here; try again.'));
    } finally { setSaving(false); }
  };

  const startSession = () => { setDraftState(unfinished?.draft ?? emptyDraft()); setIndex(unfinished?.index ?? 0); setInSession(true); setPatience(undefined); setProblems([]); setSaveError(undefined); requestId.current = undefined; };

  if (!inSession) {
    if (loaded === 'loading') return <Screen><LoadingState label="Opening your plan…" /></Screen>;
    if (stored) {
      return (
        <Screen title="Your one page." subtitle="Quarter 1 is already running in Today, one small step a day.">
          <OnePage plan={stored.onePage} />
          <Button label="Share my plan" icon="share" variant="secondary" onPress={() => void Share.share({ message: onePagePlanText(stored.onePage) })} />
          <Button label="Open Today" onPress={() => router.navigate('/(tabs)/today')} />
          <LinkButton label={unfinished ? 'Carry on with your new plan' : 'Plan a new 12 months'} onPress={startSession} />
        </Screen>
      );
    }
    return (
      <Screen title="Plan your next 12 months." subtitle="A session with your executive coach, any month you like. About 25 minutes.">
        {loaded === 'failed' ? <ErrorState message="Your saved plan could not be opened right now, so it is not shown here." action={<TryAgain retry={retry} variant="secondary" icon="refresh-cw" onPress={load} />} /> : null}
        <Card tone="feature">
          <Body>An honest look back at the last 12 months. Then up to three goals, each with a milestone for every quarter, a small daily habit and focus blocks on the days you pick. You leave with one page in your own words, and quarter 1 starts in Today.</Body>
          <Button label={unfinished ? 'Carry on where you left off' : 'Start the session'} large onPress={startSession} />
          {coachAccess?.liveCalls ? <Button label="Talk it through with your coach on a call" icon="phone" variant="secondary" onPress={() => router.navigate({ pathname: '/(tabs)/apm', params: { call: 'plan_year' } })} /> : null}
        </Card>
        <Muted>{COACH_AI_DISCLOSURE_LINE}</Muted>
      </Screen>
    );
  }

  const quarters = quarterWindows(startDate);
  const goal = 'goal' in step ? draft.goals[step.goal]! : undefined;
  const isReview = step.kind === 'review';
  const nextLabel = isReview ? (saving ? 'Saving…' : 'Save my plan')
    : step.kind === 'intro' ? 'Begin'
    : step.kind === 'moreGoals' ? 'No, that is my plan'
    : step.kind === 'lookBack' && !draft.lookBack[step.key].trim() && !problem ? 'Skip'
    : 'Next';

  let body: React.ReactNode = null;
  switch (step.kind) {
    case 'intro':
      body = (
        <>
          <QuestionTitle>First, an honest look back.</QuestionTitle>
          <Body>Four short questions about the last 12 months. Answer in a line or two; nobody grades this. Your answers stay in your plan.</Body>
          <Muted>{COACH_AI_DISCLOSURE_LINE}</Muted>
        </>
      );
      break;
    case 'lookBack': {
      const q = LOOK_BACK_QUESTIONS.find((x) => x.key === step.key)!;
      body = (
        <>
          <QuestionTitle>{q.text}</QuestionTitle>
          <TextField accessibilityLabel={q.text} value={draft.lookBack[step.key]} onChangeText={(v) => setDraft((d) => ({ ...d, lookBack: { ...d.lookBack, [step.key]: v.slice(0, 1000) } }))} placeholder={q.placeholder} multiline />
        </>
      );
      break;
    }
    case 'blockers':
      body = (
        <>
          <QuestionTitle>{BLOCKERS_QUESTION}</QuestionTitle>
          <View style={uiStyles.stackSm}>
            {OBSTACLES.map((o) => (
              <Chip key={o.key} label={o.label} selected={draft.blockers.includes(o.key)} onPress={() => setDraft((d) => ({ ...d, blockers: d.blockers.includes(o.key) ? d.blockers.filter((k) => k !== o.key) : [...d.blockers, o.key] }))} />
            ))}
          </View>
          <Muted>Your plan answers the ones you tap with an if-then of its own.</Muted>
        </>
      );
      break;
    case 'goalTitle': {
      const area = goalArea(goal!);
      body = (
        <>
          <Label tone="accent">{`Goal ${step.goal + 1} of up to 3`}</Label>
          <QuestionTitle>{step.goal === 0 ? 'What is the first goal for the next 12 months?' : `What is goal ${step.goal + 1}?`}</QuestionTitle>
          {step.goal === 0 && draft.lookBack.future.trim() ? <Body muted>{`You said: “${draft.lookBack.future.trim()}”`}</Body> : null}
          <TextField label="The goal" value={goal!.title} onChangeText={(v) => updateGoal(step.goal, { title: v.slice(0, 300) })} placeholder="e.g. Grow the business to $40k a month" />
          {goal!.title.trim().length >= 3 ? <Body muted>{`APM files this under ${areaDisplay(area)}.`}</Body> : null}
          {choosingArea ? <ChoiceRow<AreaKey> options={AREA_OPTIONS} value={area} onChange={(next) => { updateGoal(step.goal, { area: next }); setChoosingArea(false); }} />
            : goal!.title.trim().length >= 3 ? <LinkButton label="Change the area" onPress={() => setChoosingArea(true)} /> : null}
          <TextField label="Why it matters (optional)" value={goal!.why} onChangeText={(v) => updateGoal(step.goal, { why: v.slice(0, 300) })} placeholder="The reason you will remember in month 7" />
          {step.goal > 0 ? <LinkButton label="Remove this goal" muted onPress={() => { setDraft((d) => ({ ...d, goals: d.goals.filter((_, i) => i !== step.goal) })); go(-1); }} /> : null}
        </>
      );
      break;
    }
    case 'goalMilestones':
      body = (
        <>
          <Label tone="accent">{`Goal ${step.goal + 1} · ${goal!.title.trim()}`}</Label>
          <QuestionTitle>Where is this goal at the end of each quarter?</QuestionTitle>
          <Muted>One line each. Quarter 4 is the goal done.</Muted>
          {quarters.map((q, i) => (
            <TextField key={q.index} label={q.label} value={goal!.milestones[i]!} onChangeText={(v) => updateGoal(step.goal, { milestones: goal!.milestones.map((m, j) => (j === i ? v.slice(0, 200) : m)) as GoalDraft['milestones'] })} placeholder={`What is true by ${shortDate(q.endDate)}`} />
          ))}
        </>
      );
      break;
    case 'goalHabit':
      body = (
        <>
          <Label tone="accent">{`Goal ${step.goal + 1} · ${goal!.title.trim()}`}</Label>
          <QuestionTitle>What is the smallest thing you can do for it every day?</QuestionTitle>
          <Muted>Ten minutes at most. On your worst day, this alone keeps the goal alive.</Muted>
          <TextField label="Daily habit" value={goal!.habitTitle} onChangeText={(v) => updateGoal(step.goal, { habitTitle: v.slice(0, 120) })} placeholder="e.g. Write 3 sentences of the pitch" />
          <ChoiceRow options={HABIT_MINUTES} value={goal!.habitMinutes} onChange={(m) => updateGoal(step.goal, { habitMinutes: m })} />
        </>
      );
      break;
    case 'goalBlocks':
      body = (
        <>
          <Label tone="accent">{`Goal ${step.goal + 1} · ${goal!.title.trim()}`}</Label>
          <QuestionTitle>Which days does it get real focus time?</QuestionTitle>
          <Muted>Pick the days. No days means the daily habit carries it.</Muted>
          <Row wrap gap="xs">
            {WEEKDAYS.map((d) => <Chip key={d.id} label={d.label} selected={goal!.blockDays.includes(d.id)} onPress={() => updateGoal(step.goal, { blockDays: goal!.blockDays.includes(d.id) ? goal!.blockDays.filter((x) => x !== d.id) : [...goal!.blockDays, d.id] })} />)}
          </Row>
          {goal!.blockDays.length ? (
            <>
              <Label>How long is each block?</Label>
              <ChoiceRow options={BLOCK_MINUTES} value={goal!.blockMinutes} onChange={(m) => updateGoal(step.goal, { blockMinutes: m })} />
            </>
          ) : null}
        </>
      );
      break;
    case 'moreGoals':
      body = (
        <>
          <QuestionTitle>Add another goal?</QuestionTitle>
          <Body>{`You have ${draft.goals.length}. Three is the most that gets done well in a year; one done well beats three half done.`}</Body>
          <Button label={`Add goal ${draft.goals.length + 1}`} variant="secondary" onPress={() => setDraft((d) => ({ ...d, goals: [...d.goals, emptyGoal()] }))} />
        </>
      );
      break;
    case 'rhythm':
      body = (
        <>
          <QuestionTitle>How many hours a week do you really have for these goals?</QuestionTitle>
          <Stepper value={`${draft.hoursPerWeek} h a week`} label="Hours a week" onMinus={() => setDraft((d) => ({ ...d, hoursPerWeek: Math.max(1, d.hoursPerWeek - 1) }))} onPlus={() => setDraft((d) => ({ ...d, hoursPerWeek: Math.min(80, d.hoursPerWeek + 1) }))} minusLabel="One hour less" plusLabel="One hour more" />
          <Body>{`Your habits and focus blocks need ${neededHours(draft)} a week.`}</Body>
          <Label>Which day do you review the week?</Label>
          <ChoiceRow options={WEEKDAYS} value={draft.reviewDay} onChange={(day) => setDraft((d) => ({ ...d, reviewDay: day }))} />
        </>
      );
      break;
    case 'ifThens':
      body = (
        <>
          <QuestionTitle>When it gets hard, what will you do?</QuestionTitle>
          <Muted>Your five likeliest obstacles, starting with the ones you tapped. Change any line so it sounds like you.</Muted>
          {ifThenObstacles(draft).map((key) => (
            <TextField key={key} label={`If ${obstacleByKey(key).when}, then…`} value={draft.ifThens[key] ?? obstacleByKey(key).then} onChangeText={(v) => setDraft((d) => ({ ...d, ifThens: { ...d.ifThens, [key]: v.slice(0, 200) } }))} multiline />
          ))}
        </>
      );
      break;
    case 'review':
      body = (
        <>
          <QuestionTitle>Here is your page. Save it to start quarter 1.</QuestionTitle>
          {!problem ? <OnePage plan={buildOnePagePlan(toPlanInput(draft), startDate)} /> : null}
          {patience ? (
            <Card tone="warning">
              <CardTitle>Strategic Patience is on.</CardTitle>
              <Body>{patience}</Body>
              <Button label={saving ? 'Saving…' : 'Save it as my declared choice'} busy={saving} onPress={() => void save(true)} />
            </Card>
          ) : null}
          {problems.map((p) => <Reason key={p}>{p}</Reason>)}
        </>
      );
      break;
  }

  return (
    <Screen
      top={<ProgressBar done={index} total={steps.length - 1} label={`Plan your year: step ${index + 1} of ${steps.length}`} />}
      footer={(
        <>
          {problem && step.kind !== 'intro' ? <Reason>{problem}</Reason> : null}
          {saveError ? <Reason>{saveError}</Reason> : null}
          <Row gap="sm">
            <Fill><Button label={index === 0 ? 'Cancel' : 'Back'} variant="secondary" large onPress={() => (index === 0 ? setInSession(false) : go(-1))} /></Fill>
            <Fill weight={2}><Button label={nextLabel} large disabled={Boolean(problem) || (isReview && Boolean(patience))} busy={isReview && saving} onPress={() => (isReview ? void save(false) : go(1))} /></Fill>
          </Row>
        </>
      )}
    >
      {body}
    </Screen>
  );
}
