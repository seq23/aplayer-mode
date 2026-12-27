import { useRef, useState } from 'react';
import { View } from 'react-native';
import * as Crypto from 'expo-crypto';
import type { LifeGraphSnapshot } from '@apm/domain';
import { coachSessionDisclosure } from '@apm/policy';
import {
  AnswerCard,
  Body,
  Button,
  Card,
  CardTitle,
  ChoiceRow,
  Divider,
  ErrorState,
  Label,
  Muted,
  Pill,
  Row,
  Small,
  TextField,
  uiStyles,
} from '../ui';
import {
  runExecutiveReviewTool,
  saveNextAction,
  type SaveNextActionResponse,
  type ThinkingToolKey,
  type ThinkingToolRequest,
  type ThinkingToolResponse,
  type TodayState,
} from '../../api/apmApi';
import { plainError } from '../../api/errors';
import { externalUrl, openExternal, type ExternalTarget } from '../../links/external';
import { CrisisLineButtons } from './CrisisLineButtons';
import {
  ACTION_MINUTE_CHOICES,
  createSingleFlightGuard,
  saveNextActionOnce,
  THINKING_TOOL_CARDS,
} from './executiveReviewToolsState';
import { useDraft } from '../../state/useDraft';
import { TryAgain, useTryAgain } from '../tryAgain';

interface ExecutiveReviewToolsProps {
  graph: LifeGraphSnapshot;
  accessToken: string;
  onActionSaved: (state: TodayState) => void;
  onOpenToday: () => void;
}

type TargetSelection =
  | { kind: 'goal'; id: string }
  | { kind: 'project'; id: string }
  | { kind: 'decision' };

function safetyTarget(action: { kind: 'call' | 'text' | 'url'; value: string }): ExternalTarget {
  return action.kind === 'url'
    ? { kind: 'web', url: action.value }
    : { kind: action.kind, number: action.value };
}

const NO_WORDS = { decision: '', alternative: '', availableTime: '', stakeholder: '', dependency: '', plannedFor: '', winSummary: '', winEvidence: '', precedingSteps: '', hypothesis: '', repeatableStep: '', outcome: '', knownFact: '', assumption: '', smallestTest: '', evidenceCriteria: '' };

