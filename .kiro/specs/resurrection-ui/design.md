# Design Document: resurrection-ui

## Overview

`resurrection-ui` turns the twin-app into two screens that show the DYNAMO program at work, and adds one server function so that any public repository can be twinned. The engine, `delivery.dyn`, the calibration, the explanation validator and the two LLM functions are unchanged. What changes is what Priya sees, plus `api/twin`, plus two small additive changes to `ingest`.

The design answers `requirements.md` (8 requirements, 57 criteria) and cites criteria by number. The approved pictures are `docs/design/start-screen.png` and `docs/design/twin-workspace.png`; their `.html` files hold the colour tokens and are a reference for layout, not code to copy (they load Google Fonts and invent some numbers, see below).

### Decisions the brief left open

| Topic | Decision | Reason |
|---|---|---|
| Window of a pasted repo | 39 weeks (26 train, 13 hold out), the same as the preloaded repos. The brief's example of 26 weeks is not used. | `calibrate` fixes `WEEKS = 39` and a 26-week split; 26 weeks in total would leave no honest holdout. Changing it would change the calibration, which this spec must not do. |
| PR cap | 3,000 PRs created in the window plus its 30-day lead-in (about 75 PRs a week). | The three preloaded repos hold 8,478 to 17,673 PRs; a function cannot page that. At 100 PRs a page, 3,000 PRs are 30 pages, about 1 to 1.5 seconds each (assumption; task 10 measures it on a repo near the cap and lowers the cap if pages are slower). Above the cap the answer is `too-busy` with GitHub's own count, before any page is fetched. A partial window is never used, because the first weeks of the window are the last pages and a window without them is a different twin. |
| Time budget | `maxDuration` 60 s in `vercel.json` (the Hobby limit without Fluid compute; with it the limit is higher, task 10 checks the docs). The Lookup's own deadline is 50 s, leaving 10 s for calibration (about 1 s measured on a 17,673-PR snapshot) and the reply. | A function that is cut by the platform gives no error body; one that ends itself answers `timeout` in words. |
| Page size | Pages of 100, falling back through the existing 50, 25, 12, 6 on a 502/503/504. This is the one `ingest` option added (`pageSizes`). | The existing list starts at 50, which doubles the page count at the cap. |
| Existence and size check | Two GitHub REST requests before any GraphQL page: `GET /repos/{o}/{n}` (exists, `private`) and `GET /search/issues?q=repo:{o}/{n}+type:pr+created:>={windowStart-30d}&per_page=1` (`total_count`). | REST answers with clean 404, 403 and 429 statuses; the GraphQL error text for a missing repository is a string to match. Public-vs-private cannot always be told apart: GitHub answers 404 for a private repository the token cannot see, so `not-found` says "not found, or private". `private` is used when the token can see it and GitHub says so. |
| Rate limit | `postGraphQL` already retries a 403/429 after `retry-after`. The function passes a `sleep` that throws `RateLimited` when the wait does not fit the deadline, and an `http` that throws `Timeout` once the deadline has passed. No change to `postGraphQL`. | The existing retry logic is kept; only its clock is bounded. |
| Pool for agent multipliers | The function reads the three preloaded Snapshots (`data/repos/*.json`, 23 MB) once per instance and passes them as `pool`, exactly as `calibrateRepo` does. `vercel.json` adds `functions["api/twin.ts"] = { maxDuration: 60, includeFiles: "data/repos/*.json" }`. | Most repos have under 20 agent PRs in the training window, so their agent size, review time and defect multipliers are pooled; the card already says so ("Pooled from other repositories"). Alternative kept in reserve: write the three multiplier sets to a small generated file and add a `poolMultipliers` option to `calibrate`; it is a calibration change and is not needed to pass. |
| Cache | A module-level `Map` keyed `owner/name@YYYY-MM-DD` holds the serialised reply (and `not-found`/`too-few`/`too-busy` for 10 minutes). Success carries `Cache-Control: public, s-maxage=86400`. Page responses go to `os.tmpdir()/reality-twin/<day>/` through the existing disk cache (`config.cacheDir`). | Same repo, same day, same bytes (3.8). The day in the key and the folder stops a stale page from last week leaking into today's window. |
| Per-client limit | In-memory sliding window by client address (`x-forwarded-for`, first value): 6 uncached Lookups in 10 minutes per instance. Cache hits do not count. | Best effort on a serverless platform; it stops a loop in one tab, not a determined attacker. Stated, not claimed as a defence. |
| Progress | One request. The browser cannot tell fetching from calibrating, so it shows the elapsed seconds and a Cancel that aborts the request, and no stage names or percentages. | A streamed reply would show real stages but adds a protocol for a wait of 10 to 40 s. Not worth it for this release. |
| Response shape | The reply is a `Twin_Summary` (what `TwinRepo` is) and no more. The weekly series is not sent: the browser runs the twin from the Calibration_File and no screen reads the series. | Brief: "return only the weekly series and calibration"; sending less is inside it. |
| Where the summary is built | A new pure `summarizeRepo(snapshot, calibration)` in `ingest/src/summary.ts`, used by the build plugin and by the function, so a preloaded and a pasted twin are built by one function. The plugin test shows the preloaded output is byte-identical to today's. | One definition of "counts and presets"; no per-PR field can differ between the two paths. |
| Fonts | Inter and JetBrains Mono from the mockups are replaced by the existing system and mono stacks. | The e2e spec forbids any request outside the origin; bundling font files would add weight for little. |
| Colour | The mockups' `--dim` text colour (`#5f5e5a` on `#111214`, about 2.9:1) is not used for text. Text uses `--mut` or lighter (at least 4.5:1); `--dim` is for rules and decoration. | Criterion 8.3. |
| Numbers in the mockups | The mockups' numbers (26-week chart, lead time in days, `CAPREV`, "+38%") are placeholders. The app keeps 13 weeks, lead time in weeks and the four real Levers. | Twin-core fixes 13 weeks and `LEADTM` in weeks; the UI computes no number of its own. A change of horizon is a separate decision. |
| Router | Still no library. `AppLocation` gains `view: 'scenario' \| 'trust'` on the twin screen; a twin address with a valid `owner/name` that is not preloaded is a Lookup, not "No such team". | Criteria 2.5, 7.1. |
| Opening scenario | Preset `agents-40-test-gate`, which every repository has. | Criterion 6.1. If a repository's calibrated `AGSHR` already equals 0.4 the diff is smaller; the tiles still show the gate's effect. |
| No-AI what-if | The box accepts the four preset sentences and applies the matching preset; anything else is refused in words. There is no local language parser. | A parser would be a second interpreter that could invent edits; the four sentences are the demo and the judge path. |

