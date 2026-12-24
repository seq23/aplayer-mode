// Virtual AI Coach Batch 4 tests (docs/39-VIRTUAL-AI-COACH-PLAN.md):
//   * coachAccess tier gating: Tier 1/2 = 'none', Tier 3 Autopilot = 'cindy_only',
//     Virtual AI Coach Standalone/Stacked & Autopilot + Coach Bundle = 'full_coach';
//   * standalone Virtual AI Coach landing route bypasses /intake -> /(tabs)/apm;
//   * roster filtering: 'none' -> 0, 'cindy_only' -> Cindy Mercer ONLY, 'full_coach' -> all 6 with R-PRF-02;
//   * Bundle ($149.99/mo · $749.99 every 6 months) vs. Virtual AI Coach ($99.99/mo · $899.99/yr) catalog,
//     store-native pricing isolation, duplicate-billing warning, and zero Phase 2 "coming soon" stubs;
//   * screen wiring, zero hardcoded https:// R2 URLs, and privacy/app.json declarations.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const appDir = fileURLToPath(new URL('../', import.meta.url));
const src = (rel) => readFile(join(appDir, rel), 'utf8');

let outDir;
let access;
let catalog;
let sell;
let roster;
let liveVoice;
let policy;

test.before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'apm-virtual-coach-'));
  await build({
    entryPoints: {
      access: join(appDir, 'src/billing/access.ts'),
      catalog: join(appDir, 'src/billing/catalog.ts'),
      sell: join(appDir, 'src/content/sell.ts'),
      roster: join(appDir, 'src/components/coach/roster.ts'),
      liveVoice: join(appDir, 'src/media/liveVoiceClient.ts'),
      policy: fileURLToPath(new URL('../../../packages/policy/src/index.ts', import.meta.url)),
    },
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    outdir: outDir,
    logLevel: 'silent',
  });
  access = await import(pathToFileURL(join(outDir, 'access.js')).href);
  catalog = await import(pathToFileURL(join(outDir, 'catalog.js')).href);
  sell = await import(pathToFileURL(join(outDir, 'sell.js')).href);
  roster = await import(pathToFileURL(join(outDir, 'roster.js')).href);
  liveVoice = await import(pathToFileURL(join(outDir, 'liveVoice.js')).href);
  policy = await import(pathToFileURL(join(outDir, 'policy.js')).href);
});

test.after(async () => {
  if (outDir) await rm(outDir, { recursive: true, force: true });
});

const now = new Date('2026-12-02T12:00:00Z');
const futureIso = '2027-01-02T12:00:00Z';
const pastIso = '2026-11-01T12:00:00Z';

function addon(status = 'active', periodEnd = futureIso) {
  return {
    status,
    store: 'app_store',
    period: 'monthly',
    periodEnd,
    renews: status === 'active',
    cancelAtPeriodEnd: false,
    billingIssue: false,
  };
}

