#!/usr/bin/env node
// Installs the Android NDK that React Native's Gradle build asks for BEFORE the store build, retrying a bad
// download. Without it Gradle downloads the NDK itself mid-build, once: on 9 Dec 2026 (run 48365034262) that
// download came back corrupt ("Archive is not a ZIP archive") and the whole store build failed.
// The version is read from react-native's own gradle/libs.versions.toml, so an upgrade never leaves it stale.
// Done only when the NDK folder's source.properties names that exact version; anything else is a named stop.
// usage: node scripts/android-ndk-install.mjs [app-dir]        (default apps/mobile; ANDROID_HOME in env)
//        node scripts/android-ndk-install.mjs --self-check     (fake sdkmanager; no download)
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { chmodSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function ndkVersionFromToml(text) {
  const m = String(text).match(/^\s*ndkVersion\s*=\s*"(\d+\.\d+\.\d+)"/m);
  return m ? m[1] : null;
}

export function installedRevision(sdk, version) {
  try {
    const props = readFileSync(path.join(sdk, 'ndk', version, 'source.properties'), 'utf8');
    const m = props.match(/^\s*Pkg\.Revision\s*=\s*(\S+)/m);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// Returns { ok, tries, why }. ok only when source.properties names the version after an install.
export async function installNdk({ sdk, sdkmanager, version, tries = 3, waitMs = 20_000, log = console.log }) {
  if (installedRevision(sdk, version) === version) return { ok: true, tries: 0, why: 'already installed' };
  let why = '';
  for (let i = 1; i <= tries; i += 1) {
    const r = spawnSync(sdkmanager, ['--install', `ndk;${version}`], { input: 'y\n'.repeat(20), encoding: 'utf8' });
    const rev = installedRevision(sdk, version);
    if (r.status === 0 && rev === version) return { ok: true, tries: i, why: 'installed' };
    const last = `${r.stderr || ''}\n${r.stdout || ''}`.trim().split('\n').filter(Boolean).pop() || '';
    why = r.error ? String(r.error.message) : `sdkmanager exit ${r.status}, installed revision ${rev ?? 'none'}${last ? `: ${last.slice(0, 200)}` : ''}`;
    log(`ndk;${version} try ${i}/${tries} failed (${why})`);
    rmSync(path.join(sdk, 'ndk', version), { recursive: true, force: true }); // a partial folder would fool Gradle
    if (i < tries) await pause(waitMs);
  }
  return { ok: false, tries, why };
}

async function selfCheck() {
  const bad = [];
  let n = 0;
  const expect = (name, cond) => { n += 1; if (!cond) bad.push(name); };
  expect('toml with ndkVersion', ndkVersionFromToml('[versions]\nminSdk = "24"\nndkVersion = "27.1.12297006"\n') === '27.1.12297006');
  expect('toml without ndkVersion is unread', ndkVersionFromToml('[versions]\nminSdk = "24"\n') === null);
  expect('empty toml is unread', ndkVersionFromToml('') === null);

  const v = '27.1.12297006';
  // A fake sdkmanager: $PLAN lists what each call does (good | corrupt | silent | wrong), one per line.
  const fake = (plan) => {
    const sdk = mkdtempSync(path.join(tmpdir(), 'ndk-selfcheck-'));
    writeFileSync(path.join(sdk, 'plan'), plan.join('\n') + '\n');
    const bin = path.join(sdk, 'sdkmanager');
    writeFileSync(bin, `#!/usr/bin/env bash
cat >/dev/null
d="${sdk}"; n=$(( $(cat "$d/calls" 2>/dev/null || echo 0) + 1 )); echo $n > "$d/calls"
step=$(sed -n "\${n}p" "$d/plan"); dir="$d/ndk/${v}"
case "$step" in
  good) mkdir -p "$dir"; printf 'Pkg.Desc = Android NDK\\nPkg.Revision = ${v}\\n' > "$dir/source.properties"; exit 0 ;;
  wrong) mkdir -p "$dir"; printf 'Pkg.Revision = 26.3.11579264\\n' > "$dir/source.properties"; exit 0 ;;
  silent) exit 0 ;;
  *) mkdir -p "$dir"; echo partial > "$dir/half.zip"; echo "java.util.zip.ZipException: Archive is not a ZIP archive" >&2; exit 1 ;;
esac
`);
    chmodSync(bin, 0o755);
    const calls = () => Number(existsSync(path.join(sdk, 'calls')) ? readFileSync(path.join(sdk, 'calls'), 'utf8') : 0);
    return { sdk, bin, calls };
  };
  const run = (f) => installNdk({ sdk: f.sdk, sdkmanager: f.bin, version: v, waitMs: 0, log: () => {} });

  let f = fake(['corrupt', 'good']);
  let r = await run(f);
  expect('a corrupt download is retried and the retry installs', r.ok && r.tries === 2 && f.calls() === 2);

  f = fake(['corrupt', 'corrupt', 'corrupt']);
  r = await run(f);
  expect('three corrupt downloads are a failure', !r.ok && f.calls() === 3 && /ZIP/.test(r.why));
  expect('a failed install leaves no partial NDK folder', !existsSync(path.join(f.sdk, 'ndk', v)));

  f = fake(['silent', 'silent', 'silent']);
  r = await run(f);
  expect('sdkmanager exit 0 with nothing installed is never done', !r.ok);

  f = fake(['wrong', 'wrong', 'wrong']);
  r = await run(f);
  expect('another NDK revision is never done', !r.ok);

  f = fake(['good']);
  await run(f);
  r = await run(f);
  expect('an NDK already there is not downloaded again', r.ok && r.tries === 0 && f.calls() === 1);

  r = await installNdk({ sdk: mkdtempSync(path.join(tmpdir(), 'ndk-selfcheck-')), sdkmanager: '/nonexistent/sdkmanager', version: v, waitMs: 0, log: () => {} });
  expect('a missing sdkmanager is a failure', !r.ok);

  if (bad.length) { console.error(`android-ndk-install self-check FAILED: ${bad.join('; ')}`); process.exit(1); }
  console.log(`OUTPUT android-ndk-install self-check: ${n} cases behave`);
}

async function main() {
  const app = path.resolve(process.argv[2] || 'apps/mobile');
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  if (!sdk) { console.error('NAMED STOP [ANDROID_HOME_MISSING] no Android SDK on this runner'); process.exit(1); }
  const sdkmanager = path.join(sdk, 'cmdline-tools', 'latest', 'bin', 'sdkmanager');
  if (!existsSync(sdkmanager)) { console.error(`NAMED STOP [SDKMANAGER_MISSING] ${sdkmanager}`); process.exit(1); }
  let toml;
  try {
    const rn = createRequire(path.join(app, 'package.json')).resolve('react-native/package.json');
    toml = readFileSync(path.join(path.dirname(rn), 'gradle', 'libs.versions.toml'), 'utf8');
  } catch (e) {
    console.error(`NAMED STOP [NDK_VERSION_UNREAD] react-native's gradle/libs.versions.toml not readable from ${app}: ${e.message}`);
    process.exit(1);
  }
  const version = ndkVersionFromToml(toml);
  if (!version) { console.error('NAMED STOP [NDK_VERSION_UNREAD] no ndkVersion in react-native gradle/libs.versions.toml'); process.exit(1); }
  const r = await installNdk({ sdk, sdkmanager, version });
  if (!r.ok) { console.error(`NAMED STOP [NDK_INSTALL_FAILED] ndk;${version} after ${r.tries} tries (${r.why})`); process.exit(1); }
  console.log(`OUTPUT android-ndk-install: ndk;${version} ready in ${path.join(sdk, 'ndk', version)} (${r.why}, ${r.tries} download tries)`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  if (process.argv[2] === '--self-check') await selfCheck();
  else await main();
}