## Architecture

```mermaid
flowchart LR
  subgraph build[Build]
    DYN[engine/models/delivery.dyn] --> PLUG[twin-data plugin]
    SNAP[data/repos] --> SUM[ingest summarizeRepo]
    SUM --> PLUG
    PLUG --> DATA[virtual:twin-data]
  end
  subgraph browser[Browser]
    DATA --> APP[App and router]
    APP --> START[Start screen]
    APP --> WS[Twin workspace]
    WS -->|runScenario| ENG[engine]
    START -->|runScenario| ENG
    APP -->|GET /api/twin| FN
    WS -->|POST| LLM[api/interpret, api/explain]
  end
  subgraph server[api/twin]
    FN[handler] --> PRE[REST preflight]
    FN --> FETCH[ingest fetchRepo]
    FETCH --> CAL[ingest calibrate]
    CAL --> SUM2[summarizeRepo]
  end
  GH[(GitHub)] --- PRE
  GH --- FETCH
```

### Module layout

```
ingest/src/summary.ts                 summarizeRepo, RepoSummary, PresetDef  (new, pure)
ingest/src/github/fetch-repo.ts       + FetchOptions.pageSizes               (additive)
api/twin.ts                           GET handler, thin
api/_lib/twin/handler.ts              handleTwin(request, deps)
api/_lib/twin/lookup.ts               preflight, fetch, snapshot, checks, calibrate, summarize
api/_lib/twin/preflight.ts            the two REST calls and their status mapping
api/_lib/twin/errors.ts               codes, statuses, messages, TwinError
api/_lib/twin/cache.ts                day cache, temp page folder
api/_lib/twin/throttle.ts             per-client window
api/_lib/twin/pool.ts                 the preloaded Snapshots, read once
api/_lib/shared/twin-reply.ts         reply types and isTwinReply guard (browser and function)
web/src/data/types.ts                 TwinRepo = RepoSummary (alias)
web/src/router.ts                     view, repo name check
web/src/start/                        StartScreen, Hero, CardStack, LiveDiagram, EraSlider, RepoEntry, era.ts, token-lines.ts, parse-repo-input.ts
web/src/workspace/                    TwinWorkspace, Tabs, WhatIfBar, ProgramEditor, CardRow, ScrubChip, StockFlow, ReviewChart, ResultTiles, LiveProbes, Sparkline, Suggests, TrustPanel, SlimNote
web/src/twin/deck.ts                  cards of the file, columns, diff
web/src/twin/card-map.ts              card <-> element table, card of a variable
web/src/twin/scrub.ts                 pure stepping, clamping, parsing
web/src/twin/preset-sentence.ts       the no-AI sentence match
web/src/twin/footnotes.ts             numbering of citations
web/src/twin/use-lookup.ts            the /api/twin request, abort, state
web/src/judge/                        steps.ts (five), JudgeMode (controller)
web/src/styles/                       tokens, start.css, workspace.css, program.css, trust.css
```

