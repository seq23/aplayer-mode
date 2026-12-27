# App Review: Sign-In Information and notes (App Store Connect and Google Play)

The one source for what the store reviewer is told. Paste it into App Store Connect → the version → App Review Information, and into Play Console → App content → App access. Nothing here is sent from the repo. `test/store-listing.test.mjs` checks the notes fit Apple's 4,000-character limit, and that every button or label they quote is in the app or in the review account's sample data.

## Sign-In Information

- **User name:** `appreview@aplayermode.com` (`APP_REVIEW_EMAIL` in `services/api/wrangler.jsonc`).
- **Password:** the 6-digit review code, Boss OS vault entry `APM_APPLE_REVIEW_PASSWORD` (the value of the Worker secret `APP_REVIEW_CODE`, already in App Store Connect). It is never written in this repo. It is a standing sign-in with no end date: run `npm run store:review-signin` (in `apps/mobile`) before Submit for review. RUNBOOK "Store review sign-in" covers changing it and switching it off by hand. A `--secrets-dir` deploy never sets the code (`scripts/deploy-api-production.sh`), so a stale file cannot lock the reviewer out.
- **The code box:** 1.0.1 builds up to build 11 take 6 digits only. From the next build the box takes 6 digits, or 12 to 24 letters and digits (`REVIEW_CODE_PATTERN`, #108). A long code works only once a build with the wider box is the one in review.

## Notes (App Store Connect → Notes; at most 4,000 characters)

```text
1. PURPOSE AND AUDIENCE
A Player Mode (APM) is a daily planning app for busy adults with an AI coach: it writes each day's plan, tracks goals with a 90-day plan, and offers live coach calls.

2. HOW TO USE IT (demo account in Sign-In Information)
- Sign-in: "I already have an account" > "Email me a 6-digit code"; type the demo email and tap "Email me a 6-digit code" again. No email is sent: the app shows "Your review code". Type the Password there exactly as written; tap "Verify and continue".
- Tap "I'm 18 or older", then "I agree" for health information ("Not now" also works).
- Answer the setup questions, then tap "Start my plan". The review account holds Autopilot (all three plans), so no purchase is needed.
- Tabs: Today ("Show my plan for today", then "Mark done"), Radar ("Why APM saw this"), Goals ("Add goal and build its plan"), Coach.
- AI COACH: Cindy Mercer is a fictional, AI-generated coach, not a person. The app says so on her card, before every call, in long chats. Text: Coach > "Start coaching". Live calls (the card shows minutes left): Coach > "Live call" > Voice call with Cindy Mercer, or Video call with Cindy Mercer. A one-time notice names ElevenLabs and Tavus; tap "Continue to the call" and allow the microphone (video: also the camera). "End call" hangs up. If video is busy, the call goes on as voice and says so.
- Executive Suite and Autopilot (no Google or Microsoft account needed): Settings > Life areas has three items marked "(sample)".
  1. Settings > Privacy & AI > Permissions & Autonomy > "Goal checklists and task moves": tap "Increase to" until "Right now" shows "Approve & execute".
  2. Today: pick 1 or 2 as the morning score, tap "Show my plan for today". A "Take a task off today" card offers to move "Pick up groceries for the week (sample)" to a later day. Tap "Approve" and the task moves.
  3. Radar shows the sample car insurance renewal.
  4. Settings > Autopilot shows the standing rules, "Pause all Autopilot" and the done-list. It moves events only on a connected Google or Outlook calendar; sending email and cancellations are not switched on.
- Report (1.2): every coach reply, plan item and Radar item has "Report this" > reason > "Reported".
- Settings (round button, top right): Your plan has "Change plan" and "Restore purchases"; Privacy & AI covers AI use, connections, export and delete.
- Account deletion: Settings > Delete account > "Delete my account" > "Delete everything". Erased within 24 hours; a demo sign-in recreates the demo account.
- Subscriptions (auto-renewing IAP): Executive Roundtable, Executive Suite, Autopilot and Virtual AI Coach, monthly or yearly; Autopilot + Virtual AI Coach, monthly or every 6 months. All can be bought in sandbox from "Change plan".

3. EXTERNAL SERVICES
- Supabase: authentication (Sign in with Apple, email one-time codes) and database.
- api.aplayermode.com (Cloudflare Workers): the app's API.
- OpenRouter (AI router): coaching replies and plan text; providers may not train on user data.
- Apple In-App Purchase, managed through RevenueCat.
- Expo push (notifications); Resend (renewal reminder emails).
- ElevenLabs (coach voice, live voice calls) and Tavus (live video calls): they get the main goal and focus, what is said, and on video the camera picture.
- Optional, if connected: Google Calendar, Outlook calendar and mail (OAuth), phone calendars the person picks.
- No ads or third-party analytics SDKs; no data sale.

4. REGIONS
The same everywhere; English. Crisis resources follow the phone's time zone (988 and 911 in the US; local lines elsewhere).

5. REGULATED INDUSTRY / HEALTH
APM is not a medical, mental-health, financial or legal service and makes no health claims; the Coach says so. Health information (movement, weight rhythm, energy score) needs a separate opt-in, only paces the Body steps, and is never sold or used for ads. Crisis language stops coaching and shows crisis resources. Autopilot never acts on money or health. Adults only (18+).
```

## Google Play → App access

"Some functionality is restricted": one instruction set, with the same user name and the same code as above. Note to paste:

```text
On the first screen tap "I already have an account", then "Email me a 6-digit code". Type the user name above and tap "Email me a 6-digit code" again. No email is sent: the app shows "Your review code". Type the password above exactly as written and tap "Verify and continue". The account holds every plan for review, so no purchase is needed. Calendar and Outlook mail connections are optional.
```
