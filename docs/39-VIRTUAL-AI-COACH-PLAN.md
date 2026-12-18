# 39 — Virtual AI Coach: Consolidated Implementation Plan

**Status:** APPROVED (2 Dec 2026) — IN EXECUTION (Batch 1 & Batch 3 active on branch `gemini/virtual-coach-plan`; no App Store Connect / Google Play / RevenueCat changes until **v1.0.1 clears App Review**).  
**Author POV:** Senior mobile product, subscriptions, and AI release engineer (Expo + Cloudflare Workers + Supabase + RevenueCat).  
**Governing docs:** `docs/01-PRIVACY-AND-AI-CONSTITUTION.md`, `docs/20-APM-METHODOLOGY-ENGINE-V1.md`, `docs/29-THREE-TIER-PRODUCT-CONTRACT.md`, `docs/33-BILLING-PHASE-D.md`, `docs/35-APP-REVIEW.md`, `docs/37-STORE-LAUNCH-PLAN.md`, `packages/policy/src/index.ts`.

---

## 1. Executive Summary & Locked Decisions

This plan consolidates the product lineup, pricing architecture, 6-coach roster, 4-layer hybrid media stack, unit economics, exact repository file map, store/RevenueCat setup, compliance guardrails, and phased rollout for **A Player Mode Virtual AI Coach**.

### Locked strategic decisions (Option 1 — zero price collision; base tiers unchanged)
- **Base OS tiers stay 100% unchanged** (`PLAN_PRICES` in `packages/policy/src/index.ts`, ADR-0004/0005):
  - **Executive Roundtable** (`chief_of_staff`): **$24.99/mo** or **$249.99/yr** (Founding 100: **$9.99/mo** locked; 3-month intro: **$9.99/mo**). Default APM text coach **only** — no talking photos, no coach previews, no voice coaching; plain-text opt-in link only.
  - **Executive Suite** (`life_os`): **$39.99/mo** or **$399.99/yr**. Default APM text coach **only** — no talking photos, no coach previews, no voice coaching; plain-text opt-in link only.
  - **Autopilot** (`autopilot`): **$79.99/mo** or **$799.99/yr**. Full Executive OS + Autopilot + **Cindy Mercer ONLY** (no other coaches) with a capped free allowance (**15 live voice min/mo**, resetting monthly in Postgres; graceful fallback to default text coach or bundle upgrade CTA when depleted).
- **Virtual AI Coach (Standalone OR Stacked — Subscription Group 2):** **$99.99/mo** or **$899.99/yr** (pay 9 months, get 12: 3 months free; her ruling 5 Dec 2026).
  - Works **standalone** in lieu of Tiers 1–3 (lands directly on the `Coach` tab, bypasses OS intake/paywall, runs cleanly with an empty Life Graph).
  - Works **stacked** alongside Executive Roundtable ($124.98/mo combined) or Executive Suite ($139.98/mo combined), automatically pulling Life Graph, Today, Radar, Goals, and active Tracks context into every coaching turn.
- **Autopilot + Virtual AI Coach Bundle (Subscription Group 1, ranked above Autopilot):** **$149.99/mo** or **$749.99 every 6 months** (pay 5 months, get 6: 1 month free), renewing every 6 months. **No yearly bundle** (her ruling 5 Dec 2026).
  - Saves **$30.00/mo** off buying Autopilot ($79.99) + Virtual AI Coach ($99.99) separately ($179.98/mo).
- **App-only from 18 Dec 2026:** the coach (add-on and bundle) is sold only in the App Store and Google Play builds, never by card on the web or the sideload APK (her words: "i think the coach shoudl be an app feature only for APM"). The 4 `apm_web_*coach*` rows below moved to `RETIRED_COACH_BILLING_PRODUCTS` (never created in RevenueCat); `coachSoldIn()` in apps/mobile/src/billing/distribution.ts gates the plan screen.
- **Retired 5 Dec 2026:** the yearly bundle (`apm_autopilot_coach_annual`, `apm_autopilot_coach:annual`, `apm_web_autopilot_coach_annual`) is deleted from the stores and never offered. Its server catalogue rows stay (`RETIRED_COACH_BILLING_PRODUCTS`, migration 0117 is additive), so an event for one still applies.
  - Living in **Subscription Group 1** directly above Autopilot gives automatic Apple/Google proration on upgrade from Autopilot and eliminates any cross-group discount loophole (a user cannot cancel Autopilot while keeping a discounted add-on).
- **Phase 2 (deferred — ship only if real demand proves out):** Two consumable Live Voice top-up packs (**30 min / $14.99**, **60 min / $24.99**) in a separate RevenueCat offering (`voice_packs`) backed by an append-only Postgres minute ledger. Zero UI stubs or "coming soon" copy in v1.1.0 (App Review 2.1).
- **Release gate:** Do **not** alter App Store Connect products or submit v1.1.0 until **v1.0.1** (Waiting for Review since 21 Nov 2026) clears App Review.

---

## 2. Product, Pricing & Entitlement Matrix

### 2.1 Lineup & Store Group Architecture

| Offering | Internal Key | Store Group | Monthly | Longer plan | Coach Roster | Voice Notes (Layer 2) | Dynamic Clips (Layer 3) | Live Voice (Layer 4) |
|---|---|---|---:|---:|---|---|---|---|
| **Executive Roundtable** | `chief_of_staff` | Group 1 | $24.99 *(Founding $9.99)* | $249.99 | Default APM text coach only | None | None | None |
| **Executive Suite** | `life_os` | Group 1 | $39.99 | $399.99 | Default APM text coach only | None | None | None |
| **Autopilot** | `autopilot` | Group 1 | $79.99 | $799.99 | **Cindy Mercer ONLY** | Cindy Mercer (capped within $6/mo ceiling) | Cindy Mercer (up to 4/mo) | **15 min/mo** (Cindy only) |
| **Autopilot + Virtual AI Coach** | `autopilot_coach` | Group 1 *(top level)* | **$149.99** | **$749.99 / 6 months** | **All 6 coaches** | 25 turns/day (≤600 chars) | 15–20 clips/mo | **60 min/mo** |
| **Virtual AI Coach** *(Standalone or Stacked)* | `virtual_coach` *(add-on table)* | **Group 2** *(independent)* | **$99.99** | **$899.99 / year** | **All 6 coaches** | 25 turns/day (≤600 chars) | 15–20 clips/mo | **60 min/mo** |
| *Phase 2: Live Voice 30 min* | `voice_pack_30` | Consumable IAP | $14.99 *(once)* | — | Active coach roster | — | — | +30 min *(never expires while subscribed)* |
| *Phase 2: Live Voice 60 min* | `voice_pack_60` | Consumable IAP | $24.99 *(once)* | — | Active coach roster | — | — | +60 min *(never expires while subscribed)* |

