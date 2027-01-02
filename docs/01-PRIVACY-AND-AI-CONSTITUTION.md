# A Player Mode — Privacy & AI Constitution

**Status:** LOCKED
**Version:** 1.0
**Date:** 2026-10-06

> This is a product/engineering constitution, not final legal language. Privacy Policy, Terms, consent copy, and regulatory obligations require qualified legal review before production launch.

## User promise

> **Your life is yours.** A Player Mode uses information you choose to provide or connect to operate your personal APM. We do not sell your personal data. We do not permit AI inference providers to train public models using your private APM data.

## Locked principles

1. User data belongs to the user.
2. APM does not sell personal data.
3. Private APM data may not be used to train third-party public models.
4. Training-enabled endpoints may not process private APM data.
5. Zero-data-retention (ZDR) inference is preferred for private data.
6. Prompt/output logging at routing providers is disabled by default.
7. Send the minimum necessary context to an LLM.
8. Credentials, OAuth tokens, secrets, and authentication material never enter LLM context.
9. Deterministic computation happens without LLM inference whenever practical.
10. APM personalization lives in the Life Graph; it is not third-party model training.
11. Every model/provider endpoint has an explicit privacy classification before production use.
12. Routing order is **privacy eligibility → capability → reliability → cost → latency**.
13. Consequential actions are attributable and auditable.
14. Users can inspect connected services, permissions, and AI-processing information.
15. Export, deletion, and disconnection are product capabilities, not support-only workflows.
16. Any future use of user content to improve/train APM requires separately defined consent and governance.
17. No inference request may bypass the APM Privacy Gateway.

## Data classes

| Class | Examples | External inference rule |
|---|---|---|
| 0 — Public/synthetic | public facts, generic prompts, synthetic tests | Any approved endpoint |
| 1 — Low-sensitivity personal | de-identified goal/progress context | Approved no-training endpoint; ZDR preferred |
| 2 — Private life | email content, calendar, relationships, work projects, private documents, detailed Life Graph | Approved no-training endpoint; ZDR required by default |
| 3 — Highly sensitive | financial details, health-sensitive records, children's sensitive information, IDs | Explicitly vetted route or no external inference; minimize aggressively |
| Secrets — Never prompt | passwords, OAuth tokens, API keys, auth/session secrets | **Never sent to an LLM** |

## Exception: live coach calls (ElevenLabs voice, Tavus video)

Her ruling, 4 Dec 2026: "yes with a one tap notice". Live calls run on ElevenLabs and Tavus,
which are not zero-data-retention on this account, so they are a named exception to the Class 2
"ZDR required by default" rule, allowed only on these terms (each enforced in code):

- **One-tap notice first.** No vendor session is created until the member has accepted the
  current notice version, stored on the server (`COACH_LIVE_NOTICE_VERSION`, packages/policy;
  refused in services/api/src/coach/liveCalls.ts `startLiveCall`; a failed read refuses).
  Changing what is sent means a new notice version, which asks everyone again.