Removed when replaced (each in the task that replaces it): `Landing`, `TwinView`, `TwinHeader`, `PipelinePanel`, `PipelineDiagram`, `ScenarioWorkspace`, `ScenarioLab`, `AskBox`, `ResultsPanel`, `DeltaTable`, `ExplanationPanel`'s chip rendering, `LinePrinter`'s open/close button (the plots stay), and the CSS they alone use. `GhostLoop`, `LineChart`, `Figure`, `SourceTag`, `ghosts.ts`, `ghost-lanes.ts`, `controls.ts`, `run-scenario.ts`, `use-scenario-runs.ts`, `facts.ts` and the validator are kept.

## Components and Interfaces

### Router (`router.ts`)

```ts
type AppLocation =
  | { screen: 'start' }
  | { screen: 'twin'; repo: string; view: 'scenario' | 'trust' }
  | { screen: 'judge'; repo: string | null; step: number };   // JUDGE_STEPS = 5
```

`/twin/<owner>/<name>?view=trust` is the Trust tab. A twin address is valid when `owner/name` passes `parseRepoInput`; `App` looks it up in the preloaded list and, when it is absent, starts a Lookup (`use-lookup.ts`). Only a name that fails the pattern shows "No such team".

### Start screen

**Hero data.** The Hero repository is `HERO_REPO` (grafana/grafana, else the first). Its baseline comes from `runScenario(twin, model, {})` in the browser; the Printout is the build-time `hero` plot (`linePrint` of the plotted baseline, as now). Card lines come from `deck.ts` (below) applied to the model text, so the stack shows `L BACKLOG.K=...`, `R START.KL=...`, `R MERGE.KL=...`, `L REVIEW.K=...` as the file has them. Stock values are `readAt(baseline, 'BACKLOG', 0)` and `ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦, 13)`. Nothing in `Hero` holds a numeral.

**`era.ts`** is pure: `eraStage(year) ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ { year, printout: number, diagram: number, tokens: number }` with weights in 0..1; `printout` is 1 at 1959 and 0 from 1990; `diagram` is 0 until 1990 and 1 at 2026 (the band between is the crossfade). `data-era="1959" | "between" | "2026"` is set on the Hero for tests and CSS. The slider is a native `<input type="range" min=1959 max=2026 step=1>` with `aria-valuetext` such as "2026, live diagram" or "1959, line-printer plot". On first render a `requestAnimationFrame` loop moves it 1959 ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ 2026 over 2.4 s, unless `usePrefersReducedMotion()`; any user input cancels the intro.

**`token-lines.ts`** is pure: `tokenLines(cards, elements) ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ { from: {card, token, x, y}, to: {element, x, y} }[]`. A token is a name in a card's equation (a `NameRef` of the checked model, `.K` and `.JK` stripped) that is also an Element name; layout is fixed in SVG user units (a `viewBox`), so the lines are testable without a browser. Lines are SVG paths with a CSS dash animation; the animation is removed under `prefers-reduced-motion` and the lines remain.

**Diagram (`LiveDiagram`)** is the shared `StockFlow` component in a "hero" mode (stocks show week 0 ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ week 13 of the baseline only; ghosts from the baseline `REWK`). The workspace uses the same component in "scenario" mode. One drawing, two uses.

**`parse-repo-input.ts`**:

```ts
parseRepoInput(text: string): { ok: true; repo: string } | { ok: false; reason: string }
```

Trims; accepts `owner/name`, `https://github.com/owner/name`, `github.com/owner/name`, with an optional `.git`, trailing `/`, `/tree/...`, `?query` or `#hash`; owner and name match `[A-Za-z0-9_.-]+` as `repoFileStem` does (and `.` or `..` are refused); returns `owner/name` with the user's letter case. Matching a preloaded repo for criterion 2.4 compares lower-cased names and opens the preloaded spelling.