test('coachAccess tier gating: Tier 1/2 = none, Tier 3 = cindy_only, Standalone/Stacked/Bundle = full_coach', () => {
  // No plan
  assert.equal(access.coachAccessTier({ entitlement: undefined, coachAccess: null }, now), 'none');
  assert.equal(access.isStandaloneCoachUser({ entitlement: undefined, coachAccess: null }, now), false);
  assert.equal(access.hasAnyAppAccess({ entitlement: undefined, coachAccess: null }, now), false);

  // Tier 1 Executive Roundtable & Tier 2 Executive Suite -> 'none'
  for (const plan of ['chief_of_staff', 'life_os']) {
    const subject = { entitlement: { userId: 'u1', plan, status: 'active' } };
    assert.equal(access.coachAccessTier(subject, now), 'none', `${plan} has no voice/avatar tier`);
    assert.equal(access.isStandaloneCoachUser(subject, now), false);
    assert.equal(access.hasAnyAppAccess(subject, now), true);
  }

  // Tier 3 Autopilot only -> 'cindy_only'
  const autopilot = { entitlement: { userId: 'u1', plan: 'autopilot', status: 'active' } };
  assert.equal(access.coachAccessTier(autopilot, now), 'cindy_only');
  assert.equal(access.isStandaloneCoachUser(autopilot, now), false);
  assert.equal(access.hasAnyAppAccess(autopilot, now), true);

  // Standalone Virtual AI Coach (Group 2 active, no OS tier) -> 'full_coach' + standalone: true
  const standalone = {
    entitlement: { userId: 'u1', plan: 'beta', status: 'expired' },
    coachAccess: {
      tier: 'full_coach',
      standalone: true,
      duplicateWarning: false,
      liveVoiceSecondsRemaining: 3600,
      dynamicClipsRemaining: 16,
      voiceNotesRemainingToday: 25,
      activePersonaId: 'cindy_mercer',
      voiceAutoplay: true,
      coachAddon: addon('active', futureIso),
    },
  };
  assert.equal(access.hasCoachAddonAccess(standalone.coachAccess, now), true);
  assert.equal(access.coachAccessTier(standalone, now), 'full_coach');
  assert.equal(access.isStandaloneCoachUser(standalone, now), true);
  assert.equal(access.hasAnyAppAccess(standalone, now), true);

  // Stacked Virtual AI Coach (Group 2 active + Tier 2 Executive Suite) -> 'full_coach' + standalone: false
  const stacked = {
    entitlement: { userId: 'u1', plan: 'life_os', status: 'active' },
    coachAccess: { ...standalone.coachAccess, standalone: false },
  };
  assert.equal(access.coachAccessTier(stacked, now), 'full_coach');
  assert.equal(access.isStandaloneCoachUser(stacked, now), false);
  assert.equal(access.hasAnyAppAccess(stacked, now), true);

  // Group 1 Autopilot + Virtual AI Coach Bundle -> 'full_coach' + standalone: false
  const bundle = {
    entitlement: { userId: 'u1', plan: 'autopilot', status: 'active', includesVirtualCoach: true },
  };
  assert.equal(access.coachAccessTier(bundle, now), 'full_coach');
  assert.equal(access.isStandaloneCoachUser(bundle, now), false);
  assert.equal(access.hasAnyAppAccess(bundle, now), true);

  // Expired add-on -> no access
  assert.equal(access.hasCoachAddonAccess({ ...standalone.coachAccess, coachAddon: addon('active', pastIso) }, now), false);
  assert.equal(access.hasCoachAddonAccess({ ...standalone.coachAccess, coachAddon: addon('expired', futureIso) }, now), false);
});

test('standalone Virtual AI Coach lands directly on /(tabs)/apm, bypassing /intake and OS paywall', () => {
  const standaloneCoach = {
    tier: 'full_coach',
    standalone: true,
    duplicateWarning: false,
    liveVoiceSecondsRemaining: 3600,
    dynamicClipsRemaining: 16,
    voiceNotesRemainingToday: 25,
    activePersonaId: 'cindy_mercer',
    voiceAutoplay: true,
    coachAddon: addon('active', futureIso),
  };

  assert.equal(
    access.landingRouteFor({ signedIn: true, hasPersonalOS: false, startedIntake: false, coachAccess: standaloneCoach }, now),
    '/(tabs)/apm',
  );
  assert.equal(
    access.landingRouteFor({ signedIn: true, hasPersonalOS: true, startedIntake: false, coachAccess: standaloneCoach }, now),
    '/(tabs)/today',
  );
  assert.equal(
    access.landingRouteFor({ signedIn: true, hasPersonalOS: false, startedIntake: false }, now),
    '/intake',
  );
  assert.equal(
    access.landingRouteFor({ signedIn: false, hasPersonalOS: false, startedIntake: false }, now),
    '/welcome',
  );

  for (const surface of ['today', 'radar', 'goals']) {
    const copy = access.standaloneOsOptInCopy(surface);
    assert.match(copy.title, /Coach/i);
    assert.match(copy.body, /Executive OS/i);
    assert.equal(copy.primaryAction, 'Open Coach');
  }
});

