// Words are on the phone as they are typed, and a tap is answered. The real useDraft, keptCopy,
// haptics and Button run here; React's renderer, the phone's storage and the motor are stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const appDir = fileURLToPath(new URL('../', import.meta.url));
const names = (list) => list.split(' ').map((n) => `export const ${n} = '${n}';`).join('\n');
const src = (path) => readFile(join(appDir, path), 'utf8');

const stubs = {
  react: `export const createContext = (value) => ({ value, Provider: 'Provider' }); export const useContext = (context) => context.value;
    export const useState = (initial) => globalThis.__react.state(initial);
    export const useRef = (initial) => globalThis.__react.slot(() => ({ current: initial }));
    export const useEffect = (fn, deps) => globalThis.__react.effect(fn, deps);`,
  'react/jsx-runtime': `export const jsx = (type, props) => ({ type, props }); export const jsxs = jsx; export const Fragment = 'Fragment';`,
  storage: `export const readSync = (k) => globalThis.__kept.get(k);
    export const writeSync = (k, v) => { globalThis.__kept.set(k, v); };
    export const removeSync = (k) => { globalThis.__kept.delete(k); };`,
  session: `export const useSession = () => ({ user: globalThis.__owner ? { id: globalThis.__owner } : undefined });`,
  'react-native': `export const Platform = { get OS() { return globalThis.__os ?? 'ios'; } };
    export const useWindowDimensions = () => ({ width: 390, height: 800, fontScale: 1 });
    export const StyleSheet = { create: (styles) => styles, hairlineWidth: 1, absoluteFill: {} };
    ${names('AccessibilityInfo ActivityIndicator Animated KeyboardAvoidingView Pressable ScrollView Text TextInput View')}`,
  'expo-haptics': `const call = (name) => (value) => { globalThis.__felt.push(name + ':' + value);
      if (globalThis.__motor === 'throws') throw new Error('no motor');
      return globalThis.__motor === 'rejects' ? Promise.reject(new Error('off')) : Promise.resolve(); };
    export const impactAsync = call('impact'); export const notificationAsync = call('notification');
    export const performAndroidHapticsAsync = call('android');
    export const ImpactFeedbackStyle = { Light: 'light' };
    export const NotificationFeedbackType = { Success: 'success', Error: 'error' };
    export const AndroidHaptics = { Context_Click: 'context-click', Confirm: 'confirm', Reject: 'reject' };`,
  'react-native-safe-area-context': names('SafeAreaView'),
  Feather: `export default 'Feather';`,
  theme: `const zero = new Proxy({}, { get: () => 0 });
    export const elevation = zero; export const radius = zero; export const spacing = zero; export const tap = 44;
    export const typeScale = new Proxy({}, { get: () => ({ size: 16 }) }); export const wordSafeScale = (text, size, room, max) => max;
    export const useTheme = () => ({ colors: {}, reducedMotion: true });
    export const useThemedStyles = () => ({});`,
};
const stubbed = /^(react|react\/jsx-runtime|react-native|expo-haptics|react-native-safe-area-context)$|\/(intake\/storage|storage|session|Feather|theme)$/;

let outDir; const files = {}; let copies = 0;
test.before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'apm-drafts-'));
  await writeFile(join(outDir, 'package.json'), '{"type":"module"}');
  const entries = {
    drafts: `export * from './src/state/useDraft'; export { clearKept, readDraft } from './src/state/keptCopy';`,
    haptics: `export * from './src/haptics';`,
    ui: `export { Button } from './src/components/ui';`,
  };
  for (const [name, contents] of Object.entries(entries)) {
    files[name] = join(outDir, `${name}.mjs`);
    await build({
      stdin: { contents, resolveDir: appDir, loader: 'js' }, outfile: files[name], bundle: true, format: 'esm', platform: 'browser', jsx: 'automatic', logLevel: 'silent',
      plugins: [{
        name: 'stand-ins',
        setup(b) {
          b.onResolve({ filter: stubbed }, (a) => ({ path: a.path in stubs ? a.path : a.path.split('/').pop(), namespace: 'stand-in' }));
          b.onLoad({ filter: /.*/, namespace: 'stand-in' }, (a) => ({ contents: stubs[a.path], loader: 'js' }));
        },
      }],
    });
  }
});
test.after(async () => { if (outDir) await rm(outDir, { recursive: true, force: true }); });

