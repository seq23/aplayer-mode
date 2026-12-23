# A Player Mode — iPhone Simulator Device Gate

A Player Mode's real iPhone app (Release configuration for iOS Simulator) walked end to end on free GitHub macOS runners via [`seq23/device-gate`](https://github.com/seq23/device-gate) (`v1.1.0`).

## Builds
Two Release `.app` builds are made per commit with **zero secrets**:
1. **Store build (`c.storeApp` / `c.app`)**: clean environment (no `EXPO_PUBLIC_APM_PREVIEW`). Proved by `first-open` to render Welcome cleanly with zero `"Preview only"` copy.
2. **Gate build (`c.gateApp`)**: built with `EXPO_PUBLIC_APM_PREVIEW=1` so the in-app preview server lets any email and any 6-digit code sign in cleanly with zero external credentials.

## Checks & Groups (`apps/mobile/scripts/device-gate/groups.json`)
- **Group A:** `first-open`, `sign-in`
- **Group B:** `intake-to-today`, `tabs-radar-goals-coach`
- **Group C:** `report-this`, `paywall-unpaid`
- **Group D:** `autopilot-settings`, `export-data`
- **Group E:** `delete-account`

## Schedule & Triggers
- **On change:** When the app changes (once on a finished pull request, started by `land`, which will not merge without a green result on that exact commit (by hand: `gh workflow run device-gate.yml --ref <branch>`), and on a merge to main, when the change touches the workflow's `paths`: the build paths, the gate's own folder and the workflow file; a push to a pull request starts no test and only cancels the older commit's unfinished one), by hand before each store build, or a push to a `device-gate/mutate*` branch; never on a timer (her ruling 10 Dec 2026: no daily rerun of unchanged code). The build paths hold every file the app's build reads (its imports, the testimonials, the config plugin, the coach engine the preview build bundles); `apps/mobile/test/device-gate-paths.test.mjs` walks the imports and fails when one is outside them or a trigger misses one.
- **Manual:** `workflow_dispatch` (`group=all|A..E`, `mutate=none|all|<patch>`)
- **Mutation proof:** push to `device-gate/mutate**`

## Local Lint (No Xcode / No Simulator)
```sh
npx tsx node_modules/@seq23/device-gate/src/cli.ts lint --dir "$PWD/apps/mobile/scripts/device-gate"
```

## Store builds

`ios-store-build.yml` first runs `scripts/store-gate.sh` on Linux. It refuses, naming the files, when any file in the gate's
`paths` differs from the last commit on main whose `gate / merge` was green, and when it cannot read that answer. To clear a
refusal: `gh workflow run device-gate.yml --ref main`, wait for green, start the store build again. It covers iOS only.
