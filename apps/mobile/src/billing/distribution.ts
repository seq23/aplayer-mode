// Which build this is, and so where it may take payment (docs/33 §9). Pure: no React Native
// imports, so apps/mobile/test runs it in Node.
//
//   store    — an App Store / Google Play build. Buys ONLY through the store (RevenueCat SDK).
//              Never renders, links to or builds a web checkout (App Store 3.1.1, Play payments).
//   sideload — the Android APK downloaded from aplayermode.com (scripts/build-android-apk.sh).
//              No store to buy from: card checkout (RevenueCat Web Billing).
//   web      — the web app (app.aplayermode.com). Card checkout.
//
// The flag is EXPO_PUBLIC_APM_DISTRIBUTION, inlined at build time. Fail closed: iOS is
// ALWAYS `store` whatever the flag says, and a native build without the flag is `store`.
export type Distribution = 'store' | 'sideload' | 'web';

export function resolveDistribution(platformOS: string, flag: string | undefined): Distribution {
  if (platformOS === 'web') return 'web';
  if (platformOS === 'android' && flag === 'sideload') return 'sideload';
  return 'store';
}

/** The free preview shows the phone app unless a walk asks for the website build; anything else is the phone app. */
export function previewDistribution(platformOS: string, asked: string | null): Distribution {
  return platformOS === 'web' && asked === 'web' ? 'web' : 'store';
}

/** Card checkout (RevenueCat Web Billing) exists ONLY in the web app and the sideload APK. */
export function webCheckoutAllowed(distribution: Distribution): boolean {
  return distribution === 'web' || distribution === 'sideload';
}

/**
 * The Virtual AI Coach (the coach add-on and the Autopilot + Coach bundle) is an app feature ONLY:
 * sold in App Store / Google Play builds, never by card in the web app or sideload APK
 * (her ruling 18 Dec 2026: "i think the coach shoudl be an app feature only for APM").
 */
export function coachSoldIn(distribution: Distribution): boolean {
  return distribution === 'store';
}

/** The build flag as inlined by Expo (static member access, so babel-preset-expo inlines it). */
export const DISTRIBUTION_FLAG: string | undefined = process.env.EXPO_PUBLIC_APM_DISTRIBUTION;
