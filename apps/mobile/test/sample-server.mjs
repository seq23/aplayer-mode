// The real sample server of the web preview, bundled for a test and started with what a walk stores
// in the browser. Shared by the join walk and by the check that the sample answers like the API.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const appDir = fileURLToPath(new URL('../', import.meta.url));

export async function sampleServer(state) {
  const stubs = {
    'intake/storage': `const m = new Map([['apm.preview.state.v1', ${JSON.stringify(JSON.stringify(state))}]]); export const readSync = (k) => m.get(k) ?? null; export const writeSync = (k, v) => { m.set(k, v); }; export const removeSync = (k) => { m.delete(k); };`,
    'react-native': "export const Platform = { OS: 'web' };",
  };
  const bundle = await build({
    stdin: { contents: "export { previewRequest } from './src/preview/server'; export { heldPlanName } from './src/billing/joinPlans';", resolveDir: appDir, loader: 'ts' },
    platform: 'node', format: 'cjs', bundle: true, write: false, logLevel: 'silent',
    plugins: [{
      name: 'stand-ins',
      setup(b) {
        b.onResolve({ filter: /(intake\/storage|^react-native)$/ }, (a) => ({ path: a.path.endsWith('storage') ? 'intake/storage' : a.path, namespace: 'stand-in' }));
        b.onLoad({ filter: /.*/, namespace: 'stand-in' }, (a) => ({ contents: stubs[a.path], loader: 'js' }));
      },
    }],
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', bundle.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}
