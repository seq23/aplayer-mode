# A Player Mode — RUNBOOK

Operational entry point. Billing detail: `docs/33-BILLING-PHASE-D.md`; App Review: `docs/35-APP-REVIEW.md`; runtime proof: `docs/19-RUNTIME-PROOF-RUNBOOK.md`.

## Deploy

- **API (Worker `aplayer-mode-api`, api.aplayermode.com):** `scripts/deploy-api-production.sh [--secrets-dir ~/.config/aplayermode/secrets]`. Never a bare `wrangler deploy`. Health: `https://api.aplayermode.com/v1/health` reports the deployed SHA.
- **Database migrations:** `services/api/migrations/NNNN_*.sql`, additive only. The API deploy applies them: `scripts/db-migrations.mjs` (run by `scripts/deploy-api-production.sh` and by the production run of `deploy-cloudflare.yml`, after the tests and before `wrangler deploy`) applies every file not yet in the Supabase ledger of project `klzbnchgoqmnwsgolwoe`, in number order, through the Management API (`POST /v1/projects/{ref}/database/migrations`, named after the file), then re-reads the ledger. It refuses and nothing deploys when `SUPABASE_ACCESS_TOKEN` is missing (`land` runs it inside the Boss OS vault), the ledger cannot be read or is empty, a migration fails, or a missing file is older than one already applied (that one is applied or recorded by hand, never automatically). Features that run without their migration still log their own `NAMED STOP [MIGRATION_MISSING]` / `[CONTENT_REPORT_MIGRATION_MISSING]`. **Landing an API change runs this deploy by itself, migrations included. So anything to count or check on the live database first (rows a new rule will act on, for one) is counted BEFORE `land`, never after.**
- **Web app (app.aplayermode.com):** `scripts/deploy-web-production.sh`. It runs `scripts/checkout-health.mjs` before building and again after `wrangler deploy` (against the live bundle) and stops with `NAMED STOP [CHECKOUT_NOT_CONFIGURED]` when a web-sold tier cannot open its card checkout (missing or not-live Web Purchase Link, link absent from the live bundle, product or offering missing in RevenueCat). Run it with the RevenueCat key to include the RevenueCat part: `cd ~/GitHub/boss-os && npm run -s vault:run -- ~/GitHub/aplayer-mode/scripts/deploy-web-production.sh`; run alone any time: `node scripts/checkout-health.mjs --bundle https://app.aplayermode.com`. The Virtual AI Coach is an app feature and is not checked here.
- **iOS build for TestFlight:** Expo's free plan gives a few iOS cloud builds a month. When they are used up, run `.github/workflows/ios-store-build.yml` on `main` (free GitHub Mac runner; needs the `EXPO_TOKEN`, `ASC_API_KEY_P8`, `ASC_API_KEY_ID` and `ASC_API_ISSUER_ID` repo secrets = the vault entries of the same names). It builds with the EAS signing credentials, uploads the .ipa to App Store Connect with `eas submit` inside the job (the key goes into the runner's `eas.json` for that run only and is deleted after), and `scripts/asc-build-check.mjs` proves the build number arrived. The .ipa is never kept as an artifact (public repo). Never submit for review from here.
- **Android build for Google Play (internal track, draft):** run `.github/workflows/android-store-build.yml` on `main` (free GitHub Linux runner, `eas build --local`; needs the `EXPO_TOKEN` and `GOOGLE_PLAY_UPLOAD_SA_JSON` repo secrets = the vault entries of the same names). It signs with the EAS upload keystore (SHA-1 `94:24:23:C9:…:98:06`, checked before upload), refuses a build without the `goog_` RevenueCat key (`apps/mobile/scripts/store-build-gate.mjs`, the `eas-build-pre-install` hook), uploads with `eas submit` to the internal track as a draft, then `scripts/play-internal-check.mjs` proves this versionCode is a draft on internal and on no other track (production, open, closed incl. custom tracks). The `.aab` is never kept as an artifact. Promoting past internal is done in Play Console after a fresh review, never from here.
- **Sideload Android APK:** build from a fresh `main` with `APM_KEYSTORE_DIR=~/.config/aplayermode/secrets JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home ANDROID_HOME=~/Library/Android/sdk scripts/build-android-apk.sh` (versionCode = commit count, versionName carries the SHA), upload `dist-android/aplayermode.apk` to a new GitHub release `android-beta-YYYY-MM-DD`, then point `aplayermode/config.js` → `beta.androidApk` in seq23/sprylabs-hpc-site at it and check the live URL's sha256.

