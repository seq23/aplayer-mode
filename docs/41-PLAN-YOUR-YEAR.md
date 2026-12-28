# 41 · Plan your year

Her ask (11 Dec 2026): "this should be able to happen any time a client wants but we should build it
all this weekend start today" and "Plan your year with the executive coach". It runs any month: it
plans the member's next 12 months from the day they start, never a calendar year.

## What the member gets

A session with the Executive Coach, one question per screen, about 25 minutes, that ends on one
page in the member's own words. Quarter 1 starts running in Today the moment it is saved.

| Step | One question | Rule (re-checked by the server, `validateYearPlan`) |
| --- | --- | --- |
| Look back 1-4 | Proudest of? Said you would do but did not? Most time for least return? What do you want to be true in 12 months? | The first three can be skipped; the fourth cannot (the goals come from it). 1,000 characters each. |
| Blockers | What got in the way most often? Tap all that fit. | Ten named obstacles; the ones tapped lead the if-then plans. |
| Goal (x1 to 3) | The goal, its area (filed from the words, changeable) and why | 3 to 300 characters; no repeated goal; three goals at most. |
| Quarters | Where is it at the end of each quarter? | Four lines; quarter 4 is the goal done. |
| Daily habit | The smallest thing you can do every day | Something you physically do; 1 to 10 minutes. Carried in Today as the goal's floor. |
| Focus blocks | Which days, how long | 15 to 240 minutes; no days = the habit carries it. |
| Hours | How many hours a week you really have; your review day | The plan's habits and blocks must fit inside the hours, or it is refused with the number. |
| If-thens | When it gets hard, what will you do? | Five, prefilled from the tapped obstacles first; every line editable. |
| Your page | The one-page plan | Save. A retry never creates the goals twice (0118, requestId). |

Any time, from the APM tab (Executive coach card) or the Goals tab (Plan your year row). A member
with live calls can also start it as a call: the coach opens with the Plan your year opener
(`liveCallGreeting(..., { purpose: 'plan_year' })`), inside the same minutes and caps.

Strategic Patience: when that track is on and the current main goal is under day 30, the save is
refused once with the reason, and the member may save it only as a declared choice (the same rule
as adding a goal).

What the coach is and is not: every chat and call opens with the AI-coach line; in the mindset
role (Recovery) it is the pinned line "I am your behavioral mindset coach, and I am an AI coach,
not a therapist or clinician. This is not therapy: I do not diagnose or treat anything. If you are
in crisis, call or text 988 (US). How we handle a crisis: https://aplayermode.com/crisis" with Call 988 and Text 988 buttons beside it.

## The hand-made sample (founder buyer)

