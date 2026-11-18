# Design Document: twin-app

## Overview

`twin-app` is the part of Reality Twin that Priya sees. It adds a Vite + React app in `web/` and two Vercel functions in `api/`. It reads the Snapshot and Calibration_File of each preloaded repository at build time, runs scenarios in the browser with the unchanged engine, and shows every number with the run it came from. The two functions only translate language: `interpret` turns a sentence into validated overrides, and `explain` turns run facts into a short text that is checked number by number. With no LLM configured, the app loses nothing but the free-text box and the model-written wording.

This document designs against `requirements.md` (8 requirements, 38 criteria) and cites criteria by number.

### Decisions the brief left open

| Topic | Decision | Reason |
|---|---|---|
| Where the data comes from | A Vite plugin (`web/vite/twin-data-plugin.ts`) reads `data/repos/` with the `ingest` readers at build time and serves it as the virtual module `virtual:twin-data`. `App` takes the data as a prop. | The browser cannot read files. A virtual module keeps `data/repos/` as the one source, adds no generated file to git, and keeps `typecheck` green on a fresh checkout (the module has a `.d.ts`). Tests pass their own data and never read `data/repos/`. |
| Browser simulation | `web/src/twin/run-scenario.ts` calls `check(parse(modelText))` once, then `run()` with `{ calibrated constants, forecast ARRATE and start state, USEARR=0, ...overrides }` and `length` set to the weeks. It copies the recipe of `simulate` in twin-core design and does not import it. | `simulate` reads files with Node. A parity test (3.4) runs both on the recorded Snapshot and compares Run_IDs, so a drift fails `verify`. |
| Deltas | The app takes the table of deltas from twin-core's pure `compare(a, b)`. If `compare.ts` pulls in a Node built-in, the Vite build in task 1 shows it, and the app then holds its own 20-line version that the parity test also covers. | The UI computes no number of its own (simulation contract 1). |
| Router | No router library. `parseLocation(pathname, search)` returns `landing`, `twin` or `judge`; navigation uses `history.pushState`. `vercel.json` rewrites every non-`/api` path to `index.html`. | Three screens do not need a dependency. |
| Where function code lives | Handlers are `api/interpret.ts` and `api/explain.ts`. All logic is in `api/_lib/`, and the code shared with the browser is in `api/_lib/shared/` (pure, no Node API). `web` imports it through the package subpath `@reality-twin/api/shared/*`. | Vercel turns every file under `api/` into a function except paths that start with `_`; logic under `src/` would add functions and could pass the plan limit. Task 1 confirms this against the Vercel docs and moves the placeholder `api/src/index.ts` and its test into `api/_lib/`. |
| Handler shape | Web-standard handlers: `export function POST(request: Request): Promise<Response>` and `GET` for availability, each a thin call into a pure `handle*(request, env, fetchFn)`. | Tests inject the environment and the HTTP function, so no test touches a network or a key. |
| How "every number is cited" is enforced | The explanation text carries a marker `{F3}` after each number. A fact table maps `F3` to a Run_ID, a variable, a week and a display string. The validator accepts a number only if the marker after it names a fact whose display string equals the number. | A text-only check ("this number appears somewhere in the data") accepts a right number in the wrong place. The marker also gives the UI its citation. |
| Number words | The validator rejects the number words `two` to `twenty`, `hundred`, `thousand`, `dozen`, `double`, `triple` and `half`. `one` is allowed. | Digits are checked exactly. This closes the common spelled-out route; a phrase such as "one in five" is a residual risk, stated in Error Handling. |
| LLM output format | A JSON object for `interpret`, plain text with markers for `explain`; both parsed defensively, with no dependency on `response_format`. | Not every OpenAI-compatible endpoint supports JSON mode. |
| Ghost count | One ghost for each 1 PR/week of the `REWK` rate at the selected week, rounded to the nearest whole ghost, at the same scale in every lane. | "Proportional to the engine's rework flow" (4.5). `REWK` is the rework that re-enters the backlog; `GENG` is what merges generate and is shown in the diagram, not in the animation. |
| Accessibility check | `@axe-core/playwright` with the WCAG 2.1 A and AA rule tags, run on the real build. Lighthouse's accessibility category runs the same engine; `npm run a11y` is the gate, and the Lighthouse CLI is run once by hand if Chrome is available. | One tool in the existing Playwright run, no second browser harness. |
| Judge repository | The first repository in code-unit order of `owner/name`, or the one named by `repo=` in the URL. | A fixed, explained rule, not the best-looking backtest. Step 2 shows the verdict whatever it is. |
| Dependency versions | `react`, `react-dom`, `vite`, `@vitejs/plugin-react`, `jsdom`, `@testing-library/react`, `@playwright/test` and `@axe-core/playwright` are added in task 1; confirm each version with `npm view` when the task starts. | Same practice as the MCP SDK in twin-core. |