**Repo entry** shows `repos` cards (name, `count(prCount)` PRs analysed, "at least N% by agents (a lower bound)") and the form. A one-line note: "Public repositories only. Nothing is stored beyond a one-day cache." Cards link to `/twin/o/n` with the existing plain-click handling.

### Twin workspace

`TwinWorkspace({ twin, model, parameters, view, navigate, aiEnabled, initialPresetId? })` replaces `TwinView` and `ScenarioWorkspace`. It keeps the state shape of `ScenarioWorkspace`: `controls` and `changedBy` (`Record<LeverName, 'user' | 'ask'>`), runs from `useScenarioRuns` fed through `useDeferredValue` so that a drag stays responsive, `facts` from `buildFacts`, and an `active` element for the cross highlight (`{ kind: 'card' | 'element'; id: string } | null`) held in a small context. Layout is a two-column grid at 960 px and above (editor left, diagram column right) and one column below, with the what-if bar above both columns.

`Tabs` implements the tabs pattern: `role=tablist`, `role=tab` with `aria-selected` and `aria-controls`, `role=tabpanel`; Left/Right/Home/End move and activate; the selected tab is written to `?view=` with `replaceState`.

### Program deck (`deck.ts`, `card-map.ts`)

```ts
interface DeckCard {
  line: number;                 // 1-based line of delivery.dyn
  kind: 'L' | 'R' | 'A' | 'C' | 'N' | 'T';
  name: string;                 // BACKLOG, START, AGSHR ...
  equation: string;             // text from column 7, without the trailing description
  note: string;                 // description and units, for the margin
  lever: LeverName | null;      // AGSHR, REVIEWERS, TESTGATE, PRCAP
  inDeck: boolean;              // shown by default
}
deckOf(modelText: string, parsed: Statement[]): DeckCard[]
```

Cards come from the parsed statements (`Equation.line`, `kind`, `name`, `comment`) and the source line text, so the editor shows the file and cannot drift from it. `equation` is the source line from column 7 up to where the description starts. Columns: type letter in column 1, equation from column 7 (as the file has it); the ruler is 72 characters wide; an equation longer than 72 columns (`ARRTAB`, 39 values) continues on a second line. The description and `(UNITS: ...)` go to the margin note in a muted style.