> **Why two App Store subscription groups?**
> - **Group 1 ("A Player Mode")** enforces mutual exclusivity across OS plans and automatic proration across `chief_of_staff` → `life_os` → `autopilot` → `autopilot_coach`.
> - **Group 2 ("A Player Mode Virtual Coach")** allows a member to hold **Virtual AI Coach** *alone* (zero OS tier) OR *concurrently* with Executive Roundtable / Executive Suite without replacing their OS tier.
> - **Anti-double-billing safeguard:** If a member already holds Group 2 (`virtual_coach`) and taps upgrade to `autopilot_coach` (Group 1), the paywall clearly warns them to cancel the Group 2 Virtual AI Coach subscription in Apple/Google subscription settings so they are not billed twice; the server detects concurrent Group 1 Bundle + Group 2 Coach and displays a one-tap "Manage duplicate subscription" banner in Settings → Your plan.

### 2.2 Entitlement Precedence & Runtime Behavior

The server computes an effective `CoachAccessSummary` from `public.subscription_entitlements` (Group 1) + `public.coach_addon_entitlements` (Group 2) — never from client claims:

| User State | Landing Tab (`app/index.tsx`) | OS Access (`Today` / `Radar` / `Goals`) | Coach Experience (`app/(tabs)/apm.tsx`) | Context Fed to Coach |
|---|---|---|---|---|
| **No plan** | `/intake` → Paywall | Locked (`noPlanCopy`) | Locked | None |
| **Tier 1 (`chief_of_staff`) or Tier 2 (`life_os`) only** | `/(tabs)/today` | Active (Tier 1 / 2) | Default APM text coach **only** + plain-text opt-in link (`Add a Virtual AI Coach →`). Zero talking photos, zero coach previews, zero voice coaching. | Full Life Graph |
| **Tier 3 (`autopilot`) only** | `/(tabs)/today` | Active (Tier 3) | **Cindy Mercer ONLY** + 15 live voice min/mo + cached Cindy clips. Other 5 coaches are not unlocked; single calm upgrade link to Bundle. On depletion → graceful fallback to default text coach + Bundle upgrade CTA. | Full Life Graph |
| **Virtual AI Coach Standalone** (Group 2 only, no OS tier) | **`/(tabs)/apm`** (bypasses OS intake & OS paywall) | Soft opt-in card on Today/Radar/Goals ("Add Executive OS anytime") | Full **6-coach 2×3 roster**, R2 clips, Voice-In + Auto-Play voice notes, dynamic clips, 60 live voice min/mo. | Graceful empty Life Graph (`personalOS: undefined`, `today: undefined`) + conversation memory |
| **Virtual AI Coach Stacked** (Group 2 + Tier 1 or Tier 2) | `/(tabs)/today` | Active (Tier 1 / 2) | Full **6-coach 2×3 roster**, all 4 media layers, 60 live voice min/mo. | **Automatic** Life Graph + Today + Radar + Goals + active Tracks |
| **Autopilot + Virtual AI Coach Bundle** (`autopilot_coach`, Group 1) | `/(tabs)/today` | Active (Tier 3 Autopilot) | Full **6-coach 2×3 roster**, all 4 media layers, 60 live voice min/mo. | **Automatic** Life Graph + Today + Radar + Goals + active Tracks + Autopilot context |

---

## 3. Six-Coach Diverse Roster (2×3 Grid)

All six coaches are presented in a calm, Quiet Luxury **2×3 portrait grid** (`Stone #E9E5DE`, `Ink #1E1C19`, `Moss #3E4B3C` active selection ring, `Outfit 600` names, `Nunito Sans` one-line focus). Every coach card, intro clip, and session header carries an explicit AI persona disclosure per **R-PRF-02** (*"AI coaching persona — not a human coach, therapist, or licensed advisor"*).

| # | Persona ID | Display Name | Representation | Coaching Edge / Style | Availability | ElevenLabs Voice Slot |
|---:|---|---|---|---|---|---|
| 1 | `cindy_mercer` | **Cindy Mercer** *(Flagship)* | White woman | Warm, incisive executive clarity & calm accountability | **Tier 3 Autopilot (Cindy-only 15m/mo)** + Virtual AI Coach + Bundle | `ELEVENLABS_VOICE_CINDY` *(owner-cleared voice/likeness)* |
| 2 | `monique_grant` | **Monique Grant** | Black woman | Sustainable power, boundary enforcement & anti-burnout leadership | Virtual AI Coach + Bundle | `ELEVENLABS_VOICE_MONIQUE` |
| 3 | `darius_brooks` | **Darius Brooks** | Black man | High-pressure operator, execution focus & decisive closing | Virtual AI Coach + Bundle | `ELEVENLABS_VOICE_DARIUS` |
| 4 | `grant_whitaker` | **Grant Whitaker** | White man | Boardroom strategy, leverage & high-stakes trade-off framing | Virtual AI Coach + Bundle | `ELEVENLABS_VOICE_GRANT` |
| 5 | `mei_ling_chen` | **Mei-Ling Chen** | Asian woman | Precision strategist, career advancement & crisp sequencing | Virtual AI Coach + Bundle | `ELEVENLABS_VOICE_MEI_LING` |
| 6 | `kenji_sato` | **Kenji Sato** | Asian man | Deep-work craftsmanship, quiet discipline & compounding systems | Virtual AI Coach + Bundle | `ELEVENLABS_VOICE_KENJI` |

### Methodology & Safety Invariance (Non-Negotiable)
- Every persona operates strictly **inside** the existing BHPC state machine (`services/api/src/coach/machine.ts`), operating modes (`modes.ts`), and Track filters (`tracks.ts`).
- Every persona obeys all six core laws (`Never Miss Twice`, `Continuity > Intensity`, `No Catch-Up`, `No Mid-Day Negotiation`, `Zeros Are Allowed`, `Minimum Viable Day`).
- `assessSafety()` (`services/api/src/coach/safety.ts`), `hasCatchUpPhrasing()` (`machine.ts`), and `prescribesDietOrMedication()` (`@apm/planning`) run deterministically on every text, voice-note, video-script, and live-voice transcript turn **before** media synthesis or delivery. A crisis or medical trigger immediately halts coaching/live voice and displays the existing `SafetyResource` cards.
- Switching coaches mid-subscription is instant and free (for Coach/Bundle members) via `PUT /v1/apm/coach/persona`; it updates `user_coach_preferences.persona_id` and closes any open session cleanly without losing Life Graph continuity.

---

## 4. Four-Layer Hybrid Media Architecture

To deliver a visceral, high-retention coaching experience without runaway video/voice COGS, media is split into **four deliberate layers** orchestrated exclusively by the Cloudflare Worker (`services/api`):

```mermaid
flowchart TD
  App["Expo Mobile App (apps/mobile)"] -->|1. Persona intros & mode/milestone clips| R2["Cloudflare R2 CDN (Layer 1: Pre-rendered MP4s, <200ms, $0 runtime)"]
  App -->|2. On-device STT text + Coach Turn| Worker["Cloudflare Worker API (services/api)"]
  Worker -->|Safety + BHPC machine + DeepSeek/Mistral ZDR| LLM["OpenRouter ZDR Text Turn"]
  Worker -->|Layer 2: Auto-Play TTS <=600 chars| EL_TTS["ElevenLabs Flash v2.5 (server-proxied)"]
  EL_TTS -->|Cached MP3 on-device| App
  Worker -->|Layer 3: Async Weekly Debrief / Milestone| MediaJob["ElevenLabs Audio -> D-ID /talks (primary) or HeyGen /v3/videos (fallback)"]
  MediaJob -->|Store user clip in R2 w/ 30d TTL| R2
  Worker -->|Layer 4: Live Voice Call, reserve minutes| PG["Supabase Postgres (Entitlements + Minute Ledger + Cost Guardrails)"]
  Worker -->|Short-lived signed session token| EL_Conv["ElevenLabs Conversational AI (same voice ID)"]
  EL_Conv <-->|WebRTC / WebSocket Audio| App
```

