# Implementation Plan: twin-app

## Overview

These tasks build the app in `web/` and the two functions in `api/` as design.md describes: 9 top-level tasks, in order. Each top-level task ends with `npm run verify` green. Tests use the recorded Snapshot and Calibration_File of twin-core under `ingest/test-data/`, never `data/repos/`, never the network and never `engine/fixtures/`. Each subtask adds its code together with the tests that show its criteria. Tags: **[hard]** is the explanation-number validation, the ghost-work animation and judge mode; **[routine]** is everything else.

## Rules

- Do not change `engine/`. Do not change `ingest/` or `mcp/` except to add an export or a package subpath that the app needs, with no change of behavior, and say so in `docs/kiro/log.md`. If the engine or twin-core seems wrong, stop and report it.
- Never edit, create, stage or commit anything under `engine/fixtures/`, and never edit anything under `data/repos/` by hand.
- Every number on screen is an engine value, a Calibration_File value or a Snapshot count. The UI never computes a number of its own, apart from the unit scaling and rounding that `display` states.
- Never print, log or commit a key. Read `LLM_*` only in `api/_lib/llm.ts`.
- Do not run git commands unless the task says so. Windows dev machine: write every file with `\n` line endings, sort only with an explicit comparator, and give commands for PowerShell.
- Confirm the version of each new dependency with `npm view` when the task starts, and note it in the task's log line.

## Tasks

- [x] 1. Set up the app workspace, the build data and the Vercel config [routine]
  - Design: "Decisions the brief left open", "Build-time data", "Data Models".
  - _Requirements: 1.1, 6.4, 8.5_
  - [x] 1.1 Prepare the workspaces
    - Add to `web/`: `react`, `react-dom`, `vite`, `@vitejs/plugin-react`, `jsdom`, `@testing-library/react`, `@types/react`, `@types/react-dom`. Give `web/` a `tsconfig` with `jsx: react-jsx` and `lib` that includes `DOM`, a `vite.config.ts`, and a `vitest.config.ts` with `environment: 'jsdom'` and `include: ['src/**/*.test.{ts,tsx}']` (Playwright specs are not included). Keep the root `vitest.config.ts` project list working.
    - In `api/`: move the placeholder `src/index.ts` and its test to `_lib/`, set the `tsconfig` to include `_lib` and the handler files, and add package `exports` for `./shared/*`. Confirm in the Vercel docs that files under a `_`-prefixed folder are not deployed as functions and note it in `docs/kiro/log.md`.
    - Prove the toolchain once: a `web` test renders a component that imports `run` from `@reality-twin/engine` and `linePrint`, and the Vite build bundles it. Check that the pure `compare` module of twin-core can be imported in the browser build without a Node built-in; if it cannot, record the fallback of the design.
    - _Requirements: 1.1_
  - [x] 1.2 Write the plugin and the shared parameter list
    - `web/vite/twin-data-plugin.ts` and `data/types.ts`, `data/virtual.d.ts` as the design states, with `main.tsx` mounting a placeholder `App` that takes `TwinData` as a prop.
    - `api/_lib/shared/parameters.ts`: `PARAMETERS` for `AGSHR`, `REVIEWERS`, `PRCAP`, `TESTGATE`.
    - Tests with temporary directories and the recorded data: one repository passes and the output holds counts and no PR records; no repository, a stale `engineVersion` and a wrong `snapshotHash` each fail and name the file; the presets are resolved for the repository (`REVIEWERS` calibrated plus 1); `PARAMETERS` equals twin-core's scenario ranges and names only constants that `listGivenConstants` reports for `delivery.dyn`.
    - _Requirements: 1.1, 6.4_
  - [x] 1.3 Add the root build and `vercel.json`
    - Root script `"build": "tsc -b && npm run build -w web"` (and `web` `build` runs `vite build`), a `vercel.json` with the root build command, `web/dist` as the output, the rewrite of every path that is not under `/api/` to `/index.html`, and no other function settings. Check that `.env.example` lists `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_MODEL`.
    - A test reads `vercel.json` and asserts the rewrite and the output directory. Do not run the full build here, since `data/repos/` is generated in twin-core task 7; task 9 does.
    - _Requirements: 8.5_