## Architecture

```mermaid
flowchart LR
  DATA["data/repos/*.json (twin-core)"] --> PLUGIN["twin-data-plugin (build time)"]
  DYN["engine/models/delivery.dyn"] --> PLUGIN
  PLUGIN --> VM["virtual:twin-data"]
  VM --> APP["App (React)"]
  APP --> RUN["run-scenario.ts"]
  RUN <--> ENG["@reality-twin/engine"]
  RUN --> FACTS["buildFacts"]
  FACTS --> TPL["template explanation"]
  FACTS -->|"facts + current values"| FN["api/explain, api/interpret"]
  FN --> LLM["OpenAI-compatible endpoint (env)"]
  FN -->|"validated text or overrides"| APP
  SHARED["api/_lib/shared (parameters, validator, template)"] --- FN
  SHARED --- APP
```

Dependency direction: `web` imports `engine`, `ingest` (build-time plugin only, and the pure compare module) and `api/_lib/shared`; `api` imports nothing from `web`; `engine` imports nothing. Nothing in the browser reads a file or calls GitHub. The browser calls only same-origin `/api/interpret` and `/api/explain`.

### Module layout

Paths are under `web/src/` unless stated. Each file has one responsibility and stays under about 300 lines.

| File | Responsibility | Criteria |
|---|---|---|
| `web/vite/twin-data-plugin.ts` | Read `data/repos/`, check engine version and snapshot hash, emit `virtual:twin-data` | 1.1 |
| `data/types.ts`, `data/virtual.d.ts` | `TwinData`, `TwinRepo`, `ParameterSpec`, `PresetDef` | 1.1 |
| `main.tsx`, `App.tsx`, `router.ts` | Mount, screen choice, `parseLocation`, `navigate` | 1.2, 1.4, 7.1 |
| `components/Landing.tsx` | Story, "Try the twin", repo cards, the preloaded-only notice | 1.2, 1.3 |
| `components/TwinView.tsx`, `PipelineDiagram.tsx` | Stocks and flows, week selector, live numbers | 2.1, 2.2 |
| `components/CalibrationCard.tsx`, `twin/describe-calibration.ts` | Plain-word calibration report from a Calibration_File | 2.3, 2.4, 2.5 |
| `components/SourceTag.tsx` | Short Run_ID and variable chip, full ID on focus and in the details text | 2.2 |
| `twin/run-scenario.ts`, `twin/read-run.ts` | Browser simulate; value of a variable at a week | 3.3, 3.4 |
| `components/ScenarioLab.tsx`, `AskBox.tsx` | Presets, sliders, what-if box | 3.1, 3.2, 3.5, 3.6 |
| `components/LineChart.tsx`, `ResultsPanel.tsx`, `DeltaTable.tsx` | Four charts, text alternative, deltas | 4.1, 4.2, 4.3 |
| `twin/ghosts.ts`, `components/GhostLoop.tsx` | `ghostPlan`, the animated loop | 4.4, 4.5 |
| `components/LinePrinter.tsx` | Engine `linePrint` text in a `<pre>` with the toggle | 4.6 |
| `twin/facts.ts`, `components/ExplanationPanel.tsx` | `buildFacts`, citations, source label, closing verdict sentence | 5.1, 5.2, 5.3, 5.6 |
| `api-client.ts` | `GET`/`POST` to the two functions with a timeout, error to "unavailable" | 3.5, 3.6, 5.3 |
| `judge/steps.ts`, `components/JudgeGuide.tsx` | The four steps and their controls | 7.1, 7.2, 7.3 |
| `styles.css` | Dark theme, tokens, 375 px layout, reduced-motion rules | 8.1, 8.2, 8.3 |
| `api/interpret.ts`, `api/explain.ts` | Vercel handlers | 5.4, 6.1 |
| `api/_lib/llm.ts` | One chat-completions POST with timeout; reads `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` | 6.2 |
| `api/_lib/interpret.ts`, `api/_lib/explain.ts` | `handleInterpret`, `handleExplain` | 5.4, 6.1 to 6.3 |
| `api/_lib/shared/parameters.ts` | `PARAMETERS`: the four Scenario_Constants with label, range, step and integer flag | 6.4 |
| `api/_lib/shared/explanation.ts` | `Fact`, `renderTemplate`, `validateExplanation`, `expandCitations` | 5.2 to 5.5 |
| `web/e2e/judge.spec.ts`, `web/e2e/a11y.spec.ts`, `web/playwright.config.ts` | Smoke and accessibility runs on the built app | 8.2, 8.4 |
| `vercel.json` | Build command, output directory, SPA rewrite | 8.5 |