test('roster filtering: none = 0, cindy_only = Cindy Mercer ONLY, full_coach = the active coaches (Cindy only, her ruling 4 Dec 2026) with R-PRF-02 disclosure', () => {
  assert.deepEqual(roster.visibleRosterForTier('none'), []);

  const cindyOnly = roster.visibleRosterForTier('cindy_only');
  assert.equal(cindyOnly.length, 1);
  assert.equal(cindyOnly[0].id, 'cindy_mercer');
  assert.equal(cindyOnly[0].displayName, 'Cindy Mercer');
  assert.equal(cindyOnly[0].aiDisclosureLine, policy.COACH_AI_DISCLOSURE_LINE);

  const full = roster.visibleRosterForTier('full_coach');
  assert.deepEqual(full.map((p) => p.id), ['cindy_mercer']);
  for (const persona of full) {
    assert.equal(persona.aiDisclosureLine, policy.COACH_AI_DISCLOSURE_LINE);
    assert.ok(persona.aiDisclosureLine.includes('AI coaching persona'));
  }
  // A server (or a stale cache) that still lists all six never puts a parked coach on screen.
  const serverSix = policy.COACH_PERSONAS.map((p) => ({ id: p.id, displayName: p.displayName, tagline: p.tagline, coachingEdge: p.coachingEdge, tierAvailability: p.tierAvailability, allowed: true, aiDisclosureLine: '', clips: null }));
  for (const tier of ['cindy_only', 'full_coach']) {
    assert.deepEqual(roster.visibleRosterForTier(tier, serverSix).map((p) => p.id), ['cindy_mercer'], tier);
  }
  assert.deepEqual(roster.visibleRosterForTier('none', serverSix), []);

  // Grid rows of the active coaches
  const rows = roster.coachRosterRows(full);
  assert.deepEqual(rows.map((r) => r.length), [1]);

  assert.equal(liveVoice.formatRemainingMinutes(3600), '60 min left this month');
  assert.equal(liveVoice.formatRemainingMinutes(900), '15 min left this month');
  assert.equal(liveVoice.formatRemainingMinutes(0), '0 min left this month');
  assert.equal(liveVoice.formatCallClock(65), '01:05');
});