- [x] 2. Run scenarios in the browser [routine]
  - Design: "Browser simulation", Property 5.
  - _Requirements: 3.3, 3.4_
  - [x] 2.1 Implement `runScenario` and `readAt`
    - `twin/run-scenario.ts` and `twin/read-run.ts` as the design states: constants from the Calibration_File, the forecast start state, `USEARR=0`, overrides checked against `PARAMETERS` before any run, `length` set to the weeks. Tests: a Baseline and a Scenario each with a Run_ID; `AGSHR=0.4` differs from the Baseline; an unknown name, `AGSHR=1.5` and `TESTGATE=0.5` throw naming the constant; `readAt` throws for a missing variable and a week that is not a step.
    - _Requirements: 3.3_
  - [x] 2.2 Prove it matches twin-core and write Property 5
    - `run-scenario.parity.test.ts`: for the four presets and for no overrides on the recorded repository, `runScenario` and twin-core's `simulate` give the same Run_IDs and equal Run_Results, and the delta rows equal those of `compare`. Write Property 5 (equal Run_IDs on repeat; no overrides, or every constant at its calibrated value, equals the Baseline).
    - _Requirements: 3.3, 3.4_

- [x] 3. Build the facts, the template explanation and the number validator [hard]
  - Design: "Facts and the explanation", Properties 1 and 2.
  - _Requirements: 5.2, 5.4, 5.5, 5.6_
  - [x] 3.1 Implement facts and the template
    - `twin/facts.ts` (`buildFacts`) and `api/_lib/shared/explanation.ts` (`Fact`, `renderTemplate`, `expandCitations`) as the design states. The template has the five sentences, ends on the verdict and holdout error, and handles a `null` MAPE (that fact is left out and the sentence says "not measurable"). Tests: each fact's `value` equals `readAt` or the Calibration_File value it names; `display` follows the rule of the design; a `does-not` verdict is stated as such in the closing sentence.
    - _Requirements: 5.2, 5.6_
  - [x] 3.2 Implement the validator and write Properties 1 and 2
    - `validateExplanation` with the four rules of the design. Examples: a right number with a wrong marker, a number with no marker, a marker for a missing fact, `week 8` and `13 weeks` as allowed structural numbers, "double" and "two" rejected, 2 and 6 sentences rejected, a decimal point not counted as a sentence end. Write Property 1 and Property 2.
    - _Requirements: 5.4, 5.5_

- [x] 4. Implement `api/interpret` and `api/explain` [routine]
  - Design: "`api/explain`", "`api/interpret`", Property 3, "Error Handling".
  - _Requirements: 1.4, 5.3, 5.4, 6.1, 6.2, 6.3, 6.4_
  - [x] 4.1 Implement the LLM client and `interpret`
    - `api/_lib/llm.ts` (one chat-completions POST, 8 s timeout, injected HTTP function and environment), `api/_lib/interpret.ts` and `api/interpret.ts` (`GET` and `POST`). Tests: unconfigured gives `{ ai: false }` and `unavailable`; a timeout, an error status and a reply with no JSON give `unavailable` or `unparseable` with status 200; a valid reply gives overrides and a handler-built `understood`; an unknown name, `AGSHR=1.5` and `TESTGATE=0.5` are rejected with the reason; a text of 301 characters and a body over 4 KB are refused. Write Property 3.
    - _Requirements: 6.1, 6.2, 6.3, 6.4_
  - [x] 4.2 Implement `explain`
    - `api/_lib/explain.ts` and `api/explain.ts`: prompt from facts only, `validateExplanation` on the reply, template fallback with `source` and `reason`. Tests: unconfigured, timeout, error, non-text reply, a reply with an invented number, a reply with a right number and a wrong marker and a valid reply give the expected `source`; no response or log line contains the key string.
    - _Requirements: 1.4, 5.3, 5.4, 6.3_

