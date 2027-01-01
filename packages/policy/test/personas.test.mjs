import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CINDY_PERSONA_ID,
  COACH_AI_DISCLOSURE_LINE,
  COACH_AI_SHORT_LINE,
  coachAiShortLine,
  COACH_CHAT_DISCLOSURE,
  CRISIS_LINE_NUMBER,
  MINDSET_COACH_DISCLOSURE,
  coachSessionDisclosure,
  COACH_MEDIA_LIMITS,
  COACH_PERSONAS,
  COACH_PERSONA_IDS,
  ACTIVE_COACH_IDS,
  ACTIVE_COACH_PERSONAS,
  allowedPersonasForAccess,
  isActiveCoachId,
  coachPersonaById,
  isCoachPersonaId,
} from '../.test-dist/index.js';

test('six-coach roster: exact 6 personas, Cindy Mercer sole autopilot_cindy persona, R-PRF-02 disclosure on all 6', () => {
  assert.equal(COACH_PERSONAS.length, 6);
  assert.deepEqual(COACH_PERSONA_IDS, [
    'cindy_mercer',
    'monique_grant',
    'darius_brooks',
    'grant_whitaker',
    'mei_ling_chen',
    'kenji_sato',
  ]);
  assert.equal(CINDY_PERSONA_ID, 'cindy_mercer');
  assert.equal(new Set(COACH_PERSONA_IDS).size, 6);

  const autopilotOnly = COACH_PERSONAS.filter((p) => p.tierAvailability === 'autopilot_cindy');
  assert.deepEqual(autopilotOnly.map((p) => p.id), ['cindy_mercer']);

  assert.ok(COACH_AI_DISCLOSURE_LINE.length > 20);
  assert.match(COACH_AI_DISCLOSURE_LINE, /AI coaching persona/i);
  assert.match(COACH_AI_DISCLOSURE_LINE, /not a human/i);

  for (const persona of COACH_PERSONAS) {
    assert.equal(persona.aiDisclosureLine, COACH_AI_DISCLOSURE_LINE);
    assert.ok(!persona.r2ClipPrefix.startsWith('http'), `${persona.id} r2ClipPrefix is relative, never a hardcoded URL`);
    assert.match(persona.r2ClipPrefix, /^roster\/[a-z_]+$/);
    assert.doesNotMatch(`${persona.tagline} ${persona.coachingEdge}`, /therapist|psychologist|doctor|medical|financial advisor|tv show|parody/i, `${persona.id}: strictly behavioral coaching`);
    assert.equal(isCoachPersonaId(persona.id), true);
    assert.equal(coachPersonaById(persona.id), persona);
  }
  assert.equal(isCoachPersonaId('unknown_coach'), false);
  assert.equal(isCoachPersonaId(null), false);
});

test('allowedPersonasForAccess enforces strict tier gating', () => {
  assert.deepEqual(allowedPersonasForAccess('none'), []);
  assert.deepEqual(allowedPersonasForAccess('cindy_only').map((p) => p.id), ['cindy_mercer']);
  // Her ruling 4 Dec 2026: Cindy is the only coach; the other five are parked.
  assert.deepEqual(allowedPersonasForAccess('full_coach').map((p) => p.id), ['cindy_mercer']);
});

test('one switch parks every coach but Cindy (her ruling 4 Dec 2026); their data is kept', () => {
  assert.deepEqual([...ACTIVE_COACH_IDS], ['cindy_mercer']);
  assert.deepEqual(ACTIVE_COACH_PERSONAS.map((p) => p.id), ['cindy_mercer']);
  assert.equal(COACH_PERSONA_IDS.length, 6, 'the parked coaches stay defined (prompts, portraits, voices kept)');
  for (const id of COACH_PERSONA_IDS) {
    assert.equal(isActiveCoachId(id), id === 'cindy_mercer', id);
    assert.ok(coachPersonaById(id), `${id} data kept`);
  }
  for (const junk of [null, undefined, '', 'CINDY_MERCER', 'cindy_mercer ', 'all', 42]) assert.equal(isActiveCoachId(junk), false, String(junk));
});