test('Bundle ($149.99/mo · $749.99 every 6 months) vs. Virtual AI Coach ($99.99/mo · $899.99/yr) catalog & store-native isolation (her ruling 5 Dec 2026)', () => {
  // Base 3 OS tiers remain strictly unchanged
  assert.deepEqual(catalog.PAID_PLANS, ['chief_of_staff', 'life_os', 'autopilot']);

  // Card checkout prices match @apm/policy exactly
  const card = catalog.cardPrices(false);
  const monthly = catalog.coachOffers('monthly', card, 'BUNDLE_NOTE');
  assert.deepEqual(
    monthly.map((o) => [o.plan, o.priceLabel, o.packageId, o.subscriptionGroup]),
    [
      ['autopilot_coach', '$149.99/month', 'autopilot_coach_monthly', 'group_1_os'],
      ['virtual_coach', '$99.99/month', 'coach_monthly', 'group_2_coach'],
    ],
  );
  assert.match(monthly[0].note, /Save \$30\/month/);
  assert.match(monthly[1].note, /Works on its own/);

  // The longer choice: the bundle every 6 months (pay 5, get 6), the coach alone yearly (pay 9, get 12). No yearly bundle.
  const longer = catalog.coachOffers('annual', card, 'BUNDLE_NOTE');
  assert.deepEqual(
    longer.map((o) => [o.plan, o.period, o.priceLabel, o.packageId]),
    [
      ['autopilot_coach', 'six_month', '$749.99 every 6 months', 'autopilot_coach_six_month'],
      ['virtual_coach', 'annual', '$899.99/year', 'coach_annual'],
    ],
  );
  assert.equal(longer[0].note, 'Pay 5 months, get 6 (1 month free), compared with $149.99/month. Renews every 6 months. Includes Autopilot and your AI coach, Cindy Mercer.');
  assert.equal(longer[1].note, 'Pay 9 months, get 12 (3 months free), compared with $99.99/month. Works on its own or alongside Executive Roundtable or Executive Suite.');
  for (const offer of longer) assert.doesNotMatch(`${offer.priceLabel} ${offer.note}`, /2 months free|1,?499|999\.99/);
  const bundleTerms = catalog.coachSubscriptionDisclosure('app_store', longer[0]).join(' ');
  assert.match(bundleTerms, /Autopilot \+ Virtual AI Coach \(6-month\) is an auto-renewing subscription at \$749\.99 every 6 months\./);
  assert.match(bundleTerms, /It renews automatically every 6 months at the then-current price/);
  const coachTerms = catalog.coachSubscriptionDisclosure('google_play', longer[1]).join(' ');
  assert.match(coachTerms, /Virtual AI Coach \(yearly\) is an auto-renewing subscription at \$899\.99\/year\./);
  assert.match(coachTerms, /It renews automatically every year/);
  // A store build shows the store's own strings for the 6-month package, never the USD list price.
  const eurLonger = catalog.coachOffers('annual', catalog.storePrices({
    availablePackages: [{ identifier: 'autopilot_coach_six_month', product: { priceString: '749,99 €' } }, { identifier: 'autopilot_coach_monthly', product: { priceString: '149,99 €' } }],
  }), 'BUNDLE_NOTE');
  assert.equal(eurLonger[0].priceLabel, '749,99 € every 6 months');
  assert.match(eurLonger[0].note, /^Pay 5 months, get 6 \(1 month free\), compared with 149,99 €\/month\./);
  assert.equal(eurLonger[1].priceLabel, undefined, 'coach yearly: no store price yet, so no price and no deal line');
  assert.equal(eurLonger[1].note, undefined);
  // A bundle held on the 6-month plan is the paywall's longer choice (its "Current" pill and the opening period).
  assert.equal(catalog.periodChoiceOf('six_month'), 'annual');
  assert.equal(catalog.periodChoiceOf('annual'), 'annual');
  assert.equal(catalog.periodChoiceOf(null), 'monthly');
  assert.deepEqual(['monthly', 'annual', 'six_month'].map(catalog.billingPeriodWords), ['Monthly', 'Yearly', 'Every 6 months']);

  // Store build in EUR shows ONLY store-native strings (no USD fallback!)
  const eurPkg = (identifier, priceString) => ({ identifier, product: { priceString, introPrice: null } });
  const eurStore = catalog.storePrices({
    availablePackages: [
      eurPkg('autopilot_monthly', '79,99 €'),
      eurPkg('autopilot_coach_monthly', '149,99 €'),
      eurPkg('coach_monthly', '99,99 €'),
    ],
    standardPackages: [
      eurPkg('autopilot_monthly', '79,99 €'),
      eurPkg('autopilot_coach_monthly', '149,99 €'),
      eurPkg('coach_monthly', '99,99 €'),
    ],
  });
  const eurMonthly = catalog.coachOffers('monthly', eurStore, 'BUNDLE_NOTE');
  assert.deepEqual(eurMonthly.map((o) => o.priceLabel), ['149,99 €/month', '99,99 €/month']);
  for (const offer of eurMonthly) {
    assert.doesNotMatch(`${offer.priceLabel} ${offer.note ?? ''}`, /\$\d/, 'no USD figure beside EUR store prices');
  }

  // Unknown store prices -> no fallback USD anywhere
  for (const offer of catalog.coachOffers('monthly', catalog.NO_PRICES, 'BUNDLE_NOTE')) {
    assert.equal(offer.priceLabel, undefined);
    const disclosure = catalog.coachSubscriptionDisclosure('app_store', offer).join(' ');
    assert.doesNotMatch(disclosure, /\$\d/);
    assert.match(disclosure, /no free trial/i);
    assert.match(disclosure, /auto-renewing subscription/);
  }

  // Anti-double-billing copy
  const dup = catalog.coachDuplicateBillingCopy('app_store');
  assert.match(dup.title, /two active Virtual AI Coach/i);
  assert.match(dup.body, /not billed twice/i);
  assert.equal(dup.action, 'Manage duplicate subscription');

  // R-PRF-02 disclosure in sell.ts copy
  const copy = sell.virtualCoachCopy();
  assert.equal(copy.disclosure, policy.COACH_AI_DISCLOSURE_LINE);
  assert.match(copy.standaloneSummary, /Works on its own/);
  assert.match(copy.bundleUpgradeWarning, /not billed twice/);
});