## Components and Interfaces

### Build-time data (`twin-data-plugin.ts`)

For every `*.json` Snapshot in `data/repos/` that has a `.calibration.json` partner, the plugin reads both through the `ingest` readers and emits one `TwinRepo`. It then fails the build, naming the file, when: no repository is found; a Calibration_File's `engineVersion` differs from `ENGINE_SEMANTICS_VERSION`; or its `snapshotHash` is not the hash of the Snapshot text next to it. The module also holds the text of `engine/models/delivery.dyn`, the `PARAMETERS` list, and the presets of twin-core criterion 5.5 resolved for each repository (the one-more-reviewer preset is `REVIEWERS` = calibrated + 1). Records are dropped: the browser needs counts, not PRs. Repositories are in code-unit order of `owner/name`.

### Browser simulation (`run-scenario.ts`)

```ts
runScenario(twin: TwinRepo, model: CheckedModel, overrides: Record<string, number>, weeks = 13):
  { baseline: RunResult; scenario: RunResult }
```

The constants are `twin.calibration.constants`, `twin.calibration.forecast` (`ARRATE`, `BKLG0`, `REV0`, `GHOST0`) and `USEARR: 0`, then the user's overrides. The baseline uses the first three groups only. Overrides are checked against `PARAMETERS` first and a bad one throws before any run. `readAt(result, variable, week)` returns the value at the step whose `time` equals `week` and throws when the variable or step is missing, so a chart cannot show a number the run does not hold. The chart series are the values at weeks 0 to 13, so every plotted point is an engine value at a whole week.

### Facts and the explanation (`facts.ts`, `shared/explanation.ts`)

```ts
interface Fact {
  id: string;                  // "F1", "F2", ...
  runId: string;
  variable: string;            // LEADTM, REVQ, MERGWK, GHOST, RWSHR, or a calibration error name
  week: number | null;         // null for calibration facts
  value: number;               // as the engine or the Calibration_File holds it
  display: string;             // the exact text a sentence may show: "4.2", "12%"
  unit: string;                // "weeks", "prs", "prs/week", "%"
}
```

`buildFacts(baseline, scenario, calibration, compareRows)` makes, for each of the five outputs of twin-core 3.5, the baseline and scenario value at week 13 and the delta from `compare`; and from the Calibration_File the holdout MAPE and the naive baseline MAPE of merges per week and of open WIP, citing `runIds.holdout`. `display` is a fixed number of decimals per variable (1 for weeks, PRs and PRs/week; a whole percent for `RWSHR`, which is a fraction scaled by 100 and nothing else). A MAPE of `null` yields no fact.

`validateExplanation(text, facts, horizon)` returns `{ ok: true }` or `{ ok: false, reason }`:

1. The text has 3 to 5 sentences, split on `.`, `!` or `?` followed by a space or the end (a `.` between two digits is a decimal point).
2. Every marker `{Fn}` names an existing fact.
3. Every number token in the text (`-?\d+(?:[.,]\d+)*%?`, outside markers) is directly followed, after spaces and an optional unit word, by a marker whose fact has `display` equal to the token. The one exception is a token right after the word `week` or `weeks` that equals a fact's `week` or the horizon.
4. No number word from the deny list.

`renderTemplate(facts, context)` writes the five sentences with markers: the headline change in lead time, the review queue, merges per week, ghost work, and a closing sentence with the backtest verdict and holdout error (always present, so the explanation never drops the caveat). `expandCitations(text, facts)` turns each marker into `{ text, runId, variable, week }` parts for display. The template is built so that `validateExplanation(renderTemplate(f), f)` is `ok` for any facts (Property 1).

### `api/explain`

`POST { facts, horizon }` returns `{ source: 'ai' | 'template', text, reason? }`. The handler builds the prompt from the facts only (id, variable, week, unit, display), asks for 3 to 5 sentences with a marker after each number, and applies `validateExplanation` to the reply. On `ok` it returns the reply with `source: 'ai'`. When the endpoint is not configured, times out (8 s), errors, or the reply fails validation, it returns `renderTemplate(facts)` with `source: 'template'` and the reason. The client validates again before it shows an AI text (5.4).

### `api/interpret`