export function ExecutiveReviewTools({
  graph,
  accessToken,
  onActionSaved,
  onOpenToday,
}: ExecutiveReviewToolsProps) {
  const activeGoals = graph.goals.filter((g) => g.status === 'active');
  const activeProjects = graph.projects.filter((p) => p.status === 'active');
  const recordedWins = graph.evidence.slice(0, 6);

  const [openTool, setOpenTool] = useState<ThinkingToolKey | null>(null);
  const [target, setTarget] = useState<TargetSelection>(() =>
    activeGoals[0] ? { kind: 'goal', id: activeGoals[0].id } : { kind: 'decision' },
  );

  // Shared and per-tool inputs. Opening a tool writes nothing on the server; what she types is kept on
  // the phone until the worksheet is built from it.
  const worksheet = useDraft('review-tools', NO_WORDS, 'Review worksheet', (w) => Object.values(w).filter((v) => v.trim()).join('\n'));
  const { decision, alternative, availableTime, stakeholder, dependency, plannedFor, winSummary, winEvidence, precedingSteps, hypothesis, repeatableStep, outcome, knownFact, assumption, smallestTest, evidenceCriteria } = worksheet.value;
  const write = (patch: Partial<typeof NO_WORDS>) => worksheet.type({ ...worksheet.value, ...patch });

  const [evidenceId, setEvidenceId] = useState<string | undefined>(recordedWins[0]?.id);
  const [capturingNewWin, setCapturingNewWin] = useState(recordedWins.length === 0);


  const [running, setRunning] = useState(false);
  const [toolError, setToolError] = useState<string>();
  const [result, setResult] = useState<ThinkingToolResponse>();
  const retryTool = useTryAgain(Boolean(result));

  // Editable action preview state
  const [actionTitle, setActionTitle] = useState('');
  const [actionMinutes, setActionMinutes] = useState<number>(25);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string>();
  const [savedAction, setSavedAction] = useState<SaveNextActionResponse['action']>();

  const requestIdRef = useRef<string | undefined>(undefined);
  const saveGuardRef = useRef(createSingleFlightGuard());

  const resetWorksheet = () => {
    setResult(undefined);
    setToolError(undefined);
    setSaveError(undefined);
    setSavedAction(undefined);
    setActionTitle('');
    setActionMinutes(25);
    requestIdRef.current = undefined;
  };

  const selectTool = (tool: ThinkingToolKey) => {
    if (openTool === tool) {
      setOpenTool(null);
      resetWorksheet();
      return;
    }
    setOpenTool(tool);
    resetWorksheet();
    if (tool === 'reverse_engineer_win') {
      setEvidenceId(recordedWins[0]?.id);
      setCapturingNewWin(recordedWins.length === 0);
    }
  };

  const closeTool = () => {
    setOpenTool(null);
    resetWorksheet();
  };

  const buildPayload = (tool: ThinkingToolKey): ThinkingToolRequest => {
    const base: ThinkingToolRequest = {
      tool,
      ...(target.kind === 'goal' ? { goalId: target.id } : {}),
      ...(target.kind === 'project' ? { projectId: target.id } : {}),
      ...(decision.trim() ? { decision: decision.trim() } : {}),
      ...(plannedFor.trim() ? { plannedFor: plannedFor.trim() } : {}),
    };
    if (tool === 'expert_panel') {
      return {
        ...base,
        ...(alternative.trim() ? { alternative: alternative.trim() } : {}),
        ...(availableTime.trim() ? { availableTime: availableTime.trim() } : {}),
        ...(stakeholder.trim() ? { stakeholder: stakeholder.trim() } : {}),
        ...(dependency.trim() ? { dependency: dependency.trim() } : {}),
      };
    }
    if (tool === 'reverse_engineer_win') {
      return {
        ...base,
        ...(!capturingNewWin && evidenceId ? { evidenceId } : {}),
        ...(winSummary.trim() ? { winSummary: winSummary.trim() } : {}),
        ...(winEvidence.trim() ? { winEvidence: winEvidence.trim() } : {}),
        ...(precedingSteps.trim() ? { precedingSteps: precedingSteps.trim() } : {}),
        ...(hypothesis.trim() ? { hypothesis: hypothesis.trim() } : {}),
        ...(repeatableStep.trim() ? { repeatableStep: repeatableStep.trim() } : {}),
      };
    }
    return {
      ...base,
      ...(outcome.trim() ? { outcome: outcome.trim() } : {}),
      ...(knownFact.trim() ? { knownFact: knownFact.trim() } : {}),
      ...(assumption.trim() ? { assumption: assumption.trim() } : {}),
      ...(smallestTest.trim() ? { smallestTest: smallestTest.trim() } : {}),
      ...(evidenceCriteria.trim() ? { evidenceCriteria: evidenceCriteria.trim() } : {}),
    };
  };

  const runTool = async () => {
    if (!openTool || running) return;
    setRunning(true);
    setToolError(undefined);
    setSaveError(undefined);
    setSavedAction(undefined);
    try {
      const payload = buildPayload(openTool);
      const sentFields = (Object.keys(NO_WORDS) as (keyof typeof NO_WORDS)[])
        .filter((field) => Object.hasOwn(payload, field));
      const response = await runExecutiveReviewTool(payload, accessToken);
      worksheet.sent(worksheet.value, sentFields);
      setResult(response);
      requestIdRef.current = undefined;
      if (response.actionPreview) {
        setActionTitle(response.actionPreview.title);
        setActionMinutes(response.actionPreview.estimatedMinutes);
      }
    } catch (cause) {
      setToolError(plainError(cause, 'Could not build this worksheet right now. Try again.'));
    } finally {
      setRunning(false);
    }
  };

  const confirmSaveAction = async () => {
    if (!result?.actionPreview || savedAction) return;
    await saveGuardRef.current.run(async () => {
      const trimmedTitle = actionTitle.trim();
      if (trimmedTitle.length < 3) {
        setSaveError('Write a clear next step before saving.');
        return;
      }
      setSaving(true);
      setSaveError(undefined);
      requestIdRef.current ??= Crypto.randomUUID();
      try {
        const outcomeResult = await saveNextActionOnce(
          {
            requestId: requestIdRef.current,
            title: trimmedTitle,
            ...(result.actionPreview?.goalId ? { goalId: result.actionPreview.goalId } : {}),
            ...(result.actionPreview?.projectId ? { projectId: result.actionPreview.projectId } : {}),
            estimatedMinutes: actionMinutes,
          },
          (body) => saveNextAction(body, accessToken),
        );
        if (outcomeResult.kind === 'refused') {
          setSaveError(outcomeResult.message);
          requestIdRef.current = undefined;
          return;
        }
        setSavedAction(outcomeResult.response.action);
        onActionSaved(outcomeResult.response);
      } catch (cause) {
        setSaveError(plainError(cause, 'Could not save this next step right now. Tap Save next action to retry.'));
      } finally {
        setSaving(false);
      }
    });
  };

  const disclosure = result?.disclosure ?? coachSessionDisclosure('executive_review');
  const activeMeta = THINKING_TOOL_CARDS.find((item) => item.key === openTool);

  return (
    <Card>
      <Label tone="accent">Optional · Executive Review</Label>
      <CardTitle>Thinking tools</CardTitle>
      <Body muted>
        Open one worksheet at a time after your recap. Opening a tool saves nothing until you explicitly save its next step.
      </Body>

      <View style={uiStyles.stackSm}>
        {THINKING_TOOL_CARDS.map((card) => (
          <AnswerCard
            key={card.key}
            role="button"
            label={card.title}
            detail={card.summary}
            selected={openTool === card.key}
            onPress={() => selectTool(card.key)}
          />
        ))}
      </View>

      {openTool && activeMeta ? (
        <View style={uiStyles.stack}>
          <Divider />
          <Row justify="space-between" wrap gap="xs">
            <CardTitle>{activeMeta.title}</CardTitle>
            <Pill tone="accent">One tool at a time</Pill>
          </Row>

          {/* AI & coaching disclosure before any input */}
          <View style={uiStyles.stackSm}>
            <Muted>{disclosure.text}</Muted>
            <CrisisLineButtons />
          </View>

          {/* Target picker: existing goal, project, or standalone decision */}
          <View style={uiStyles.stackSm}>
            <Label>What this worksheet is about</Label>
            {activeGoals.map((goal) => (
              <AnswerCard
                key={`goal-${goal.id}`}
                role="radio"
                label={goal.title}
                detail="Active goal"
                selected={target.kind === 'goal' && target.id === goal.id}
                onPress={() => { setTarget({ kind: 'goal', id: goal.id }); setResult(undefined); setSavedAction(undefined); }}
              />
            ))}
            {activeProjects.map((project) => (
              <AnswerCard
                key={`project-${project.id}`}
                role="radio"
                label={project.title}
                detail="Active project"
                selected={target.kind === 'project' && target.id === project.id}
                onPress={() => { setTarget({ kind: 'project', id: project.id }); setResult(undefined); setSavedAction(undefined); }}
              />
            ))}
            <AnswerCard
              role="radio"
              label="A standalone decision"
              detail="Weigh one decision without linking a goal"
              selected={target.kind === 'decision'}
              onPress={() => { setTarget({ kind: 'decision' }); setResult(undefined); setSavedAction(undefined); }}
            />
          </View>

          {/* Tool-specific inputs */}
          {openTool === 'expert_panel' ? (
            <View style={uiStyles.stackSm}>
              <TextField
                label="Decision you are weighing"
                accessibilityLabel="Decision you are weighing"
                value={decision}
                onChangeText={(decision) => write({ decision })}
                placeholder="e.g. Run a second shop trial or rewrite the site"
                multiline
              />
              <TextField
                label="Competing option (optional)"
                accessibilityLabel="Competing option (optional)"
                value={alternative}
                onChangeText={(alternative) => write({ alternative })}
                placeholder="e.g. Broad website rewrite"
              />
              <TextField
                label="Actual time opening this week (optional)"
                accessibilityLabel="Actual time opening this week (optional)"
                value={availableTime}
                onChangeText={(availableTime) => write({ availableTime })}
                placeholder="e.g. 25 minutes Wednesday morning"
              />
              <TextField
                label="Who carries the cost or needs to agree (optional)"
                accessibilityLabel="Who carries the cost or needs to agree (optional)"
                value={stakeholder}
                onChangeText={(stakeholder) => write({ stakeholder })}
                placeholder="e.g. Shop manager, operations lead, or school office"
              />
              <TextField
                label="Dependency or blocker (optional)"
                accessibilityLabel="Dependency or blocker (optional)"
                value={dependency}
                onChangeText={(dependency) => write({ dependency })}
                placeholder="e.g. Needs a one-page sample before involving the owner"
              />
              <TextField
                label="When you plan to do it (optional)"
                accessibilityLabel="When you plan to do it (optional)"
                value={plannedFor}
                onChangeText={(plannedFor) => write({ plannedFor })}
                placeholder="e.g. Wednesday 10:30"
              />
            </View>
          ) : null}

          {openTool === 'reverse_engineer_win' ? (
            <View style={uiStyles.stackSm}>
              {recordedWins.length > 0 ? (
                <View style={uiStyles.stackSm}>
                  <Label>Select a recorded win or capture a new one</Label>
                  {recordedWins.map((entry) => (
                    <AnswerCard
                      key={entry.id}
                      role="radio"
                      label={entry.summary}
                      detail={`Recorded ${entry.createdAt.slice(0, 10)}`}
                      selected={!capturingNewWin && evidenceId === entry.id}
                      onPress={() => { setCapturingNewWin(false); setEvidenceId(entry.id); }}
                    />
                  ))}
                  <AnswerCard
                    role="radio"
                    label="Capture a different win"
                    detail="Describe one recent win and its evidence"
                    selected={capturingNewWin}
                    onPress={() => { setCapturingNewWin(true); setEvidenceId(undefined); }}
                  />
                </View>
              ) : (
                <Card tone="muted">
                  <Small strong>No wins recorded yet</Small>
                  <Muted>Describe one observed win and what proved it worked below.</Muted>
                </Card>
              )}
              {capturingNewWin ? (
                <TextField
                  label="Observed win"
                  accessibilityLabel="Observed win"
                  value={winSummary}
                  onChangeText={(winSummary) => write({ winSummary })}
                  placeholder="e.g. First shop owner booked a trial"
                  multiline
                />
              ) : null}
              <TextField
                label="Concrete evidence it happened (optional)"
                accessibilityLabel="Concrete evidence it happened (optional)"
                value={winEvidence}
                onChangeText={(winEvidence) => write({ winEvidence })}
                placeholder="e.g. Confirmed Tuesday review after seeing one store reconcile"
                multiline
              />
              <TextField
                label="What preceded it — observed steps (optional)"
                accessibilityLabel="What preceded it — observed steps (optional)"
                value={precedingSteps}
                onChangeText={(precedingSteps) => write({ precedingSteps })}
                placeholder="One step per line or separated by semicolons"
                multiline
              />
              <TextField
                label="Your hypothesis about why it worked (optional)"
                accessibilityLabel="Your hypothesis about why it worked (optional)"
                value={hypothesis}
                onChangeText={(hypothesis) => write({ hypothesis })}
                placeholder="Kept separate from observed facts until repeated"
                multiline
              />
              <TextField
                label="One repeatable step for this week (optional)"
                accessibilityLabel="One repeatable step for this week (optional)"
                value={repeatableStep}
                onChangeText={(repeatableStep) => write({ repeatableStep })}
                placeholder="e.g. Annotate one store reconciliation page for Maple"
              />
              <TextField
                label="When this week (optional)"
                accessibilityLabel="When this week (optional)"
                value={plannedFor}
                onChangeText={(plannedFor) => write({ plannedFor })}
                placeholder="e.g. Wednesday 10:30"
              />
            </View>
          ) : null}

          {openTool === 'first_principles' ? (
            <View style={uiStyles.stackSm}>
              <TextField
                label="Outcome you want"
                accessibilityLabel="Outcome you want"
                value={outcome}
                onChangeText={(outcome) => write({ outcome })}
                placeholder="e.g. Two shops through a trial this quarter"
                multiline
              />
              <TextField
                label="One known fact or hard constraint (optional)"
                accessibilityLabel="One known fact or hard constraint (optional)"
                value={knownFact}
                onChangeText={(knownFact) => write({ knownFact })}
                placeholder="e.g. 25 minutes open Wednesday; evening after 7 is protected"
                multiline
              />
              <TextField
                label="Assumption you are relying on (optional)"
                accessibilityLabel="Assumption you are relying on (optional)"
                value={assumption}
                onChangeText={(assumption) => write({ assumption })}
                placeholder="e.g. The manager needs a full site rewrite before deciding"
                multiline
              />
              <TextField
                label="Smallest reversible test (optional)"
                accessibilityLabel="Smallest reversible test (optional)"
                value={smallestTest}
                onChangeText={(smallestTest) => write({ smallestTest })}
                placeholder="e.g. Send one anonymized reconciliation page first"
                multiline
              />
              <TextField
                label="What would count as evidence (optional)"
                accessibilityLabel="What would count as evidence (optional)"
                value={evidenceCriteria}
                onChangeText={(evidenceCriteria) => write({ evidenceCriteria })}
                placeholder="e.g. Manager confirms a 15-minute review with the owner"
                multiline
              />
              <TextField
                label="When to run the test (optional)"
                accessibilityLabel="When to run the test (optional)"
                value={plannedFor}
                onChangeText={(plannedFor) => write({ plannedFor })}
                placeholder="e.g. Tomorrow lunch window"
              />
            </View>
          ) : null}

          <Row wrap gap="xs">
            <Button
              label={running ? 'Building…' : 'Build worksheet'}
              variant={result ? 'secondary' : 'primary'}
              busy={running}
              onPress={() => void runTool()}
            />
            <Button label="Close tool" variant="ghost" onPress={closeTool} />
          </Row>

          {toolError ? <ErrorState message={toolError} action={<TryAgain retry={retryTool} still="We tried again and it still did not go through." variant="secondary" icon="refresh-cw" onPress={runTool} />} /> : null}

          {/* Safety stop from worksheet input */}
          {result?.safetyStop && result.safety ? (
            <Card tone="danger">
              <Label tone="danger">Support right now</Label>
              {result.message ? <Body>{result.message}</Body> : null}
              {result.safety.resources.map((resource) => (
                <View key={resource.label} style={uiStyles.stackSm}>
                  <CardTitle>{resource.label}</CardTitle>
                  <Body>{resource.detail}</Body>
                  {resource.action ? (
                    <Button
                      label={resource.action.kind === 'url' ? 'Open' : resource.action.kind === 'text' ? `Text ${resource.action.value}` : `Call ${resource.action.value}`}
                      variant="destructive"
                      webHref={externalUrl(safetyTarget(resource.action))}
                      onPress={() => void openExternal(safetyTarget(resource.action!))}
                    />
                  ) : null}
                </View>
              ))}
            </Card>
          ) : null}

          {/* Structured worksheet result */}
          {result && !result.safetyStop && result.worksheet ? (
            <View style={uiStyles.stack}>
              {result.boundaryNote ? (
                <Card tone="warning">
                  <Body>{result.boundaryNote}</Body>
                </Card>
              ) : null}

              {result.worksheet.tool === 'expert_panel' ? (
                <Card tone="muted">
                  <Label tone="accent">Expert Panel · AI perspectives</Label>
                  <Muted>{result.worksheet.aiPerspectivesNotice}</Muted>
                  {result.worksheet.perspectives.map((item) => (
                    <View key={item.key} style={uiStyles.stackSm}>
                      <Row justify="space-between" wrap gap="xs">
                        <Small strong>{item.label}</Small>
                        <Pill tone={item.grounded ? 'accent' : 'warning'}>
                          {item.grounded ? 'Grounded' : 'Partial'}
                        </Pill>
                      </Row>
                      <Body>{item.observation}</Body>
                    </View>
                  ))}
                  <Divider />
                  <Label>Decisive trade-off</Label>
                  <Body strong>{result.worksheet.decisiveTradeOff}</Body>
                </Card>
              ) : null}

              {result.worksheet.tool === 'reverse_engineer_win' ? (
                <Card tone="muted">
                  <Label tone="accent">Reverse-Engineer a Win</Label>
                  <Small strong>Observed win</Small>
                  <Body>{result.worksheet.win.summary}</Body>
                  <Small strong>Evidence</Small>
                  <Body muted={!result.worksheet.win.evidenceGrounded}>{result.worksheet.win.evidence}</Body>
                  <Divider />
                  <Label>What preceded it</Label>
                  {result.worksheet.whatPrecededIt.map((step) => (
                    <Body key={step}>• {step}</Body>
                  ))}
                  <Divider />
                  <Label>Observed facts vs. your hypothesis</Label>
                  {result.worksheet.observedVsHypothesis.observed.map((fact) => (
                    <Body key={fact}>• {fact}</Body>
                  ))}
                  <Body muted={!result.worksheet.observedVsHypothesis.hypothesisGrounded}>
                    {result.worksheet.observedVsHypothesis.hypothesis}
                  </Body>
                  <Divider />
                  <Label>Pick one repeatable step for this week</Label>
                  {result.worksheet.repeatableOptions.map((option) => (
                    <AnswerCard
                      key={option}
                      role="radio"
                      label={option}
                      selected={actionTitle === option}
                      onPress={() => {
                        setActionTitle(option);
                        requestIdRef.current = undefined;
                        setSavedAction(undefined);
                      }}
                    />
                  ))}
                </Card>
              ) : null}

              {result.worksheet.tool === 'first_principles' ? (
                <Card tone="muted">
                  <Label tone="accent">First Principles</Label>
                  {result.worksheet.rows.map((row) => (
                    <View key={row.key} style={uiStyles.stackSm}>
                      <Row justify="space-between" wrap gap="xs">
                        <Label>{row.label}</Label>
                        <Pill tone={row.grounded ? 'accent' : 'warning'}>
                          {row.grounded ? 'Grounded' : 'Unknown'}
                        </Pill>
                      </Row>
                      <Body>{row.value}</Body>
                      <Divider />
                    </View>
                  ))}
                  <Label>Smallest reversible test</Label>
                  <Body strong>{result.worksheet.testDesign.smallestReversibleTest}</Body>
                  <Label>What counts as evidence</Label>
                  <Body muted={!result.worksheet.testDesign.evidenceBarGrounded}>
                    {result.worksheet.testDesign.evidenceThatCounts}
                  </Body>
                  <Muted>{result.worksheet.testDesign.reversibleCheck}</Muted>
                </Card>
              ) : null}

              {result.unknowns && result.unknowns.length > 0 ? (
                <Card tone="warning">
                  <Label tone="warning">Unknowns</Label>
                  {result.unknowns.map((item) => (
                    <Body key={item}>• {item}</Body>
                  ))}
                </Card>
              ) : null}

              {/* Single action preview — explicit save or discard */}
              {result.actionPreview ? (
                <Card tone={savedAction ? 'accent' : 'default'}>
                  <Row justify="space-between" wrap gap="xs">
                    <Label tone="accent">{savedAction ? 'Saved to Today' : 'Next action preview'}</Label>
                    {result.actionPreview.goalTitle ? (
                      <Pill tone="accent">{`Linked: ${result.actionPreview.goalTitle}`}</Pill>
                    ) : null}
                  </Row>

                  {savedAction ? (
                    <View style={uiStyles.stackSm}>
                      <Body strong>{savedAction.title}</Body>
                      <Muted>
                        {result.actionPreview.goalTitle
                          ? `Saved under ${result.actionPreview.goalTitle}.`
                          : 'Saved as an open next step on Today.'}
                      </Muted>
                      <Row wrap gap="xs">
                        <Button label="Open Today" variant="primary" onPress={onOpenToday} />
                        <Button label="Done" variant="ghost" onPress={closeTool} />
                      </Row>
                    </View>
                  ) : (
                    <View style={uiStyles.stackSm}>
                      <TextField
                        label="Next action to save"
                        accessibilityLabel="Next action to save"
                        value={actionTitle}
                        onChangeText={(next) => {
                          setActionTitle(next);
                          requestIdRef.current = undefined;
                          setSaveError(undefined);
                        }}
                        placeholder="Write one concrete physical step"
                        multiline
                      />
                      <Label>Estimated minutes</Label>
                      <ChoiceRow
                        options={ACTION_MINUTE_CHOICES.map((m) => ({ id: m, label: `${m} min` }))}
                        value={actionMinutes}
                        onChange={(minutes) => {
                          setActionMinutes(minutes);
                          requestIdRef.current = undefined;
                        }}
                      />
                      {saveError ? <ErrorState message={saveError} /> : null}
                      <Row wrap gap="xs">
                        <Button
                          label={saving ? 'Saving…' : 'Save next action'}
                          variant="primary"
                          busy={saving}
                          disabled={!actionTitle.trim() && !saving}
                          disabledReason={saving ? undefined : 'Write a next step first.'}
                          onPress={() => void confirmSaveAction()}
                        />
                        <Button label="Discard" variant="ghost" onPress={closeTool} />
                      </Row>
                    </View>
                  )}
                </Card>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}