- [x] 5. Build the shell, the landing page, the twin view and the calibration card [routine]
  - Design: "Pipeline diagram and ghost loop" (the diagram), "Module layout", "Data Models".
  - _Requirements: 1.2, 1.3, 2.1, 2.2, 2.3, 2.4, 2.5, 8.1_
  - [x] 5.1 Landing, router and styles
    - `router.ts`, `App.tsx`, `Landing.tsx`, `styles.css` (dark theme, tokens, 375 px layout, visible focus, contrast-checked colours). Tests: the story sentence, the "Try the twin" button, one card for each repository with name, PRs analysed, agent share as a lower bound and the verdict in words, the preloaded-only notice, and no text input for a repository; `parseLocation` for `/`, `/twin/o/n`, `/?judge=1&repo=o/n&step=2`.
    - _Requirements: 1.2, 1.3, 8.1_
  - [x] 5.2 Twin view and the calibration card
    - `TwinView.tsx`, `PipelineDiagram.tsx` (Backlog, Review, Merged, Ghost work loop, week selector), `SourceTag.tsx`, `describe-calibration.ts`, `CalibrationCard.tsx`. Tests: values at the chosen week equal `readAt` of the Baseline and each has a Source_Tag; the card shows training, holdout and naive errors with weeks scored, a pooled constant by name, "not measurable" for `null`, the three limits of 2.4, and a `does-not` verdict at the same size as a pass.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5_

- [ ] 6. Build the scenario lab, the results and the explanation panel [routine]
  - Design: "Components and Interfaces", "Testing Strategy" (components).
  - _Requirements: 2.5, 3.1, 3.2, 3.3, 3.5, 3.6, 4.1, 4.2, 4.3, 4.6, 5.1, 5.3, 5.4_
  - [ ] 6.1 Scenario lab and the what-if box
    - `ScenarioLab.tsx` (four preset buttons, a control for each constant with calibrated value beside it, reset), `AskBox.tsx`, `api-client.ts`. Tests: each preset sets the controls and runs; a slider outside the range cannot be set; with `fetch` failing the box is replaced by the no-AI notice and the presets still work; with a stubbed `ok` reply the controls change and the understood and rejected parts are shown.
    - _Requirements: 3.1, 3.2, 3.3, 3.5, 3.6_
  - [ ] 6.2 Results, line printer and the explanation
    - `LineChart.tsx`, `ResultsPanel.tsx`, `DeltaTable.tsx`, `LinePrinter.tsx`, `ExplanationPanel.tsx`. Tests: four charts, each with a title, two Run_IDs, dashed versus solid series and a table of its plotted points; the delta table equals `compare`; the toggle shows the `linePrint` text unchanged; the results header repeats a `does-not` verdict; the explanation shows citations, labels templated text, keeps the template when `fetch` fails or when a stubbed reply carries an invented number, and re-checks a valid model reply before it shows it.
    - _Requirements: 2.5, 4.1, 4.2, 4.3, 4.6, 5.1, 5.3, 5.4_

- [ ] 7. Animate ghost work along the loop [hard]
  - Design: "Pipeline diagram and ghost loop", Property 4.
  - _Requirements: 4.4, 4.5, 8.3_
  - [ ] 7.1 Implement `ghostPlan` and Property 4
    - `twin/ghosts.ts`: pure, index-based phases, no randomness. Tests: the count equals `round(rate * scale)`, rate 0 gives no ghost, equal arguments give equal plans. Write Property 4.
    - _Requirements: 4.5_
  - [ ] 7.2 Implement `GhostLoop`
    - `components/GhostLoop.tsx`: one lane for each run (1 to 3) at one scale, ghosts drifting from Merged back to Backlog along the path, play and pause, a week selector, and the text of week, `REWK` value (with its Source_Tag) and count. Wire it into the results. Tests: the lane count follows the runs; the count at each week equals `ghostPlan`; pause stops the animation class; with `prefers-reduced-motion` mocked no animation class is set and the week selector still changes the ghosts; the controls have accessible names and work from the keyboard. Look at the animation in the dev server once, at 1280 px and 375 px, and note it in `docs/kiro/log.md`.
    - _Requirements: 4.4, 4.5, 8.3_

- [ ] 8. Add judge mode [hard]
  - Design: "Judge mode".
  - _Requirements: 7.1, 7.2, 7.3_
  - [ ] 8.1 Implement the guided path
    - `judge/steps.ts` and `JudgeGuide.tsx`: four steps with a title and at most two sentences each, `Back` and `Next`, the step indicator, `step` in the URL by `replaceState`, `repo=` honored and the first repository in code-unit order as the default, an exit control. Step 2 opens the calibration card; step 3 applies the first preset; step 4 applies the second and shows the three-lane ghost comparison.
    - _Requirements: 7.1, 7.2_
  - [ ] 8.2 Test the path with AI off
    - Component tests with `fetch` replaced by a function that fails the test if it is called for anything but a static file: `Next` four times moves through the four steps, applies the two presets, ends on three ghost lanes and shows the verdict at step 2 for a `beats-baseline` repository and for a `does-not` one; a step number in the URL opens that step; exit returns to the normal flow.
    - _Requirements: 7.1, 7.2, 7.3_