// A fresh copy of a module is a fresh start of the app: only what is in storage carries over.
const load = (name) => import(`${pathToFileURL(files[name]).href}?copy=${++copies}`);

/** Enough of React for one hook: `render` runs it again, effects run when their deps change. */
function mount(hook) {
  const view = { slots: [] };
  let index = 0; let pending = [];
  const react = {
    slot(make) { const i = index++; return (view.slots[i] ??= make()); },
    state(initial) {
      const box = react.slot(() => {
        const made = { value: typeof initial === 'function' ? initial() : initial };
        made.set = (next) => { made.value = typeof next === 'function' ? next(made.value) : next; };
        return made;
      });
      return [box.value, box.set];
    },
    effect(fn, deps) {
      const box = react.slot(() => ({}));
      if (!box.deps || deps.some((d, i) => !Object.is(d, box.deps[i]))) pending.push(() => { fn(); box.deps = deps; });
    },
  };
  /** The hook as it reads now, after whatever was just typed or restored; its effects run after. */
  view.now = () => { index = 0; pending = []; globalThis.__react = react; view.out = hook(); for (const run of pending) run(); return view.out; };
  view.now();
  return view;
}

const phone = (owner = 'her') => { globalThis.__kept = new Map(); globalThis.__owner = owner; };
const DIARY = { kind: 'diary', body: '' };
const diary = (app) => mount(() => app.useDraft('diary', DIARY, 'Diary entry', (entry) => entry.body));

test('half a diary entry is still there after the app is closed and opened again', async () => {
  phone();
  diary(await load('drafts')).now().type({ kind: 'slip', body: 'Missed the call because' });
  assert.deepEqual(diary(await load('drafts')).now().value, { kind: 'slip', body: 'Missed the call because' });
});

test('an emptied box leaves nothing on the phone', async () => {
  phone();
  const view = diary(await load('drafts'));
  view.now().type({ kind: 'diary', body: 'a' });
  view.now().type({ kind: 'diary', body: '  ' });
  assert.deepEqual(diary(await load('drafts')).now().value, DIARY);
});

test('emptying the box to send keeps the words on the phone until the send worked', async () => {
  phone();
  const app = await load('drafts');
  const view = diary(app);
  const entry = { kind: 'diary', body: 'Tonight' };
  view.now().type(entry);
  view.now().show(DIARY);
  assert.deepEqual(app.readDraft('her', 'diary'), entry, 'the send has not been answered yet');
  view.now().sent(entry);
  assert.equal(app.readDraft('her', 'diary'), undefined);
});

test('words typed while a send was on its way are not thrown away when it lands', async () => {
  phone();
  const app = await load('drafts');
  const view = diary(app);
  view.now().type({ kind: 'diary', body: 'First' });
  view.now().type({ kind: 'diary', body: 'First, and a second thought' });
  view.now().sent({ kind: 'diary', body: 'First' });
  assert.equal(app.readDraft('her', 'diary').body, 'First, and a second thought');
});

test('a failed send hands the words back and keeps anything typed since', async () => {
  phone();
  const app = await load('drafts');
  const view = mount(() => app.useDraft('coach', '', 'Reply to APM', (text) => text));
  view.now().type('typed after');
  view.now().update((now) => `unsent\n${now}`);
  assert.equal(app.readDraft('her', 'coach'), 'unsent\ntyped after');
});

test('a screen opened before the account is known brings the draft back when it arrives', async () => {
  phone();
  diary(await load('drafts')).now().type({ kind: 'diary', body: 'kept' });
  globalThis.__owner = undefined;
  const view = diary(await load('drafts'));
  assert.equal(view.now().value.body, '');
  globalThis.__owner = 'her';
  view.now();
  assert.equal(view.now().value.body, 'kept');
});

