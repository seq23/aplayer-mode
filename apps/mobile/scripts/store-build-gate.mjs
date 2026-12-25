#!/usr/bin/env node
// Store build gate: EAS runs this as the `eas-build-pre-install` hook on every EAS build, cloud
// or --local. A production (store) binary without the platform's RevenueCat public key would ship
// a paywall that cannot buy, so it is refused before anything is installed:
//   android → EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY must be a Google key (goog_…);
//   ios     → EXPO_PUBLIC_REVENUECAT_IOS_API_KEY must be an Apple key (appl_…).
// Other profiles (development, preview) pass untouched. The keys live in the EAS "production"
// environment (docs/33 §3 step 7); they are never printed, only their prefix is checked.
// A production build is also refused when the store reviewer's sign-in route does not answer
// (RUNBOOK "Store review sign-in"): the address alone, with no code, so nobody signs in and no try
// is taken. Run that check alone before pressing Submit for review:
//   node scripts/store-build-gate.mjs --review-signin
// Node built-ins only: the hook runs before npm install.
import { pathToFileURL } from 'node:url';

export const STORE_KEYS = {
  android: { name: 'EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY', prefix: 'goog_' },
  ios: { name: 'EXPO_PUBLIC_REVENUECAT_IOS_API_KEY', prefix: 'appl_' },
};

/** Returns { ok, line }. Never includes a key value in the line. */
export function storeBuildGate(env) {
  const profile = env.EAS_BUILD_PROFILE;
  const platform = env.EAS_BUILD_PLATFORM;
  if (profile !== 'production') return { ok: true, line: `OUTPUT store-build-gate: profile ${profile ?? '(none)'} is not a store build, nothing to check` };
  const key = STORE_KEYS[platform];
  if (!key) return { ok: false, line: `NAMED STOP [STORE_BUILD_PLATFORM_UNKNOWN] production build with EAS_BUILD_PLATFORM=${platform ?? '(unset)'}: refusing to pass on nothing` };
  const value = (env[key.name] ?? '').trim();
  if (!value) return { ok: false, line: `NAMED STOP [REVENUECAT_KEY_MISSING] ${platform} production build has no ${key.name}: set it in the EAS production environment (docs/33 §3 step 7)` };
  if (!value.startsWith(key.prefix) || value.length < key.prefix.length + 10) {
    return { ok: false, line: `NAMED STOP [REVENUECAT_KEY_WRONG] ${key.name} is not a ${key.prefix}… key: a ${platform} store build would ship a paywall that cannot buy` };
  }
  return { ok: true, line: `OUTPUT store-build-gate: ${platform} production build has a ${key.prefix}… RevenueCat key` };
}

/** The public address and route of the one review account (pinned to the config by the test). */
export const REVIEW_SIGNIN = { url: 'https://api.aplayermode.com/v1/auth/review-login', email: 'appreview@aplayermode.com' };

/** Returns { ok, line }. Anything but a plain "yes, the reviewer signs in with a code" is a refusal. */
export async function reviewSignInGate(fetchImpl = fetch, timeoutMs = 20_000) {
  const stop = (name, what) => ({ ok: false, line: `NAMED STOP [${name}] the store reviewer sign-in ${what}: a reviewer could not sign in, so nothing goes to a store (RUNBOOK "Store review sign-in")` });
  let response; let body;
  try {
    response = await fetchImpl(REVIEW_SIGNIN.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: REVIEW_SIGNIN.email }), signal: AbortSignal.timeout(timeoutMs) });
    if (response.status !== 200) return stop('REVIEW_SIGNIN_OFF', `answered ${response.status}, not 200`);
    body = await response.json();
  } catch {
    return stop('REVIEW_SIGNIN_UNREADABLE', 'could not be read');
  }
  if (body?.review !== true) return stop('REVIEW_SIGNIN_UNREADABLE', 'answered 200 without saying this address signs in with a code');
  return { ok: true, line: 'OUTPUT store-build-gate: the store reviewer sign-in answers 200' };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const say = ({ ok, line }) => { (ok ? console.log : console.error)(line); if (!ok) process.exit(1); };
  const alone = process.argv.includes('--review-signin');
  if (!alone) say(storeBuildGate(process.env));
  if (alone || process.env.EAS_BUILD_PROFILE === 'production') say(await reviewSignInGate());
}
