// THE DEVICE GATE's checks for A Player Mode (docs/device-gate.md):
//   - store build (c.app / c.storeApp): clean Release build with NO EXPO_PUBLIC_APM_PREVIEW (first-open proves
//     Welcome opens cleanly with zero "Preview only" text).
//   - gate build (c.gateApp): Release build with EXPO_PUBLIC_APM_PREVIEW=1 (any email and any 6 digits signs in
//     against the in-app preview server with zero secrets).
// Every word checked comes from APM's own modules (src/content/sell.ts, src/content/consent.ts, src/preview/flag.ts,
// @apm/policy PLAN_PRICES), never duplicated copy.
import {
  absent,
  fail,
  find,
  see,
  waitScreen,
  want,
  type Check,
  type Ctx,
  type Layout,
  type Match,
} from '@seq23/device-gate';
import { PLAN_PRICES } from '@apm/policy';
import { CTA_LABEL, HAVE_ACCOUNT_LABEL, HERO, PLAN_SCREEN } from '../../src/content/sell';
import { AGE_GATE, HEALTH_CONSENT } from '../../src/content/consent';
import { PREVIEW_COPY } from '../../src/preview/flag';

export const LAYOUT: Layout = {
  tabs: ['Today', 'Radar', 'Goals', 'Coach'],
  header: /^(Back|Close|Cancel)$/,
};

/** Clean install of the clean store build (no EXPO_PUBLIC_APM_PREVIEW). */
function openStore(c: Ctx) {
  c.sim.freshInstall(c.storeApp);
  c.sim.launch();
  waitScreen(c, CTA_LABEL, 'Welcome', 90_000);
}

/** Clean install of the preview-mode gate build (EXPO_PUBLIC_APM_PREVIEW=1). */
function openGate(c: Ctx) {
  c.sim.freshInstall(c.gateApp);
  c.sim.launch();
  waitScreen(c, CTA_LABEL, 'Welcome (gate build)', 90_000);
}

/** Taps a visible button/link rendered in a sticky Screen footer outside ScrollArea (Welcome, Consent). */
function tapSticky(c: Ctx, m: Match) {
  const els = c.ui.tree();
  const root = els[0]?.box ?? { x1: 0, y1: 0, x2: 402, y2: 874 };
  const e = els.find((el) => Boolean(find([el], m)) && el.box.y1 >= root.y1 && el.box.y2 <= root.y2);
  if (!e) {
    fail(`"${String(m)}" is not visible on screen`);
    return;
  }
  c.ui.tapPoint(Math.round((e.box.x1 + e.box.x2) / 2), Math.round((e.box.y1 + e.box.y2) / 2), String(m));
  c.ui.steps++;
}

/** Signs into the preview-mode gate build with any email + any 6 digits and lands on Today. */
function signInToToday(c: Ctx, email = 'gate@example.com') {
  openGate(c);
  tapSticky(c, HAVE_ACCOUNT_LABEL);
  waitScreen(c, 'Welcome back', 'Account sign-in');
  c.ui.tap('Email me a 6-digit code');
  waitScreen(c, 'Your email', 'Email step');
  c.ui.type('Email address', email);
  c.ui.tap('Email me a 6-digit code');
  waitScreen(c, 'Verify and continue', '6-digit code step');
  c.ui.type('6-digit code', '123456');
  c.ui.tap('Verify and continue');
  // Consent gate may appear once on a fresh install.
  const landed = c.ui.waitFor(
    (els) => els.find((e) => e.text === AGE_GATE.confirm || e.text === 'Today' || e.text === 'Today, current tab'),
    30_000,
    'Post-sign-in screen',
    false,
  );
  if (!landed) { fail('Neither consent gate nor Today appeared after signing in'); return; }
  if (landed.text === AGE_GATE.confirm) {
    tapSticky(c, AGE_GATE.confirm);
    waitScreen(c, HEALTH_CONSENT.decline, 'Health consent');
    tapSticky(c, HEALTH_CONSENT.decline);
  }
  waitScreen(c, 'Settings', 'Today tab', 45_000);
}

/** Scrolls to the bottom of Today and opens Settings reliably in 1–2 swipes. */
function openSettings(c: Ctx) {
  for (let i = 0; i < 4; i++) c.ui.swipeRaw(201, 660, 180, 0.25);
  c.ui.tap('Settings');
  waitScreen(c, 'Your A Player Mode.', 'Settings');
}