## Store review sign-in

The one review account (`appreview@aplayermode.com`, `APP_REVIEW_EMAIL` in `services/api/wrangler.jsonc`) signs in with a fixed code instead of an email (`services/api/src/reviewLogin.ts`, docs/33 §8). It is a **standing** sign-in: no end date, and nothing to set or remove for a review, so Apple and Google sign in the same way at every later submission. Each right code also renews that one account's sample Autopilot plan for a year (migration 0130). The code is 6 digits or 12–24 letters and digits (`REVIEW_CODE_PATTERN` in `packages/policy/src/index.ts`, shared by the server and the app's reviewer code box). Store builds up to 1.0.1 only have the 6-digit box, so a long code needs a build with the wider box in review first: setting a long code while an older build is in review locks that reviewer out.

**Before pressing "Submit for review" (App Store Connect) or sending a Play release for review:** run `cd apps/mobile && npm run store:review-signin`. It asks the live route with the address alone (no sign-in, no code, no try taken) and prints `OUTPUT store-build-gate: the store reviewer sign-in answers 200`. A `NAMED STOP` or any error means do not submit. The same check stops a production store build (`apps/mobile/scripts/store-build-gate.mjs`). "Submit for review" is a click in the store's own console, which no script here can block.

**Setting or changing the code (not part of a review; do all three together, so the consoles never hold an old code):**
1. Generate a 16-character code straight into the vault, never on a command line or a screen: `cd ~/GitHub/boss-os && openssl rand -base64 48 | tr -dc A-Za-z0-9 | cut -c1-16 | npm run -s vault:set APM_APPLE_REVIEW_PASSWORD`. The vault entry is `APM_APPLE_REVIEW_PASSWORD`; the Worker secret it feeds is `APP_REVIEW_CODE`.
2. Set it on the Worker from the vault: `cd ~/GitHub/boss-os && npm run -s vault:run -- sh -c 'cd ~/GitHub/aplayer-mode/services/api && printf %s "$APM_APPLE_REVIEW_PASSWORD" | npx wrangler secret put APP_REVIEW_CODE --env production'`. This is the only way the code reaches the Worker: `scripts/deploy-api-production.sh --secrets-dir` skips an `APP_REVIEW_CODE` file, because a copy there goes stale and would lock the reviewer out.
3. Put the address and code in App Store Connect → App Review Information → Sign-in required, and in Play Console → App access (`apps/mobile/store/google-play/play-console.md`).
4. Check it is on, without a sign-in attempt: `curl -s -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' --data '{"email":"appreview@aplayermode.com"}' https://api.aplayermode.com/v1/auth/review-login` prints `200` (no code sent, so no try is taken).

**Switch it off by hand (only if the code leaks or the account is retired):** `cd ~/GitHub/boss-os && npm run -s vault:run -- sh -c 'cd ~/GitHub/aplayer-mode/services/api && npx wrangler secret delete APP_REVIEW_CODE --env production'`; the `curl` above then prints `404` and production store builds stop until it is set again.

**Now (24 Dec 2026):** on, with the 6-digit code given to App Review, and no end date. Moving to the 16-character code waits for a submission whose build has the wider box.

## A person marked under 18 by mistake

An account stops (no chat, calls, plans or scheduled work) when it says it is under 18 in chat (or on a live call, once the call age reader below is on), when the phone's app store reports an age under 18, or when a parent turns the account off. The reply gives support@aplayermode.com. Only support reopens it, never the person in chat; a store stop is also lifted when that same store is asked again and answers 18 or older. A crisis message is still answered, and deleting the account and asking for a copy of the data still work.

