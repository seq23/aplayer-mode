// The iOS store build renews its signing profile before it builds. The step's own shell is run here with a
// stand-in for npx, so what is proven is what it does: the key it writes, what eas-cli is handed, and that the
// key is gone afterwards, pass or fail.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const workflow = await readFile(new URL('../../../.github/workflows/ios-store-build.yml', import.meta.url), 'utf8');
const steps = workflow.split(/^ {6}- /m).slice(1);
const signing = steps.findIndex((s) => s.startsWith('name: Signing profiles'));
const build = steps.findIndex((s) => s.startsWith('name: Build the store .ipa'));

const script = () => steps[signing].split(/^ {8}run: \|\n/m)[1].split('\n').map((line) => line.slice(10)).join('\n');

async function run({ npxExit = 0, teamId = 'TEAM123456', says = '' } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'apm-signing-'));
  const temp = join(dir, 'temp');
  const npx = join(dir, 'npx');
  spawnSync('mkdir', [temp]);
  await writeFile(npx, `#!/bin/sh
{ echo "args $*"; echo "key $EXPO_ASC_API_KEY_PATH"; echo "plugin $EAS_LOCAL_BUILD_PLUGIN_PATH"; echo "p8env $ASC_P8"
  echo "contents $(cat "$EXPO_ASC_API_KEY_PATH")"; ls -l "$EXPO_ASC_API_KEY_PATH" | cut -c1-10; } > "${dir}/seen"
printf '%s\\n' "${says}" >&2
exit ${npxExit}
`);
  await chmod(npx, 0o755);
  const done = spawnSync('bash', ['-eo', 'pipefail', '-c', script()], {
    env: { PATH: `${dir}:/usr/bin:/bin`, RUNNER_TEMP: temp, ASC_P8: 'not-a-real-key', EXPO_APPLE_TEAM_ID: teamId, EAS_CLI: 'eas-cli@27.11.0' },
    encoding: 'utf8',
  });
  const seen = await readFile(join(dir, 'seen'), 'utf8').catch(() => '');
  const left = await readdir(temp);
  await rm(dir, { recursive: true, force: true });
  return { status: done.status, out: done.stdout, seen, left, temp };
}

test('the signing step comes before the store build and is handed the App Store Connect key', () => {
  assert.ok(signing >= 0, 'there is a signing step');
  assert.ok(signing < build, 'it runs before the build');
  for (const line of [
    'EXPO_ASC_KEY_ID: ${{ secrets.ASC_API_KEY_ID }}',
    'EXPO_ASC_ISSUER_ID: ${{ secrets.ASC_API_ISSUER_ID }}',
    'ASC_P8: ${{ secrets.ASC_API_KEY_P8 }}',
    'EXPO_APPLE_TEAM_ID: ${{ vars.APPLE_TEAM_ID }}',
    'working-directory: apps/mobile',
  ]) assert.ok(steps[signing].includes(line), line);
});

test('the signing step asks eas-cli to build nothing with a private key file, then removes it', async () => {
  const r = await run();
  assert.equal(r.status, 0);
  assert.match(r.seen, /^args --yes eas-cli@27\.11\.0 build --platform ios --profile production --local --non-interactive$/m);
  assert.match(r.seen, new RegExp(`^key ${r.temp}/signing-key\\.p8$`, 'm'));
  assert.match(r.seen, /^plugin \/usr\/bin\/true$/m);
  assert.match(r.seen, /^p8env $/m);
  assert.match(r.seen, /^contents not-a-real-key$/m);
  assert.match(r.seen, /^-rw-------/m);
  assert.deepEqual(r.left, []);
});

test('a failed signing check stops the run and still removes the key', async () => {
  const r = await run({ npxExit: 1 });
  assert.equal(r.status, 1);
  assert.match(r.seen, /^contents not-a-real-key$/m);
  assert.doesNotMatch(r.out, /OUTPUT signing/);
  assert.deepEqual(r.left, []);
});

// eas-cli 27.11.0 exits 0 after either warning, having checked nothing with Apple.
test('a signing check eas-cli skipped stops the run by name', async () => {
  for (const says of [
    "Skipping Provisioning Profile validation on Apple Servers because we aren't authenticated.",
    'Skipping Provisioning Profile validation on Apple servers due to an unexpected validation error. Continuing with local validation result.',
  ]) {
    const r = await run({ says });
    assert.equal(r.status, 1, says);
    assert.match(r.out, /NAMED STOP \[SIGNING_CHECK_SKIPPED\]/);
    assert.doesNotMatch(r.out, /OUTPUT signing/);
    assert.deepEqual(r.left, []);
  }
});

// The job sets it for the build, the step sets it for the profile check: eas-cli must never change Apple's capabilities.
test('both the job and the signing step keep eas-cli from switching Apple capabilities', () => {
  assert.match(workflow, /^ {6}EXPO_NO_CAPABILITY_SYNC: '1'$/m);
  assert.match(steps[signing], /^ {10}EXPO_NO_CAPABILITY_SYNC: '1'$/m);
  assert.match(steps[signing], /^ {10}EXPO_APPLE_TEAM_TYPE: INDIVIDUAL$/m);
});

test('without the team id the step stops by name before eas-cli runs', async () => {
  const r = await run({ teamId: '' });
  assert.equal(r.status, 1);
  assert.match(r.out, /NAMED STOP \[APPLE_TEAM_ID_MISSING\]/);
  assert.equal(r.seen, '');
});