### Layer 1 — Pre-Rendered Talking-Photo Clips on Cloudflare R2
- **Purpose:** Instant (<200 ms) visual presence for each coach's welcome intro, mode transitions (`High-Pressure`, `Executive Review`, `Recovery`, `Sprint`, `Deep Work`, `Standard`), and core milestone celebrations (Day 1 complete, 7-day continuity, 30-day milestone).
- **Generation cost:** ~$25 **one-time** offline render batch across all 6 coaches (~6 intros + ~6–8 shared mode/milestone clips per coach = ~78 short 8–15 s MP4s, H.264 baseline 720p, optimized for fast-start streaming).
- **Runtime cost:** **$0/user/month** (Cloudflare R2 has $0 egress; served behind `media.aplayermode.com` or Worker-signed URLs).
- **URL rule (`presubmit:ios`):** Mobile code never hardcodes `https://` R2 URLs; the Worker returns resolved clip URLs inside `GET /v1/apm/coach/personas` and turn responses.

### Layer 2 — Daily Core Loop: On-Device Voice-In + Auto-Play ElevenLabs Flash Voice Notes
- **Purpose:** ~85–90% of daily coaching interaction feels hands-free and human without live-call latency or video render bills.
- **Voice-In (Input):** Free native on-device speech recognition via `expo-speech-recognition` (iOS `SFSpeechRecognizer` / Android `SpeechRecognizer`), transcribing directly into the coach composer so audio never needs paid server STT. Fallback to standard typing is always one tap away.
- **Voice-Out (Output):** After the BHPC state machine + ZDR LLM produces a validated reply, the Worker synthesizes an audio voice note via **ElevenLabs Flash v2.5** (`eleven_flash_v2_5`, ~75 ms TTFB, matching the active coach's voice ID) when `voiceNote: true` is requested by an entitled user.
- **Hard caps & $0 replay:**
  - Capped at **25 voice-note turns/day** per user.
  - Max **600 characters/turn** (truncated cleanly at sentence boundary for spoken summary if text reply is longer; full text always shown in transcript).
  - Downloaded once and cached on-device (`expo-file-system` cache directory keyed by `turnId`) so replaying a voice note costs **$0**.
  - Auto-play respects silent/mute preference toggle and iOS audio session category (`expo-audio`).

### Layer 3 — Dynamic Personalized Talking-Photo Videos (Async Weekly Debrief & Milestones)
- **Purpose:** High-impact, personalized talking-photo video recaps where the user's chosen coach speaks directly to *their* actual Weekly Debrief (`app/review.tsx` — execution score, foreground focus, one adjustment) and major goal milestones.
- **Pipeline (async, never blocking HTTP):**
  1. Worker validates entitlement + monthly clip quota + safety rules and generates the concise 20–35 s spoken script (≤450 chars).
  2. Worker synthesizes the coach audio via ElevenLabs Flash v2.5 (`eleven_flash_v2_5`) so the voice matches Layers 1, 2, and 4 identically.
  3. Worker submits the audio + coach portrait reference to **D-ID `/talks`** (primary; fast, low per-clip cost) with automatic fallback to **HeyGen `/v3/videos`** if D-ID errors or times out.
  4. Completion webhook (or bounded polling on `GET /v1/apm/coach/clips/:id`) copies the rendered MP4 into the user-scoped R2 prefix (`clips/<userId>/<clipId>.mp4`, 30-day lifecycle expiry) and marks the clip `ready`.
- **Hard cap:** **15–20 dynamic clips/month** (default configured at **16 clips/month** on Virtual AI Coach / Bundle; **4 clips/month** Cindy-only on Tier 3 Autopilot) — plenty for 4 Weekly Debriefs + up to 12 milestone/check-in wraps.

### Layer 4 — Capped Live Real-Time Voice Calls
- **Purpose:** Real-time back-and-forth executive coaching calls when a user wants to talk out loud through a high-stakes decision.
- **Provider:** **ElevenLabs Conversational AI** configured with the exact same persona voice ID as Layers 1–3 so there is **100% voice continuity** across cached clips, voice notes, dynamic debriefs, and live calls.
- **System prompt & safety:** Before issuing a short-lived signed WebSocket/WebRTC URL (`POST /v1/apm/coach/live/start`), the Worker builds the minimized Life Graph context + BHPC rules + persona voice instructions + safety stop rules and enforces the user's remaining monthly minutes in Postgres.
- **Minute allowance & accounting:**
  - **Virtual AI Coach / Bundle:** **60 live voice min/mo** (resets monthly on billing period rollover in Postgres).
  - **Tier 3 Autopilot (Cindy-only):** **15 live voice min/mo** (Cindy Mercer only; resets monthly in Postgres).
  - **Call hard timeout:** Each live session enforces `maxDurationSeconds = min(remainingSeconds, 900)` (15 min single-call safety cap) so an abandoned open call can never drain an entire month or create an unbounded bill.
  - **Depletion behavior:** At 0 remaining minutes, live voice disables cleanly (no error crash), daily text + voice notes (if still under ceiling) continue working, and Tier 3 Autopilot shows a calm fallback to default APM text coach or a one-tap Bundle upgrade CTA (Phase 2 adds top-up packs for Coach/Bundle users).

---

## 5. Unit Economics & Hard Postgres Cost Guardrails

### 5.1 Per-User Monthly Unit Economics

| Plan | Retail Price | Net Revenue *(after 15% SBP / 30% Std Store Fee)* | Expected Typical Media COGS | Hard Monthly Media Ceiling (Postgres) | Net Margin at Ceiling *(15% / 30% fee)* |
|---|---:|---:|---:|---:|---:|
| **Virtual AI Coach** *(Standalone/Stacked)* | $99.99/mo | $84.99 / $69.99 | ~$7.50 – $12.50/mo | **$15.00 – $22.00/mo** *(configured at $20.00 hard ceiling)* | **76.5% / 71.4%** *(69–82% band)* |
| **Autopilot + Virtual AI Coach Bundle** | $149.99/mo | $127.49 / $104.99 | ~$8.00 – $13.50/mo *(incl. text LLM)* | **$22.00/mo** *(media + text combined)* | **82.7% / 79.0%** |
| **Tier 3 Autopilot** *(Cindy-only 15m/mo)* | $79.99/mo | $67.99 / $55.99 | ~$1.80 – $3.50/mo | **$4.00 – $6.00/mo** *(configured at $5.50 hard ceiling)* | **91.9% / 90.2%** *(~89–91% band)* |

**COGS breakdown at heavy usage (Virtual AI Coach):**
- Layer 1 (R2 cached clips): **$0.00/mo**
- Layer 2 (ElevenLabs Flash v2.5 voice notes — 25 turns/day × 30 days × ~350 avg chars = ~262K chars): **~$2.60 – $4.50/mo** (Scale/Pro Flash pricing ~$0.01–$0.017 per 1K chars)
- Layer 3 (Dynamic talking-photo clips — 16 clips/mo × ~25 s via D-ID `/talks` + ElevenLabs audio): **~$3.20 – $5.60/mo**
- Layer 4 (Live voice — 60 min/mo via ElevenLabs Conversational AI @ ~$0.08–$0.12/min): **~$4.80 – $7.20/mo**
- Text LLM (DeepSeek V4.1 Flash via OpenRouter ZDR): **~$0.15/mo**
- **Heavy-user total:** **~$10.75 – $17.45/mo** (well inside the $15–$22 ceiling).

### 5.2 Hard Enforcement Guardrails (Fail-Closed in Postgres + `paidCalls.ts`)

Every billed media endpoint requires a verified Supabase JWT (never anon-only), checks server-side entitlement, and passes a fail-closed Postgres guardrail before touching ElevenLabs, D-ID, or HeyGen:

| Guardrail | Virtual AI Coach / Bundle | Tier 3 Autopilot (Cindy-only) | Enforcement Point |
|---|---|---|---|
| Burst rate limit | 10 media calls / user / min | 6 media calls / user / min | Cloudflare Workers `PAID_CALL_LIMITER` (`wrangler.jsonc` + `paidCalls.ts`) |
| Voice notes per day | **25 turns / UTC day** | **10 turns / UTC day** | Postgres `coach_media_usage_events` count (`paidCalls.ts`) |
| Voice note character cap | **600 chars / turn** | **600 chars / turn** | Server-side truncation before ElevenLabs request (`src/voice.ts`) |
| Dynamic clips per month | **16 clips / month** *(configurable 15–20)* | **4 clips / month** *(Cindy only)* | Postgres `coach_dynamic_clips` count (`src/avatar.ts`) |
| Live voice minutes per month | **60 min / month** (+ Phase 2 top-ups) | **15 min / month** *(Cindy only)* | Append-only `private.coach_minute_ledger` + atomic reservation RPC |
| Single live call max duration | **15 minutes** (900 s) | **10 minutes** (600 s) | Signed ElevenLabs session config + server timeout reconciliation |
| Per-user monthly media micro-USD cap | **$20.00** (`20_000_000` micro-USD; max $22) | **$5.50** (`5_500_000` micro-USD; max $6) | Postgres `apm_coach_media_cost_microusd_since` (mirrors `0107` pattern) |
| Global daily media spend circuit breaker | **$250 / UTC day** *(adjustable env var)* | Included in global breaker | `COACH_MEDIA_GLOBAL_DAILY_MICROUSD` in `wrangler.jsonc` + `paidCalls.ts` |

> **Fail-closed guarantee:** If any usage query fails (`limit_unreadable`), media synthesis is refused and the turn degrades cleanly to the existing text coaching reply — never dropping the user's coaching turn and never allowing unbounded spend.

---

## 6. Exact File-by-File Implementation Plan

All paths below were verified against `aplayer-mode` `main` (`7c55b3c`). Notice that Supabase SQL migrations live under `services/api/migrations/` (latest: `0109_billing_store_sandbox.sql`), applied by `scripts/db-migrations.mjs`.

### 6.1 Shared Policy Package (`packages/policy`)

| File | Action | Exact Changes |
|---|---|---|
| `packages/policy/src/personas.ts` | **NEW** | Define the 6-coach roster (`COACH_PERSONAS` constant with `id`, `displayName`, `tagline`, `tierAvailability: 'autopilot_cindy' \| 'virtual_coach'`, `r2ClipPrefix`, `aiDisclosureLine`), `CINDY_PERSONA_ID = 'cindy_mercer'`, helper `allowedPersonasForAccess()`, and media limit constants (`COACH_MEDIA_LIMITS`: 25 voice notes/day, 600 chars/turn, 16 dynamic clips/mo, 60m/15m live voice). |
| `packages/policy/src/index.ts` | **EDIT** | Keep `PLAN_PRICES` (the 3 base OS tiers) unchanged. Add: (1) `autopilot_coach` bundle definition (`COACH_BUNDLE_PRICE`: 14999 mo / 74999 every 6 months, no yearly bundle, includes `autopilot` + `virtual_coach`); (2) `VIRTUAL_COACH_ADDON_PRICE` (9999 mo / 89999 yr); (3) `COACH_BILLING_PRODUCTS` (App Store Group 1 Bundle + Group 2 Virtual Coach, Google Play, Web Billing IDs); (4) `REVENUECAT_CONFIG` additions (`coachOffering: 'coach_addon'`, `bundlePackages`, `entitlements.virtual_coach: 'virtual_coach'`); (5) `COACH_AI_DISCLOSURE_LINE` (R-PRF-02); (6) re-export `personas.ts`. |
| `packages/policy/test/pricing.test.mjs` | **EDIT** | Keep all existing base-tier assertions intact (zero weakening); add assertions pinning `COACH_BUNDLE_PRICE`, `VIRTUAL_COACH_ADDON_PRICE`, longer plan = paid months × monthly at `.99` (bundle 5 of 6, coach 9 of 12), Bundle savings ($30/mo vs. Autopilot + Virtual Coach), and unique product IDs across `BILLING_PRODUCTS` + `COACH_BILLING_PRODUCTS`. |
| `packages/policy/test/personas.test.mjs` | **NEW** | Assert exactly 6 personas, Cindy Mercer as the sole `autopilot_cindy` persona, R-PRF-02 disclosure string non-empty on all 6, and hard media cap invariants. |

### 6.2 Database Migrations (`services/api/migrations/`)

All migrations are **strictly additive** (never mutating live user records) and follow the existing `private.*` + `service_role`-only billing security posture (`0040`, `0041`, `0092`, `0107`, `0109`).

| File | Phase | Exact Schema & RPC Changes |
|---|---|---|
| `services/api/migrations/0110_coach_addon_and_personas.sql` | Phase 1 | 1. Extend `private.billing_products` `plan` check constraint (and add `entitlement_scope text not null default 'os_tier' check (entitlement_scope in ('os_tier','coach_addon','voice_pack'))`) and seed the 12 new v1.1.0 product rows (Bundle × 2 periods × 3 channels = 6; Virtual Coach × 2 periods × 3 channels = 6).<br>2. Add `public.coach_addon_entitlements` (mirrors `subscription_entitlements` shape for Group 2 standalone/stacked Virtual AI Coach; `authenticated` SELECT own row only; all writes revoked from `anon`/`authenticated`).<br>3. Update `private.apm_billing_apply_event` & `private.apm_billing_expire_lapsed` to route `os_tier` products (incl. `autopilot_coach`) to `subscription_entitlements` and `coach_addon` products to `coach_addon_entitlements`, keeping event-id idempotency, stale-event dropping, and sandbox rules identical.<br>4. Add `public.user_coach_preferences` (`user_id pk`, `persona_id text not null default 'cindy_mercer'`, `voice_autoplay boolean not null default true`, `updated_at`), with strict user-owned RLS and data-rights registry entry (export + delete).<br>5. Add `private.apm_has_virtual_coach_access(uuid)` and `private.apm_coach_access_tier(uuid)` returning `'none' \| 'cindy_only' \| 'full_coach'`. |
| `services/api/migrations/0111_coach_minute_ledger_and_caps.sql` | Phase 1 | 1. Create `private.coach_minute_ledger` (append-only ledger: `id uuid pk`, `user_id uuid`, `kind text check (kind in ('monthly_grant','pack_credit','call_reserve','call_settle','call_release','monthly_expire'))`, `seconds_delta integer not null`, `period_key text`, `reference_id text unique`, `created_at timestamptz`).<br>2. Service-role RPCs: `apm_service_coach_ensure_monthly_grant(p_user_id, p_period_key, p_seconds)` (idempotent on `reference_id`), `apm_service_coach_minute_balance(p_user_id)`, `apm_service_coach_reserve_call(p_user_id, p_call_id, p_max_seconds)`, `apm_service_coach_settle_call(p_call_id, p_actual_seconds)`.<br>3. Create `public.coach_dynamic_clips` (user SELECT own rows; service-role write: `id`, `user_id`, `persona_id`, `kind` (`weekly_debrief \| milestone`), `status` (`queued \| rendering \| ready \| failed`), `provider` (`d_id \| heygen`), `r2_key`, `script_chars`, `cost_microusd`, `expires_at`, `created_at`) + data-rights registry registration.<br>4. Create `public.coach_media_usage_events` (`id`, `user_id`, `kind` (`voice_note \| dynamic_clip \| live_voice`), `provider`, `units`, `cost_microusd`, `created_at`) + `apm_coach_media_cost_microusd_since(p_user_id, p_since)` (service-role only, mirrors `0107`).<br>5. Register ElevenLabs & D-ID/HeyGen transparency rows in `public.model_routes` (or `public.media_provider_policies`) so `Settings → Privacy → Providers` renders them from server truth. |
| `services/api/migrations/0112_coach_voice_packs.sql` | **Phase 2** *(gated)* | Seed 6 consumable voice-pack products (`30 min / $14.99`, `60 min / $24.99` × App Store / Play / Web) into `private.billing_products` (`entitlement_scope = 'voice_pack'`) and handle `NON_RENEWING_PURCHASE` webhook events in `private.apm_billing_apply_event` by inserting an idempotent `pack_credit` row into `private.coach_minute_ledger`. |

### 6.3 API Worker (`services/api`)

| File | Action | Exact Changes |
|---|---|---|
| `services/api/wrangler.jsonc` | **EDIT** | Add R2 bucket binding `COACH_MEDIA_BUCKET` (`bucket_name: "apm-coach-media"` on prod, `"apm-coach-media-staging"` on staging), public var `COACH_MEDIA_BASE_URL` (e.g. `https://media.aplayermode.com`), `COACH_MEDIA_GLOBAL_DAILY_MICROUSD: "250000000"`, `COACH_VOICE_ENABLED: "true"`, `COACH_DYNAMIC_CLIPS_ENABLED: "true"`, `COACH_LIVE_VOICE_ENABLED: "true"` (independent kill switches!). |
| `services/api/src/env.ts` | **EDIT** | Add typed `ApiEnv` fields: `COACH_MEDIA_BUCKET?: R2Bucket`, `COACH_MEDIA_BASE_URL?: string`, `ELEVENLABS_API_KEY?: string`, `ELEVENLABS_AGENT_MAP?: string` (JSON map of persona → Conversational AI agent ID), `DID_API_KEY?: string`, `HEYGEN_API_KEY?: string`, `COACH_MEDIA_GLOBAL_DAILY_MICROUSD?: string`, and the 3 feature kill switches. |
| `services/api/src/coach/personas.ts` | **NEW** | Persona prompt overlays (voice cadence, framing, executive edge) for all 6 coaches, voice ID / portrait key mapping, and `resolvePersonaForUser(accessTier, requestedId)` (strictly forces `cindy_mercer` for `cindy_only` tier; refuses unauthorized persona selection). |
| `services/api/src/paidCalls.ts` | **EDIT** | Add `claimCoachMediaCall(env, userId, kind, accessTier)` checking burst limiter, daily voice-note cap (25/day), monthly dynamic-clip cap (16/mo or 4/mo), per-user monthly media micro-USD ceiling ($20/$5.50), and global daily circuit breaker ($250/day). Fail closed on any unreadable count. |
| `services/api/src/voice.ts` | **NEW** | Server-side ElevenLabs Flash v2.5 voice notes (`synthesizeVoiceNote`), ≤600 chars, persona voice ID, usage logging. Live calls (voice + Tavus video) moved to `src/coach/liveCalls.ts` behind `src/coach/avatarProvider.ts` (migration 0112, 4 Dec 2026): server-owned sessions, vendor-read call length, account-wide vendor caps. |
| `services/api/src/avatar.ts` | **NEW** | Async dynamic talking-photo orchestrator: generates ElevenLabs audio, submits to D-ID `/talks` (primary) with HeyGen `/v3/videos` fallback, copies finished MP4 to user-scoped R2 key (`clips/<userId>/<clipId>.mp4`, 30-day TTL), and serves authenticated signed/proxied playback streams (`GET /v1/apm/coach/clips/:id/media`). |
| `services/api/src/coaching.ts` | **EDIT** | Accept optional `personaId` and handle **standalone empty Life Graph** gracefully (`minimizedCoachingContext` tolerates missing `personalOS` and `todayPlan`). Inject persona prompt overlay into `buildCoachingSlotTask` while keeping `assessSafety`, `hasCatchUpPhrasing`, `prescribesDietOrMedication`, and Track filters 100% invariant. |
| `services/api/src/billing.ts` | **EDIT** | Extend `fetchProductPlan` / billing summary responses to include `coachAccess: { tier: 'none' \| 'cindy_only' \| 'full_coach', standalone: boolean, duplicateWarning: boolean, liveVoiceSecondsRemaining: number, dynamicClipsRemaining: number, voiceNotesRemainingToday: number }` and Group 2 offering resolution. |
| `services/api/src/renewalReminders.ts` | **EDIT** | Include `coach_addon_entitlements` annual renewals (the bundle renews every 6 months, so it gets none; a retired yearly bundle row is never sent a guessed price) in the daily 9 AM CT pre-renewal reminder sweep (R-SUB-03). |
| `services/api/src/index.ts` | **EDIT** | Add authenticated routes:<br>• `GET /v1/apm/coach/personas` (roster, R2 intro/mode clip URLs, active persona, remaining quotas)<br>• `PUT /v1/apm/coach/persona` (save preferred persona + autoplay preference)<br>• `POST /v1/apm/coach` (extend existing route to allow standalone Coach users without OS tier + optional `voiceNote: true` returning `voiceNoteUrl`)<br>• `GET /v1/apm/coach/turns/:turnId/audio` (authenticated stream/proxy of generated voice note)<br>• `POST /v1/apm/coach/clips` & `GET /v1/apm/coach/clips/:id` (trigger/poll async Weekly Debrief or milestone clip)<br>• `POST /v1/apm/coach/live/start` & `POST /v1/apm/coach/live/:callId/end` (live voice session lifecycle)<br>• `POST /v1/webhooks/avatar` (HMAC/secret-verified D-ID/HeyGen completion callback). |
| `services/api/test/` | **NEW / EDIT** | Extend `billing-db.test.mjs` (verify 33 v1.1.0 products, Group 1 + Group 2 isolation, standalone Coach access, `autopilot_coach` proration/entitlement, minute ledger atomicity); add `coach-media-worker.test.mjs` (cap enforcement, Tier 1/2 refusal, Tier 3 Cindy-only lock, empty Life Graph standalone coaching, safety stop blocks voice/live call). |

### 6.4 Mobile App (`apps/mobile`)

| File | Action | Exact Changes |
|---|---|---|
| `apps/mobile/package.json` | **EDIT** | Add Expo-compatible native media packages (checked against Expo 58 / RN 0.88): `expo-speech-recognition` (free on-device STT), `expo-audio` (voice notes + live audio session), `expo-video` (smooth inline R2 MP4 & dynamic clip playback), `expo-file-system` (on-device voice-note cache for $0 replay). Add iOS `NSMicrophoneUsageDescription` & `NSSpeechRecognitionUsageDescription` and Android `RECORD_AUDIO` in `app.json`. |
| `apps/mobile/src/billing/access.ts` | **EDIT** | Add `hasCoachAddonAccess()`, `coachAccessTier()` (`'none' \| 'cindy_only' \| 'full_coach'`), and `isStandaloneCoachUser()` mirroring the server's `CoachAccessSummary`. |
| `apps/mobile/app/index.tsx` | **EDIT** | If `status === 'signed_in'` and `isStandaloneCoachUser(entitlement)` (active Virtual AI Coach with no `personalOS`), redirect straight to `/(tabs)/apm` instead of `/intake` — bypassing the OS setup/paywall cleanly. |
| `apps/mobile/src/api/apmApi.ts` | **EDIT** | Add typed clients: `fetchCoachPersonas`, `setCoachPersona`, `fetchCoachTurnAudio`, `requestCoachClip`, `fetchCoachClipStatus`, `startLiveVoiceCall`, `endLiveVoiceCall`; extend `ProductPlanResponse` with `coachAccess`. |
| `apps/mobile/src/components/coach/CoachRosterGrid.tsx` | **NEW** | Calm 2×3 portrait grid of all 6 coaches with `R-PRF-02` AI persona label, intro video preview tap (Layer 1 R2 MP4), active selection badge, and Tier 3 Cindy-only presentation (only Cindy shown for Tier 3 Autopilot + single link to Bundle). |
| `apps/mobile/src/components/coach/CoachClipPlayer.tsx` | **NEW** | Inline `expo-video` talking-photo player for Layer 1 R2 intros/mode clips and Layer 3 dynamic Weekly Debrief / milestone clips, with closed-caption transcript, mute toggle, and `ReportThis`. |
| `apps/mobile/src/components/coach/VoiceNotePlayer.tsx` | **NEW** | Auto-play Layer 2 voice-note bar with local `expo-file-system` cache ($0 replay), play/pause scrub, autoplay toggle, and voice-in mic button (`expo-speech-recognition`) wired directly into the composer. |
| `apps/mobile/src/components/coach/LiveVoiceSession.tsx` | **NEW** | Layer 4 live voice call sheet showing coach portrait, live minute counter (`XX min left this month`), mute/end controls, R-PRF-02 AI disclosure, safety-stop immediate disconnect banner, and graceful depletion fallback CTA. |
| `apps/mobile/app/(tabs)/apm.tsx` | **EDIT** | Gate strictly by `coachAccessTier`:<br>• **Tier 1 / Tier 2:** Default APM text coach **only** + one plain-text opt-in link (`Add a Virtual AI Coach → /settings/plan`). Zero talking photos, zero previews, zero voice controls.<br>• **Tier 3 Autopilot:** Cindy Mercer header + 15m/mo live voice pill + Cindy voice notes + graceful depletion fallback to default text coach / Bundle upgrade.<br>• **Virtual AI Coach (Standalone/Stacked) & Bundle:** 6-coach selector (2×3 grid), Layer 1 cached clip player, Voice-In mic + Layer 2 auto-play voice notes, Layer 4 live voice call button (60m/mo), and `ReportThis` preserved on every turn. |
| `apps/mobile/app/review.tsx` | **EDIT** | For `full_coach` (and Cindy-only `cindy_only`) members, show a one-tap **"Watch your Weekly Debrief"** card that triggers/plays a Layer 3 dynamic talking-photo recap of their week (falling back silently to the written debrief if clip quota is spent or rendering fails). |
| `apps/mobile/src/billing/catalog.ts`, `PlanChoice.tsx`, `src/content/sell.ts`, `app/settings/plan.tsx` | **EDIT** | Present the two clear paths without cluttering the base 3 tiers: (1) OS Plans (Executive Roundtable / Executive Suite / Autopilot / **Autopilot + Virtual AI Coach Bundle $149.99/mo**) and (2) **Virtual AI Coach Standalone / Add-On ($99.99/mo)** with store-native price strings in store builds, clear standalone vs. stacked copy (App Review 3.1.2), duplicate-subscription warning if both Group 1 Bundle and Group 2 Coach are active, and live voice minute balance in `app/settings/plan.tsx`. |
| `apps/mobile/app/settings/privacy/providers.tsx` & `apps/mobile/store/privacy.json` | **EDIT** | Surface ElevenLabs (voice synthesis + live voice) and D-ID / HeyGen (async video clips) with their zero-retention / no-training posture in the Trust Center (`providers.tsx`) and update Apple App Privacy & Google Play Data Safety declarations (`store/privacy.json`). |

---

## 7. Store, RevenueCat, R2 & Secrets Checklist (Owner-Only Actions)

Nothing in this section is executed by an agent without explicit approval and **only after v1.0.1 clears App Review**.

### 7.1 Exact New Product IDs (Phase 1 — v1.1.0)

| Offering | Period | App Store Product ID | App Store Group | Google Play `subscription:base-plan` | RevenueCat Web Billing ID | List Price |
|---|---|---|---|---|---|---:|
| **Autopilot + Virtual AI Coach** | Monthly | `apm_autopilot_coach_monthly` | Group 1: **A Player Mode** *(Level 1 — highest)* | `apm_autopilot_coach:monthly` | `apm_web_autopilot_coach_monthly` | $149.99/mo |
| **Autopilot + Virtual AI Coach** | Every 6 months | `apm_autopilot_coach_six_month` | Group 1: **A Player Mode** *(Level 1 — highest)* | `apm_autopilot_coach:six-month` | `apm_web_autopilot_coach_six_month` | $749.99 / 6 months |
| **Virtual AI Coach** | Monthly | `apm_coach_monthly` | **Group 2: A Player Mode Virtual Coach** | `apm_coach:monthly` | `apm_web_coach_monthly` | $99.99/mo |
| **Virtual AI Coach** | Annual | `apm_coach_annual` | **Group 2: A Player Mode Virtual Coach** | `apm_coach:annual` | `apm_web_coach_annual` | $899.99/yr |

**Phase 2 Consumable IDs (create ONLY if Phase 2 is greenlit):**
- App Store: `apm_voice_pack_30` ($14.99), `apm_voice_pack_60` ($24.99) — Consumable IAPs.
- Google Play: `apm_voice_pack_30`, `apm_voice_pack_60` — One-time managed consumable products.
- Web Billing: `apm_web_voice_pack_30`, `apm_web_voice_pack_60`.

### 7.2 App Store Connect & Google Play Console Steps
1. **App Store Connect:**
   - Inside existing Group 1 (**A Player Mode**): add `apm_autopilot_coach_six_month` and `apm_autopilot_coach_monthly` at **Level 1** (above Autopilot annual/monthly) so upgrading from Autopilot prorates automatically.
   - Create **Group 2 ("A Player Mode Virtual Coach")**: add `apm_coach_annual` (Level 1) and `apm_coach_monthly` (Level 2). Set Billing Grace Period = 16 days. No free trial.
   - Update App Privacy nutrition label (Audio Data → App Functionality, not linked to tracking/ads) and submit v1.1.0 with updated review notes explaining standalone Virtual AI Coach vs. stacked OS access.
2. **Google Play Console:**
   - Add subscriptions `apm_autopilot_coach` (base plans `monthly`, `six-month`) and `apm_coach` (base plans `monthly`, `annual`) with 7-day grace period + account hold.
   - Update Data Safety form for audio processing.
3. **RevenueCat Dashboard (`proj2c0586cf`):**
   - Import all 12 Phase 1 product IDs (App Store + Play + Web).
   - Create entitlement **`virtual_coach`** and attach `apm_coach_*`, `apm_autopilot_coach_*` (and Play/Web equivalents); also attach `apm_autopilot_coach_*` to `autopilot` (informational — server remains sole authority via `private.billing_products`).
   - Add `autopilot_coach_monthly` and `autopilot_coach_six_month` packages to existing `default` and `founding` offerings.
   - Create offering **`coach_addon`** with `coach_monthly` and `coach_annual` packages (plus Web Purchase Link for web/sideload channel).
   - *(Phase 2 only)* Create offering **`voice_packs`** with `voice_pack_30` and `voice_pack_60`.

### 7.3 Cloudflare R2, Worker Secrets & Media Assets
1. **Cloudflare R2:** Create buckets `apm-coach-media` (production) and `apm-coach-media-staging` (staging) with 30-day lifecycle expiry rule on prefix `clips/*` (dynamic per-user videos auto-expire; static `roster/*` clips persist). Attach custom domain `media.aplayermode.com` for `roster/*` (public read, zero egress) while `clips/*` stays private and Worker-proxied with JWT ownership check.
2. **Worker Secrets** (stored in Boss OS vault first, pushed via `wrangler secret put` — never in repo):
   - `ELEVENLABS_API_KEY` (ElevenLabs Scale/Pro key with zero-retention enabled)
   - `ELEVENLABS_AGENT_MAP` (JSON mapping the 6 persona IDs to ElevenLabs Conversational AI agent IDs + voice IDs)
   - `DID_API_KEY` (primary dynamic talking-photo provider)
   - `HEYGEN_API_KEY` (fallback dynamic talking-photo provider)
   - `AVATAR_WEBHOOK_SECRET` (≥32-char shared secret for D-ID/HeyGen callback verification)
2a. **Coach faces (her order, 4 Dec 2026): the official avatars are her Drive images** (Cindy Mercer's headshot, plus one official portrait made for each of the other 5 in the same style). No stock Tavus faces and no stock replica voices, ever. Video stays off until Tavus can build each coach's replica from these avatars; `TAVUS_PAL_MAP` is unset everywhere until then.
   - **In the app (4 Dec 2026):** the six avatars ship in the bundle as 512 px JPGs (`apps/mobile/assets/coaches/<persona_id>.jpg`, mapped in `src/components/coach/coachPortraits.ts`) and every coach surface draws them through `CoachAvatar`: the R2 `portrait.jpg` only when the server sets `COACH_MEDIA_BASE_URL`, then the bundled face, then initials if both fail to load. The same six (1024 px JPG) are in R2 `apm-coach-media` at `roster/<persona_id>/portrait.jpg`.
   - **Tavus from these avatars (docs read 4 Dec 2026):** Tavus documents an image-to-replica path (`POST /v2/faces` with `train_image_url`, one chest-up adult photo of at least 512×512, then poll `GET /v2/faces/{face_id}`), so no training video is needed. It is not on the Free plan (no custom face slots); six faces need Growth ($397/mo, 7 slots) or two smaller plans, which is her money call. Tavus's acceptable-use policy needs the depicted person's explicit consent for a real person's likeness, so if Cindy's headshot shows a real person, that person's written consent must be on file; its docs say nothing either way about photorealistic AI-generated faces, so ask Tavus support in writing before training the other five. A Phoenix-4.5 photo replica is watermarked until its fine-tune finishes (Phoenix-4 has no watermark stage), and the Free plan's pricing row lacks "No watermark". Until all of that is done, video stays off.
3. **Likeness, Voice Rights & Asset Handoff (Owner Action):**
   - **Cindy Mercer (Verified Drive Asset Inventory — Spry Labs Synthetic AI Character):**
     - Drive path: `TwinAgent-AI Avatar - April-May 2026 / Cindy Mercer`
     - Primary talking-photo base still: `Copy of Cindy_Mercer_Office_916_target_shot.png` (crop chest-up for 1:1 / 4:5 / 9:16 avatar framing)
     - Voice reference: `Copy of voice_11labs_cindy mercer.mp3` (+ 12s/27s trims)
     - Driving video reference: `916_driving_video_office_clean.mp4`
     - Asset constraint: avoid the `No_background` still for raw lip-sync due to chin-hand overlap.
     - Product framing rule: Cindy Mercer is an existing synthetic AI character owned by Spry Labs; strip all TV-show parody and "psychologist" framing from the social playbook for in-app use — inside A Player Mode she operates strictly as a BHPC behavioral AI coaching persona under R-PRF-02.
   - Approve the generated/licensed portraits and ElevenLabs voice selections for the other 5 coaches (Monique Grant, Darius Brooks, Grant Whitaker, Mei-Ling Chen, Kenji Sato) — all synthetic/licensed, zero real-person impersonation, and zero assets shared from any other brand or business.

---

## 8. Compliance, Privacy & App Review Guardrails

| Rule / Guideline | Source | Concrete Enforcement in Code & UX |
|---|---|---|
| **R-PRF-02 (No fake people)** | `risk.md` | Every coach card, intro clip caption, live call screen, and `packages/policy/src/personas.ts` carries explicit *"AI coaching persona"* disclosure. Never marketed as real humans or credentialed professionals. |
| **R-ADV-04 / R-ADV-05 / R-ADV-06** | `risk.md`, `spry.md` | No therapy, medical, legal, financial, income, or weight-loss promises. `assessSafety()` runs deterministically before every LLM, voice-note, video-clip, and live-voice call; crisis/medical triggers halt coaching and show crisis/clinician cards. |
| **User-generated / AI moderation** | `docs/35-APP-REVIEW.md` | Existing `ReportThis` component (`POST /v1/apm/coach/report`) stays visible on every text turn, voice note, and dynamic video clip. |
| **R-PRV-06 & Provider Transparency** | `risk.md`, `docs/01` | ElevenLabs and D-ID/HeyGen run with zero-data-retention / no-training settings enabled and are disclosed in `app/settings/privacy/providers.tsx` and `apps/mobile/store/privacy.json`. User-generated dynamic clips auto-delete from R2 after 30 days and are wiped immediately on account deletion (`POST /v1/privacy/delete`). |
| **R-SUB-01 / R-SUB-02 / R-SUB-03** | `risk.md`, `docs/33` | Clear price, billing period, auto-renew disclosure, and cancellation instructions next to every buy button; no free trial wording; `renewalReminders.ts` sends pre-renewal emails for yearly plans: the yearly Virtual AI Coach and the yearly base tiers (App Store + card); the bundle renews every 6 months. |
| **App Review 3.1.1 & 3.1.2** | Apple Guidelines | Store builds buy **only** through Apple/Google IAP (enforced by `npm run presubmit:ios`). Standalone Virtual AI Coach clearly functions end-to-end without requiring an OS tier; stacked & bundle options explain clearly what unlocks. |
| **App Review 2.1 (No placeholders)** | `docs/35`, `presubmit:ios` | Zero "coming soon" text or stub buttons. Phase 2 consumable voice packs do not appear anywhere in v1.1.0 UI. |
| **R-REPO-01 / R-REPO-05** | `risk.md` | Public repo stays 100% free of secrets, emails, customer data, and any other company's branding/assets. |

---

## 9. Phased Execution & Verification Plan

### Phase 1 — v1.1.0 (Full Virtual AI Coach Launch)
**Prerequisite:** Owner approval of this plan + **v1.0.1 clears App Review** + Cindy Mercer rights/asset handoff + ElevenLabs/D-ID/HeyGen keys in vault.

1. **Batch 1 — Policy, Migrations & Unit Economics (`packages/policy`, `services/api/migrations/0110–0111`):**
   - Implement `personas.ts`, Group 1 Bundle & Group 2 Virtual Coach catalog, additive migrations, minute ledger RPCs, and media cost guardrails.
   - *Gate:* `npm test -w @apm/policy` + PGlite `billing-db.test.mjs` + `security-write-surface-db.test.mjs` green.
2. **Batch 2 — Offline Layer 1 Clip Render & R2 Provisioning:**
   - Create `apm-coach-media` R2 buckets; render the one-time ~$25 batch of 6 coaches' intros + mode/milestone MP4s; upload under `roster/<persona_id>/` and verify <200 ms playback on mobile network.
3. **Batch 3 — Worker Voice, Avatar & Coaching Routes (`services/api`):**
   - Build `coach/personas.ts`, `voice.ts`, `avatar.ts`, extend `paidCalls.ts`, `coaching.ts`, `billing.ts`, `renewalReminders.ts`, and `index.ts`.
   - *Gate:* Full `services/api` test suite green, including negative proofs (Tier 1/2 blocked from voice/video, Tier 3 blocked from non-Cindy personas, cap exhaustion degrades cleanly, safety stop halts live voice).
4. **Batch 4 — Mobile UI, Audio/Video & Paywall (`apps/mobile`):**
   - Build `CoachRosterGrid`, `CoachClipPlayer`, `VoiceNotePlayer`, `LiveVoiceSession`, standalone landing in `app/index.tsx`, gated `app/(tabs)/apm.tsx`, Weekly Debrief video card in `app/review.tsx`, updated `PlanChoice.tsx` / `app/settings/plan.tsx`, and `providers.tsx` / `privacy.json`.
   - *Gate:* `apps/mobile` unit tests + `npm run lint:design` + `npm run presubmit:ios` green + web preview inspected.
5. **Batch 5 — Store Setup, Real Device Verification & Release:**
   - Create the 4 App Store / 4 Play / 4 Web SKUs and RevenueCat offerings; run EAS production/TestFlight + Play Internal builds; verify end-to-end on physical iPhone & Android:
     - Standalone Virtual AI Coach purchase → lands straight on `Coach` tab, works with empty Life Graph.
     - Tier 1/2 user → sees text coach only + plain-text opt-in link.
     - Tier 3 Autopilot user → sees Cindy Mercer only + 15m/mo meter + graceful depletion fallback.
     - Upgrade Autopilot → Bundle → Apple/Google prorates, all 6 coaches + 60m/mo unlock immediately.
     - Live voice call reserves, counts down, enforces single-call timeout, and settles exact seconds in Postgres.
   - Submit v1.1.0; next-day post-land live check confirms live webhook, R2 playback, voice-note synthesis, and zero guardrail leaks.

### Phase 2 — v1.2.0 (Consumable Live Voice Top-Up Packs — Demand-Gated)
**Trigger:** Ship only after Phase 1 live usage shows ≥10% of active Virtual AI Coach / Bundle subscribers hitting their 60 min/mo cap within a billing cycle.
- Apply `0112_coach_voice_packs.sql`, create `apm_voice_pack_30` ($14.99) and `apm_voice_pack_60` ($24.99) in App Store Connect, Google Play, Web Billing, and RevenueCat (`voice_packs` offering), and surface the "Add minutes" sheet in `LiveVoiceSession.tsx` and `app/settings/plan.tsx`.

---

## 10. Open Items for Owner Approval Before Build Starts

| # | Decision / Item | Proposed Default | Needed From Owner |
|---:|---|---|---|
| 1 | **Consolidated Plan Sign-Off** | Approve Phases 1 & 2, pricing ($99.99 / $149.99), 6-coach roster, and 4-layer media stack as written | Your **Yes** to proceed once v1.0.1 clears App Review |
| 2 | **Cindy Mercer Rights & Assets** | Flagship persona + sole Tier 3 Autopilot coach | Confirm likeness/voice rights & provide portrait/voice reference folder |
| 3 | **Monthly Media Ceilings** | Virtual Coach/Bundle: **$20.00/mo** hard cap (16 dynamic clips, 25 voice notes/day, 60 live min/mo); Autopilot Cindy: **$5.50/mo** hard cap (4 dynamic clips, 10 voice notes/day, 15 live min/mo) | Confirm defaults or adjust within the $15–$22 / $4–$6 bands |
| 4 | **Paid Media API Accounts** | ElevenLabs (Scale/Pro, ZDR on) + D-ID (primary) + HeyGen (fallback) + ~$25 one-time Layer 1 batch render | Approve account/spend setup & place keys in Boss OS vault before Batch 2 |
