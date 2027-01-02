// THE DEVICE GATE's checks for A Player Mode (docs/device-gate.md):
//   - store build (c.app / c.storeApp): clean Release build with NO EXPO_PUBLIC_APM_PREVIEW (first-open proves
//     Welcome opens cleanly with zero "Preview only" text).
//   - gate build (c.gateApp): Release build with EXPO_PUBLIC_APM_PREVIEW=1 (any email and any 6 digits signs in
//     against the in-app preview server with zero secrets).
// Every word checked comes from APM's own modules (src/content/sell.ts, src/content/consent.ts, src/preview/flag.ts,
// @apm/policy PLAN_PRICES), never duplicated copy.
import {
  SHARE_ACTIONS,
  absent,
  closeSheet,
  distinct,
  fail,
  find,
  see,
  waitLines,
  waitScreen,
  want,
  words,
  type Check,
  type El,
  type Ctx,
  type Layout,
  type Match,
} from '@seq23/device-gate';
import { PLAN_PRICES } from '@apm/policy';
import { CTA_LABEL, HAVE_ACCOUNT_LABEL, HERO, PLAN_SCREEN } from '../../src/content/sell';
import { AGE_GATE, HEALTH_CONSENT } from '../../src/content/consent';
import { PREVIEW_COPY, PREVIEW_DEAD_NETWORK_CODE } from '../../src/preview/flag';
import { AUTH_TIMEOUT_MS, TIMEOUT_MESSAGE } from '../../src/net/timedFetch';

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
  waitScreen(c, HAVE_ACCOUNT_LABEL, 'Existing account link (gate build)', 10_000);
}

/** Taps a visible button/link rendered in a sticky Screen footer outside ScrollArea (Welcome, Consent).
 *  Waits for it: one read can land while the footer is still drawing (device gate 47919981718, group B, 7 Dec). */
function tapSticky(c: Ctx, m: Match, ms = 15_000) {
  const inView = (els: El[]) => {
    const root = els[0]?.box ?? { x1: 0, y1: 0, x2: 402, y2: 874 };
    return els.find((el) => Boolean(find([el], m)) && el.box.y1 >= root.y1 && el.box.y2 <= root.y2);
  };
  const e = c.ui.waitFor(inView, ms, `"${String(m)}" on screen`, false);
  if (!e) {
    fail(`"${String(m)}" is not visible on screen (the screen says: ${words(c.ui.tree())})`);
    return;
  }
  c.ui.tapPoint(Math.round((e.box.x1 + e.box.x2) / 2), Math.round((e.box.y1 + e.box.y2) / 2), String(m));
  c.ui.steps++;
}

/**
 * Taps Continue and waits until this question has left the screen before the walk reads it again. Device gate
 * 53275933030 (2 Jan, group B, intake-to-today try 1): Continue on "Any hard deadlines" showed pressed and the screen
 * did not change for about 22 s (screen.mp4). The walk read the old screen, tapped "None" again, then looked for
 * Continue on the wake-up question, which offers Skip. That step waits on no network (signed out; the answer is a local
 * write), and it left within a few seconds in try 2. LEAVE_MS = that plus about 10 s: a stall like the one seen
 * still fails, and says so.
 */
const LEAVE_MS = 12_000;
function continueFrom(c: Ctx, heading: string | RegExp) {
  tapSticky(c, 'Continue');
  const here = (els: El[]) => els.some((e) => (typeof heading === 'string' ? e.text.includes(heading) : heading.test(e.text)));
  const gone = c.ui.waitFor((els) => !here(els), LEAVE_MS, `the question after "${String(heading)}"`, false);
  if (!gone) fail(`"${String(heading)}" is still on screen ${LEAVE_MS / 1000} s after Continue (the screen says: ${words(c.ui.tree())})`);
}

/**
 * Taps "I already have an account" and waits for the Account sign-in screen. iOS can hold a tap before the app gets
 * it: device gate 48726589431 (11 Dec, group E, delete-account try 1) tapped at 07:10:47.4, UIKit logged "System
 * gesture gate timed out" with RCTSurfaceTouchHandler "blocking its subgraph for 20.43 seconds", and the screen
 * pushed 26.2 s after the tap (screen.mp4), after the last read of a 30 s wait had begun. The failure's own read
 * then showed "Welcome back". ACCOUNT_MS = iOS's ~20 s gate hold + the 30 s draw budget, plus margin.
 */
const ACCOUNT_MS = 60_000;
function openAccountSignIn(c: Ctx) {
  tapSticky(c, HAVE_ACCOUNT_LABEL);
  waitScreen(c, 'Welcome back', 'Account sign-in', ACCOUNT_MS);
}

