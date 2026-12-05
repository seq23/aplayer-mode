#!/usr/bin/env node
// Store listing paste gate: run before the listing text or screenshots go into App Store Connect or the Play
// Console (npm run store:listing-ready -w apps/mobile), and before the App Review notes go in. The listings and notes sell Cindy Mercer's live voice and video
// calls; those are switched on per environment in services/api/wrangler.jsonc (production vars
// COACH_LIVE_VOICE_ENABLED, COACH_LIVE_VIDEO_ENABLED), and the production deploy script deploys that file. A
// listing that sells calls production does not serve is a false promise, so the gate refuses it. A switch it
// cannot read is refused too, never passed. Node built-ins only.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** The production value of a wrangler var ("true", "false", …), or undefined when it cannot be read. */
export function productionVar(wranglerText, name) {
  const prod = wranglerText.indexOf('"production": {');
  if (prod < 0) return undefined;
  const m = wranglerText.slice(prod).replace(/^\s*\/\/.*$/gm, '').match(new RegExp(`"${name}"\\s*:\\s*"([^"]*)"`));
  return m?.[1];
}

/** True when the text sells live calls or video calls with the coach. */
export function sellsLiveCalls(text) {
  return /live (voice )?calls?|video calls?|voice or video|by voice or video/i.test(text);
}

/** Returns { ok, line }. */
export function listingReady({ texts, wrangler }) {
  const selling = texts.some(sellsLiveCalls);
  if (!selling) return { ok: true, line: 'OUTPUT store-listing-ready: the listings sell no live calls, nothing to check' };
  const voice = productionVar(wrangler, 'COACH_LIVE_VOICE_ENABLED'), video = productionVar(wrangler, 'COACH_LIVE_VIDEO_ENABLED');
  if (voice === undefined || video === undefined) return { ok: false, line: 'NAMED STOP [LIVE_SWITCH_UNREAD] could not read the production live-call switches in services/api/wrangler.jsonc: refusing to pass on nothing' };
  if (voice !== 'true' || video !== 'true') {
    return { ok: false, line: `NAMED STOP [LIVE_CALLS_OFF_IN_PRODUCTION] the listings sell live voice and video calls, but production has COACH_LIVE_VOICE_ENABLED=${voice} and COACH_LIVE_VIDEO_ENABLED=${video}: switch them on (and deploy) before the listing goes up` };
  }
  return { ok: true, line: 'OUTPUT store-listing-ready: the listings sell live voice and video calls, and production has both switched on' };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
  const apple = JSON.parse(read('../store/app-store.json')), play = JSON.parse(read('../store/google-play.json'));
  const texts = [apple.subtitle, apple.promotionalText, apple.description, ...apple.screenshots.map((s) => `${s.caption} ${s.note ?? ''}`),
    play.shortDescription, play.fullDescription, read('../store/app-review-notes.md')];
  const { ok, line } = listingReady({ texts, wrangler: read('../../../services/api/wrangler.jsonc') });
  (ok ? console.log : console.error)(line);
  process.exit(ok ? 0 : 1);
}