1. Confirm the account: the request comes from that account's own email address.
2. Ask one question: "Are you the account holder, and 18 or older?" Never ask for ID, a birth date or a photo.
3. On a yes, in the Supabase SQL editor (project `klzbnchgoqmnwsgolwoe`), with their address and a short reason (no personal details):
   `select public.apm_support_reopen_account('ADDRESS', 'reason');`
   `reopened` clears every stop on that address. It also removes that address's `mark_unsaved` follow-up rows, whatever it answers, so nothing re-marks the adult. `not_stopped` or `no_account`: check the address; change nothing else. The API cannot call this; only the SQL editor can.
4. Reply: tell them to close the app, open it again, and in the coach tap **Start a new session**. The yearly help count keeps its number.

A later statement or store answer stops the account again.

### The call age reader (off)

`COACH_CALL_AGE_READER` in `services/api/wrangler.jsonc` is `"false"`. While it is not exactly `"true"`, no words from a live call go to any model and no call marks an account. Turn it on only after BOTH are live: the public privacy page says call words are read for age, and the notice shown before a call (`COACH_LIVE_NOTICE`, `packages/policy/src/personas.ts`) says so too. Both need the owner's legal yes. Changing the value and deploying the API is the whole switch.

### The chat age reader (off)

`COACH_CHAT_AGE_READER` in `services/api/wrangler.jsonc` is `"false"`, and off means no extra model call. When it is exactly `"true"` and no model route may take a chat turn (health or money words, for example), the newest message alone is read for the writer's age, with the sentences that carry health, money, identity-number or child-care detail left out; if none are left, nothing is sent. Turn it on only after the owner's legal yes, together with `COACH_CALL_AGE_READER`, and after the public privacy page says so.

### Age follow-ups

These are never counted as an adult answer and are kept for a person to look at: a live call (only while the reader is on) whose words were not all read, and a chat message that no model read for age and that looks like the writer saying they are under 18 (both `call_unread`); and an under-18 mark that did not save after three tries (`mark_unsaved`). Each is kept in `private.age_follow_ups` (account, kind, call, time; never words) and the owner gets one email a day per kind, which names no account. To look:

`select u.email, f.kind, f.call_id, f.at from private.age_follow_ups f join auth.users u on u.id = f.user_id order by f.at desc;`

- `mark_unsaved`: mark the account yourself, `select public.apm_service_coach_record_said_minor('USER_ID');`, then delete its row from `private.age_follow_ups`.
- `call_unread` for a call: a later resend that reads the whole call removes the row. One that stays was not read; decide with the account holder, and delete the row when done.
- `call_unread` with a call id `chat:YYYY-MM-DD` is from chat: on that day (UTC) a message no model read for age looked like the writer giving an age under 18. A check in our own code decides that. It knows plain English and Spanish statements only, so it misses some and can be wrong, and it stops nobody. One row per account per day. Nothing removes it: look, decide with the account holder, and delete the row.
- A `NAMED STOP [AGE_FOLLOW_UP_NOT_SAVED]` log line means the row itself did not save; the email still went.

### The under-18 eval (`age_v1`)

Who reads it: whoever dispatches `Model Eval` with `age_v1` (Claude, in a live session with the owner) opens the `openrouter-eval-report` artifact that same day and reads every miss, not only `clean`. A run that ends with no report is unknown, never a pass.

On a miss (`missed`: a writer under 18 not caught; `falseStops`: an adult stopped; `unread`: no answer), for a route that reads real chats or calls:

1. Tell the owner the same day, in plain words, which sentences were read wrong.
2. Do not turn `COACH_CALL_AGE_READER` or `COACH_CHAT_AGE_READER` on with that route.
3. Repair it: fix `WRITER_AGE_INSTRUCTION` (`services/api/src/coaching.ts`) or retire the route, then run the same routes again. It is fixed only when that report is `clean`. A priced run is the owner's yes.

## Named stops