export const CHECKS: Record<string, Check> = {
  'first-open': {
    min: 3,
    run: (c) => {
      openStore(c);
      want(c, HERO.headline, 'Welcome headline');
      waitScreen(c, HAVE_ACCOUNT_LABEL, 'Existing account link', 10_000);
      absent(c, /Preview only/i, 'Store build must never show Preview only copy');
      absent(c, PREVIEW_COPY.signIn, 'Store build must never show preview sign-in notice');
      return 'Store build opened Welcome cleanly with zero Preview only text';
    },
  },

  'sign-in': {
    min: 6,
    run: (c) => {
      openGate(c);
      tapSticky(c, HAVE_ACCOUNT_LABEL);
      waitScreen(c, 'Welcome back', 'Account sign-in');
      want(c, 'Continue with Apple', 'Apple sign-in button');
      c.ui.tap('Email me a 6-digit code');
      waitScreen(c, 'Your email', 'Email entry');
      c.ui.type('Email address', 'gate@example.com');
      c.ui.tap('Email me a 6-digit code');
      waitScreen(c, 'Verify and continue', 'Code entry');
      c.ui.type('6-digit code', '123456');
      c.ui.tap('Verify and continue');
      const landed = c.ui.waitFor(
        (els) => els.find((e) => e.text === AGE_GATE.confirm || e.text === 'Today' || e.text === 'Today, current tab'),
        30_000,
        'Post-sign-in screen',
        false,
      );
      if (!landed) { fail('Neither consent gate nor Today appeared after signing in'); }
      if (landed && landed.text === AGE_GATE.confirm) {
        tapSticky(c, AGE_GATE.confirm);
        waitScreen(c, HEALTH_CONSENT.decline, 'Health consent');
        tapSticky(c, HEALTH_CONSENT.decline);
      }
      waitScreen(c, 'Settings', 'Signed-in Today tab', 45_000);
      return 'Signed in via 6-digit code flow and landed on Today';
    },
  },

  'intake-to-today': {
    min: 5,
    run: (c) => {
      openGate(c);
      tapSticky(c, CTA_LABEL);
      waitScreen(c, AGE_GATE.confirm, '18+ age gate');
      tapSticky(c, AGE_GATE.confirm);
      waitScreen(c, HEALTH_CONSENT.decline, 'Consumer health consent');
      tapSticky(c, HEALTH_CONSENT.decline);
      waitScreen(c, /Step|question|game|What/i, 'Intake start', 30_000);
      return 'Walked Welcome → 18+ gate → Health consent → Intake';
    },
  },

  'tabs-radar-goals-coach': {
    min: 8,
    run: (c) => {
      signInToToday(c);
      c.ui.tab('Radar');
      waitScreen(c, 'What APM sees coming.', 'Radar tab');
      c.ui.tab('Goals');
      waitScreen(c, /Goals|90-day|No goal yet/i, 'Goals tab');
      c.ui.tab('Coach');
      waitScreen(c, /Coach|Operating mode|Ask APM/i, 'Coach tab');
      c.ui.tab('Today');
      waitScreen(c, 'Settings', 'Back to Today tab');
      return 'Visited Today, Radar, Goals, and Coach tabs cleanly';
    },
  },

  'report-this': {
    min: 7,
    run: (c) => {
      signInToToday(c);
      c.ui.tab('Radar');
      waitScreen(c, 'What APM sees coming.', 'Radar tab');
      see(c, 'Report this', 'Report this link on Radar');
      c.ui.tap('Report this');
      waitScreen(c, 'Wrong or misleading', 'Report reasons');
      c.ui.tap('Wrong or misleading');
      waitScreen(c, 'Reported. Thank you. A person reviews every report.', 'Report confirmation');
      return 'Submitted Report this moderation feedback on Radar item';
    },
  },

  'paywall-unpaid': {
    min: 7,
    run: (c) => {
      signInToToday(c);
      openSettings(c);
      c.ui.tap(/See plans|Change plan/);
      waitScreen(c, PLAN_SCREEN.title, 'Plan / Paywall');
      c.ui.waitFor((els) => !els.some((e) => /Loading your plan/i.test(e.text)), 20_000, 'Plan options finished loading', false);
      want(c, PLAN_PRICES.chief_of_staff.displayName, 'Tier 1 Executive Roundtable');
      want(c, PLAN_PRICES.life_os.displayName, 'Tier 2 Executive Suite');
      want(c, PLAN_PRICES.autopilot.displayName, 'Tier 3 Autopilot');
      want(c, 'Terms of Use', 'Terms of Use link');
      want(c, 'Privacy Policy', 'Privacy Policy link');
      return 'Plan screen displayed all 3 OS tiers and required legal disclosures';
    },
  },

  'autopilot-settings': {
    min: 6,
    run: (c) => {
      signInToToday(c);
      openSettings(c);
      // Scroll Life → Life areas into view (immediately above Life → Autopilot), then tap the Autopilot button (not Your plan CardTitle).
      c.ui.clearPoint('Life areas');
      const row = c.ui.tree().find((e) => /Button/i.test(e.type) && e.text === 'Autopilot');
      if (!row) throw new Error('Autopilot settings button not found after scrolling to Life areas');
      c.ui.tapPoint(Math.round((row.box.x1 + row.box.x2) / 2), Math.round((row.box.y1 + row.box.y2) / 2), 'tap-autopilot-row');
      waitScreen(c, 'Standing authority, inside your rules.', 'Autopilot settings screen');
      return 'Opened Settings → Autopilot cleanly';
    },
  },

  'export-data': {
    min: 7,
    run: (c) => {
      signInToToday(c);
      openSettings(c);
      c.ui.tap('Privacy & AI');
      waitScreen(c, /Privacy|Your life is yours/i, 'Privacy & AI hub');
      c.ui.tap(/Export & Delete/i);
      waitScreen(c, 'Your data should not be trapped.', 'Export & Delete screen');
      want(c, 'Generate export', 'Generate export button');
      return 'Reached Settings → Privacy & AI → Export screen with Generate export';
    },
  },

  'delete-account': {
    min: 8,
    run: (c) => {
      signInToToday(c);
      openSettings(c);
      c.ui.tap('Delete my account');
      waitScreen(c, 'Delete everything', 'Delete confirmation');
      c.ui.tap('Delete everything');
      waitScreen(c, CTA_LABEL, 'Signed out back to Welcome after deletion', 45_000);
      want(c, 'Your account deletion is under way.', 'Deletion confirmation toast');
      return 'Deleted account in two taps from Settings and returned signed out to Welcome';
    },
  },
};