`inDeck` is a fixed list in `card-map.ts`: the cards of the diagram and of the four Levers, `ARRIVE`, `OPENH`, `OPENA`, `AGSHR`, `BACKLOG`, `START`, `CAPAC`, `REVIEWERS`, `SIZEMX`, `PRCAP`, `REVIEW`, `MRGFLO`, `MERGE`, `REVTIM`, `TESTGATE`, `MERGED`, `DEFRAC`, `GENG`, `REWK`, `GHOST`, `LEADTM` and `REVQ`, and the `N` card of `REVIEW` (about 23 cards of the file's 52). "Show all N cards" reveals the rest. A test reads the model and fails if a name in the list does not exist.

`card-map.ts` also holds `ELEMENT_OF_CARD: Record<name, ElementId[]>` (`AGSHR ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ ['OPEN']`, `REVIEWERS ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ ['START']`, `TESTGATE ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ ['MERGE','GHOST']`, `PRCAP ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ ['START']`, `START ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ ['START']`, `REWK ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ ['REWK']`, ...) and `cardOfVariable(name)`, which is `name` when the model defines it as an equation and `'calibration file'` for the calibration Facts. A test asserts every Element id is a variable of the checked model and every `ELEMENT_OF_CARD` key is a name in the file.

`diffCards(cards, controls, calibrated) ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ { name, was, now, by }[]` lists Levers whose value differs from calibrated; the editor shows the old card struck through above the new card (`"- C AGSHR=0.1"` style, `<del>`), and the note "you changed this" or "rewritten by your what-if". A "reset to baseline" control above the editor sets every Lever to its calibrated value.

Rendering a card with a Lever replaces the digits of the constant in `equation` with a `ScrubChip`; the constant's value in the card text is the control's value (an input, not an engine output). Everything the engine computed is read from runs.

### Scrub chip (`scrub.ts`, `ScrubChip.tsx`) [hard]

```ts
stepValue(spec, value, key: 'ArrowLeft'|'ArrowRight'|'ArrowUp'|'ArrowDown'|'PageUp'|'PageDown'|'Home'|'End'): number
dragValue(spec, startValue, deltaPx, pxPerStep = 8): number
parseTyped(spec, text): { ok: true; value: number } | { ok: false; reason: string }
```

All three return a value inside `[spec.min, spec.max]` on the `spec.step` grid, whole when `spec.integer`; `parseTyped` rejects instead of clamping, so a typed 7 for `AGSHR` is a message, not a silent 1. `ScrubChip` is a `<span role="spinbutton" tabIndex=0>` with `aria-label` "AGSHR, share of PRs written by agents" (from the Parameter_List label), `aria-valuemin/max/now/text`. Pointer drag uses `setPointerCapture`, so a drag that leaves the chip continues; `touch-action: none` on the chip. Double click or Enter swaps in a text input (`inputmode="decimal"`); Enter commits, Escape or blur cancels. `TESTGATE` renders as a two-state chip that toggles on Space, Enter, click and the arrow keys. A committed change calls `onChange(name, value)`, the same function the old sliders used. The existing `controls.ts` stays the authority for ranges (`applyOverrides`, `calibratedControls`, `changedOverrides`).

### What-if bar (`WhatIfBar`, `preset-sentence.ts`)

The bar shows the sentence input, the **Run twin** button and the result line "Rewrote N DYNAMO cards: [C AGSHR=0.4] was 0.1 Ãƒâ€šÃ‚Â· [C TESTGATE=1] was 0 Ãƒâ€šÃ‚Â· view cards". "view cards" moves focus to the first changed card. With `ai === true` it calls `postInterpret` as `AskBox` did and applies `reply.overrides` through `applyOverrides`; rejected changes show with their reasons. With `ai === false` it shows the four preset sentences as buttons and `matchPresetSentence(text, presets) ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ Preset | null` (normalise: lower case, collapse blanks, drop one final `?` or `.`; compare with each preset's sentence, built from its `label` as "What if " + label with the first letter lower-cased + "?"). A miss gives "Without AI I understand only these four sentences." with no request. While `ai === null` the bar is shown disabled with "Checking whether AI is available".

### Diagram, chart, tiles, probes

`StockFlow({ baseline, scenario, week, active, onActive, mode })` draws, in one SVG with a fixed `viewBox`, the cloud ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ `ARRIVE` valve ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ `BACKLOG` ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ `START` valve ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ `REVIEW` ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ `MERGE` valve ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ `MERGED`, the abandon drain, and the ghost loop `MERGED ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ REWK ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ BACKLOG` with `GHOST` as a side stock. Each box prints the DYNAMO name and `baseline ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ scenario` at the given week (`readAt`), formatted by `format.ts`; a `<title>` and visible-hidden text carry the variable, week and short Run_IDs. Boxes and valves are `<g tabindex=0 role=group aria-label="BACKLOG, 212 to 301 PRs, week 13">`; `onFocus`/`onMouseEnter` call `onActive`. Ghosts reuse `ghostPlan` (one per PR/week of `REWK`, week-mean, same scale in both lanes) and the CSS animation of `ghosts.css`; the baseline lane is drawn with lower opacity. `prefers-reduced-motion` stops them as it does today.

`ReviewChart` wraps `LineChart` for `REVQ` and a two-button toggle (`role=group`, buttons with `aria-pressed`) "Modern | 1959 line printer"; the printer view is the existing `Plots` component of `LinePrinter.tsx`, exported without its open/close button, so the Printout is `linePrint` output unchanged.

`ResultTiles` read `LEADTM`, `REVQ`, `GHOST` at week 13 from the two runs and the change from `compare` (as `facts.ts` does today). The ghost tile adds a third run, `runScenario(twin, model, {...overrides, TESTGATE: other})` where `other` is the gate value that the current scenario does not have, and shows "ghost work +25% ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ +8% with the test gate on", both percentages being `compare` deltas between runs with their Run_IDs. When both are equal (the gate is already the only change) the line is omitted.

`LiveProbes` lists `REVTIM`, `CAPAC`, `START`, `GHOST` with the type letter taken from `deckOf`, week-13 values (`readWeekMean` for the rate `START`, `readAt` for the others) and a `Sparkline` (an inline SVG polyline pair over the 13 weeks, `role=img` with a text alternative "REVTIM 0.5 ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ 0.7 weeks, baseline and scenario over 13 weeks").

### Suggests and footnotes (`footnotes.ts`, `Suggests.tsx`)

`expandCitations` already turns text and Facts into parts. `numberCitations(parts) ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ { parts, notes }` replaces each citation with `{ n }` where `n` is 1 for the first distinct Fact, 2 for the next and so on, and `notes[n-1] = { n, factId, card: cardOfVariable(variable), runId, variable, week }`. The same Fact cited twice reuses its number. The text renders as `<sup><a href="#fn-n">n</a></sup>`; the notes render as an ordered list in a second column ("1 REVQ card Ãƒâ€šÃ‚Â· run a1b2c3d4 Ãƒâ€šÃ‚Â· week 13"). Focus or hover of a note or a number calls `onActive({kind:'card', id: card})`. The panel keeps the validator and template paths of `ExplanationPanel` unchanged; only its rendering of citations changes (the old chips are removed).

### Trust (`TrustPanel`, `describe-calibration.ts`)

The Trust tab opens with the sentence "The twin compares rollout choices against a calibrated baseline. This page shows how it did on weeks it had not seen." then `VerdictBadge`, then the existing calibration content in this order: the errors table, the pooled constants, earlier calibrations, the limits. The Scenario tab's `SlimNote` is one line: "**Policy lab, not a forecaster.** The twin shows how your pipeline reacts to a change, not what will happen. Backtest: {verdictLabel} ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ Trust."

**The contradictory row.** The cause is in `describe-calibration.ts`: `beats(holdout, naive)` returns whether the twin's holdout error is lower than the naive error, and `CalibrationCard` prints "better than naive" in the holdout cell, right after the value. For grafana/grafana merges per week the twin's error is 134.1% and the naive error 138.4%, so the answer is true and the cell reads "134.1% better than naive", which reads as "134.1% better". The comparison is correct and the label is not. The fix replaces `beatsNaive: boolean | null` by

```ts
compareErrors(holdout: number | null, naive: number | null):
  { word: 'lower' | 'higher' | 'equal' | 'not measurable'; bothAbove100: boolean }
```

and the card gets a column "Twin against naive" with the word, and "both above 100%: neither describes these weeks" when `bothAbove100`. The error cells hold numbers only. No difference of the two errors is computed or shown (the UI computes no number of its own). `verdictOf` in `ingest` is not touched (7.6).

### `api/twin`

```
GET /api/twin?repo=owner/name
  ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ 200 { status:'ok', summary: Twin_Summary, notice:{ windowStart, asOf, prCount } }   header x-twin-cache: hit|miss
  ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ 4xx/5xx { status:'error', code, message, retryAfterSeconds? }
```

Flow of `handleTwin(request, deps)` (`deps`: `env`, `fetchFn`, `http`, `sleep`, `now`, `pool`, `cache`, `throttle`, `tmpDir`; tests inject all of them):

1. Read `repo`; `parseRepoInput`-equivalent check (`repoFileStem` pattern); else `bad-name`.
2. No `GITHUB_TOKEN` ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ `unavailable`.
3. Cache hit for `repo@day` ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ reply with `x-twin-cache: hit`, no throttle count.
4. Throttle by client address ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ `slow-down`.
5. Deadline = `now() + 50 000 ms`. Preflight (REST): repo status 404 ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ `not-found`; `private: true` ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ `private`; 403/429 ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ `rate-limited`; other non-200 ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ `failed`. Search `total_count` over the cap ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ `too-busy`; under 100 ÃƒÂ¢Ã¢â‚¬Â Ã¢â‚¬â„¢ `too-few`.
6. `fetchRepo(owner, name, 9, asOf, { token, http: boundedHttp, sleep: boundedSleep, config: {...DEFAULT_CONFIG, cacheDir: tmp/day}, pageSizes: [100,50,25,12,6] })`. `boundedHttp` throws `Timeout` after the deadline; `boundedSleep` throws `RateLimited(retryAfter)` when the wait exceeds the time left. A GraphQL error text "Could not resolve to a Repository" is also mapped to `not-found` (a repo renamed between the two calls).
7. `buildSnapshot`; check 20 merged PRs in weeks 0 to 25 (from `series`) else `too-few`.
8. `calibrate(snapshot, { pool })`, then `summarizeRepo(snapshot, calibration)`.
9. Serialise with `canonicalJson`, cache, reply with `Cache-Control: public, s-maxage=86400`. Errors reply `Cache-Control: no-store`.

`asOf` is `new Date(now()).toISOString().slice(0,10)`; `Date` is used here at the boundary and never in the engine or `calibrate`. The reply and the logs hold no token; error messages are fixed text from `errors.ts` plus the repository name already validated.

| Code | Status | Message (shown to the user) |
|---|---|---|
| `bad-name` | 400 | "That is not a repository name. Use org/repo." |
| `not-found` | 404 | "Not found, or private. The twin reads public repositories only." |
| `private` | 404 | "That repository is private. The twin reads public repositories only." |
| `too-few` | 422 | "Too few pull requests to calibrate (needs 100 in the last 39 weeks and 20 merged in the first 26)." |
| `too-busy` | 422 | "This repository has N PRs in the window; this version reads up to 3,000." |
| `rate-limited` | 429 | "GitHub's rate limit was reached. Try again in about M minutes." |
| `slow-down` | 429 | "Too many lookups from your address. Try again in a few minutes." |
| `timeout` | 504 | "GitHub took too long. Try again; the pages already fetched are kept for a while." |
| `unavailable` | 503 | "Looking up other repositories is switched off on this server." |
| `failed` | 502 | "GitHub did not answer as expected." |

**Browser side (`use-lookup.ts`, `twin-reply.ts`).** `useLookup(repo)` returns `{ state: 'loading' | 'ready' | 'error', summary?, error?, elapsedSeconds, cancel }`; it calls `fetch('/api/twin?repo=ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦', { signal })` with a 58 s abort, and checks the reply with `isTwinReply` (shape, `engineVersion` equal to the engine's, constants all finite numbers) before the engine sees it. A malformed reply is `failed`. The wait view shows "Fetching pull requests and calibrating" with the elapsed seconds, the text "usually 10 to 40 seconds", a Cancel button, and the three preloaded repos as a way out. Every error view shows the message, a retry (when the code allows) and the three repos.

### Judge mode

Five steps (`steps.ts`): `era1959`, `era2026`, `open`, `ask`, `ghosts`. `JudgeMode` is a controller that renders `StartScreen` (steps 1 and 2) or `TwinWorkspace` (steps 3 to 5) with controlled props: `eraYear` is set by the step (1959 then 2026), `StartScreen`'s repo entry is shown but inert in judge mode, `TwinWorkspace` is opened with `initialPresetId: null` (all levers at baseline) at step 3, and at step 4 the controller calls the what-if bar's apply with the preset sentence, so the result line and the card diff appear exactly as a typed sentence does (`aiEnabled=false`, no request). Step 5 focuses the ghost-work tile, which shows the scenario with and without the gate. The sticky guide, `--judge-banner-h` offset and focus-move behaviour of the current `JudgeMode` are kept. The address is `/?judge=1[&repo=o/n]&step=1..5`.

### Motion, accessibility, small screens

- Motion: ghosts, token-line dashes, the era intro and the wait-state spinner are CSS or `requestAnimationFrame` and are off under `prefers-reduced-motion` (`usePrefersReducedMotion` for scripted motion, a media query for CSS).
- Colour tokens come from the mockups (`--L #f2b441`, `--R #38c8e0`, `--A #a98bff`, `--C #4fd18b`, `--N #7d7d85`, `--ghost #ff8a3d`); every text pairing is checked at 4.5:1 by axe and by a token test that computes the contrast of each text token against its surface.
- Focus: all new controls use the existing `:focus-visible` ring.
- 375 px: the workspace is one column in the order what-if, editor, diagram, chart, tiles, probes, explanation; card text wraps (`white-space: pre-wrap; overflow-wrap: anywhere`) and the column ruler is hidden below 640 px; the hero stacks cards over diagram and the Era_Slider spans the width.

## Data Models

```ts
// ingest/src/summary.ts (web's TwinRepo is an alias of RepoSummary)
interface RepoSummary { repo; asOf; windowStart; prCount; agentPrCount; agentShare; reworkPrCount; calibration: Calibration; presets: PresetDef[] }

// api/_lib/shared/twin-reply.ts
type TwinReply =
  | { status: 'ok'; summary: RepoSummary; notice: { windowStart: string; asOf: string; prCount: number } }
  | { status: 'error'; code: LookupCode; message: string; retryAfterSeconds?: number }
const LIMITS = { weeks: 39, maxPrs: 3000, minPrs: 100, minTrainingMerged: 20, deadlineMs: 50_000, maxDurationS: 60, cacheSeconds: 86_400, perClient: 6, perClientWindowMs: 600_000 } as const

// web
interface Controls  = existing Controls (the four levers)
type Active = { kind: 'card' | 'element'; id: string } | null
```

## Correctness Properties

### Property 1: A scrubbed or typed value always lies inside its Lever's range
For any Lever, any value and any sequence of keys and drags, `stepValue`, `dragValue` return a value in `[min, max]`, on the step grid, whole when the Lever is whole; `parseTyped` returns `ok` only for such a value. **Validates 4.4**

### Property 2: Every Lever at its calibrated value gives the Baseline and no changed card
For any repository's calibrated controls and any sequence of changes that ends at the calibrated values, `changedOverrides` is empty, the Scenario's Run_ID equals the Baseline's, and `diffCards` is empty. **Validates 4.7**

### Property 3: Citation numbers are consecutive from 1 in order of first use
For any text with citations and any Facts, `numberCitations` gives each distinct Fact one number, the numbers used are exactly 1..n in order of first appearance, `notes.length = n`, and a repeated Fact repeats its number. **Validates 6.5**

### Property 4: The row wording agrees with the errors
For any two errors that are numbers or `null`, `compareErrors` says "lower" exactly when holdout < naive, "higher" exactly when holdout > naive, "equal" exactly when equal, "not measurable" when either is `null`, and `bothAbove100` exactly when both exceed 1. **Validates 7.4**

### Property 5: `parseRepoInput` accepts exactly the valid spellings
For generated owners and names from the allowed alphabet, `owner/name`, its URL forms and padded forms parse to `owner/name`; for any string with a character outside the alphabet, a missing part, `.` or `..` as a part, or an extra path part in the plain form, it returns `ok: false`. **Validates 2.3**

### Property 6: A Lookup reply holds no field of a PR record
For any generated PR records, the serialised `TwinReply` contains none of the keys of `PrRecord` and `ClassifiedPr` (`authorLogin`, `titleHash`, `labels`, `refs`, `revertsTitleHash`, `records`) and none of the generated logins or hashes. **Validates 3.9**

### Property 7: Same records, same day, same bytes
Two Lookups with the same fake GitHub answers and the same `now` give byte-identical bodies, one from a cold cache and one from a warm cache. **Validates 3.8**

## Error Handling

| Situation | Response |
|---|---|
| Lookup fails with any code | Wait view becomes the error view with the table's message, a retry when allowed, and the three preloaded repos. |
| Malformed or wrong-version reply | Treated as `failed`; the engine never receives it. |
| The user cancels a Lookup | Request aborted, back to the start screen with the input kept. |
| Engine error for a chip value | As today: the message appears above the last good results; the card keeps its last valid value. |
| `/api/interpret` or `/api/explain` fails or answers unavailable | The sentence box uses the no-AI path; the explanation is the template with the reason noted. |
| `GITHUB_TOKEN` missing | Preloaded repos work; a pasted repo gets `unavailable`. |
| The model text cannot supply a card for a name in `card-map` | The test fails; at run time the element is drawn with no card link and the build is not blocked. |
| GitHub is slow near the cap | `timeout`; pages stay in the temporary folder, so a retry on the same instance resumes. Across instances it starts again, and the message says "may". |

Residual risks, stated: the per-client limit and the page cache are per instance; `not-found` cannot tell private from missing; the 3,000 PR cap excludes busy repositories (all three preloaded ones are above it, because they were fetched offline); the agent count of a pasted repo is a lower bound and usually small, so its agent multipliers are pooled from the three preloaded repos, which the Trust tab says.

## Testing Strategy

- **Unit and property tests (Vitest, fast-check):** `scrub`, `deck`, `card-map` (against the checked model), `diffCards`, `era`, `token-lines`, `parse-repo-input`, `preset-sentence`, `footnotes`, `compareErrors`, `summarizeRepo` (byte-identical to the old plugin output for the recorded repo), `isTwinReply`, `pageSizes` in `fetchRepo`. Properties 1 to 7 as above.
- **API tests** use the `fake-http.testutil` and recorded GitHub pages of `ingest/test-data/`: every code of the table (including a rate limit whose wait does not fit and a deadline passed mid-fetch), a cache hit that sends no request, the throttle, the `x-twin-cache` header, no token in any reply, and the full path from recorded pages to a `Twin_Summary` that passes `isTwinReply` and runs in `runScenario`. No test reads `data/repos/` except the last task's build; the pool is injected.
- **Component tests (Testing Library, jsdom):** chips by keyboard and pointer, the what-if bar with and without AI, tabs, cross highlight in both directions, the Lookup states with `fetch` stubbed, judge mode with `fetch` failing.
- **Playwright on the production build** (`vite build` + `vite preview`): update `a11y`, `overflow`, `judge` and `judge-offset`; add `start.spec.ts` (era slider, repo cards, input validation), `workspace.spec.ts` (opens on a visible difference, scrub by keyboard, tab to Trust, no-AI sentence), `any-repo.spec.ts` (`page.route('**/api/twin*')` answers with a recorded summary, each error code shows the three repos, Cancel). axe at 1280 and 375 on every screen of criterion 8.3. A request listener fails any request outside the origin.
- **Gates:** each top-level task ends with `npm run typecheck` and `npm test`; the last also runs `npm run verify`, `npm run e2e` and `npm run build`.
