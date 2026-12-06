// The TEST live-call flow (store/android-capture/live-call.yaml, run by scripts/live-call-test.sh on the
// Android store build and the iOS simulator build) only proves a call if every text it waits for or taps is
// text the app really shows. A renamed label would make the flow fail for the wrong reason, or never reach
// the call: this test fails first, on the commit that renames it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (p) => readFile(new URL(p, import.meta.url), 'utf8');
const flow = (await read('../store/android-capture/live-call.yaml')) + (await read('../store/android-capture/live-call-end.yaml'));
const coach = 'Cindy Mercer';
const sources = (await Promise.all([
  read('../src/components/coach/LiveCallSession.tsx'),
  read('../../../packages/policy/src/personas.ts'),
  read('../app/(tabs)/apm.tsx'),
])).join('\n').replaceAll('${persona.displayName}', coach);

// Every quoted selector in the flow: tapOn, visible, element.
const selectors = [...flow.matchAll(/(?:tapOn|visible|element):\s*"([^"]+)"/g)].map((m) => m[1]);
// iOS's own sheet before a custom-scheme link opens the app: system text, not the app's.
const SYSTEM = new Set(['Open in .*A Player Mode.*', 'Open']);

test('the flow waits for the call to connect, for Cindy to speak, and for the hang-up', () => {
  for (const must of ['Voice call with Cindy Mercer', 'Live voice call · AI coach', 'Cindy Mercer is speaking', 'End call', 'Call ended.']) {
    assert.ok(selectors.includes(must), `live-call.yaml no longer checks "${must}"`);
  }
});

test('every literal text the flow taps or waits for is text the app shows', () => {
  // "(a|b)" waits for either text: each alternative must be real text too.
  const literals = selectors.filter((s) => !s.includes('\\(') && !SYSTEM.has(s)).flatMap((s) => (/^\(.+\|.+\)$/.test(s) ? s.slice(1, -1).split('|') : [s]));
  assert.ok(literals.length >= 6, `only ${literals.length} literal selectors read from the flow`);
  for (const s of literals) assert.ok(sources.includes(s), `the app never shows "${s}" (live-call.yaml would wait for nothing)`);
});

test('the Live call button pattern matches the button the APM tab draws', () => {
  const pattern = selectors.find((s) => s.startsWith('Live call'));
  assert.ok(pattern, 'live-call.yaml no longer opens Live call');
  const template = sources.match(/`(Live call \(\$\{[^`]+\} min\))`/);
  assert.ok(template, 'apps/mobile/app/(tabs)/apm.tsx no longer draws `Live call (N min)`');
  const shown = template[1].replace(/\$\{[^}]+\}\}?\)?/, '13');
  assert.match(shown, new RegExp(`^${pattern.replaceAll('\\\\', '\\')}$`), `"${shown}" is not matched by ${pattern}`);
});

test('the iOS open-link sheet is answered with Open before the flow looks for the call button', () => {
  const sheet = flow.indexOf('Open in .*A Player Mode.*'), open = flow.indexOf('tapOn: "Open"'), live = flow.indexOf('element: "Live call');
  assert.ok(sheet > 0 && open > sheet && live > open, 'live-call.yaml no longer answers iOS\'s "Open in A Player Mode?" sheet first');
});

test('the flow is short: connect within 12 s and first words within 15 s, so a TEST call stays under 30 s', () => {
  const waits = [...flow.matchAll(/visible: "(Live voice call · AI coach|Cindy Mercer is speaking)"\n\s+timeout: (\d+)/g)];
  assert.equal(waits.length, 2);
  assert.ok(waits.reduce((n, m) => n + Number(m[2]), 0) <= 27000);
});
