# DESIGN.md — A Player Mode

**What breaks if this goes?** Agents pick their own colours, fonts and button styles, and new screens stop looking like the same app.

Read this before you build or change any screen, page, email or store asset. It writes down the approved brand (6 Nov 2026) and the tokens the code already uses. Nothing here is new: every value comes from one of these, cited `file:line`.

- **Code (wins for values):** `apps/mobile/src/theme/tokens.ts`, the only file allowed to write a colour or a font family. `apps/mobile/scripts/design-lint.mjs` fails the build on a colour or font anywhere else.
- **Brand (wins for meaning):** the `design-a-player-mode` skill and the company brain (`~/Brains/a-player-mode.md`, Voice › A Player Mode). The brain wins on any difference.
- **Live marketing site:** aplayermode.com is served from `sprylabs-hpc-site` (`REPO_IDENTITY.md:8`). Its stylesheet (`/aplayermode/aplayermode.css`) uses the same light tokens as `tokens.ts`.

Where the brand and the code disagree today, this file names both values and does not pick one (see "Known differences" at the end).

## 1. Tokens

### Brand colours (the five)

| Name | Hex | Code token (light) | Use | Source |
|---|---|---|---|---|
| Stone | `#E9E5DE` | `bg` | Screen background | `tokens.ts:66` |
| Ink | `#1E1C19` | `ink`, `primary`, `chipOn` | Text and the one primary pill | `tokens.ts:69`, `:77`, `:79` |
| Moss | `#3E4B3C` | `accent` | Kickers (eyebrows), links, the Founding 100 badge | `tokens.ts:74` |
| Brass | `#A39780` | `brass` | Decoration only: hairlines, bullets, the logo bars | `tokens.ts:73` |
| Danger | `#9C3E33` | `danger` | Errors | `tokens.ts:83` |

### Full palette, both schemes

Every text/background pair is checked for WCAG AA in both schemes (4.5:1 text, 3:1 UI parts: `apps/mobile/src/theme/contrast.ts:16-18`, test `apps/mobile/test/design-system.test.mjs:32`). The phone's setting picks the scheme; Settings › Appearance overrides it (`ThemeProvider.tsx:12`).

| Token | Light | Dark | Role |
|---|---|---|---|
| `bg` | `#E9E5DE` | `#1B1916` | Screen background |
| `surface` | `#F6F4F0` | `#25221E` | Cards, fields, tab bar (Paper) |
| `surfaceMuted` | `#EFEBE4` | `#2E2A25` | Quieter cards, waiting buttons |
| `ink` | `#1E1C19` | `#EDE7DC` | Main text |
| `inkMuted` | `#655F57` | `#A9A193` | Secondary text |
| `line` | `#D4CEC4` | `#3A352F` | Decorative hairlines |
| `lineStrong` | `#8A8170` | `#8C8069` | Borders that identify a control (3:1) |
| `brass` | `#A39780` | `#8C8069` | Brass hairline, bullets |
| `accent` / `onAccent` | `#3E4B3C` / `#F6F4F0` | `#A3B49A` / `#1B1916` | Moss |
| `accentSoft` | `#E3E6DC` | `#2C3329` | Moss-tinted surface |
| `primary` / `onPrimary` | `#1E1C19` / `#F6F4F0` | `#EDE7DC` / `#1B1916` | The primary pill (Ink, ivory in dark) |
| `chipOn` / `onChipOn` | `#1E1C19` / `#F6F4F0` | `#EDE7DC` / `#1B1916` | Selected chips and answer cards |
| `warning` / `warningSoft` | `#7A5A1E` / `#F2EAD9` | `#D8B46E` / `#352D1E` | Reasons, waiting states |
| `danger` / `onDanger` / `dangerSoft` | `#9C3E33` / `#F6F4F0` / `#F1E3DE` | `#E8A090` / `#1B1916` / `#3A2622` | Errors |
| `success` / `successSoft` | `#3E4B3C` / `#E3E6DC` | `#A3B49A` / `#2C3329` | Done states (Moss) |
| `callSurface` … `onCallEnd` | `tokens.ts:89-95` | `tokens.ts:127-133` | The full-screen live call only |

Source: light `tokens.ts:65-96`, dark `tokens.ts:103-134`.

### Type

| Role | Font | Source |
|---|---|---|
| Display: H1, headings, card titles, buttons, wordmark | Outfit 600 | `tokens.ts:158`, `:173-179`, `:189` |
| The logo's "A" only | Outfit 700 | `tokens.ts:159-160`, `:188` |
| Body | Nunito Sans 400 / 600 / 700 | `tokens.ts:161-163` |

Fonts are Google fonts, bundled in the app (`ThemeProvider.tsx:71`) and loaded from Google Fonts on the live site.

Type scale (`tokens.ts:173-190`; sizes scale with Dynamic Type up to `maxScale`, the logo never scales):

| Key | Font | Size / line | Tracking |
|---|---|---|---|
| `hero` | Outfit 600 | 40 / 44 | -1 |
| `display` | Outfit 600 | 32 / 38 | -0.6 |
| `question` | Outfit 600 | 28 / 34 | -0.5 |
| `heading` | Outfit 600 | 22 / 28 | -0.2 |
| `cardTitle` | Outfit 600 | 18 / 24 | -0.1 |
| `button` | Outfit 600 | 17 / 22 | 0 |
| `body` / `bodyStrong` | Nunito Sans 400 / 700 | 16 / 24 | 0 |
| `small` / `smallStrong` | Nunito Sans 400 / 600 | 14 / 20 | 0 |
| `chip` | Nunito Sans 600 | 15 / 20 | 0 |
| `label` (uppercase) | Nunito Sans 700 | 12 / 16 | 1.2 |
| `tab` | Nunito Sans 600 | 11 / 16 | 0.2 |
| `mark` / `wordmark` | Outfit 700 / 600 | 19 / 22, 20 / 24 | -0.4, -0.2 |

