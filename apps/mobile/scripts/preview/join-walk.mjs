// How a walk opens /join. The free preview shows the phone app, where /join goes home, so every
// flow file at the repo root maps the screen with this storage: show the website build
// (PREVIEW_BUILD_KEY, src/preview/flag.ts), signed in to the sample account, 18+ confirmed. The
// account already holds the sample plan, so /join says so and offers "Go to your plan": the preview
// has no checkout address, and a screen with nothing to tap fails the walk.
// The boss-os runner has no include, so this one source writes the entry into each flow file and
// test/preview-web-walk.test.mjs fails when one differs from it.
//   node apps/mobile/scripts/preview/join-walk.mjs     rewrite every tap-through*.json
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const JOIN_BUILD_KEY = 'apm.preview.build.v1';

export const JOIN_WALK = {
  [JOIN_BUILD_KEY]: 'web',
  'apm.preview.session.v1': { kind: 'account' },
  'apm.preview.state.v1': {
    holdsSamplePlan: true,
    consents: {
      ageConfirmedAt: '2026-11-27T12:00:00.000Z',
      healthData: { decision: 'declined', recordedAt: '2026-11-27T12:00:00.000Z', policyVersion: '2026-10-08' },
    },
  },
};

export const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));

export const flowFiles = () => readdirSync(repoRoot).filter((name) => /^tap-through.*\.json$/.test(name)).sort();

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  for (const name of flowFiles()) {
    const path = resolve(repoRoot, name);
    const flow = JSON.parse(readFileSync(path, 'utf8'));
    flow.route_storage_for = { ...flow.route_storage_for, '/join': JOIN_WALK };
    writeFileSync(path, `${JSON.stringify(flow, null, 2)}\n`);
    console.log(`OUTPUT ${name}: /join mapped`);
  }
}