- [ ] 9. Build, smoke test and accessibility pass [routine]
  - Requires twin-core task 7 (the three repositories in `data/repos/`). If `data/repos/` is empty, stop and report.
  - _Requirements: 1.4, 7.3, 8.1, 8.2, 8.4_
  - [ ] 9.1 Build
    - Run `npm run build` at the repository root and fix what it shows. Check that `web/dist` holds the app, that no file in it contains a PR title, body or key, and that the bundle holds no more than the Twin_Data counts and Calibration_Files. Add `web/dist` to `.gitignore` if it is not there.
    - _Requirements: 1.4, 8.4_
  - [ ] 9.2 Playwright smoke test of `/?judge=1`
    - Add `@playwright/test` and `web/playwright.config.ts` (serves the production build with `vite preview`, with no `LLM_*` variables), the script `"e2e": "playwright test -c web"`, and `web/e2e/judge.spec.ts`: open `/?judge=1`, pass the four steps with `Next`, see the verdict text on step 2 and three ghost lanes at the end, and fail on any request that is not same-origin. Install the browser with `npx playwright install chromium`.
    - _Requirements: 7.3, 8.4_
  - [ ] 9.3 Accessibility pass and record
    - Add `@axe-core/playwright` and `web/e2e/a11y.spec.ts` with the script `"a11y": "playwright test -c web e2e/a11y.spec.ts"`: the WCAG 2.1 A and AA rules on the landing, twin view, results and each judge step, at 1280 px and 375 px, with no serious or critical violation; plus an assertion that the page has no sideways scroll at 375 px. Fix every violation in the app, not in the test. Run the Lighthouse accessibility category once by hand if Chrome is available. Run `npm run verify`, `npm run e2e` and `npm run a11y`, and append the three results to `docs/kiro/log.md`.
    - _Requirements: 8.1, 8.2_

## Notes

- No task is optional. The five properties are those of the requirements; each test calls `fc.assert(fc.property(...), { numRuns: 100 })` or more and starts with `// Feature: twin-app, Property N: <title>`.
- The task-gate hook runs `npm run verify` after every task and subtask and times out after 300 seconds. Playwright runs are outside `verify`; keep the property-test inputs small, since `runScenario` runs the engine.
- Every one of the 38 criteria is cited by at least one task: 1.1 (task 1); 1.2, 1.3 (5); 1.4 (4, 9); 2.1 to 2.5 (5, 6); 3.1 to 3.6 (2, 6); 4.1 to 4.3 and 4.6 (6); 4.4, 4.5 (7); 5.1 to 5.6 (3, 4, 6); 6.1, 6.2, 6.3 (4); 6.4 (1, 4); 7.1, 7.2 (8); 7.3 (8, 9); 8.1 (5, 9); 8.2 (9); 8.3 (7); 8.4 (9); 8.5 (1).
- A repository with a `does-not` verdict stays in the app and is shown as it is; no task hides it or changes a constant.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3"] },
    { "id": 3, "tasks": ["2.1"] },
    { "id": 4, "tasks": ["2.2"] },
    { "id": 5, "tasks": ["3.1"] },
    { "id": 6, "tasks": ["3.2"] },
    { "id": 7, "tasks": ["4.1"] },
    { "id": 8, "tasks": ["4.2"] },
    { "id": 9, "tasks": ["5.1"] },
    { "id": 10, "tasks": ["5.2"] },
    { "id": 11, "tasks": ["6.1"] },
    { "id": 12, "tasks": ["6.2"] },
    { "id": 13, "tasks": ["7.1"] },
    { "id": 14, "tasks": ["7.2"] },
    { "id": 15, "tasks": ["8.1"] },
    { "id": 16, "tasks": ["8.2"] },
    { "id": 17, "tasks": ["9.1"] },
    { "id": 18, "tasks": ["9.2"] },
    { "id": 19, "tasks": ["9.3"] }
  ]
}
```