test('nobody else on this phone reads her draft, and nothing is written with no account', async () => {
  phone();
  diary(await load('drafts')).now().type({ kind: 'diary', body: 'private' });
  globalThis.__owner = 'someone-else';
  assert.equal(diary(await load('drafts')).now().value.body, '');
  phone(undefined);
  globalThis.__owner = undefined;
  diary(await load('drafts')).now().type({ kind: 'diary', body: 'signed out' });
  assert.equal(globalThis.__kept.size, 0);
});

test('after sign-out clears the phone, no draft comes back', async () => {
  phone();
  const app = await load('drafts');
  diary(app).now().type({ kind: 'diary', body: 'private' });
  app.clearKept();
  assert.equal(diary(await load('drafts')).now().value.body, '');
  assert.doesNotMatch([...globalThis.__kept.values()].join(), /private/);
});

const PERSON = { name: '', note: '' };
const person = (app) => mount(() => app.useFormDraft('life-person', PERSON, 'A person', (form) => form.name));

test('a half typed new record comes back; Cancel throws it away', async () => {
  phone();
  person(await load('drafts')).now().type({ name: 'Ja' });
  const again = person(await load('drafts'));
  assert.equal(again.now().form.name, 'Ja');
  again.now().close();
  assert.equal(person(await load('drafts')).now().form.name, '');
});

test('a half typed edit comes back, but never over a record saved since', async () => {
  phone();
  const saved = { name: 'Jan', note: 'old' };
  const first = person(await load('drafts'));
  first.now().edit('p1', saved);
  first.now().type({ note: 'typed on the plane' });

  const second = person(await load('drafts'));
  second.now().edit('p1', saved);
  assert.equal(second.now().form.note, 'typed on the plane');

  const third = person(await load('drafts'));
  third.now().edit('p1', { name: 'Jan', note: 'changed on the web' });
  assert.equal(third.now().form.note, 'changed on the web');
});

test('building a worksheet keeps unsent fields and edits made while it was building', async () => {
  phone();
  const empty = { decision: '', alternative: '', outcome: '' };
  const worksheet = (app) => mount(() => app.useDraft('review-tools', empty, 'Review worksheet', (value) => Object.values(value).join(' ')));
  const view = worksheet(await load('drafts'));
  const submitted = { decision: 'Launch the pilot', alternative: 'Wait a week', outcome: 'Keep this for another tool' };
  view.now().type(submitted);
  view.now().sent(submitted, ['decision', 'alternative']);
  assert.deepEqual(worksheet(await load('drafts')).now().value, { ...empty, outcome: submitted.outcome });

  view.now().type(submitted);
  const inFlight = view.now();
  view.now().type({ ...submitted, alternative: 'Wait two weeks' });
  inFlight.sent(submitted, ['decision', 'alternative']);
  const expected = { decision: '', alternative: 'Wait two weeks', outcome: submitted.outcome };
  assert.deepEqual(view.now().value, expected);
  assert.deepEqual(worksheet(await load('drafts')).now().value, expected);
});

