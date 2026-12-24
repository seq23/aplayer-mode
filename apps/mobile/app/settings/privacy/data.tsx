import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import type { LifeAdminItem, LifeRelationship } from '@apm/domain';
import {
  Body,
  Button,
  Card,
  CardTitle,
  KeyValue,
  Pill,
  Screen,
  SectionTitle,
  uiStyles,
} from '../../../src/components/ui';
import { fetchRetainedAutopilotState, fetchRetainedLifeOsState } from '../../../src/api/apmApi';
import { useLifeGraph } from '../../../src/state/lifeGraph';
import { useSession } from '../../../src/state/session';
import { plainError } from '../../../src/api/errors';
import { areaDisplay } from '../../../src/content/areas';
import { dayWords, GOAL_HEALTH_WORDS, KNOWN_WORDS, LIFE_KIND_WORDS, LIFE_STATUS_WORDS, ownerWords, PROMISE_STATUS_WORDS, SOURCE_WORDS, wordFor } from '../../../src/content/words';

export default function YourDataScreen() {
  const { graph } = useLifeGraph();
  const { accessToken } = useSession();
  const [retainedLifeRelationships, setRetainedLifeRelationships] = useState<LifeRelationship[]>(graph.lifeRelationships);
  const [retainedLifeAdminItems, setRetainedLifeAdminItems] = useState<LifeAdminItem[]>(graph.lifeAdminItems);
  const [lifeOsReadError, setLifeOsReadError] = useState<string>();
  const [autopilotRetained, setAutopilotRetained] = useState<{ rules: number; executions: number }>();

  useEffect(() => {
    if (!accessToken) return;
    let active = true;
    fetchRetainedLifeOsState(accessToken)
      .then((result) => {
        if (!active) return;
        setRetainedLifeRelationships(result.lifeRelationships);
        setRetainedLifeAdminItems(result.lifeAdminItems);
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setLifeOsReadError(plainError(cause, 'Unable to load retained life-area data.'));
      });
    return () => { active = false; };
  }, [accessToken, graph.lifeRelationships, graph.lifeAdminItems]);

  useEffect(() => {
    if (!accessToken) return;
    let active = true;
    // Owner-only data-rights read: retained Autopilot rules and history stay
    // inspectable after a downgrade.
    fetchRetainedAutopilotState(accessToken)
      .then((result) => { if (active) setAutopilotRetained({ rules: result.rules.length, executions: result.executions.length }); })
      .catch(() => { if (active) setAutopilotRetained(undefined); });
    return () => { active = false; };
  }, [accessToken]);

  const editPersonalOS = () => router.push('/settings/os');

  return (
    <Screen
      title="What APM knows about you."
      subtitle="Everything APM keeps about you, where it came from, and how to correct it."
    >
      <Card tone="accent">
        <CardTitle>This is APM's private memory of your life.</CardTitle>
        <Body muted>Your roles, goals, promises, routines, people, life admin, preferences and rules, each one visible here, never hidden inside an AI prompt.</Body>
      </Card>

      <SectionTitle>Identity & game</SectionTitle>
      <Card>
        <View style={uiStyles.row}><Pill>Identity</Pill><Pill tone="success">You said it</Pill></View>
        <CardTitle>{graph.identity.displayName || 'Not set'}</CardTitle>
        {graph.identity.currentSeason ? <KeyValue label="Current season" value={graph.identity.currentSeason} /> : null}
        {graph.identity.becoming ? <KeyValue label="Becoming" value={graph.identity.becoming} /> : null}
        <KeyValue label="Source" value="Your setup answers" />
        <Button label="Correct this" variant="secondary" onPress={editPersonalOS} />
      </Card>

      {graph.roles.map((role) => (
        <Card key={role.id}>
          <View style={uiStyles.row}><Pill>Role / game</Pill><Pill tone="success">{wordFor(KNOWN_WORDS, role.provenance.kind)}</Pill></View>
          <CardTitle>{role.name}</CardTitle>
          <KeyValue label="Status" value={role.active ? 'Active now' : 'Inactive'} />
          <KeyValue label="Source" value={wordFor(SOURCE_WORDS, role.provenance.sourceType)} />
        </Card>
      ))}

      <SectionTitle>Goals</SectionTitle>
      {graph.goals.length ? graph.goals.map((goal) => (
        <Card key={goal.id}>
          <View style={uiStyles.row}><Pill>Goal</Pill><Pill tone="success">APM is {Math.round((goal.provenance.confidence ?? 1) * 100)}% sure</Pill></View>
          <CardTitle>{goal.title}</CardTitle>
          <KeyValue label="Area" value={goal.pillar ? areaDisplay(goal.pillar) : 'Not set'} />
          <KeyValue label="Health" value={GOAL_HEALTH_WORDS[goal.health] ?? 'Just started'} />
          <KeyValue label="Source" value={wordFor(SOURCE_WORDS, goal.provenance.sourceType)} />
        </Card>
      )) : <Card><Body muted>No goals are stored yet.</Body></Card>}

      <SectionTitle>Commitments APM can currently see</SectionTitle>
      {graph.commitments.length ? graph.commitments.slice(0, 20).map((commitment) => (
        <Card key={commitment.id}>
          <View style={uiStyles.row}><Pill>Commitment</Pill><Pill>{wordFor(SOURCE_WORDS, commitment.provenance.sourceType)}</Pill></View>
          <CardTitle>{commitment.title}</CardTitle>
          <KeyValue label="Owner" value={ownerWords(commitment.owner)} />
          <KeyValue label="Status" value={wordFor(PROMISE_STATUS_WORDS, commitment.status)} />
          <KeyValue label="Due" value={dayWords(commitment.dueAt) || 'No due date'} />
          <KeyValue label="How sure APM is" value={`${Math.round((commitment.provenance.confidence ?? 1) * 100)}%`} />
        </Card>
      )) : <Card><Body muted>No commitments are stored yet.</Body></Card>}

      <SectionTitle>Life areas</SectionTitle>
      {lifeOsReadError ? <Card tone="warning"><Body>{lifeOsReadError}</Body></Card> : null}
      {retainedLifeRelationships.length ? retainedLifeRelationships.slice(0, 20).map((relationship) => {
        const person = graph.people.find((candidate) => candidate.id === relationship.personId);
        return (
          <Card key={relationship.id}>
            <View style={uiStyles.row}><Pill>Relationship</Pill><Pill tone="success">{wordFor(KNOWN_WORDS, relationship.provenance.kind)}</Pill></View>
            <CardTitle>{person?.name ?? 'Person'}</CardTitle>
            <KeyValue label="Relationship" value={person?.relationship ?? 'Not set'} />
            <KeyValue label="Birthday" value={dayWords(relationship.birthday) || 'Not set'} />
            <KeyValue label="Next contact" value={dayWords(relationship.nextContactAt) || 'Not set'} />
            <KeyValue label="Source" value={wordFor(SOURCE_WORDS, relationship.provenance.sourceType)} />
          </Card>
        );
      }) : <Card><Body muted>No life-area relationship state is stored.</Body></Card>}

      {retainedLifeAdminItems.length ? retainedLifeAdminItems.slice(0, 20).map((item) => (
        <Card key={item.id}>
          <View style={uiStyles.row}><Pill>Life areas</Pill><Pill>{wordFor(LIFE_KIND_WORDS, item.kind)}</Pill></View>
          <CardTitle>{item.title}</CardTitle>
          <KeyValue label="Status" value={wordFor(LIFE_STATUS_WORDS, item.status)} />
          <KeyValue label="Next date" value={dayWords(item.dueAt ?? item.startsAt) || 'Not set'} />
          <KeyValue label="Source" value={wordFor(SOURCE_WORDS, item.provenance.sourceType)} />
        </Card>
      )) : <Card><Body muted>No life-area administration items are stored.</Body></Card>}

      <Card>
        <Body muted>Your life admin is private. Correct or complete it in Life areas; export and account deletion include it.</Body>
        <Button label="Manage life areas" variant="secondary" onPress={() => router.push('/settings/life')} />
      </Card>

      <SectionTitle>Operating rules & preferences</SectionTitle>
      <Card>
        <KeyValue label="Routines" value={String(graph.routines.length)} />
        <KeyValue label="People" value={String(graph.people.length)} />
        <KeyValue label="Life relationships" value={String(retainedLifeRelationships.length)} />
        <KeyValue label="Life admin items" value={String(retainedLifeAdminItems.length)} />
        <KeyValue label="Autopilot rules" value={autopilotRetained ? String(autopilotRetained.rules) : '—'} />
        <KeyValue label="Autopilot runs" value={autopilotRetained ? String(autopilotRetained.executions) : '—'} />
        <KeyValue label="Preferences" value={String(graph.preferences.length)} />
        <KeyValue label="Rules" value={String(graph.rules.length)} />
        <KeyValue label="Connected accounts" value={String(graph.connections.length)} />
      </Card>

      <Card tone="warning">
        <CardTitle>Changing what APM knows</CardTitle>
        <Body>What you told APM in setup can be corrected under Settings → Change my plan. Promises APM found in a connected account keep a note of where they came from, so you can always see why APM thinks so.</Body>
      </Card>
    </Screen>
  );
}