`GET` returns `{ ai: boolean }`, true when all three variables are set. `POST { text, current }` (`text` at most 300 characters, `current` the calibrated and present values of the four constants) asks the endpoint for a JSON object `{ "overrides": { ... }, "unrecognised": [ ... ] }`, parses the first JSON object in the reply, and keeps only entries whose name is in `PARAMETERS`, whose value is a finite number inside the range, and (for integer and 0/1 constants) is a whole number. Everything else goes to `rejected` with the reason. The response is `{ status: 'ok', overrides, rejected, understood }`, where `understood` is built by the handler from the kept entries and `PARAMETERS` labels, never copied from the model. Without configuration the status is `'unavailable'`; with an unusable reply it is `'unparseable'`.

### Pipeline diagram and ghost loop

`PipelineDiagram` draws three boxes (Backlog, Review, Merged) and arrows with the flow rates `START` and `MERGE`, plus a curved arrow from Merged back to Backlog labelled Ghost work, which holds the `GHOST` Level and the `REWK` rate. Each number is a `SourceTag`ged value read with `readAt` from the baseline at the selected week.

`ghostPlan(rate, week, laneWidth)` is pure: it returns `n = round(rate * GHOSTS_PER_PR_WEEK)` ghosts with a fixed index-based phase along the loop path, so the picture is reproducible and uses no randomness. `GhostLoop` draws one lane for each run and moves each ghost along the SVG path with CSS offset animation; a play/pause button and a week scrubber control it. Under `prefers-reduced-motion` the ghosts are drawn static at their phases and the scrubber is the only control that changes them. The lane shows the count and the `REWK` value with its tag in text, so nothing depends on the motion.

### Judge mode

```ts
interface JudgeStep { id: 'twin' | 'backtest' | 'agents40' | 'gate'; title: string; text: string; preset: string | null; focus: 'pipeline' | 'calibration' | 'results' | 'ghosts' }
```

`/?judge=1[&repo=owner/name][&step=1..4]` shows the same screens as the normal flow, driven by the step: step 1 the twin view with the baseline; step 2 the calibration card, opened and focused, whatever the verdict; step 3 the "Agents write 40%" preset with results; step 4 the "plus a test gate" preset, ending on the ghost comparison with three lanes: today, 40% agents, and 40% plus the gate. `Next` and `Back` change `step` in the URL with `replaceState`. The path makes no network request except the static files; the explanation at step 4 is the template unless AI is available, in which case the AI text replaces it when it arrives.

## Data Models

```ts
interface TwinRepo {
  repo: string;                       // "owner/name"
  asOf: string; windowStart: string;
  prCount: number;                    // records in the Snapshot
  agentPrCount: number;               // lower bound
  agentShare: number;                 // agentPrCount / prCount, from the Snapshot
  reworkPrCount: number;
  calibration: Calibration;           // the Calibration_File as twin-core defines it
  presets: PresetDef[];               // label + resolved override set
}

interface TwinData {
  engineVersion: number;
  modelText: string;                  // engine/models/delivery.dyn
  parameters: ParameterSpec[];        // PARAMETERS
  repos: TwinRepo[];                  // code-unit order
}

interface ParameterSpec { name: 'AGSHR' | 'REVIEWERS' | 'PRCAP' | 'TESTGATE'; label: string; min: number; max: number; step: number; integer: boolean }
interface PresetDef { id: string; label: string; overrides: Record<string, number> }
```

Counts on the landing page and in the calibration card come from the Snapshot and carry the label "from the snapshot of `<asOf>`". Every model value comes from a `RunResult` and carries its `SourceTag`. `RunResult`, `Calibration` and the `compare` rows are twin-core and engine types, used as they are.

## Correctness Properties

Each property is one fast-check test with `numRuns: 100` or more, tagged `// Feature: twin-app, Property N: <title>`.

### Property 1: The template always passes the validator
*For any* generated fact list (1 to 25 facts, any variable, value, unit and week), `validateExplanation(renderTemplate(facts, ctx), facts, horizon)` is `ok`, and the template has 3 to 5 sentences. **Validates: Requirements 5.3, 5.5**

### Property 2: A number that is not a fact is rejected
*For any* generated fact list and any number token whose text is not the `display` of the fact it is cited with, replacing one number of a valid template with that token makes the validator fail; and a number with no marker fails. **Validates: Requirements 5.4, 5.5**

### Property 3: Interpret keeps only valid overrides
*For any* generated model reply (arbitrary JSON objects with arbitrary names, strings, negatives, huge values, `NaN`-like strings and nesting), the `overrides` of the `handleInterpret` result contain only names in `PARAMETERS`, with finite values inside their range and whole values for integer constants; everything dropped is in `rejected`. **Validates: Requirements 6.1, 6.4**