// Which box is wired to which kept slot, screen by screen.
const WIRED = {
  'app/diary.tsx': [/useDraft<[^\n]*>\('diary'/, /onChangeText=\{\(next\) => draft\.type\(/, /draft\.sent\(/],
  'app/(tabs)/apm.tsx': [/useDraft\('coach'/, /onChangeText=\{draft\.type\}/, /onTranscript=\{draft\.type\}/],
  'app/(tabs)/today.tsx': [/useDraft\(`close-note:\$\{/, /useDraft\(`close-carry:\$\{/, /onChangeText=\{closeNote\.type\}/, /onChangeText=\{carry\.type\}/],
  'app/settings/life.tsx': [/useFormDraft\('life-person'/, /useFormDraft\('life-item'/, /personForm\.type\(\{ personName \}\)/, /itemForm\.type\(\{ title \}\)/],
  'src/components/coach/ExecutiveReviewTools.tsx': [/useDraft\('review-tools'/, /worksheet\.type\(/, /worksheet\.sent\(worksheet\.value, sentFields\)/],
  'app/review.tsx': [/readDraft<string>\(owner, `review:/, /onChangeText=\{\(v\) => \{ setAdjustment\(v\); keepDraft\(owner, `review:/, /dropSent\(owner, `review:/],
  'app/plan-year.tsx': [/keepDraft\(owner, 'plan-year', words \?/, /readDraft<[^\n]*>\(owner, 'plan-year'\)/],
  'app/next-sale.tsx': [/readDraft<OpportunityFormDraft>\(owner, oppSlot\(/, /keepDraft\(owner, oppSlot\(next\), next/, /dropSent\(owner, oppSlot\(draft\), draft\)/],
};
test('each of the eight screens keeps what is typed', async () => {
  assert.equal(Object.keys(WIRED).length, 8);
  for (const [file, rules] of Object.entries(WIRED)) {
    const text = await src(file);
    for (const rule of rules) assert.match(text, rule, `${file} ${rule}`);
  }
});

const feel = async (os, motor) => {
  globalThis.__os = os; globalThis.__motor = motor; globalThis.__felt = [];
  const app = await load('haptics');
  app.tap(); app.success(); app.error();
  await new Promise((r) => setImmediate(r));
  return globalThis.__felt;
};

test('tap, saved and not saved each have their own answer, and the website stays still', async () => {
  assert.deepEqual(await feel('ios'), ['impact:light', 'notification:success', 'notification:error']);
  assert.deepEqual(await feel('android'), ['android:context-click', 'android:confirm', 'android:reject']);
  assert.deepEqual(await feel('web'), []);
});

test('a phone with no motor, or haptics off, never turns a tap into an error', async () => {
  assert.equal((await feel('ios', 'throws')).length, 3);
  assert.equal((await feel('ios', 'rejects')).length, 3);
});

test('only a main button answers a tap, once per press, and not while it is working', async () => {
  globalThis.__os = 'ios'; globalThis.__motor = undefined;
  const { Button } = await load('ui');
  const press = (props) => {
    const view = mount(() => Button({ label: 'Go', onPress: () => {}, ...props }));
    const find = (node) => (node?.type === 'Pressable' ? node : [node?.props?.children].flat().filter(Boolean).map(find).find(Boolean));
    globalThis.__felt = [];
    find(view.out).props.onPress();
    return globalThis.__felt;
  };
  assert.deepEqual(press({}), ['impact:light']);
  assert.deepEqual(press({ variant: 'accent' }), ['impact:light']);
  for (const variant of ['secondary', 'ghost', 'danger', 'destructive']) assert.deepEqual(press({ variant }), [], variant);
  assert.deepEqual(press({ busy: true }), []);
  assert.deepEqual(press({ disabled: true }), []);
});

test('haptics are called only from a press or the answer to a save, never from scrolling or a timer', async () => {
  const calls = [];
  for (const dir of ['app', 'src']) {
    for (const file of await readdir(join(appDir, dir), { recursive: true })) {
      if (!/\.tsx?$/.test(file) || file === 'haptics.ts') continue;
      for (const line of (await src(join(dir, file))).split('\n')) {
        if (!line.includes('haptics.')) continue;
        assert.doesNotMatch(line, /onScroll|setInterval|setTimeout|useEffect|onContentSizeChange|\bfor\s*\(|\.map\(/, `${dir}/${file}`);
        calls.push(`${dir}/${file}`);
      }
    }
  }
  assert.deepEqual([...new Set(calls)].sort(), [
    'app/(tabs)/today.tsx', 'app/diary.tsx', 'app/next-sale.tsx', 'app/plan-year.tsx', 'app/review.tsx', 'src/components/ui.tsx',
  ]);
});