### Spacing, radius, tap targets, elevation

- **Spacing** (4-based): `xxs 4 · xs 8 · sm 12 · md 16 · lg 20 · xl 24 · xxl 32 · xxxl 44` (`tokens.ts:139`).
- **Radius:** `sm 12 · md 16 · lg 20 · xl 24 · pill 999` (`tokens.ts:143`).
- **Tap targets:** at least 44 pt; buttons 52, large primary 56, answer cards 64 (`tokens.ts:146`).
- **Elevation:** flat with hairline rings; only floating things (toast, sticky footer, feature card) get the soft `raised` shadow (`tokens.ts:149-152`).

## 2. Components

Screens are built only from the primitives in `apps/mobile/src/components/ui.tsx`; a screen with its own StyleSheet, inline style, raw `<Text>`, `<Pressable>` or `<TextInput>` fails `design-lint.mjs` (rule 4, `design-lint.mjs:7-8`).

- **Logo** (`ui.tsx:78-108`): Ink rounded square (22 % corners, 36 pt in the app, `ui.tsx:798`), Outfit 700 "A", a brass bar under it, then the "A Player Mode" wordmark in Outfit 600. Flips to an ivory square in dark. Screen readers hear one name, "A Player Mode".
- **Button** (`ui.tsx:241-317`): pill, 52 pt (56 large). Variants: `primary` Ink (`:307`), `accent` Moss (`:308`), `secondary` surface with a strong border, `ghost` text in Moss, `destructive` Danger (`:311`). A disabled button says why (`disabledReason`, shown as a dashed "waiting" state); a button whose action returns a promise locks and shows a spinner, so no double submit.
- **Chip and AnswerCard** (`ui.tsx:336-355`, `:411-444`): pill chips with a 1.5 px `line` border on `surface`; selected = `chipOn` (Ink, ivory in dark) with a check icon.
- **Card** (`ui.tsx:217-229`): 20 pt radius, `surface` with a `line` hairline. Tones: `feature` (24 pt radius, soft shadow), `accent`, `warning`, `danger`, `muted` (the soft surfaces).
- **Eyebrow** (`ui.tsx:131`): the kicker over a title: `label` type, uppercase, Moss.
- **LinkButton** (`ui.tsx:320-335`): text link in Moss (`:328`), at least 44 pt tall.
- **ProgressBar** (`ui.tsx:469-490`): 8 pt track in `line`, fill in Moss (`:486`).
- **PlateLine** (`ui.tsx:605-626`): surface plate with a brass dot bullet (`:621`).
- **Pill** (`ui.tsx:491-506`): small status tag; tones neutral, accent, solid (Moss), success, warning, danger.
- **States:** `EmptyState`, `LoadingState`, `ErrorState` (with a retry), `Toast` (`ui.tsx:710-787`). Errors shown to a person go through `plainError()`, never a raw thrown message (lint rule 8).

## 3. Do / don't

**Do**
- Take every colour from `useTheme()` and every size from the tokens; never import `tokens.ts` into a screen (lint rule 3).
- Keep one primary pill per screen, in Ink (ivory in dark).
- Use Moss for kickers, links and the Founding 100 badge; Brass only to decorate; Danger for errors.
- Check every new screen at 390 px in light and dark (the tap-through job, `CLAUDE.md` "Her look at a build").
- Let text scale: Dynamic Type stays on (lint rule 6).
- Write in the brand voice: calm, direct, specific ("You said Thursday. Your team remembered.").
- Frame the product as "your five-person executive team" (Executive Coach, Executive Assistant, Chief of Staff, Accountability Partner, Cognitive Mindset Coach, never "Cognitive Behavioral").
- Show a price only with its terms; show Founding 100 scarcity only as the true live count from the server (`apps/mobile/src/api/apmApi.ts:267`), never invented.

**Don't**
- Write a hex colour, `rgb()` or a font family outside `src/theme` (lint rules 1-2).
- Use Brass for text or a button, or Danger for anything that is not an error.
- Frame the brand around faith or believers: Faith is one area inside the Spirit pillar, never the brand.
- Make income or health promises.
- Cut live headings, the athletes card or the Mind, Body, Spirit pillars.
- Put engineering words on screen ("LLM", "deterministic", "Life Graph" and the rest of lint rule 7).

## Known differences (brand vs code, not settled here)

These are listed for the owner to decide; this file does not pick a side.

1. **Logo bars:** the skill says five bars become one "at 32 px and under"; the code says "under 40 pt" (`ui.tsx:81`).
2. **Moss buttons:** the skill limits Moss to kickers, links and the Founding 100 badge, with Ink the one primary pill; the code has a filled Moss `accent` button (`ui.tsx:308`, described in `tokens.ts:32`), used in 3 places, plus Moss for progress and success (`ui.tsx:486`, `tokens.ts:86`).
3. **Danger use:** the skill says errors only; the code also uses Danger for destructive buttons (`ui.tsx:311`), and the live call's hang-up button uses a separate red `#B64A38` (`tokens.ts:94`).
4. **Legal pages:** `apps/mobile/public/legal.css:4` uses the system font stack, not Outfit / Nunito Sans, and its muted text is `#5E5A53` (`legal.css:1`) instead of `inkMuted` `#655F57` (`tokens.ts:70`).