test('hard media caps & unit-economics guardrails match docs/39', () => {
  assert.deepEqual(COACH_MEDIA_LIMITS.voiceNotesPerDay, { full_coach: 25, cindy_only: 10 });
  assert.equal(COACH_MEDIA_LIMITS.voiceNoteMaxChars, 600);
  assert.deepEqual(COACH_MEDIA_LIMITS.dynamicClipsPerMonth, { full_coach: 16, cindy_only: 4 });
  assert.equal(COACH_MEDIA_LIMITS.dynamicClipMaxScriptChars, 450);
  assert.deepEqual(COACH_MEDIA_LIMITS.liveVoiceMinutesPerMonth, { full_coach: 60, cindy_only: 15 });
  assert.deepEqual(COACH_MEDIA_LIMITS.liveVoiceSecondsPerMonth, { full_coach: 3600, cindy_only: 900 });
  assert.deepEqual(COACH_MEDIA_LIMITS.liveVoiceMaxCallSeconds, { full_coach: 900, cindy_only: 600 });
  assert.deepEqual(COACH_MEDIA_LIMITS.perUserMonthlyMicroUsd, { full_coach: 30_000_000, cindy_only: 10_200_000 });
  assert.equal(COACH_MEDIA_LIMITS.globalDailyMicroUsdDefault, 250_000_000);
  assert.equal(COACH_MEDIA_LIMITS.dynamicClipRetentionDays, 30);
});

// 11 Dec 2026 disclosure audit: every chat role, not only the mindset coach, opens by saying it is
// an AI and not a therapist or clinician, and names 988. Safety text, so the lines are pinned.
test('chat start: every coaching role says AI, not a therapist or clinician, and names 988', () => {
  const modes = ['standard', 'high_pressure', 'executive_review', 'sprint', 'recovery', 'deep_work', 'some_future_mode'];
  for (const mode of modes) {
    const { text } = coachSessionDisclosure(mode);
    assert.match(text, /\bAI coach\b/, `${mode}: says it is an AI coach`);
    assert.match(text, /not a therapist or clinician/, `${mode}: says it is not a therapist or clinician`);
    assert.match(text, /not therapy/, `${mode}: says this is not therapy`);
    assert.ok(text.includes(`call or text ${CRISIS_LINE_NUMBER}`), `${mode}: names call or text 988`);
    assert.doesNotMatch(text, /cognitive/i, `${mode}: the clinical name never appears`);
  }
  assert.equal(coachSessionDisclosure('recovery').text, MINDSET_COACH_DISCLOSURE, 'Recovery is the mindset role');
  assert.equal(coachSessionDisclosure('standard').text, COACH_CHAT_DISCLOSURE);
  assert.equal(COACH_CHAT_DISCLOSURE, 'I am your AI coach, not a therapist or clinician, and this is not therapy. If you are in crisis, call or text 988 (US). How we handle a crisis: https://aplayermode.com/crisis');
  assert.match(MINDSET_COACH_DISCLOSURE, /988 \(US\)\. How we handle a crisis: https:\/\/aplayermode\.com\/crisis$/);
  assert.equal(CRISIS_LINE_NUMBER, '988');
});

test('the small line at the paywall and before a call: says AI, fictional, not a therapist, and names the coach given', () => {
  assert.equal(COACH_AI_SHORT_LINE, 'Cindy is a fictional AI coach, not a therapist or licensed advisor.');
  assert.equal(coachAiShortLine('Cindy Mercer'), COACH_AI_SHORT_LINE);
  assert.equal(coachAiShortLine('Mei-Ling Chen'), 'Mei-Ling is a fictional AI coach, not a therapist or licensed advisor.');
});
