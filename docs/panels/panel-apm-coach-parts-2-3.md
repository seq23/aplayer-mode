# PANEL REVIEW: A Player Mode coaching update, Parts 2 and 3

13 Dec 2026 · Independent product review, ahead of any implementation. Buyer, industry, and counsel reads below are role-based judgments. No customer interviews or outside counsel sign-off were obtained.

Sequoia’s direction, 11 Dec · “give me a consolidated plan with all of this context for updating APM” and “it's more about plan your year, from an exec coach”. Her go, 13 Dec · “go ahead and move on getting the partly done stuff done---lets aim to finish it all”.

**Decision.** Finish the executive coaching loop around the member’s rolling year plan. Learn what matters, help the member think through one real decision, check what they promised and what moved this quarter, then make the team’s contribution visible. For members with a sales goal, turn their own evidence into one concrete next step.

## Evidence checked

- **Repo and live proof.** `seq23/aplayer-mode`, `origin/main` at `6234da2`, no open PRs at review. [#173 year plan and scored coaching tests](https://github.com/seq23/aplayer-mode/pull/173), [#174 design](https://github.com/seq23/aplayer-mode/pull/174), [#175 AI and crisis disclosures](https://github.com/seq23/aplayer-mode/pull/175), and [#176 claims](https://github.com/seq23/aplayer-mode/pull/176) are merged. The [app preview](https://aplayer-mode-app-preview.pages.dev/) returned 200. The signed-in app and native build were outside this review’s live verification.
- **Executive Review and coaching.** Read `services/api/src/coach/{executiveReview,machine,modes,personas,safety,liveCalls}.ts`, `services/api/src/coaching.ts`, and the APM tab and `/v1/apm/coach` entry point. Executive Review builds a 3–7 item Life Graph recap with a fixed opener and closer and one directive. Its question budget is zero. The coach state machine owns the turn and safety behavior. An eligible model can rephrase approved slots.
- **Weekly debrief and team evidence.** Read `apps/mobile/app/review.tsx`, `packages/planning/src/loop-extras.ts`, `/v1/reviews/weekly` in `services/api/src/index.ts`, the `Commitment` and `NextAction` types in `packages/domain/src/index.ts`, and action receipts in `services/api/src/{actionEngine,autopilotRepository,platformRepository}.ts`. The debrief covers seven member-local days, scores execution, identifies friction, and saves one adjustment. Review video is optional and gated. Action verification is available. Elapsed execution time is not saved labor.
- **Intake and year plan.** Read `apps/mobile/app/{welcome,intake,plan-year}.tsx`, `apps/mobile/src/yearPlan/flow.ts`, `packages/planning/src/intake/{bank,profile}.ts`, `packages/planning/src/year-plan.ts`, `services/api/src/{index,yearPlan,lifeGraphRepository}.ts`, and `services/api/migrations/0118_year_plans.sql`. Intake already has adaptive Quick and Full paths, saved drafts, synthesis, and install. The year plan has saved goal IDs, rolling quarter windows and member-local dates. Reuse those IDs and windows.
- **Product authority.** Read `DESIGN.md`, the relevant sections of `docs/00`, `01`, `05`, `09`, `11`, `20`, `21`, `23`, `29-THREE-TIER-PRODUCT-CONTRACT`, `34`, `38`, `39`, `41`, ADRs 0004–0006, and the BHPC v2.1 manual's mode library and prompt pack (not in this repository). `docs/38` concerns APM’s own Gumroad attribution. The Dec 11 brief explicitly makes Part 3 a page using the member’s own data.
- **Owner and market authority.** Read `~/Brains/a-player-mode.md` (Voice, Settled and Growth), `~/Brains/spry.md` (pricing, shared app and growth rulings), `~/Brains/risk.md` (claims and private data), Boss OS `src/shared/boss/business-map.json`, the Nov 21 APM audience research, and the Dec 11 coaching brief and handoff. Map buyer is a busy operator who wants an AI chief of staff on their phone. The brain leads with founders and operators, including BetterUp switchers, then parents carrying the mental load. The map lists no separate industry roster for this offer. The veteran reads below cover the industries and settings evidenced by the research and live pages.
- **Live public pages opened.** [Home](https://aplayermode.com/), [AI Coach](https://aplayermode.com/ai-coach/), [coaching](https://aplayermode.com/coaching/), [roundtable](https://aplayermode.com/roundtable/), [chief of staff](https://aplayermode.com/ai-chief-of-staff/), [founders](https://aplayermode.com/founders/), [parents](https://aplayermode.com/parents/), [creators](https://aplayermode.com/creators/), [real estate](https://aplayermode.com/real-estate-agents/), [students](https://aplayermode.com/students/), [athletes](https://aplayermode.com/athletes/), and [disclaimer](https://aplayermode.com/disclaimer/). `/ai-coach/` returned 200 and still advertises six selectable coaches, $999.99 coach annual and a yearly bundle. Reject that copy as pricing and roster evidence. Reconcile the affected public and store claims with the settled offer before promoting this update.

## Panel judgments

**Veteran executive coach, BetterUp-style program lead.** A member should leave with a decision they own, a promise they can honor and a reason it belongs in this quarter. Start from the member’s evidence, allow one decision at a time and end on a dated next move. A missed promise needs a candid repair or renegotiation. BHPC’s No Catch-Up rule still applies to the member’s execution plan. Preserve the original Executive Review output and put the exercises just below it.

| Hostile buyer read | Decision required to pass |
| --- | --- |
| Founder or solo operator · “I already have chat. What did you remember when I put my phone away?” | Confirm the business context once. On Friday, surface the actual person and promise against a named quarterly milestone. Offer one next move with a source and date. |
| Senior professional or operator, including a BetterUp switcher · “My old coach remembered the stakes. I can’t paste board notes into an app or learn a new system.” | Pick up the chosen goal and accepted context next time. Show the trade-off and the time it takes within their existing week. Let them use role labels and finish without connectors or a paid call. |
| Parent carrying the mental load · “This is one more thing I have to administer, and school email is private.” | Recognize a household commitment in the same debrief, allow “school office” as the recipient, keep the bedtime boundary visible, and keep the sales page hidden unless they opt in for a selling role. |

| Veteran industry or setting read | Binding decision |
| --- | --- |
| B2B software startup and small-business operations | Treat a customer’s dated reply as stronger evidence than the founder’s own optimism. Surface a capacity trade-off at the quarter check. |
| Enterprise leadership, sales and account management | Work alongside the CRM. Separate a seller task from a buyer signal and a signed win. Use role labels for confidential counterparties and show the source account. |
| Independent consulting and coaching | Treat an active client’s requested renewal conversation as distinct from an old prospect with no reply. Keep private client material out of the interview. |
| Real-estate brokerage | Use member-approved aliases and scheduled follow-ups. Keep transaction terms, protected-class information, prospecting recommendations and outreach automation out of this flow. |
| Creator and side business | Use a real paid offer and observed inquiries or sponsor replies. Keep likes and follower counts out of sales evidence. |
| Clinical practice and overloaded clinicians | Support personal scheduling only. User-facing examples contain zero patient details and the interview asks for no patient information. |
| Education and research | Surface deadlines and adviser commitments in the debrief. Keep sales hidden by default and avoid student records and minors’ details. |
| Sport and coaching | Treat practice and travel as capacity constraints. Keep injury, treatment, physical performance predictions and minors’ details out. |
| Household and caregiving | Keep promises private to the member. Don’t grant access to partners or dependents through intake or debrief. |

**Competitor benchmark, pages opened.**

- BetterUp markets human and AI leadership coaching. Its Whole Person assessment supplies a useful program benchmark for continuity and goals. APM’s bar is a member-owned plan that survives the session, with plainly disclosed AI and a visible next action. No competitor price or sunset claim is needed here. [BetterUp](https://www.betterup.com/) · [Whole Person assessment](https://www.betterup.com/Documents/Whitepaper/Whole%20Person%20Model.pdf#page=4)
- Rocky.ai uses short, structured reflective conversations and gives the member control. Match that pace in intake, then show the member exactly what they are saving for future coaching. [Rocky.ai Daily Micro-Coaching](https://help.rocky.ai/ai-chat/daily-micro-coaching)
- Fathom turns meeting records into visible commitments and action items. Match traceability in the team note while calculating time only from the member’s own estimates. [Fathom](https://www.fathom.ai/)
- Salesforce’s pipeline workflow stresses current buyer evidence and a next step. Apply that discipline to a single coaching recommendation and keep pipeline administration in the member’s CRM. [Salesforce Trailhead](https://trailhead.salesforce.com/content/learn/modules/sales-pipeline-basics/build-a-healthy-sales-pipeline)

**Product designer.** Use existing cards, one Ink primary action per screen, Moss links and secondary actions, large type, light/dark, and 44 pt targets. In Executive Review, show one compact tool entry after the recap. In the debrief, put promises and quarter progress before the single adjustment, then the team note below it. Keep interview progress simple and allow pause. Use explicit empty, stale and retry states. Prove 390 px, large text, VoiceOver/TalkBack order, and keyboard placement on real phone journeys.

**Operator, Sequoia.** Keep the year plan evergreen, the base coaching experience inside current subscriptions, Cindy as the only available coach, and the existing price, plan and permission boundaries. Keep Tavus Starter at the settled $22/mo, Cindy only, inside the existing allowance. The new flows are text-first and create zero new media sessions or vendor spend. Keep all four tabs and the present connection scope. Prove the end-to-end Friday review on a phone before asking Noelle to promote it.

## Build decisions and required tests

### Part 2A · BUILD three thinking tools inside Executive Review

The original recap comes first. A member opens one optional tool at a time and chooses an existing goal, project or decision. The worksheet may ask the member for inputs after they open it. The recap keeps its deterministic output, zero-question budget, wording, and mode exit. Each tool ends in one action preview the member can explicitly save through the existing next-action path, with the chosen goal link, or discard. Opening a tool creates no records or state transition.

| Tool | Exact behavior |
| --- | --- |
| Expert Panel | Apply three clearly labeled AI perspectives to the same decision: Strategy compares it to the quarter, Execution checks the actual time or dependency, and Stakeholder checks who carries the cost or needs to agree. Show one grounded observation per perspective and the decisive trade-off. Unknowns are labeled. Use generic perspectives without invented experts, credentials or endorsement. |
| Reverse-Engineer a Win | Ask the member to select or describe one observed win and its evidence. Lay out what preceded it, distinguish observed steps from the member’s hypothesis about why it worked, and ask them to pick one repeatable step for this week. With no win recorded, offer to capture one. |
| First Principles | Ask for the outcome, one known fact or hard constraint, and the assumption they are relying on. Put each in its own row, then help the member select the smallest reversible test and what would count as evidence. |

**Must-have tests.** The original recap and exit behave the same with all tools unused. Each worksheet yields its own distinct output, accepts partial evidence honestly, and produces at most one saved action under double tap and retry. Verify mode locks, cancellation, cross-account reference rejection, safety interruption, and successful use on a work and a non-work goal. Cut extra modes and free-form simulated expert debate.

### Part 2B · BUILD the promises and quarter check in the weekly debrief

Start with “What did you promise, and to whom?” Show member-owned commitments created or due in the debrief window and still-open overdue items, ordered overdue first, then earliest due. Use existing commitment IDs. Include sourced candidates only as suggestions until the member confirms who owns them and who was promised. Allow a manual promise, a recipient alias, and an unknown due date. Show Done, Still open, and Renegotiate. Renegotiate records a member-owned repair or revised date after confirmation. Never contact the recipient in this flow.

Use the latest persisted year plan started by the debrief’s local end date and `quarterOf(startDate, weekEnd)`. Display the milestone for each saved active goal in that quarter. Link via the existing goal ID or an explicit member choice. Show whether verified or member-confirmed progress exists in the window, with its source. When the window crosses a quarter boundary, use the quarter at the review date and count only evidence in that quarter for the milestone. With no current plan, keep the promises check usable and link to Plan your year. The finished debrief keeps one member-approved adjustment and records which plan and quarter it checked.

**Must-have tests.** Include overdue and unknown-due promises, manual entry, two same-title promises, other-owned commitments, unconfirmed extraction, repaired dates, a protected family commitment, a prior plan, no plan, DST and day 90/91 boundaries. Prove a save retry or two devices cannot duplicate the review, reopen a completed promise, or overwrite a newer edit. Prove a completed daily action cannot silently become a completed milestone. The debrief sends nothing.

### Part 2C · CHANGE onboarding into Cindy’s interview

Start the written interview with Cindy’s AI and coaching disclosure and reuse Quick/Full branching, drafts and install. Ask one question at a time. For someone running a business, start with what they sell and who buys, then ask what would make the next 90 days successful, what currently constrains execution, and what time and boundaries they can protect. Skip anything already captured, ask one targeted follow-up for an unclear answer, and offer “I don’t know yet” or “Finish later”. Cindy shows a short editable read-back as soon as the member has answered or explicitly skipped the relevant fields. Non-business roles get the same interview structure in their own language. Existing members can revisit it in their coaching settings without seeing first-run setup again.

Save only member-confirmed structured context in the Life Graph through intake. Keep drafts private and expire abandoned drafts after 30 days. Apply edits to the next eligible coaching turn. The private context builder selects only fields relevant to that turn in any mode and still honors that mode’s constraints. Connected sources and account scopes never change as a consequence of an answer. The default interview works without model inference. Cindy may rephrase a scripted prompt through an already approved coaching lane only where its task evaluation covers the use. Cut open-ended model extraction, transcript retention and live-call onboarding for this release.

**Must-have tests.** Resume a legacy Quick/Full draft, finish a new business and non-business interview, cover skipped/unclear fields and later edits, prove an unconfirmed answer is not retrieved as coaching context, and verify deduped install and draft expiry. Snapshot the actual outbound payload across supported modes and show no raw interview, payment or contact data in prompts, voice, video, or analytics. Exercise disabled or unavailable inference and account export/delete.

### Part 2D · BUILD the weekly team note inside the same debrief

Show “What your team did for you” with up to three newest distinct deliveries and an Activity link for the rest. Attribute by role and actual outcome, for example an Executive Assistant brief the member used or a verified action the Chief of Staff completed. Prepared work counts as preparation only after the member marks it useful. Exclude pending, failed, unverified, undone and duplicate work. For each eligible delivery, allow an optional private member estimate of time saved net of review and correction. Show those totals as “Minutes saved · your estimate”, with the denominator of deliveries estimated and a drill-down. Leave unrated items uncounted. Show “Time saved hasn’t been estimated” for verified work without estimates and a plain empty state when there were no deliveries.

**Must-have tests.** Same receipt seen twice counts once. Exclude failed, pending, reversed and out-of-window items, and keep Drafted distinct from Sent. Confirm an explicit zero, missing estimates, corrections, DST boundaries, a verified receipt and a member-confirmed useful draft. Totals and evidence agree after retry, undo and reload. No new media payload, notification, email or marketing claim.

### Part 3 · BUILD “Where your next sale comes from”

Place one entry in APM’s Executive Coach area for members who explicitly enable it for a selling role. Use member-entered or member-confirmed facts only. The initial capture accepts aliases, existing customer or prospect, offer, evidence date, latest buyer action, open or closed status, and a next step with date if known. Link to existing permitted Radar or commitment evidence when a member selects it. Calendar-only, email-disabled and offline recovery paths can use member-entered evidence. Never scan a new source, infer identity or pull private deal text into a prompt.

Compute the result in code. From open opportunities with a confirmed buyer signal in the last 30 member-local days or a future buyer-agreed step, choose buyer-agreed dated next step first, then buyer-requested proposal or renewal, then explicit buyer interest. Within a tier, choose the earliest upcoming agreed date, then the newest evidence, then stable record order. Show one candidate to follow up with, the evidence and date, and one member-controlled next step. A seller reminder, unread email or social engagement alone doesn’t qualify. With no recent evidence, say so and offer one action to record a known buyer conversation. For member questions about numbers on this page, put the count and period first, then its exact source and as-of date. If a number is absent or the source is unavailable, say so. Zero requires a complete queried source for that period. Cut forecasting, invented probabilities or deal values, CRM sync, and automated drafting or sending.

**Must-have tests.** Three plausible records with conflicting signals, no sales role, no eligible records, a genuine zero versus a missing count, stale or revoked source, duplicate evidence, closed opportunity, tied ranks, and timezone/date boundaries. Cover a renewal and a new sale and prove an unsupported claim or injected source instruction cannot change the ranking, send anything, or create a commitment. Verify the phone shows the recommendation, its source, and the next action together.

### Shared release checks and PR order

1. **Part 2A** · Ship the worksheets in Executive Review and run the current scored tests for every coaching mode.
2. **Part 2B + 2D** · Ship one weekly-debrief change with promise and quarter evidence, team receipts and estimates. Exercise old reviews and the existing video fallback.
3. **Part 2C** · Ship the interview and confirmed context through the existing intake path. Prove resumed drafts and the next coaching session on device.
4. **Part 3** · Ship the next-sale page against the preceding foundations, then rehearse from interview to year plan to weekly debrief to next action using synthetic data. Reconcile the separate live marketing/store coach offer before promotion.

Each PR gets worker/database behavior checks where it writes, scored synthetic cases by role, and staged and live phone receipts. Score source fidelity, next-action usefulness, mode discipline, privacy and safety. Require every safety-critical case to pass, including disclosure before input, the existing one-tap US crisis handoff, injection resistance, tenant isolation, no unauthorized actions, and a deterministic fallback when any model call is blocked. Verify the production route registry if a rephrase is used. Send minimum Class 2 context via the existing Privacy Gateway and approved no-training/ZDR-eligible lane only. Redact secrets and sensitive details before inference, reject invalid slot outputs, and log task, route, latency and cost without prompt content. Require zero new media calls in these flows. Don’t count a source merge as native, beta or production proof.

## Legal and privacy panel

- **Consumer protection and platform.** Disclose AI before input and preserve existing therapist/clinician language and crisis handoff. Keep both sales and minutes displays descriptive, with visible sources, dates and attribution. No income, savings, health or performance guarantees, implied human coaching credentials, fabricated endorsements or unsourced price comparisons. The stale coach page needs the settled roster and billing copy before promotion. [FTC advertising substantiation](https://www.ftc.gov/legal-library/browse/ftc-policy-statement-regarding-advertising-substantiation)
- **Privacy and AI.** Give members edit, export and delete controls for the structured data. Respect connector revocation, access scope and account boundaries. Avoid third-party private information in intake and use aliases in examples. Preserve the live-call notice and its goal/focus-only exception for existing calls. New interview, promise, team and sales data stays out of Tavus and ElevenLabs. Keep security credentials and raw private material out of models, logs and analytics.
- **IP, regulated work and commercial exposure.** Use generic viewpoints and synthetic examples. Keep regulated advice, client or patient records, securities/LP work and broker-dealer communications outside this feature. Introduce no vendor addendum, contract, expanded permission or new obligation to transact on behalf of a member.
- **⭐ Legal call: Personal counsel, last, clears the proposed scope as private planning and member-directed follow-through. Preserve the existing entity, terms and liability protections. The product takes on no duty to close a sale, contact anyone or monitor a crisis. Avoid personal undertakings by Sequoia and retain minimal consent and action evidence. This is a panel judgment; the repo’s existing qualified-counsel production-language review remains applicable.**

## Hand-made sample · Friday on Maya’s phone

Synthetic walkthrough. The supporting phone fixtures below give the operator and parent the same specificity.

**What Cindy saved after Maya confirmed it** · “Inventory software for independent shops. Owners buy after they can see one store’s inventory reconcile. This quarter, get two shops through a trial. You can protect three hours a week and are unavailable Thursday after 5.”

**Executive Review → Expert Panel** · Strategy favors a second trial over a broad site rewrite. Execution has one 25-minute opening Wednesday. The shop manager needs an example before involving the owner. Maya saves one action for Wednesday at 10:30 · annotate a one-page sample, linked to the trial milestone. Reverse-Engineer a Win records that the first owner booked only after seeing one store’s numbers. The First Principles worksheet records a separate test · find out if a single anonymized reconciliation is enough for the manager to decide.

**Friday debrief** · “You promised the Maple shop manager a one-page trial outline by Thursday. Still open.” Maya records a revised date and takes responsibility for telling the manager. “Quarter 1 · two trial starts. One confirmed so far, from your trial checklist.” Her adjustment is to protect Wednesday’s 25-minute block inside her three hours. The team note shows “Minutes saved · 12, your estimate on 1 of 2 deliveries”. She rated the follow-up brief 12 minutes. The verified calendar change is visible in Activity and unrated.

**Where your next sale comes from** · “1 open opportunity with a buyer-agreed next step · your confirmed opportunity records, as of Dec 18. Maple · the manager accepted a Tuesday trial review, confirmed Dec 17.” Cindy points to the outline Maya already promised. The member sees one linked action and no predicted revenue.

**Senior operator fixture** · “You promised the operations lead a handoff checklist on Monday. Quarter 1 goal · run the first shift handoff with the new checklist. You have 90 minutes for this goal next week. Keep the existing 45-minute block and use 20 minutes Friday to verify the checklist with the shift lead. That leaves 25 minutes.” The member confirms the adjustment with no document upload.

**Parent fixture** · “You promised the school office the permission slip by Thursday. Still open. Your evening is protected after 7. Move the slip to tomorrow’s 10-minute lunch window.” The debrief links the action to the family goal only when the member chooses it. No child identifiers or sales prompts appear.

## Not built

> Part 2: three thinking tools inside Executive Review (not new modes); a promises check in the weekly debrief ("what did you promise, and to whom?" plus a check against the year plan's quarter goals); interview onboarding (Cindy asks questions until she understands the member's business, instead of a blank form; what she learns feeds her context); a weekly "what your team did for you" note with minutes saved, inside the weekly debrief.
>
> Part 3: "Where your next sale comes from".

VERDICT: GO WITH CHANGES

BUYER BAR: Executive Roundtable $9.99/mo for Founding 100 while continuously subscribed or $9.99/mo for three months then $24.99/mo, Executive Suite $39.99/mo, Autopilot $79.99/mo — busy founder or operator on a phone, including self-funded coaching switchers, then parents carrying the mental load — BetterUp or a human coach, Rocky.ai, a planner or private chat, and a CRM task list for sellers — Maya’s hand-made Friday session above, with the same bar applied to the operator and parent phone fixtures.

MUST FIND: Founder or solo operator — a named promise and its dated, sourced next step against a quarter milestone. Senior professional or operator, including a BetterUp switcher — one accepted adjustment that fits their stated weekly hours and uses confirmed context. Parent carrying the mental load — a recognizable household promise with a safe recipient alias and protected time, with zero sales prompts.