test('the coach paywall sells live minutes and video recaps only while their server switch is on', () => {
  const text = (c) => Object.values(c).join(' | ');
  // Unknown (no switches loaded) is OFF.
  for (const off of [sell.virtualCoachCopy(), sell.virtualCoachCopy(sell.COACH_LIVE_OFF)]) {
    assert.doesNotMatch(text(off), /live voice|live call|video recap|debrief video|min\/mo/i, 'nothing switched off is sold');
    assert.match(off.bundleSummary, /your AI coach, Cindy Mercer, with text coaching and daily voice notes\./);
  }
  const on = sell.virtualCoachCopy({ liveCalls: true, videoRecaps: true });
  assert.match(on.bundleSummary, /weekly debrief video recaps, and 60 live voice minutes a month/);
  assert.match(on.cindyIncludedLine, /15 live voice minutes/);
  assert.match(on.bundleLink, /60 live voice min\/mo/);
  // Her ruling 4 Dec 2026: one coach. No copy sells six coaches or names a parked one.
  for (const c of [sell.virtualCoachCopy(), on, sell.virtualCoachCopy({ liveCalls: true, videoRecaps: false })]) {
    assert.doesNotMatch(text(c), /\b(6|six|all)\b[^.]{0,12}(AI )?coach|personas|Monique|Darius|Whitaker|Mei-Ling|Kenji/i);
  }
  const liveOnly = sell.virtualCoachCopy({ liveCalls: true, videoRecaps: false });
  assert.doesNotMatch(text(liveOnly), /video recap/i);
  // Live video is sold only while the server says it is on, and never without live calls (its fallback).
  assert.doesNotMatch(text(liveOnly), /video call/i);
  assert.doesNotMatch(text(sell.virtualCoachCopy({ liveCalls: false, liveVideo: true, videoRecaps: false })), /video call/i);
  const video = sell.virtualCoachCopy({ liveCalls: true, liveVideo: true, videoRecaps: false });
  assert.match(video.bundleSummary, /60 live voice minutes a month, with video calls when available\./);
  assert.match(video.cindyIncludedLine, /15 live voice minutes a month, with video calls when available\./);
  // The bundle card's note is the same switched copy, never a fixed list.
  const offers = catalog.coachOffers('monthly', { shown: {}, standard: { [catalog.coachPackageIdFor ? catalog.coachPackageIdFor('coach_bundle', 'monthly') : 'x']: { priceString: '$149.99' } } }, sell.virtualCoachCopy().bundleSummary);
  assert.equal(Array.isArray(offers), true);
});

