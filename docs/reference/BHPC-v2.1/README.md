# Billionaire High-Performance Coach OS — v2.1 Reference

**Reference status: CANONICAL SOURCE-OF-INTENT**  
**Source version: Canonical System Manual v2.1**  
**Product: A Player Mode**

> **Whatever game you're in, get into A Player Mode.**

The text of the manual is a paid product and is kept privately on the owner's Mac; it is not in this repository.

This directory records what the manual is for and how its intent maps to the app.

## Why this exists

A Player Mode is broader than the original BHPC positioning. The app must work for a parent, athlete, entrepreneur, student, professional, creator, caregiver, investor, or someone moving through a major life transition.

That broader positioning does **not** mean the underlying behavioral and execution intent of BHPC should disappear.

The implementation job is:

```text
BHPC SOURCE INTENT
        ↓
identify the behavioral / operating purpose
        ↓
translate it into durable APM software primitives
        ↓
adapt language/context to the user's game(s)
        ↓
verify the intent still survives in the product
```

The rule is **translate the intent, not blindly copy the persona language**.

Examples:

- “Billionaire Mindset” is a relevant optional Track for business/investing users; it is not forced on a parent or student.
- “One question at a time” is a universal intake/coaching behavior and should survive for every user.
- “Never Miss Twice,” “No Catch-Up,” MVD, Recovery, Foreground/Background, Arbitration, and user sovereignty are methodology behaviors—not founder-only features.
- The legacy three-chat architecture maps to app boundaries: Personal OS / Life Graph, daily runtime, and governed settings/change control.

## Authority relationship

This reference is **source-of-intent**, not an instruction to overwrite newer locked APM product decisions.

Repository authority remains:

```text
LOCKED APM Constitutions / Product Requirements
        ↓
Approved ADRs
        ↓
APM specifications
        ↓
Implementation + tests
```

The BHPC manual sits beside that hierarchy as the canonical methodology reference used to answer:

> “What was this behavior originally trying to accomplish, and has the app preserved that intent for every relevant persona?”

If implementation differs from the manual because the app architecture is more durable, provider-neutral, privacy-safe, or multi-persona, the implementation should preserve the **functional intent** and document the translation.

## Source files

| File | What it holds |
|---|---|
| `APP-INTENT-MAPPING.md` | translation contract from BHPC intent to APM product primitives |
| `SOURCE-MANIFEST.md` | version, size and checksum of the private source file |

Do not add the manual, or long passages or prompts from it, to this repository.

## Anti-drift rule

Before materially changing intake, Today, coaching, recovery, scoring, priority arbitration, Tracks, Modes, continuity behavior, or governance, contributors should inspect the APM mapping document and, with the owner, the relevant section of the manual.

A change is incomplete if it improves the UI while accidentally removing the behavioral purpose that made the original system work.

## Future version protocol

When a newer canonical BHPC manual is supplied:

1. keep its text with the private copy, and add a **new versioned reference directory** holding only the manifest and mapping; do not silently overwrite v2.1;
2. record the source version/date;
3. create a delta note describing methodology changes;
4. compare those changes against current APM behavior;
5. deliberately promote applicable changes into APM specs/code through the normal governance flow.

This keeps the repo capable of answering both **what APM does now** and **where the operating intent came from**.