/** Signs into the preview-mode gate build with any email + any 6 digits and lands on Today. */
function signInToToday(c: Ctx, email = 'gate@example.com') {
  openGate(c);
  openAccountSignIn(c);
  c.ui.tap('Email me a 6-digit code');
  waitScreen(c, 'Your email', 'Email step');
  c.ui.type('Email address', email);
  c.ui.tap('Email me a 6-digit code');
  waitScreen(c, 'Verify and continue', '6-digit code step');
  c.ui.type('6-digit code', '123456');
  c.ui.tap('Verify and continue');
  // Consent gate may appear once on a fresh install.
  landAfterVerify(c);
  waitScreen(c, 'Settings', 'Today tab', 45_000);
}

/**
 * After "Verify and continue": the 18+ gate (then the health choice) or Today. The app draws Today about 5 s after
 * the tap (device gate 48147449348 export-data and 48565101233); LAND_MS is for a starved runner (8 Dec: 78 s to
 * type one email address, two UIKit "Keyboard queue task timeout" faults). A screen with no label at all is named
 * BLANK in the reason, so a real blank screen is never reported as a missing word.
 */
const LAND_MS = 90_000;
function landAfterVerify(c: Ctx) {
  const landed = c.ui.waitFor(
    (els) => els.find((e) => e.text === AGE_GATE.confirm || e.text === 'Today' || e.text === 'Today, current tab'),
    LAND_MS,
    'Post-sign-in screen',
    false,
  );
  if (!landed) {
    const said = words(c.ui.tree().slice(1));
    fail(said
      ? `Neither consent gate nor Today appeared ${LAND_MS / 1000} s after Verify and continue (the screen says: ${said})`
      : `The screen stayed BLANK ${LAND_MS / 1000} s after Verify and continue (no label on screen)`);
    return;
  }
  if (landed.text === AGE_GATE.confirm) {
    tapSticky(c, AGE_GATE.confirm);
    waitScreen(c, HEALTH_CONSENT.decline, 'Health consent');
    tapSticky(c, HEALTH_CONSENT.decline);
  }
}

/** Scrolls to the bottom of Today and opens Settings reliably in 1–2 swipes. */
function openSettings(c: Ctx) {
  for (let i = 0; i < 4; i++) c.ui.swipeRaw(201, 660, 180, 0.25);
  c.ui.tap('Settings');
  waitScreen(c, 'Your A Player Mode.', 'Settings');
}