A sample, written by hand to the bar a paying founder holds it to. Maya is not a real person. Every
answer below was run through the real rules (`validateYearPlan` returned no problems; the page is
`buildOnePagePlan`'s output, shown as the app lays it out).

### The session

> **Proudest of, last 12 months?** We went from 2 to 9 paying customers and I hired our first
> engineer without a recruiter.
>
> **Said you would do, did not happen?** Hiring someone to sell. I said Q2, then Q3, then I stopped
> saying it.
>
> **Most time for least return?** Custom reports for our biggest customer: about a day a week, for
> 6% of revenue.
>
> **Twelve months from today, what is true?** Half of new revenue closes without me on the call,
> and I take a real week off in the summer.
>
> **What got in the way?** Urgent work crowded out the important work · I said yes to too much ·
> Waiting until it was perfect.
>
> **Goal 1:** Hire and ramp a head of sales (Work). *Why:* I close every deal myself, so growth
> stops when I am tired.
> **Goal 2:** Move the custom-report customer to the standard product (Work). *Why:* One customer
> is eating a day a week of engineering.
> **Goal 3:** Take a full week off with no laptop (Family). *Why:* I have not had one since we
> started.
>
> **Hours a week you really have for these:** 5. **Review day:** Friday.

### The one page

**Your next 12 months** · Dec 11 to Dec 10

| | |
| --- | --- |
| Proudest of | We went from 2 to 9 paying customers and I hired our first engineer without a recruiter. |
| Said, did not do | Hiring someone to sell. I said Q2, then Q3, then I stopped saying it. |
| Most time, least return | Custom reports for our biggest customer: about a day a week, for 6% of revenue. |
| In 12 months | Half of new revenue closes without me on the call, and I take a real week off in the summer. |

**Goal 1 · Hire and ramp a head of sales** (Mind · Work)
I close every deal myself, so growth stops when I am tired.
- Quarter 1 · to Mar 10: Scorecard written, 12 candidates met, 2 in final rounds
- Quarter 2 · to Jun 8: Offer accepted and first day booked
- Quarter 3 · to Sep 6: They close their first deal with me off the call
- Quarter 4 · to Dec 10: Half of new revenue closed without me
- Every day: Write 3 sentences of the sales playbook (5 min a day)
- Every week: 60 min focus blocks on Tuesday, Thursday

**Goal 2 · Move the custom-report customer to the standard product** (Mind · Work)
One customer is eating a day a week of engineering.
- Quarter 1 · to Mar 10: Pricing for custom work sent and agreed
- Quarter 2 · to Jun 8: Their reports rebuilt on the standard dashboard
- Quarter 3 · to Sep 6: Custom work under 2 hours a week
- Quarter 4 · to Dec 10: Zero custom reports, renewal signed
- Every day: Log every custom request in one list (2 min a day)
- Every week: 45 min focus blocks on Friday

**Goal 3 · Take a full week off with no laptop** (Spirit · Family)
I have not had one since we started.
- Quarter 1 · to Mar 10: Week chosen and on the team calendar
- Quarter 2 · to Jun 8: Every recurring task has a named owner
- Quarter 3 · to Sep 6: A 3-day test: away with the laptop closed
- Quarter 4 · to Dec 10: The week taken, nothing broke
- Every day: Close the laptop by 7pm (1 min a day)
- Every week: Daily habit only, no weekly blocks

**Your weekly rhythm:** 3 h 41 min a week of the 5 h you have. Debrief every Friday.

**When it gets hard**
- If something urgent lands during a goal block, then I move the block to the next open slot that week, never delete it.
- If a new request would take time from a goal block, then I say "let me check my plan" and answer the next morning.
- If I catch myself polishing instead of finishing, then I send the rough scorecard or playbook page to one person that day.
- If I miss a day, then I never miss twice: the next day I write at least one sentence.
- If I wake up drained, then I do the 2-minute habit only and protect bedtime.

Quarter 1 runs day by day in Today. At day 90 you decide for each goal: promote, maintain or park,
and set the next quarter.

## Buyer read

BUYER BAR: $24.99 a month (Executive Roundtable; the session is in every plan) · a founder or senior
professional at the start of a new stretch (new year, new role, after a bad quarter) · compared with
a $300-500 human executive coaching session, a planner or Notion template, and ChatGPT for free.

- **Against a human coach session:** the same structure a good coach runs (look back, few goals,
  quarterly milestones, a minimum daily action, implementation intentions, a weekly review), and
  unlike a session it does not end at the page: quarter 1 is already in Today and the day-90 gate
  asks the promote / maintain / park question. What it does not have is a person: it says so.
- **Against a template:** the template accepts anything. This refuses a plan that needs more
  hours than she has (with the number), a habit she cannot physically do, a fourth goal, and a
  quarter with no milestone.
- **Against ChatGPT:** ChatGPT writes a plan for her; this page is her own words and the if-then
  lines she kept (no model writes any of it), and it runs every day after the chat closes.

MUST FIND (business map: one buyer, "a busy operator who wants an AI chief of staff on their phone";
the brief's two buyer types):
- **Founder:** the page names the job only they do today and the date it stops (Goal 1 quarter 4),
  and the drain they named becomes a goal of its own (Goal 2). Found in the sample: yes.
- **Senior professional / operator:** the weekly rhythm fits the hours they really have, shown as
  a number against their own number (3 h 41 min of 5 h). Found in the sample: yes.

## Where it lives

- Rules and the page: `packages/planning/src/year-plan.ts` (tests: `packages/planning/test/year-plan.test.mjs`).
- Storage: `services/api/migrations/0118_year_plans.sql`; API `GET`/`POST /v1/year-plan` in `services/api/src/index.ts`.
- App: `apps/mobile/app/plan-year.tsx`, steps and save in `apps/mobile/src/yearPlan/flow.ts`
  (tests: `apps/mobile/test/plan-year.test.mjs`); preview stand-in in `apps/mobile/src/preview/server.ts`;
  the `plan-your-year` journey (session to saved page, then the Recovery chat line) in `tap-through-plan-year.json`, run by `.github/workflows/app-preview.yml`.