- **Goal and focus only.** The call context carries the north star goal and the current focus
  title, nothing else from the Life Graph (`liveCallMemberContext`, pinned by
  services/api/test/coach-live-calls-worker.test.mjs "live-call context sends exactly the goal
  and focus").
- **What the member says, and their camera on video,** go to the vendor, as the notice says.
- **Recording off on our side:** ElevenLabs agents record off; Tavus `enable_recording: false`.
  APM stores the call's coach, time and length only, never a transcript; the vendor's signed
  transcript is read in memory after the call for help lines (and for an under-18 statement only
  when the call age reader is switched on; it is off), then dropped.
- **Our ElevenLabs key is stored at Tavus.** Cindy's Tavus persona speaks with her own
  ElevenLabs voice, so the account's ElevenLabs API key is saved at Tavus inside that persona's
  voice settings (`layers.tts.api_key`, set by `scripts/tavus-cindy-pal.mjs`). Rotating that key
  means re-running the script with `--apply`.
- **Named publicly:** the privacy page (section 3 and 4) and Settings → Privacy → providers.

## Privacy Gateway

```mermaid
flowchart TD
  DATA[User / connected data] --> CLASSIFY[Classify sensitivity]
  CLASSIFY --> MIN[Minimize context + remove unnecessary identifiers]
  MIN --> POLICY{Eligible for external inference?}
  POLICY -- No --> CODE[Deterministic/local processing]
  POLICY -- Yes --> REG[Approved Model Registry]
  REG --> ROUTER[Model Router]
  ROUTER --> FREE[Approved $0 endpoint]
  ROUTER --> CHEAP[Approved low-cost endpoint]
  ROUTER --> PREMIUM[Approved premium fallback]
```

## Model/provider registry — required fields

Every eligible endpoint must record:

- model ID and version
- inference provider
- router/provider chain
- price class
- training policy
- retention policy
- ZDR eligibility
- allowed APM data classes
- capabilities
- structured-output reliability
- latency/reliability score
- quality/evaluation score
- jurisdiction/provider risk notes
- approval date
- next review date
- status: approved / restricted / disabled

Free availability does not imply privacy eligibility.

## Routing policy

```mermaid
flowchart TD
  T[Task] --> DET{Can deterministic code solve it?}
  DET -- Yes --> ZERO[$0 deterministic path]
  DET -- No --> PRIV{Privacy-eligible $0 model capable?}
  PRIV -- Yes --> FM[$0 approved model]
  PRIV -- No --> LOW{Low-cost approved model capable?}
  LOW -- Yes --> LM[Low-cost model]
  LOW -- No --> PM[Premium approved fallback]
```

**Cost never overrides privacy eligibility.**

## Context minimization

Do not send the entire Life Graph when a small context slice is sufficient. Context assembly is task-specific and uses only the minimum relevant state.

Benefits: lower privacy exposure, lower token cost, lower latency, and better model focus.

## APM learning vs model training

APM is expected to learn the individual user's preferences and patterns. That learning is represented as structured personal state with provenance/confidence inside APM.

Example: repeated behavior can produce `meeting_start_time >= 09:00` as a user preference. This is personalization, not permission to train a public foundation model on the user's history.

**Principle:** APM learns you. The underlying public model doesn't.

## User transparency

Product UI will provide a plain-language Privacy Center covering:

- what APM stores
- connected services and scopes
- what types of data may be sent for AI processing
- current AI subprocessors/providers
- training policy
- retention policy
- permission controls
- export/delete/disconnect controls

Do not promise a permanent named foundation model in onboarding. Models can change; the privacy/capability contract cannot silently weaken.

## Improvement program

Any future program that uses user content for product/model improvement must distinguish product analytics, human review, evaluation datasets, and model training. These are separate purposes and must not be collapsed into vague consent. Training/content-improvement use is opt-in by default under this constitution unless explicitly superseded by a reviewed ADR and legal/product approval.

## Current OpenRouter implementation constraint

OpenRouter is a routing layer, not a single privacy policy for every downstream inference provider. Production code must enforce APM policy at request time and may only route private data to endpoints currently approved in the Model Registry. Provider/model privacy status must be revalidated periodically; it is not assumed permanent.

## The safety reader

`services/api/src/coach/safetyReader.ts`, off unless `COACH_SAFETY_READER` is `"true"`. A model on the two approved coaching routes (no training, zero retention) reads one typed message, alone, and labels it `none`, `crisis`, `eating` or `health`, in any language. The word lists run first and stand alone: the reader can add a stop, never remove one, and is not called for a message the words already stop. When it is on, a free member's message reaches the provider too.

- Medical words the privacy package recognises (diagnosis, medication, dose, illness, pregnancy) are blanked before the message is sent, and the rest is read. A blanked message still shows that it is about health, and **the illness, drug or test result named beside a blanked label can still be readable**. A message in which the privacy package recognises certain money, ID or child health words is not sent: the word lists alone read it. That is judged on the words as typed, before any blanking, and keys, passwords and card numbers it recognises are removed before the blanking. These checks look for set words, mostly in English, so they do not catch everything: details about a person’s health, money, ID, child or other people can still be sent if they are typed, including the name of an illness. The child list is narrow on purpose, so that a parent in danger who names their child is still read.
- A reply whose words only the reader saw is typed `safety_check`, not `scripted`: no model was asked to word it.
- Down, slow (4 seconds in all), unreadable or over its cap: the word lists alone, and one `safety_reader_miss` log line with a code, never the message.
- Cap: $10 a calendar month (UTC) and 300 reads a day for one person (migration 0134). There is no app-wide daily count. It is separate from the coaching AI cost limit.
- When the reader stops working, reaches the month's $10, or one account reaches its 300, the owner gets one email a day of each kind (production, needs `RESEND_API_KEY`). No message text is in it.
- Stored for each read: the account, the time and the cost, never the message. Deleting the account blanks the account and keeps the cost in the cap. When a label stops coaching, the safety stop is recorded in the account's audit log like any other, with its signal name (`reader_crisis`, `eating_disorder` or `reader_health`).
- Recorded replies of both routes to the labelled set: `services/api/test/fixtures/safety-reader-cases.json`.

## Help shown and said ages

- Every reply or screen that shows help lines writes one `coaching.safety_stop` audit record with a level and no words. A record that fails or is slow never delays or blocks the help.
- A database trigger adds it to `private.help_line_totals` (year, kind, test mark, count). The totals hold no account, id or word, so account deletion removes the personal record and keeps the count (migration 0135). The same reply recorded twice counts once; a person who sends the same message again is shown help again and counts again.
- Review accounts and accounts with `app_metadata.test_account` set to `true` are counted apart, never in the public figure.
- A writer who says they are under 18 is read by the model inside the reply it already writes (no extra model call). The account is flagged in `public.coach_said_minor` (the account id and time only, removed on deletion): the whole account stops (`migrations/0138_account_age_stop.sql`; an app-store age under 18 or a parent turning the account off stops it too), 988 shows, and they are offered deletion. A parent or coach who mentions a teen is not flagged. A marked account's words go to no model, the safety reader included. A model reads the age only on a turn where a model writes the reply, so no model reads it on a message that stops for crisis or medical words, on one whose health or money words no route may take, in Deep Work, an Executive Review, the morning steps or the closing step, or while the model is down; help still shows. There, a check in our own code looks for the writer plainly saying an age under 18, in English or Spanish; nothing is sent anywhere. A yes stops nobody: the account and time are kept in `private.age_follow_ups`, never the words, once per account per day, and the owner is emailed so a person can look. Other ways of saying an age are missed, and a message refused before it reaches coaching is checked only when it shows help. A model read of the newest message on the health or money turns, with the sentences that may not be sent left out, is behind the server switch `COACH_CHAT_AGE_READER`, which is off until the owner's legal yes (RUNBOOK.md). An age said aloud in a live call is not read today: the reader (`src/coach/spokenAge.ts`) is behind the server switch `COACH_CALL_AGE_READER`, which is off until the public privacy page and the call notice say call words are read for age (RUNBOOK.md); until then no call words go to a model and no call marks an account, and the call instructions tell the coach to stop. When the switch is on, the vendor's signed transcript is read after the call: the member's words and the coach's go to the coaching model route, which answers only whether the member said they are under 18, and the words are not stored. It marks the account the same way and ends its other open calls. Sentences that carry health, money, identity-number or child-care detail are never sent. A call that was not all read (such a sentence from the member, a model outage, the service-wide daily ceiling or the monthly backstop) is not counted as an adult: it is kept in `private.age_follow_ups`, the owner is emailed, and the webhook answers 503 only when a resend could help. The member's own daily ceiling does not stop this read. It is not read during the call or when the vendor sends no transcript. No real call has proven it. An adult marked by mistake is shown the support address, and support reopens the account (RUNBOOK.md).

## Anti-drift rule

A new model may not enter production because it is cheap, popular, or benchmark-leading. It enters only after privacy classification and evaluation. Any weakening of this constitution requires an ADR and explicit approval.