### Property 4: Ghost count is proportional to the rework flow
*For any* rates `a ≤ b` in 0 to 200, `ghostPlan(a).length ≤ ghostPlan(b).length`, the count equals `round(rate * scale)`, and two calls with the same arguments return equal plans. **Validates: Requirements 4.5**

### Property 5: Same controls, same runs; no overrides is the baseline
*For any* generated override set inside the ranges, two calls of `runScenario` on the recorded twin return equal Run_Results with equal Run_IDs, and an empty override set, or one that sets each constant to its calibrated value, returns a scenario whose Run_ID equals the baseline's. **Validates: Requirements 3.3**

## Error Handling

| Situation | Behavior |
|---|---|
| No repository, stale `engineVersion` or mismatched `snapshotHash` at build time | The build fails and names the file and the two values |
| A repository's verdict is `does-not` | The app shows it with the same weight as a pass: the calibration card and the results header say "the twin did not beat a naive forecast on the last 13 weeks", and the explanation's closing sentence says so |
| Override outside its range in the UI or in a reply | Rejected before a run; the control keeps its last valid value and the message names the constant |
| Engine `Run_Error` in the browser | The results area shows the error code and message from the engine and keeps the last good results |
| `/api` not reachable, 404 (static host), 5xx, or a timeout of 8 s | `api-client` returns `unavailable`; the what-if box shows its no-AI notice and the explanation stays templated; nothing else changes |
| LLM unconfigured, erroring or timed out | `interpret` returns `unavailable`; `explain` returns the template with the reason |
| LLM reply not JSON, or an explanation that fails validation | `interpret` returns `unparseable`; `explain` returns the template with the failed rule |
| Spelled-out number not on the deny list ("one in five") | Not detected. The prompt forbids it and the facts hold no such number, so the risk is an unfaithful phrase, not a false value; the closing sentence and the citations stay visible |
| Request body over 4 KB or `text` over 300 characters | 413 and 400 with a short message; the function reads no more of the body |
| A key or token | Read only from the function's environment, never returned, never logged; function logs hold no request text |

## Testing Strategy

- Vitest through the root config, fast-check 4.10.2, tests next to their modules. The `web` project runs in `jsdom` with `@testing-library/react`; the Playwright specs live in `web/e2e/` and are not part of `npm test`, so `npm run verify` stays fast.
- **Recorded data only.** Component, parity and plugin tests use the recorded Snapshot and Calibration_File that twin-core's scenario tests use under `ingest/test-data/` (task 1 confirms the file names). No test reads `data/repos/`, so a refresh of the three real repositories cannot break `verify`. Only the final task builds against `data/repos/`.
- **Parity.** `run-scenario.parity.test.ts` calls twin-core's `simulate` on the recorded data and `runScenario` with the same overrides, for the four presets and for no overrides, and asserts the same Run_IDs and equal Run_Results; it also compares the delta rows with `compare`.
- **Plugin.** Tests with temporary directories: one repository passes; no repository, a stale `engineVersion` and a wrong `snapshotHash` each fail and name the file; the output holds no PR records.
- **API.** `handleInterpret` and `handleExplain` run with an injected environment and HTTP function: unconfigured, timeout, non-JSON, injected number, valid reply, oversized body. A test greps the handler responses for the key string and finds none.
- **Components.** Guided path: `Next` four times moves through the four steps, applies the two presets, ends on three ghost lanes, with `fetch` stubbed to fail. Explanation fallback: with `fetch` failing, and with a reply carrying an invented number, the template is shown and labelled. The calibration card renders a `does-not` verdict, a pooled flag and a `null` MAPE in words. Charts have a table for each chart.
- **Ghosts and reduced motion.** `ghostPlan` is tested as Property 4; `GhostLoop` with `matchMedia('(prefers-reduced-motion: reduce)')` mocked draws no animation class.
- **Smoke and accessibility.** `judge.spec.ts` opens `/?judge=1` on the preview server with no `LLM_*` variables, clicks `Next` three times, asserts the ghost lanes and the verdict text on the way, and asserts from the request log that no request went anywhere but the same origin (1.4, 7.3). `a11y.spec.ts` runs axe on the landing, twin, results and each judge step at 1280 px and at 375 px and fails on any serious or critical violation; both read the production build.
- **Task order that keeps Verify green.** Each task adds code with its tests and leaves earlier tests untouched. Task 1 adds the dependencies and the plugin first, with `App` rendering a placeholder from the data prop, so `typecheck` and `test` pass before any screen exists.