test('screen wiring, privacy declarations, app.json permissions, and zero Phase 2 stubs or hardcoded R2 URLs', async () => {
  const indexSrc = await src('app/index.tsx');
  assert.match(indexSrc, /landingRouteFor\(/);

  const apmSrc = await src('app/(tabs)/apm.tsx');
  assert.match(apmSrc, /tier === 'none' \? \(\s*<LinkButton label="Add Cindy, your AI coach →"/);
  assert.match(apmSrc, /hasVoiceCoach \? \(\s*<CoachRosterGrid/);
  assert.match(apmSrc, /hasVoiceCoach && liveCallsOn && showLiveVoice && currentPersona && accessToken \?/);
  assert.match(apmSrc, /hasVoiceCoach && turn\.role === 'apm' && turn\.voiceNoteUrl/);

  const reviewSrc = await src('app/review.tsx');
  assert.match(reviewSrc, /Watch your Weekly Debrief/);
  assert.match(reviewSrc, /requestCoachClip\(/);
  assert.match(reviewSrc, /kind: 'weekly_debrief'/);
  assert.match(reviewSrc, /fetchCoachClipStatus\(/);

  const planSrc = await src('app/settings/plan.tsx');
  assert.match(planSrc, /coachAccess\?\.duplicateWarning/);
  // Shown only while their server switch is on.
  assert.match(planSrc, /coachAccess\.liveCalls === true \? \(\s*<KeyValue\s*label="Live voice minutes left this month"/);
  assert.match(planSrc, /coachAccess\.videoRecaps === true \? \(\s*<KeyValue\s*label="Video recaps left this month"/);
  assert.match(reviewSrc, /canWatchDebrief = \(tier === 'full_coach' \|\| tier === 'cindy_only'\) && coachAccess\?\.videoRecaps === true/);

  const providersSrc = await src('app/settings/privacy/providers.tsx');
  assert.match(providersSrc, /fetchMediaProviders\(accessToken\)/);
  assert.match(providersSrc, /Voice & video coaching providers/);
  // The vendors are named to everyone (the welcome line and the account panel point here).
  assert.match(providersSrc, /<CardTitle>ElevenLabs and Tavus<\/CardTitle>/);
  assert.doesNotMatch(providersSrc, /listed here when your plan includes them/);

  const privacyJson = JSON.parse(await src('store/privacy.json'));
  assert.equal(privacyJson.tracking, false);
  assert.ok(privacyJson.appleAppPrivacy.dataLinkedToYou.some((d) => d.type === 'Audio Data'));
  assert.ok(privacyJson.googlePlayDataSafety.dataTypes.some((d) => d.category === 'Audio'));
  // Video calls stream the member's camera to Tavus (app.json asks for the camera for that), so both
  // labels declare it: Apple "Photos or Videos", Play "Photos and videos / Videos" (5 Dec 2026).
  const asksCamera = Boolean(JSON.parse(await src('app.json')).expo.ios.infoPlist.NSCameraUsageDescription);
  assert.equal(asksCamera, true, 'the app asks for the camera for video calls');
  assert.ok(privacyJson.appleAppPrivacy.dataLinkedToYou.some((d) => d.type === 'Photos or Videos' && /Tavus/.test(d.source)), 'Apple label declares the camera picture');
  assert.ok(privacyJson.googlePlayDataSafety.dataTypes.some((d) => d.category === 'Photos and videos' && d.type === 'Videos'), 'Play data safety declares the camera picture');
  assert.deepEqual(
    privacyJson.mediaSubprocessors.map((p) => p.providerId),
    ['elevenlabs', 'tavus', 'd_id', 'heygen'],
  );
  // Every vendor line says only what is proven: no vendor is chosen that says it trains, and a
  // training or retention promise the vendor has not confirmed is never claimed.
  for (const sub of privacyJson.mediaSubprocessors) {
    assert.notEqual(sub.trainingAllowed, true, `${sub.providerId} must not be a vendor that trains on calls`);
    if (sub.trainingAllowed === null) assert.match(sub.notes, /not confirmed|Not in use/, `${sub.providerId}: an unconfirmed training promise is said plainly`);
    if (sub.retention !== 'zero_retention') assert.doesNotMatch(sub.notes, /zero[- ](data[- ])?retention/i, `${sub.providerId}: no zero-retention claim`);
  }
  assert.doesNotMatch(JSON.stringify(privacyJson), /zero-retention|zero-data-retention|no-training settings/i, 'no unproven privacy promise anywhere in the store declarations');

  const appJson = JSON.parse(await src('app.json'));
  assert.equal(appJson.expo.ios.supportsTablet, false);
  assert.ok(appJson.expo.ios.infoPlist.NSMicrophoneUsageDescription.length > 20);
  assert.ok(appJson.expo.ios.infoPlist.NSSpeechRecognitionUsageDescription.length > 20);
  assert.ok(appJson.expo.android.permissions.includes('RECORD_AUDIO'));

  // Zero Phase 2 consumable voice-pack stubs, zero "coming soon", zero hardcoded media.aplayermode.com R2 URLs.
  async function walk(dir) {
    const out = [];
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules' && entry.name !== 'dist') out.push(...await walk(full));
      } else if (/\.(ts|tsx|json)$/.test(entry.name)) {
        out.push(full);
      }
    }
    return out;
  }
  const files = [...await walk(join(appDir, 'app')), ...await walk(join(appDir, 'src'))];
  for (const file of files) {
    const text = await readFile(file, 'utf8');
    assert.doesNotMatch(text, /voice_pack_30|voice_pack_60|voice_packs/i, `${file} must not contain Phase 2 voice pack stubs`);
    assert.doesNotMatch(text, /coming\s+soon/i, `${file} must not contain "coming soon"`);
    assert.doesNotMatch(text, /https?:\/\/media\.aplayermode\.com/i, `${file} must not hardcode R2 media URLs`);
  }
});

/** Width and height of a baseline/progressive JPEG, read from its SOF marker. */
function jpegSize(buf) {
  assert.equal(buf.readUInt16BE(0), 0xffd8, 'not a JPEG');
  let i = 2;
  while (i < buf.length) {
    const marker = buf.readUInt16BE(i);
    const len = buf.readUInt16BE(i + 2);
    if (marker >= 0xffc0 && marker <= 0xffc3) return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    i += 2 + len;
  }
  throw new Error('no SOF marker');
}

test('coach portraits: R2 only when set, then her bundled avatar, then initials', () => {
  const kinds = (list) => list.map((s) => s.kind);
  const r2 = 'https://media.example/roster/cindy_mercer/portrait.jpg';
  assert.deepEqual(roster.coachPortraitSources(r2, true), [{ kind: 'remote', uri: r2 }, { kind: 'bundled' }, { kind: 'initials' }]);
  // No R2 portrait (server switch off, empty bucket) -> the bundled face, never initials first.
  for (const empty of [null, undefined, '', '   ', 'http://insecure.example/p.jpg', 'javascript:alert(1)', 'https://']) {
    assert.deepEqual(kinds(roster.coachPortraitSources(empty, true)), ['bundled', 'initials'], String(empty));
  }
  // A persona with no bundled image falls back to initials only after R2.
  assert.deepEqual(kinds(roster.coachPortraitSources(r2, false)), ['remote', 'initials']);
  assert.deepEqual(kinds(roster.coachPortraitSources(null, false)), ['initials']);
});

test('coach portraits: every persona id has a bundled, phone-sized official avatar', async () => {
  const mapSrc = await src('src/components/coach/coachPortraits.ts');
  const entries = [...mapSrc.matchAll(/^\s+([a-z_]+): require\('\.\.\/\.\.\/\.\.\/assets\/coaches\/([a-z_]+\.jpg)'\),$/gm)];
  assert.deepEqual(entries.map((m) => m[1]), policy.COACH_PERSONAS.map((p) => p.id), 'one entry per persona, canonical order');
  const files = await readdir(join(appDir, 'assets/coaches'));
  assert.deepEqual(files.sort(), policy.COACH_PERSONAS.map((p) => `${p.id}.jpg`).sort(), 'only the six JPGs (no 1024 px PNGs) in the bundle');
  for (const [, id, file] of entries) {
    assert.equal(file, `${id}.jpg`, `${id} maps to its own face`);
    const buf = await readFile(join(appDir, 'assets/coaches', file));
    const { width, height } = jpegSize(buf);
    assert.equal(width, height, `${file} is square`);
    assert.ok(width >= 504 && width <= 600, `${file} is ${width}px: sharp at 3x for the 168 pt call portrait, no larger`);
    assert.ok(buf.length <= 90_000, `${file} is ${buf.length} bytes`);
  }
});

test('coach portraits: every coach surface uses CoachAvatar, faces follow the tier', async () => {
  const avatarSrc = await src('src/components/coach/CoachAvatar.tsx');
  assert.match(avatarSrc, /coachPortraitSources\(remote, Boolean\(bundled\)\)/);
  assert.match(avatarSrc, /onError=\{\(\) => setStep\(\(n\) => n \+ 1\)\}/);
  assert.match(avatarSrc, /const faces = visibleRosterForTier\(tier, personas\);\s*if \(faces\.length === 0\) return null;/);
  for (const file of ['src/components/coach/CoachRosterGrid.tsx', 'src/components/coach/LiveCallSession.tsx']) {
    const text = await src(file);
    assert.match(text, /<CoachAvatar persona=/, `${file} shows the coach's face`);
    assert.doesNotMatch(text, /portraitUrl/, `${file} must not read the R2 URL itself (it would skip the bundled face)`);
  }
  assert.match(await src('app/settings/plan.tsx'), /<CoachFaceRow tier=\{coachAccess\.tier\} \/>/);
  assert.match(await src('src/billing/PlanChoice.tsx'), /<CoachFaceRow tier=\{coachAccess\?\.tier \?\? 'none'\} \/>/);
  assert.match(await src('app/review.tsx'), /<CoachAvatar persona=\{activePersona\}/);
});

test("Cindy's fictional-character small print is on her coach card, the call card and the call screen", async () => {
  assert.equal(policy.CINDY_CHARACTER_NOTICE, 'Cindy Mercer is a fictional, AI-generated character. Any resemblance to any real person, or to any character in film or television, is coincidental.');
  const avatarSrc = await src('src/components/coach/CoachAvatar.tsx');
  assert.match(avatarSrc, /if \(personaId !== CINDY_PERSONA_ID\) return null;\s*return onCall \? <Small tone="onCallMuted">\{CINDY_CHARACTER_NOTICE\}<\/Small> : <Muted>\{CINDY_CHARACTER_NOTICE\}<\/Muted>;/);
  const grid = await src('src/components/coach/CoachRosterGrid.tsx');
  assert.match(grid, /<Muted>\{cindy\.aiDisclosureLine \|\| COACH_AI_DISCLOSURE_LINE\}<\/Muted>\s*<CoachCharacterNotice personaId=\{cindy\.id\} \/>/, 'single coach card');
  assert.match(grid, /<CoachCharacterNotice personaId=\{persona\.id\} \/>/, 'grid cell');
  const call = await src('src/components/coach/LiveCallSession.tsx');
  assert.match(call, /<Muted>\{view\.disclosure[^\n]*\n\s*<CoachCharacterNotice personaId=\{persona\.id\} \/>/, 'call card');
  assert.match(call, /<Small tone="onCallMuted">\{view\.disclosure[^\n]*\n\s*<CoachCharacterNotice personaId=\{persona\.id\} onCall \/>/, 'full-screen call');
  for (const file of ['src/billing/PlanChoice.tsx', 'app/settings/plan.tsx', 'app/settings/index.tsx']) {
    assert.match(await src(file), /<Muted>\{CINDY_CHARACTER_NOTICE\}<\/Muted>/, file);
  }
  for (const [file, key] of [['store/app-store.json', 'description'], ['store/google-play.json', 'fullDescription']]) {
    assert.ok(JSON.parse(await src(file))[key].trimEnd().endsWith(policy.CINDY_CHARACTER_NOTICE), `${file} ends with the notice`);
  }
});

test('no show, network or company name, and no six-coach copy, anywhere in the app or the store text', async () => {
  const banned = /\b(billions|showtime|paramount|wendy)\b/i;
  const roots = [appDir, fileURLToPath(new URL('../../../packages/policy/src/', import.meta.url)), fileURLToPath(new URL('../../../packages/domain/src/', import.meta.url))];
  const skip = new Set(['node_modules', 'dist', 'test', '.expo', 'android', 'ios', 'screenshots', 'android-capture']);
  const hits = [];
  let scanned = 0;
  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (skip.has(entry.name) || entry.name.startsWith('.')) continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (/\.(tsx?|jsx?|mjs|json|md|txt|html)$/.test(entry.name)) {
        scanned += 1;
        const text = await readFile(path, 'utf8');
        if (banned.test(text)) hits.push(path);
        // Her ruling 4 Dec 2026: one coach. Nothing in the app or store text sells six.
        if (/\ball 6\b|\b6 AI\b|\bsix AI\b|\b6 coaches\b/i.test(text)) hits.push(`${path} (six coaches)`);
      }
    }
  }
  for (const root of roots) await walk(root);
  assert.ok(scanned > 100, `scanned ${scanned} files`);
  assert.ok(scanned && (await readFile(join(appDir, 'store/app-store.json'), 'utf8')).length > 0);
  assert.deepEqual(hits, []);
});

// The tap-through robot matches a plain `see` string against a whole text block (Playwright getByText exact),
// so a shortened notice is never "seen" even when the screen shows it (main red after #136, 5 Dec 2026).
test("every tap-through step that looks for Cindy's small print asks for the whole notice", async () => {
  const repo = join(appDir, '../..');
  const flows = (await readdir(repo)).filter((f) => /^tap-through.*\.json$/.test(f));
  const sees = [];
  for (const f of flows) {
    for (const j of JSON.parse(await readFile(join(repo, f), 'utf8')).journeys ?? []) {
      for (const s of j.steps ?? []) if (typeof s.see === 'string' && s.see.includes('is a fictional')) sees.push([f, s.see]);
    }
  }
  assert.ok(sees.length >= 3, `expected the live-call flow's three small-print checks, saw ${sees.length}`);
  for (const [f, see] of sees) assert.equal(see, policy.CINDY_CHARACTER_NOTICE, f);
});