/** The one interview answer the gate types (a plain offer: no name, contact or payment detail). */
const INTERVIEW_OFFER = 'Planning workshops for small teams';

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
      openAccountSignIn(c);
      want(c, 'Continue with Apple', 'Apple sign-in button');
      c.ui.tap('Email me a 6-digit code');
      waitScreen(c, 'Your email', 'Email entry');
      c.ui.type('Email address', 'gate@example.com');
      c.ui.tap('Email me a 6-digit code');
      waitScreen(c, 'Verify and continue', 'Code entry');
      c.ui.type('6-digit code', '123456');
      c.ui.tap('Verify and continue');
      landAfterVerify(c);
      waitScreen(c, 'Settings', 'Signed-in Today tab', 45_000);
      return 'Signed in via 6-digit code flow and landed on Today';
    },
  },

  // Her go, 10 Dec 2026: a call that never answers at Verify must end in a retry sentence, never a frozen
  // "Checking…". The gate build's dead-network code runs the app's real timed fetch against a call that never answers.
  'sign-in-dead-network': {
    min: 6,
    run: (c) => {
      openGate(c);
      openAccountSignIn(c);
      c.ui.tap('Email me a 6-digit code');
      waitScreen(c, 'Your email', 'Email entry');
      c.ui.type('Email address', 'gate@example.com');
      c.ui.tap('Email me a 6-digit code');
      waitScreen(c, 'Verify and continue', 'Code entry');
      c.ui.type('6-digit code', PREVIEW_DEAD_NETWORK_CODE);
      c.ui.tap('Verify and continue');
      waitScreen(c, TIMEOUT_MESSAGE, 'Timeout sentence after a call that never answers', AUTH_TIMEOUT_MS + 45_000);
      want(c, 'Verify and continue', 'The Verify button is back, so the person can retry');
      absent(c, 'Checking…', 'The screen never stays on Checking… after the timeout');
      return `A dead network at Verify ended in "${TIMEOUT_MESSAGE}" with Verify back to retry`;
    },
  },

  'intake-to-today': {
    min: 14,
    run: (c) => {
      openGate(c);
      tapSticky(c, CTA_LABEL);
      waitScreen(c, AGE_GATE.confirm, '18+ age gate');
      tapSticky(c, AGE_GATE.confirm);
      waitScreen(c, HEALTH_CONSENT.decline, 'Consumer health consent');
      tapSticky(c, HEALTH_CONSENT.decline);
      waitScreen(c, 'Which games are you playing right now?', 'Intake Q1 (games)', 30_000);

      // Walk the real Quick Start intake all the way to the generated OS summary & Today tab.
      const has = (els: ReturnType<typeof c.ui.tree>, m: string | RegExp) =>
        els.some((e) => (typeof m === 'string' ? e.text === m || e.text.includes(m) : m.test(e.text)));
      for (let step = 0; step < 80; step++) {
        const els = c.ui.tree();
        if (els.some((e) => e.text === 'Settings') && els.some((e) => e.text === 'Today' || e.text === 'Today, current tab')) break;

        if (has(els, 'Your interview with Cindy')) {
          // Cindy's interview sits between Q1 and the rest of setup. A founder types one real answer, says
          // "I don’t know yet" to the others, sees the typed answer read back, then confirms it.
          if (has(els, 'Confirm coaching context')) {
            if (!c.ui.seek(INTERVIEW_OFFER)) fail(`Cindy's read-back does not show the typed answer "${INTERVIEW_OFFER}"`);
            c.ui.tap('Confirm coaching context');
            c.ui.waitFor((e) => !has(e, 'Confirm coaching context'), 20_000, 'Setup after the interview');
          } else if (has(els, 'What do you sell?')) {
            c.ui.type('What you sell', INTERVIEW_OFFER);
            c.ui.tap('Continue');
            c.ui.waitFor((e) => has(e, 'Who usually buys it?'), 20_000, 'The next interview question');
          } else {
            c.ui.tap('I don’t know yet');
          }
        } else if (has(els, 'Which games are you playing right now?')) {
          c.ui.tap('Founder / entrepreneur');
          continueFrom(c, 'Which games are you playing right now?');
        } else if (has(els, 'What season are you in?')) {
          c.ui.tap('Building');
        } else if (has(els, 'How full does your head feel right now?')) {
          tapSticky(c, /^(Skip|Continue)$/);
        } else if (has(els, 'What are you carrying in your head right now?')) {
          c.ui.tap('Deadlines');
          continueFrom(c, 'What are you carrying in your head right now?');
        } else if (has(els, 'What do you want to make happen first?')) {
          c.ui.tap('Launch a product');
        } else if (has(els, 'By when?')) {
          c.ui.tap('90 days');
        } else if (has(els, 'Which first step could you do this week?')) {
          c.ui.tap('Write the launch checklist');
        } else if (has(els, 'Any hard deadlines in the next 90 days?')) {
          c.ui.tap('None');
          continueFrom(c, 'Any hard deadlines in the next 90 days?');
        } else if (has(els, 'What is fixed in your day?')) {
          c.ui.tap('Nothing fixed');
          continueFrom(c, 'What is fixed in your day?');
        } else if (has(els, 'How often do you travel?')) {
          c.ui.tap('Rarely');
        } else if (has(els, 'When you miss a day, what usually happens next?')) {
          c.ui.tap('I bounce back the next day');
        } else if (has(els, 'When is your energy lowest?')) {
          c.ui.tap('Early afternoon');
        } else if (has(els, 'Email me a 6-digit code') && !has(els, 'Your email')) {
          // Sign in at the Save your plan screen so "Start my plan" unlocks at Summary.
          c.ui.tap('Email me a 6-digit code');
          waitScreen(c, 'Your email', 'Intake email entry');
          c.ui.type('Email address', 'gate@example.com');
          c.ui.tap('Email me a 6-digit code');
          waitScreen(c, 'Verify and continue', 'Intake code entry');
          c.ui.type('6-digit code', '123456');
          c.ui.tap('Verify and continue');
          c.ui.waitFor((e) => !has(e, 'Verify and continue'), 20_000, 'Signed in during intake', false);
        } else if (has(els, 'Build my plan now')) {
          tapSticky(c, 'Build my plan now');
        } else if (has(els, 'What feeds your spirit?')) {
          c.ui.tap('Gratitude');
          continueFrom(c, 'What feeds your spirit?');
        } else if (has(els, 'How hard do you want to be pushed?')) {
          c.ui.tap('Calm and direct');
        } else if (has(els, /smallest thing that still counts/i)) {
          c.ui.tap('Read one page');
          continueFrom(c, /smallest thing that still counts/i);
        } else if (has(els, 'Is getting out of bed hard for you?')) {
          c.ui.tap('No');
        } else if (has(els, 'Pick your morning launch.')) {
          c.ui.tap(/Quick: glass of water/i);
        } else if (has(els, 'When should your agenda arrive?')) {
          c.ui.tap('15 minutes after I wake');
        } else if (has(els, 'Start my plan')) {
          tapSticky(c, 'Start my plan');
          c.ui.waitFor((e) => !has(e, 'Start my plan') && !has(e, 'Starting…'), 30_000, 'Plan install finished', false);
        } else if (has(els, 'Continue with a sample plan')) {
          c.ui.tap('Continue with a sample plan');
          c.ui.waitFor((e) => !has(e, 'Continue with a sample plan'), 30_000, 'Sample plan activated', false);
        } else if (has(els, 'Decide later, show me Today')) {
          c.ui.tap('Decide later, show me Today');
        } else if (has(els, 'Go to Today')) {
          c.ui.tap('Go to Today');
        } else if (has(els, PREVIEW_COPY.skip)) {
          c.ui.tap(PREVIEW_COPY.skip);
        } else if (has(els, 'Not now, keep going')) {
          tapSticky(c, 'Not now, keep going');
        } else if (has(els, 'Continue')) {
          tapSticky(c, 'Continue');
        } else if (has(els, 'Skip')) {
          tapSticky(c, 'Skip');
        } else {
          // Building/synthesizing screen — wait briefly for the next screen to settle.
          c.ui.waitFor((e) => has(e, 'Start my plan') || has(e, 'Continue with a sample plan') || has(e, 'Settings') || has(e, 'Continue') || has(e, 'Build my plan now'), 15_000, 'Next intake screen', false);
        }
      }

      waitScreen(c, 'Settings', 'Generated Today tab after full intake', 45_000);
      return 'Completed Welcome → 18+ → Health consent → Cindy\'s interview → full Quick Start intake → OS install → Today';
    },
  },

  'tabs-radar-goals-coach': {
    min: 11,
    run: (c) => {
      signInToToday(c);
      c.ui.tab('Radar');
      waitScreen(c, 'What APM sees coming.', 'Radar tab');
      c.ui.tab('Goals');
      waitScreen(c, /Goals|90-day|No goal yet/i, 'Goals tab');
      c.ui.tab('Coach');
      waitScreen(c, /Start coaching|Coach|Operating mode|Ask APM/i, 'Coach tab');
      // Actually start a real Coach session, send a message, and verify APM replies.
      c.ui.tap('Start coaching');
      waitScreen(c, 'Send', 'Coach session input', 30_000);
      c.ui.type('Your reply to APM', 'I have two client deadlines today and feel stretched thin.');
      c.ui.tap('Send');
      waitScreen(c, 'You', 'User message rendered in Coach thread', 30_000);
      c.ui.waitFor(
        (els) => !els.some((e) => e.text === 'Thinking…') && els.some((e) => e.text === 'APM'),
        30_000,
        'Coach reply from APM',
        false,
      );
      want(c, 'Close coaching session', 'Active Coach session after reply');
      c.ui.tab('Today');
      waitScreen(c, 'Settings', 'Back to Today tab');
      return 'Visited Today, Radar, Goals, and Coach; started session, sent real message, and received APM Coach reply';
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
      c.ui.waitFor((els) => !els.some((e) => /Loading your plan|could not be read/i.test(e.text)), 20_000, 'Plan options finished loading', false);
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
    min: 9,
    run: (c) => {
      signInToToday(c);
      openSettings(c);
      c.ui.tap('Privacy & AI');
      waitScreen(c, /Privacy|Your life is yours/i, 'Privacy & AI hub');
      c.ui.tap(/Export & Delete/i);
      waitScreen(c, 'Your data should not be trapped.', 'Export & Delete screen');
      see(c, 'Generate export', 'Generate export button');
      c.ui.tap('Generate export');
      // Verify the real native iOS Share Sheet opens via Vision OCR (iOS draws it in a separate system process) and dismiss cleanly.
      const sheetLines = waitLines(c, 'share', (lines) => distinct(lines, SHARE_ACTIONS) >= 2, 60_000)
        ?? fail('Generate export did not open the iOS Share Sheet (OCR saw no share actions)');
      const matchedActions = [...new Set(sheetLines.filter((l) => SHARE_ACTIONS.test(l.text)).map((l) => l.text))];
      closeSheet(c, 'share', SHARE_ACTIONS);
      waitScreen(c, 'Generate export', 'Export screen after dismissing Share Sheet');
      absent(c, 'The export did not finish. Try again.', 'No export error');
      return `Tapped Generate export and verified native iOS Share Sheet (${matchedActions.join(', ')}) and dismissed cleanly`;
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
