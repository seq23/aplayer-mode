// The device gate (.github/workflows/device-gate.yml) runs when the app changes, never on a timer (her ruling 10 Dec
// 2026). "The app" is every file that ends up in the build, read here from the app's own imports as TypeScript resolves
// them (tsconfig paths, workspace packages, .ios/.native files, JSON), plus every relative require() (images, fonts)
// and every local file app.json names outside its web section (config plugins, icons). Each must sit under the gate's build-paths, and both
// triggers must list every build path, or a change to it ships without the Simulator ever opening it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';

const APP = resolve(import.meta.dirname, '..');
const ROOT = resolve(APP, '../..');
const WF = readFileSync(join(ROOT, '.github/workflows/device-gate.yml'), 'utf8');
const BUILD_PATHS = WF.match(/^\s+build-paths: (.+)$/m)[1].split(/\s+/);

/** Every repo file the app's build reads: what its route files import, followed through the repo, and app.json's files. */
export function bundled(app = APP, root = ROOT) {
  const parsed = ts.getParsedCommandLineOfConfigFile(join(app, 'tsconfig.json'), {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: d => { throw new Error(String(d.messageText)); } });
  const walk = d => readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
  const entries = walk(join(app, 'app')).filter(f => /\.[jt]sx?$/.test(f));
  const program = ts.createProgram(entries, { ...parsed.options, noEmit: true, allowJs: true, resolveJsonModule: true, moduleSuffixes: ['.ios', '.native', ''] });
  const out = new Set([join(app, 'app.json')]);
  const local = (from, spec) => {
    const p = resolve(dirname(from), spec);
    const hit = [p, `${p}.js`, `${p}.ts`, join(p, 'index.js')].find(f => existsSync(f) && statSync(f).isFile());
    if (hit) out.add(hit);
  };
  const strings = v => typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : [];
  // The web section (favicon) never reaches the phone build.
  const { web: _web, ...native } = JSON.parse(readFileSync(join(app, 'app.json'), 'utf8')).expo;
  for (const s of strings(native)) if (/^\.\.?\//.test(s)) local(join(app, 'app.json'), s);
  for (const sf of program.getSourceFiles()) {
    if (sf.fileName.includes('/node_modules/')) continue;
    out.add(sf.fileName);
    const visit = n => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'require' && n.arguments[0] && ts.isStringLiteral(n.arguments[0]) && /^\.\.?\//.test(n.arguments[0].text)) local(sf.fileName, n.arguments[0].text);
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return [...out].map(f => relative(root, f)).sort();
}
const under = (f, paths) => paths.some(p => f === p || f.startsWith(`${p}/`));

test('every file the app build reads is under the device gate\'s build-paths', () => {
  const files = bundled();
  // Rule 0: the walk must have seen the app, never pass on an empty list.
  for (const f of ['apps/mobile/app/_layout.tsx', 'apps/mobile/public/testimonials.json', 'apps/mobile/plugins/optional-hardware.js', 'apps/mobile/assets/icon.png', 'services/api/src/coach/machine.ts'])
    assert.ok(files.includes(f), `the walk never reached ${f}`);
  assert.deepEqual(files.filter(f => !under(f, BUILD_PATHS)), [], 'bundled files outside build-paths');
});

test('the device gate runs on app changes, never on a timer: both triggers list every build path', () => {
  const on = WF.slice(WF.indexOf('\non:'), WF.search(/\n(permissions|concurrency|jobs):/));
  assert.doesNotMatch(on, /^\s*schedule:/m, 'no daily run of unchanged code');
  const pathsOf = trigger => {
    const block = on.split(new RegExp(`^  ${trigger}:\\n`, 'm'))[1]?.split(/^  \S/m)[0] ?? '';
    return { block, paths: [...block.matchAll(/^\s+- '([^']+)'/gm)].map(m => m[1]) };
  };
  const covers = (paths, p) => paths.includes(p) || paths.includes(`${p}/**`);
  for (const trigger of ['pull_request', 'push']) {
    const { paths } = pathsOf(trigger);
    for (const p of [...BUILD_PATHS, 'apps/mobile/scripts/device-gate', '.github/workflows/device-gate.yml'])
      assert.ok(covers(paths, p), `${trigger} paths miss ${p}`);
  }
  assert.match(pathsOf('push').block, /branches: \[main, 'device-gate\/mutate\*\*'\]/);
  // the full test starts once, at land: a push to a PR starts none and only cancels the older commit's run
  assert.match(pathsOf('pull_request').block, /^    types: \[synchronize\]$/m);
  assert.match(WF, /^    if: github\.event_name != 'pull_request'(\s+#.*)?$/m);
  assert.match(WF, /^  group: device-gate-.*\|\| github\.head_ref \|\| github\.ref_name \}\}$/m);
});
