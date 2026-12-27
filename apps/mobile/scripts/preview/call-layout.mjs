// The live call screen must never draw over itself, at any text size (26 Dec 2026: at the largest
// size the coach's photo covered the clock, the minutes left ran into the line below it, and the
// "End call" and "Urgent help" names touched). This renders the REAL CallScreen in a real browser,
// on a small and a normal phone, at normal and at the largest text, in every state, and fails when
// any words or pictures overlap, a control leaves the screen or cannot be tapped, or the minutes
// left need a scroll to be seen.
//
//   node scripts/preview/call-layout.mjs [--shots <dir>]
//
// PLAYWRIGHT_MODULE and CHROMIUM_PATH point at a browser installed outside the repo.
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';

const here = import.meta.dirname;
const app = resolve(here, '../..');
const repo = resolve(app, '../..');
const require = createRequire(join(app, 'package.json'));
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ?? '@playwright/test');
const shotsAt = process.argv.indexOf('--shots');
const shots = shotsAt > 0 ? resolve(process.argv[shotsAt + 1]) : null;
if (shots) mkdirSync(shots, { recursive: true });

// Everything the screen does not draw with: native modules, the network, the call itself.
const STUBS = {
  safeArea: `import { View } from 'react-native';
    export function SafeAreaView({ edges, style, ...rest }) {
      const inset = window.__case.inset;
      return <View {...rest} style={[style, { paddingTop: inset.top, paddingBottom: inset.bottom + 16 }]} />;
    }`,
  keepAwake: 'export const activateKeepAwakeAsync = async () => {}; export const deactivateKeepAwake = () => {};',
  font: 'export const useFonts = () => [true, null];',
  fontFile: 'export const Outfit_600SemiBold = 1, Outfit_700Bold = 1, NunitoSans_400Regular = 1, NunitoSans_600SemiBold = 1, NunitoSans_700Bold = 1;',
  icon: `import { View } from 'react-native';
    export default function Feather({ size }) { return <View style={{ width: size, height: size }} />; }`,
  video: `import { View } from 'react-native';
    export function CoachVideoView() { return <View testID="call-video" style={{ flex: 1, backgroundColor: '#333' }} />; }`,
  nothing: 'export default {};',
  calls: `export const useCoachCall = () => ({}); export const askForRatingAfterWin = () => {}; export const isCompletedCindyCall = () => false;
    export const CrisisLineButtons = () => null; export const TryAgain = () => null; export const useTryAgain = () => ({});
    export const readSync = () => null; export const writeSync = () => {};
    export const tap = () => {}; export const success = () => {}; export const warning = () => {}; export const selection = () => {};
    export const randomUUID = () => 'id'; export const Conversation = {}; export const connectSampleCall = () => {};
    export const acceptLiveNotice = () => {}; export const endLiveCall = () => {}; export const startLiveCall = () => {};
    export class ApiError extends Error {} export const plainError = () => '';
    export const callRuntimePlatform = () => 'web'; export const openAppSettings = () => {}; export const requestCallPermissions = () => {};`,
};
const STUBBED = [
  [/^react-native-safe-area-context$/, 'safeArea'],
  [/^expo-keep-awake$/, 'keepAwake'],
  [/^expo-font$/, 'font'],
  [/^@expo-google-fonts\//, 'fontFile'],
  [/^@expo\/vector-icons\/Feather$/, 'icon'],
  [/\/CoachVideoView$/, 'video'],
  [/\/(useCoachCall|askForRating|ratingPrompt|CrisisLineButtons|tryAgain|storage|haptics|apmApi|errors|sampleCall|callRuntime)$|^expo-crypto$|^@elevenlabs\/client$/, 'calls'],
];

const stubs = {
  name: 'stubs',
  setup(b) {
    for (const [filter, name] of STUBBED) b.onResolve({ filter }, () => ({ path: name, namespace: 'stub' }));
    b.onResolve({ filter: /^react-native$/ }, () => ({ path: require.resolve('react-native-web') }));
    b.onResolve({ filter: /^@apm\/policy$/ }, () => ({ path: join(repo, 'packages/policy/src/index.ts') }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => ({ contents: STUBS[args.path], loader: 'jsx', resolveDir: app }));
  },
};

async function bundle(preview) {
  const out = await build({
    entryPoints: [join(here, 'call-layout.entry.jsx')],
    bundle: true, write: false, format: 'iife', jsx: 'automatic', logLevel: 'error',
    plugins: [stubs],
    resolveExtensions: ['.web.tsx', '.web.ts', '.tsx', '.ts', '.web.js', '.js', '.jsx', '.json'],
    loader: { '.js': 'jsx', '.jpg': 'dataurl', '.png': 'dataurl' },
    define: {
      __DEV__: 'false',
      global: 'globalThis',
      'process.env.NODE_ENV': '"production"',
      'process.env.EXPO_PUBLIC_APM_PREVIEW': preview ? '"1"' : '"0"',
      'process.env': '{}',
    },
  });
  return out.outputFiles[0].text;
}

const FONTS = [
  ['outfit', '600SemiBold', 'Outfit_600SemiBold'],
  ['outfit', '700Bold', 'Outfit_700Bold'],
  ['nunito-sans', '400Regular', 'NunitoSans_400Regular'],
  ['nunito-sans', '600SemiBold', 'NunitoSans_600SemiBold'],
  ['nunito-sans', '700Bold', 'NunitoSans_700Bold'],
].map(([family, weight, name]) => {
  const file = require.resolve(`@expo-google-fonts/${family}/${weight}/${name}.ttf`);
  if (!existsSync(file)) throw new Error(`NAMED STOP [FONT_MISSING] ${file}`);
  return `@font-face{font-family:${name};src:url(data:font/ttf;base64,${readFileSync(file).toString('base64')})}`;
}).join('');

const PHONES = [
  { name: '320', width: 320, height: 568, inset: { top: 20, bottom: 0 } },
  { name: '390', width: 390, height: 844, inset: { top: 47, bottom: 34 } },
];
// iOS's largest accessibility size is about 3.1; every style stops at its own cap before that.
const SIZES = [{ name: 'normal', textScale: 1 }, { name: 'largest', textScale: 3.1 }];
const STATES = ['connecting', 'speaking', 'muted', 'fallback', 'video'];

/** In the page: every fault on the screen as it stands, without scrolling. */
function inspect({ state, inset }) {
  const faults = [];
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const dialog = document.querySelector('[role="dialog"]');
  if (!dialog) return { faults: ['the call screen did not render'] };

  const clip = (rect, el) => {
    let { left, top, right, bottom } = rect;
    for (let node = el.parentElement; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
      const box = node.getBoundingClientRect();
      left = Math.max(left, box.left); top = Math.max(top, box.top);
      right = Math.min(right, box.right); bottom = Math.min(bottom, box.bottom);
    }
    return { left, top, right, bottom };
  };
  const shown = (r) => r.right - r.left > 0.5 && r.bottom - r.top > 0.5;

  const items = [];
  const texts = [];
  const walker = document.createTreeWalker(dialog, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const words = node.textContent.trim();
    if (!words) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const lines = [...range.getClientRects()];
    const text = { words, node, el: node.parentElement, lines, visible: lines.map((l) => clip(l, node)).filter(shown) };
    texts.push(text);
    for (const line of text.visible) items.push({ what: `"${words.slice(0, 40)}"`, key: node, el: text.el, ...line });
  }
  for (const [testid, what] of [['call-photo', 'the coach photo'], ['call-video', 'the video']]) {
    const el = dialog.querySelector(`[data-testid="${testid}"]`);
    if (!el) continue;
    const box = clip(el.getBoundingClientRect(), el);
    if (shown(box)) items.push({ what, key: el, el, ...box });
  }
  const buttons = [...dialog.querySelectorAll('[role="button"]')];
  for (const button of buttons) {
    const circle = button.firstElementChild;
    items.push({ what: `the ${button.getAttribute('aria-label')} circle`, key: circle, el: circle, ...circle.getBoundingClientRect().toJSON() });
  }
  for (let i = 0; i < items.length; i += 1) {
    for (let j = i + 1; j < items.length; j += 1) {
      const a = items[i];
      const b = items[j];
      if (a.key === b.key || a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (x > 2 && y > 2) faults.push(`${a.what} is drawn over ${b.what} (${Math.round(x)}x${Math.round(y)} px)`);
    }
  }

  const wanted = ['End call', 'Urgent help', ...(state === 'video' ? [] : [state === 'muted' ? 'Unmute' : 'Mute'])];
  const spans = [];
  for (const label of wanted) {
    const button = buttons.find((b) => b.getAttribute('aria-label') === label);
    if (!button) { faults.push(`no ${label} button`); continue; }
    const box = button.getBoundingClientRect();
    if (box.left < -0.5 || box.right > vw + 0.5 || box.top < inset.top - 0.5 || box.bottom > vh - inset.bottom + 0.5) {
      faults.push(`${label} is not fully on the screen (${Math.round(box.left)},${Math.round(box.top)} to ${Math.round(box.right)},${Math.round(box.bottom)} of ${vw}x${vh})`);
    }
    const name = texts.find((t) => button.contains(t.el));
    if (!name) { faults.push(`${label} has no visible name`); continue; }
    for (const target of [button.firstElementChild.getBoundingClientRect(), name.lines[0]]) {
      const hit = document.elementFromPoint((target.left + target.right) / 2, (target.top + target.bottom) / 2);
      if (!hit || !button.contains(hit)) faults.push(`a tap on ${label} lands somewhere else`);
    }
    for (const match of name.node.textContent.matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(name.node, match.index);
      range.setEnd(name.node, match.index + match[0].length);
      if (range.getClientRects().length > 1) faults.push(`the word "${match[0]}" under the ${label} button is broken in two`);
    }
    spans.push({ label, left: Math.min(...name.lines.map((l) => l.left)), right: Math.max(...name.lines.map((l) => l.right)) });
  }
  spans.sort((a, b) => a.left - b.left);
  for (let i = 1; i < spans.length; i += 1) {
    const gap = spans[i].left - spans[i - 1].right;
    if (gap < 4) faults.push(`the names "${spans[i - 1].label}" and "${spans[i].label}" touch (${gap.toFixed(1)} px apart)`);
  }

  const whole = (t) => t.visible.length === t.lines.length && t.visible.every((v, i) => v.bottom - v.top >= t.lines[i].height - 1);
  const clock = texts.find((t) => /^\d\d:\d\d$/.test(t.words));
  if (!clock || !whole(clock)) faults.push('the call clock is not fully visible');
  if (state !== 'connecting') {
    const left = texts.find((t) => t.words.endsWith('left in this call'));
    if (!left || !whole(left)) faults.push('the minutes left cannot be seen without scrolling');
    else if (texts.filter((t) => t.words.endsWith('left in this call')).length > 1) faults.push('the minutes left are written twice');
  }
  const photo = dialog.querySelector('[data-testid="call-photo"]');
  return { faults, photo: photo ? Math.round(photo.getBoundingClientRect().width) : 0, texts: texts.map((t) => [t.words, ...t.lines.map((l) => [l.left, l.top, l.width].map(Math.round).join(','))].join(' ')) };
}

/** In the page: scroll the middle to its end; its last words must then be fully on show. */
function scrollToEnd() {
  const dialog = document.querySelector('[role="dialog"]');
  const middle = [...dialog.querySelectorAll('div')].find((el) => ['auto', 'scroll'].includes(getComputedStyle(el).overflowY));
  if (!middle) return ['the middle of the call screen does not scroll'];
  middle.scrollTop = middle.scrollHeight;
  const walker = document.createTreeWalker(middle, NodeFilter.SHOW_TEXT);
  let last = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) if (node.textContent.trim()) last = node;
  if (!last) return [];
  const range = document.createRange();
  range.selectNodeContents(last);
  const end = [...range.getClientRects()].at(-1);
  const box = middle.getBoundingClientRect();
  return end.bottom <= box.bottom + 1 ? [] : [`"${last.textContent.slice(0, 40)}" cannot be scrolled into view`];
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
let failed = 0;
let cases = 0;
try {
  for (const preview of [false, true]) {
    const code = await bundle(preview);
    for (const phone of PHONES) {
      for (const size of SIZES) {
        for (const state of STATES) {
          const id = `${state}-${phone.name}-${size.name}${preview ? '-preview-line' : ''}`;
          const page = await browser.newPage({ viewport: { width: phone.width, height: phone.height }, reducedMotion: 'reduce' });
          const errors = [];
          page.on('pageerror', (e) => errors.push(e.message));
          await page.route('**/*', (route) => route.abort());
          await page.setContent(`<!doctype html><meta charset="utf-8"><style>${FONTS}html,body,#root{margin:0;height:100%}</style><div id="root"></div>`);
          await page.evaluate((value) => { window.__case = value; }, { state, textScale: size.textScale, inset: phone.inset });
          await page.addScriptTag({ content: code });
          await page.evaluate(() => document.fonts.ready);
          await page.waitForTimeout(700); // the screen slides in, then measures itself
          const result = await page.evaluate(inspect, { state, inset: phone.inset });
          if (shots) await page.screenshot({ path: join(shots, `${id}.png`) });
          const faults = [...errors, ...result.faults, ...(errors.length ? [] : await page.evaluate(scrollToEnd))];
          if (size.textScale === 1 && phone.name === '390' && state !== 'video' && result.photo !== 200) faults.push(`at normal size the photo ring is ${result.photo} px, not the full 200`);
          cases += 1;
          if (faults.length) failed += 1;
          console.log(`${faults.length ? 'FAIL' : 'pass'} ${id}${faults.map((f) => `\n     ${f}`).join('')}`);
          if (process.env.CALL_LAYOUT_TEXTS) console.log(JSON.stringify({ id, texts: result.texts }));
          await page.close();
        }
      }
    }
  }
} finally {
  await browser.close();
}
if (cases !== PHONES.length * SIZES.length * STATES.length * 2) {
  console.log(`NAMED STOP [CASES_MISSING] ran ${cases}`);
  process.exit(1);
}
console.log(failed ? `NAMED STOP [CALL_SCREEN_OVERLAPS] ${failed} of ${cases} screens have faults` : `call screen layout: ${cases} screens, no faults`);
process.exit(failed ? 1 : 0);