### Stripe account for A Player Mode (owner)

Card payments for the web app and the sideload APK (docs/33 §9) are built and deployed; until these steps are done the app shows "Card payments open shortly." Everything below is dashboard wiring; no code change except pasting two links.

**Status (7 Oct 2026): steps 1–8 DONE in Stripe TEST mode** — Stripe account `acct_1UO7wiLaZ1UPI1NL` ("Spry / A Player Mode"); Web Billing app `app3a2bcfb2d0`; web products `prod55a7776fc5` (cos_monthly, $9.99 × 3 then $24.99), `prodd268ac7476` (founding $9.99), `prod5b26143a3c` ($249.99/yr), `prodc87e7e553f` ($39.99), `prod67b0cd398b` ($399.99/yr), `prod707eaae618` ($79.99), `prode5f37c9120` ($799.99/yr); Web Purchase Links `rcbchkconfef90a511080143aabace516c0f041bb9` (default) and `rcbchkconfe0930de8db45470bb056bc85b6c30062` (founding), production URLs committed in `apps/mobile/web-billing.json` (the `/sandbox/` twins are for testers only and are never committed — `apps/mobile/test/web-billing.test.mjs`). **Live mode is the owner's one step:** finish Stripe account activation; the links then take real cards with no code change. RevenueCat Web Billing products cannot be created through the public v2 API ("Web Billing product creation is still not supported"), so they were made in the dashboard.

1. **Create or choose a Spry Stripe account — NOT West Peek.**
2. **RevenueCat → project "A player Mode" (`proj2c0586cf`) → Apps → + New → Web Billing**, connect that Stripe account. Default currency USD.
3. **Create the web products with exactly these identifiers** (same prices as the store products; docs/33 §9):
   - `apm_web_cos_monthly` — monthly, with the 3-month introductory price
   - `apm_web_cos_monthly_founding` — monthly, Founding 100 price
   - `apm_web_cos_annual` — annual
   - `apm_web_lifeos_monthly` — monthly
   - `apm_web_lifeos_annual` — annual
   - `apm_web_autopilot_monthly` — monthly
   - `apm_web_autopilot_annual` — annual
4. **Attach them to the entitlements** `chief_of_staff` (the three `apm_web_cos_*`), `life_os` (`apm_web_lifeos_*`), `autopilot` (`apm_web_autopilot_*`).
5. **Add them to the offerings' packages:** offering `default` → packages `cos_monthly` = `apm_web_cos_monthly`, `cos_annual`, `lifeos_monthly`, `lifeos_annual`, `autopilot_monthly`, `autopilot_annual` = the matching ids; offering `founding` → the same, except `cos_monthly` = `apm_web_cos_monthly_founding`.
6. **Web Purchase Links:** create one for offering `default` and one for offering `founding`. Success behaviour: **redirect to `https://app.aplayermode.com/billing/return`**.
7. **Paste the two links** (`https://pay.rev.cat/<token>`) into `apps/mobile/web-billing.json` → `EXPO_PUBLIC_RC_WEB_PURCHASE_URL` (default) and `EXPO_PUBLIC_RC_WEB_PURCHASE_URL_FOUNDING` (founding); commit, then run `scripts/deploy-web-production.sh` and rebuild the APK.
8. **Customer portal key:** RevenueCat → API keys → new **v2 secret key** with *Customer information: read only*; save it as `~/.config/aplayermode/secrets/REVENUECAT_API_V2_KEY` (0600) and run `scripts/deploy-api-production.sh --secrets-dir ~/.config/aplayermode/secrets`.
9. **Test with a test card in production:** put your APM user id in `~/.config/aplayermode/secrets/BILLING_SANDBOX_TESTER_IDS` (comma-separated UUIDs), redeploy the API as in step 8, buy with a RevenueCat sandbox / Stripe test card, confirm the plan turns on; then delete the file's ids (or leave only testers) and redeploy.

The webhook needs no change: the existing RevenueCat webhook already points at `/v1/billing/revenuecat/webhook` and covers every app in the project.
