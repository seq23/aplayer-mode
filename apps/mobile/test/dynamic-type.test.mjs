// Largest Dynamic Type (AX5, docs/36 A-5): every text carries its scale cap, and the two
// fixed boxes that held scaling text (the tab bar label, the Flow step number) no longer clip.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const src = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('the tab label keeps its cap, and the tab bar grows with it', async () => {
  const layout = await src('app/(tabs)/_layout.tsx');
  assert.match(layout, /tabBarLabel: \(\{ color, children \}\) => <TabLabel color=\{color\}>/);
  assert.doesNotMatch(layout, /tabBarLabelStyle/, 'a bare label style drops the cap');
  const ui = await src('src/components/ui.tsx');
  assert.match(ui, /export function TabLabel[\s\S]{0,300}maxFontSizeMultiplier=\{maxFontSizeMultiplier\}/);
  const tokens = await src('src/theme/tokens.ts');
  assert.match(tokens, /tab: \{[^}]*maxScale: 2 \}/);
  assert.match(layout, /Math\.min\(Math\.max\(fontScale, 1\), typeScale\.tab\.maxScale\) - 1/);
  assert.match(layout, /height: 62 \+ labelGrowth \+ insets\.bottom/);
});

test('no fixed width-and-height box wraps scaling text in the primitives', async () => {
  const ui = await src('src/components/ui.tsx');
  assert.match(ui, /num: \{ minWidth: 28, paddingVertical: 4,/, 'the Flow step number grows instead of clipping');
  // Every Text and TextInput in the primitives passes its cap through.
  for (const tag of ui.match(/<Text(Input)?\b[^>]*>/g) ?? []) assert.match(tag, /maxFontSizeMultiplier/, tag);
});

/** The real primitives, drawn with the phone's parts stood in, so the cap each Text is given can be read. */
async function primitives() {
  const outdir = await mkdtemp(join(tmpdir(), 'apm-type-'));
  const names = (list) => list.split(' ').map((name) => `export const ${name} = '${name}';`).join('\n');
  const stubs = {
    react: `export const createContext = (value) => ({ value, Provider: 'Provider' }); export const useContext = (context) => context.value; export const useEffect = () => {}; export const useRef = (current) => ({ current }); export const useState = (initial) => [initial, () => {}];`,
    'react/jsx-runtime': `export const Fragment = 'Fragment'; export const jsx = (type, props) => ({ type, props }); export const jsxs = jsx;`,
    'react-native': `${names('AccessibilityInfo ActivityIndicator Animated KeyboardAvoidingView Pressable ScrollView Text TextInput View')}
      export const Platform = { OS: 'ios', select: (of) => of.ios }; export const StyleSheet = { create: (of) => of, hairlineWidth: 1, absoluteFill: {} };
      export const useWindowDimensions = () => ({ width: globalThis.__width, height: 700, fontScale: 3 });`,
    'react-native-safe-area-context': names('SafeAreaView'),
    '@expo/vector-icons/Feather': `export default 'Feather';`,
    '../haptics': `export const tap = () => {};`,
  };
  const entry = fileURLToPath(new URL('../src/components/ui.tsx', import.meta.url));
  const tokens = fileURLToPath(new URL('../src/theme/tokens.ts', import.meta.url));
  await build({
    stdin: { contents: `export * from ${JSON.stringify(entry)}; export * from ${JSON.stringify(tokens)};`, resolveDir: outdir },
    bundle: true, format: 'esm', platform: 'neutral', jsx: 'automatic', outfile: join(outdir, 'ui.mjs'), logLevel: 'silent',
    plugins: [{
      name: 'stand-ins',
      setup(b) {
        b.onResolve({ filter: /^(react|react\/jsx-runtime|react-native|react-native-safe-area-context|@expo\/vector-icons\/Feather|\.\.\/haptics|\.\.\/theme)$/ }, (a) => ({ path: a.path, namespace: 'stand-in' }));
        b.onLoad({ filter: /.*/, namespace: 'stand-in' }, (a) => ({
          contents: a.path === '../theme'
            ? `export { elevation, radius, spacing, tap, typeScale, wordSafeScale } from ${JSON.stringify(tokens)};
               import { typeScale } from ${JSON.stringify(tokens)};
               const type = Object.fromEntries(Object.entries(typeScale).map(([key, spec]) => [key, { fontSize: spec.size, maxFontSizeMultiplier: spec.maxScale }]));
               export const useTheme = () => ({ colors: {}, type }); export const useThemedStyles = () => ({});`
            : stubs[a.path],
          loader: 'js', resolveDir: outdir,
        }));
      },
    }],
  });
  const ui = await import(pathToFileURL(join(outdir, 'ui.mjs')).href);
  await rm(outdir, { recursive: true, force: true });
  return ui;
}

/** The cap the phone is given for one primitive's words, at a screen width. */
function capOf(ui, name, children, width) {
  assert.equal(typeof ui[name], 'function', name);
  globalThis.__width = width;
  const element = ui[name]({ children });
  return element.type(element.props).props.maxFontSizeMultiplier;
}

/** The app's Outfit 600 letters as a share of their size, read off the web preview's canvas. */
const EM = {
  a: 0.59, b: 0.6, c: 0.49, d: 0.6, e: 0.54, f: 0.42, g: 0.6, h: 0.58, i: 0.26, j: 0.26, k: 0.54, l: 0.32, m: 0.88, n: 0.58, o: 0.58, p: 0.6,
  r: 0.43, s: 0.49, t: 0.39, u: 0.58, v: 0.53, w: 0.85, x: 0.55, y: 0.53, z: 0.47, A: 0.74, C: 0.69, E: 0.6, G: 0.78, R: 0.69, S: 0.63, T: 0.63, W: 1.11, Y: 0.68, '.': 0.29,
};
/** Points the longest word really takes at size 1. */
const widest = (text) => Math.max(...text.split(' ').map((word) => [...word].reduce((sum, l) => {
  assert.ok(EM[l], `no measured width for ${l}`);
  return sum + EM[l];
}, 0)));

test('headings grow to twice their size where their words fit', async () => {
  const ui = await primitives();
  for (const name of ['Hero', 'Display', 'QuestionTitle', 'Heading', 'CardTitle']) assert.equal(capOf(ui, name, 'Your day', 390), 2, name);
  assert.equal(capOf(ui, 'Display', 'Today', 320), 2);
});

test('a heading stops growing before its longest word would break, at 320 and 390 wide', async () => {
  const ui = await primitives();
  const sizes = { Hero: 40, Display: 32, QuestionTitle: 28, Heading: 22, CardTitle: 18 };
  const long = ['Accountability', 'Your background', 'Good afternoon.', 'Talk it through.', 'Executive Roundtable', 'Your commitments', 'Something went wrong', 'What matters tomorrow', 'When You Want'];
  for (const width of [320, 390]) {
    for (const [name, size] of Object.entries(sizes)) {
      for (const words of long) {
        const cap = capOf(ui, name, words, width);
        // The narrowest each was measured at 320: a title 236 wide, a card title 176.
        const room = width - (name === 'CardTitle' ? 144 : 84);
        assert.ok(cap >= 1 && cap <= 2, `${name} "${words}" ${width}: ${cap}`);
        assert.ok(cap === 1 || widest(words) * size * cap <= room, `${name} "${words}" ${width}: the word is ${widest(words) * size * cap} wide in ${room}`);
      }
    }
  }
  assert.ok(capOf(ui, 'Hero', 'Executive Roundtable', 320) < 2, 'the long word held the growth back');
  assert.ok(capOf(ui, 'Hero', 'Executive Roundtable', 390) > capOf(ui, 'Hero', 'Executive Roundtable', 320), 'a wider screen lets it grow further');
  // Words passed in pieces are read as one line.
  assert.equal(capOf(ui, 'Display', ['Your ', 'commitments'], 320), capOf(ui, 'Display', 'Your commitments', 320));
  // Body text is never held back.
  assert.equal(capOf(ui, 'Body', 'Uncharacteristically', 320), 2.2);
  // A round box keeps the size it had.
  assert.equal(capOf(ui, 'Initials', 'JR', 390), 1.5);
});
