# Implementation Plan: resurrection-ui

## Overview

These tasks build the two screens in `web/`, the function `api/twin` and the small `ingest` changes that design.md describes: 13 top-level tasks, in order. Each top-level task ends with `npm run typecheck` and `npm test` green; task 13 also runs `npm run verify`, `npm run e2e` and `npm run build`. Tests use the recorded data under `ingest/test-data/` and injected fakes, never the network, never `engine/fixtures/`, and never `data/repos/` except in task 13. Each subtask adds its code together with the tests that show its criteria. Tags: **[hard]** is the scrub chip, the what-if and cross highlight wiring, the hero, the function and judge mode; **[routine]** is everything else.

Order: 1 and 2 are the base. 3 to 8 build the workspace; 9 builds the start screen; 10 and 11 add the any-repo path; 12 rewrites judge mode; 13 closes with the browser tests. Task 10 does not depend on 3 to 9 and may run earlier; task 11 needs 8 and 9.

## Rules

- Do not change `engine/` and do not change `engine/models/delivery.dyn` (the engine semantics version stays as it is). Do not change `calibrate`, `verdictOf` or any constant of the calibration. Changes to `ingest/` are limited to the two in task 1 (a new exported `summarizeRepo` and an optional `pageSizes` in `fetchRepo`), with no change of behavior for existing callers; say so in `docs/kiro/log.md`.
- Never edit, create, stage or commit anything under `engine/fixtures/`, and never edit anything under `data/repos/` by hand.
- Every number on screen is an engine value, a Calibration_File value or a Snapshot count, or a value the user typed or scrubbed into a Lever. The UI computes no number of its own apart from unit scaling and rounding by `format.ts`.
- Never print, log, return or commit a key. `GITHUB_TOKEN` is read only in `api/twin.ts` and passed down; `LLM_*` only in `api/_lib/llm.ts`. `.env.example` already lists `GITHUB_TOKEN`; keep it.
- The browser makes no request outside its origin. Do not add a font link or a CDN script.
- Do not run git commands unless the task says so. Windows dev machine: write every file with `\n` line endings, sort only with an explicit comparator, and give commands for PowerShell.
- Keep files at about 300 lines or fewer. Remove a component and its CSS in the task that replaces it, so that nothing unused stays.
- Confirm the version of each new dependency with `npm view` when the task starts. None is expected.
- Run the default `vitest run` with `--maxWorkers=4` if the machine is loaded (see `docs/kiro/log.md`); never loosen a test to make it pass.

## Tasks

- [x] 1. Lay the base: shared summary, page-size option, router and tokens [routine]
  - Design: "Module layout", "Router", "Decisions" (summary, page size, fonts, colour).
  - _Requirements: 2.3, 3.1, 3.11, 7.1, 8.3_
  - [x] 1.1 Extract `summarizeRepo` and add `pageSizes`
    - `ingest/src/summary.ts` with `summarizeRepo(snapshot, calibration)` and the `RepoSummary` and `PresetDef` types, exported from `ingest/src/index.ts`. Change `web/vite/build-twin-data.ts` to call it and make `web/src/data/types.ts` alias `TwinRepo = RepoSummary`. Add `FetchOptions.pageSizes` (default `PAGE_SIZES`) to `fetchRepo`.
    - Tests: the recorded repository gives the same `TwinData` JSON as before the change (compare with a copy of the old function in the test); `pageSizes: [100, 50]` makes the first request ask for 100 and a 502 falls back to 50; the default is unchanged.
    - _Requirements: 3.1, 3.11_
  - [x] 1.2 Router and design tokens
    - `router.ts` as the design states (`start`, `twin` with `view`, `judge` with five steps), `parseRepoInput` in `web/src/start/parse-repo-input.ts`, and Property 5. Add the tokens of the mockups to `web/src/styles/` (type-letter colours, ghost orange, surfaces) with a test that computes the contrast of every text token against its surface and requires 4.5:1.
    - Tests: every address form round-trips through `parseLocation` and `hrefOf`; `?view=trust`; a valid unknown `owner/name` is a twin location; a malformed one is not.
    - _Requirements: 2.3, 7.1, 8.3_

- [x] 2. Fix the calibration row and move the verdict [routine]
  - Design: "Trust".
  - _Requirements: 7.4, 7.5, 7.6_
  - [x] 2.1 Replace `beats` with `compareErrors`
    - In `describe-calibration.ts` replace `beatsNaive` by `compareErrors` and add the column "Twin against naive"; in `CalibrationCard.tsx` print only what it returns and remove "better than naive" and "worse than naive" from the error cell. Reproduce the bug first with a test on the grafana/grafana numbers (134.1% and 138.4%) that fails on the old card text, then make it pass: "twin 134.1%, naive 138.4%: lower, but both above 100%".
    - Tests: Property 4; null, equal, higher and lower cases; the card for the recorded calibration; `verdictOf` is untouched and a test shows the card does not recompute it.
    - _Requirements: 7.4, 7.5, 7.6_

- [ ] 3. Model the program: deck, card map, footnote numbering [routine]
  - Design: "Program deck", "Suggests and footnotes".
  - _Requirements: 4.1, 4.2, 4.7, 4.8, 5.1, 6.5_
  - [ ] 3.1 `deck.ts` and `card-map.ts`
    - `deckOf` from the parsed statements and source lines (type letter, equation from column 7, margin note, Lever, `inDeck`), the 72-column continuation of `ARRTAB`, `diffCards`, `ELEMENT_OF_CARD`, `cardOfVariable`, the Deck list.
    - Tests on the real `delivery.dyn` text: the deck has the cards of the file in order with their line numbers and shows no text the file does not hold; `ARRTAB` continues and nothing is cut; every Deck name and every Element id exists in the checked model; `diffCards` for the four Levers; Property 2 (calibrated values give an empty diff and the Baseline Run_ID).
    - _Requirements: 4.1, 4.2, 4.7, 4.8, 5.1_
  - [ ] 3.2 `footnotes.ts`
    - `numberCitations(parts)` with `cardOfVariable`, as the design states. Tests: Property 3; a calibration Fact names "calibration file"; a repeated Fact repeats its number; text with no citation gives no notes.
    - _Requirements: 6.5_

- [ ] 4. Build the scrub chip [hard]
  - Design: "Scrub chip". Property 1.
  - _Requirements: 4.3, 4.4, 4.5_
  - [ ] 4.1 Pure stepping, dragging and parsing
    - `twin/scrub.ts` (`stepValue`, `dragValue`, `parseTyped`) over `PARAMETERS`. Tests: Property 1 over all four Levers; `TESTGATE` toggles; a typed `7` for `AGSHR` is refused, not clamped; `REVIEWERS` is whole.
    - _Requirements: 4.4_
  - [ ] 4.2 `ScrubChip` component
    - Role `spinbutton`, name, `aria-value*`, keyboard (arrows, Page, Home, End, Space for the gate), pointer drag with capture, Enter or double click to type, Escape to cancel, error text with `aria-invalid`. Tests with Testing Library: each key; a drag across 40 px gives five steps; a typed invalid value shows the message and leaves the value; the chip is the only text input in the editor.
    - _Requirements: 4.3, 4.4, 4.5_

- [ ] 5. Assemble the editor and the what-if bar [hard]
  - Design: "Program deck", "What-if bar".
  - _Requirements: 4.1, 4.3, 4.6, 4.7, 4.8, 6.1, 6.2, 6.3, 6.4_
  - [ ] 5.1 `ProgramEditor` and `CardRow`
    - Gutter badges with the letter, ruler 1 to 72 (hidden below 640 px), card text with chips in the Lever cards, margin notes, the struck-through baseline card and "you changed this" or "rewritten by your what-if", "Show all 52 cards" (the count from the deck), the count line "N cards, 4 you can change". Region labelled and scrollable by keyboard.
    - Tests: badges and letters; the ruler; a chip change calls `onChange` and the diff appears; reset removes it; the model text passed to the engine is the same string in every run, so two runs that differ only in overrides share a model hash.
    - _Requirements: 4.1, 4.3, 4.6, 4.7, 4.8_
  - [ ] 5.2 `WhatIfBar` and `preset-sentence.ts`
    - AI path through `postInterpret` and `applyOverrides`; the no-AI path with the four sentence buttons and `matchPresetSentence`; the result line with each rewritten card and each rejected change; "view cards" moves focus to the first changed card; `ai === null` disabled.
    - Tests: with a fake interpret reply the chips move and the line lists the cards; without AI a preset sentence (with different case, blanks and a final `?`) applies its preset, another sentence is refused and `fetch` is never called; a rejected override shows its reason.
    - _Requirements: 6.2, 6.3, 6.4_

- [ ] 6. Draw the workspace's right column [hard]
  - Design: "Diagram, chart, tiles, probes".
  - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7_
  - [ ] 6.1 `StockFlow` with ghosts and cross highlight
    - One SVG drawn from the Element list, values from `readAt` and `readWeekMean`, tooltips and screen-reader text with short Run_IDs, ghosts through `ghostPlan` (scenario full, baseline quieter), focusable Elements, the `Active` context shared with the editor. Modes `hero` and `scenario`.
    - Tests: every Element names a variable the checked model has; focus on a card highlights its Element and the reverse; the ghost count equals `ghostPlan` of the run's `REWK` mean; under reduced motion the ghosts carry no animation class; the highlight is an outline (a class that sets `outline`), not only a colour.
    - _Requirements: 5.1, 5.2, 5.3, 5.7_
  - [ ] 6.2 Chart toggle, tiles and probes
    - `ReviewChart` (REVQ with "Modern | 1959 line printer", the Printout unchanged), `ResultTiles` with the third run for the gate, `LiveProbes` with `Sparkline` and its text alternative. Export `Plots` from `LinePrinter.tsx` without its open/close button.
    - Tests: the printer view equals `linePrint` of the two plotted runs; the ghost tile's third run has the other gate value and its own Run_ID; tile values equal `readAt` of the runs; sparkline text names the first and last values; lead time is shown in weeks.
    - _Requirements: 5.4, 5.5, 5.6, 5.7_

- [ ] 7. Write the explanation panel [routine]
  - Design: "Suggests and footnotes".
  - _Requirements: 6.5, 6.6_
  - [ ] 7.1 `Suggests` with footnotes
    - Replace the chip rendering of `ExplanationPanel` by superscript numbers and the footnote column; keep the validator, the template, the AI note and the label of which text it is. Focus or hover of a note highlights its card. Text width at most about 70 characters (`max-inline-size: 70ch`).
    - Tests: the existing `ExplanationPanel` tests, adapted (the template still passes the validator; a model text that fails it is replaced by the template); numbered notes name cards; the text never contains "will happen"; footnote focus sets `Active` to its card.
    - _Requirements: 6.5, 6.6_

- [ ] 8. Put the workspace together [routine]
  - Design: "Twin workspace", "Trust".
  - _Requirements: 6.1, 7.1, 7.2, 7.3, 7.4, 8.4_
  - [ ] 8.1 `TwinWorkspace`, `Tabs`, `TrustPanel`, `SlimNote`
    - The layout and state of the design, opening on `agents-40-test-gate`, the tabs pattern with `?view=`, the Trust tab with the "what the twin is for" sentence first and the calibration card, the slim note on the Scenario tab, one column below 960 px in the order of the design. `App` renders it for `twin` locations. Remove `TwinView`, `TwinHeader`, `PipelinePanel`, `PipelineDiagram`, `ScenarioWorkspace`, `ScenarioLab`, `AskBox`, `ResultsPanel`, `DeltaTable` and their CSS and tests, once nothing else imports them.
    - Tests: the workspace opens with a non-zero change in the tiles on all recorded repositories; Left/Right/Home/End on the tabs; the verdict text appears only in the slim note and on the Trust tab; the Trust tab starts with the purpose sentence; a chip change updates tiles, probes and explanation together.
    - _Requirements: 6.1, 7.1, 7.2, 7.3, 7.4_

- [ ] 9. Build the start screen [hard]
  - Design: "Start screen".
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 2.1, 2.2, 2.3, 2.4_
  - [ ] 9.1 `era.ts`, `token-lines.ts`, `CardStack`, `Hero`
    - Pure era weights and token lines first, then the card stack from `deckOf` lines, the Printout sheet from the build-time `hero` plot, `LiveDiagram` (`StockFlow` in hero mode) with real week 0 and week 13 values, the slider with `aria-valuetext`, the intro movement, reduced motion.
    - Tests: `eraStage` at 1959, 1990 and 2026; every card line shown is a line of the file; the stock values equal `readAt` of the hero baseline; every token line joins a token in a shown card to an Element that exists; the slider changes `data-era` by keyboard; with reduced motion the slider starts at 2026, no intro runs and the dash animation class is absent; ghost count equals `ghostPlan`.
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 1.6, 1.7_
  - [ ] 9.2 `RepoEntry` and `StartScreen`
    - The three cards (no verdict), the input with its validation message, the preloaded-name shortcut, the storage note; replace `Landing` and its test; the Hero is directly followed by the entry.
    - Tests: the order of sections; a card click navigates once; the input accepts `org/repo` and a GitHub URL, refuses junk with no request; `GRAFANA/Grafana` opens the preloaded twin with no request; no verdict words on the start screen.
    - _Requirements: 1.1, 2.1, 2.2, 2.3, 2.4_

- [ ] 10. Write the function `api/twin` [hard]
  - Design: "`api/twin`", Properties 6 and 7.
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 3.11_
  - [ ] 10.1 Errors, preflight, throttle, cache, pool
    - `errors.ts` with the table, `preflight.ts` (two REST calls, status mapping, no token in any message), `throttle.ts`, `cache.ts` (day key, 10 minutes for the three refusals, temporary page folder), `pool.ts` (read the three Snapshots once, injectable). `api/_lib/shared/twin-reply.ts` with the reply types, `LIMITS` and `isTwinReply`.
    - Tests: each status of the REST calls maps to its code; over the cap gives `too-busy` with GitHub's count and no page request; under 100 gives `too-few`; the throttle allows 6 and refuses the 7th, and cache hits do not count; `isTwinReply` rejects a wrong engine version, a missing field and a non-finite constant.
    - _Requirements: 3.3, 3.4, 3.5, 3.6, 3.10_
  - [ ] 10.2 `handleTwin` and `api/twin.ts`
    - The flow of the design with `boundedHttp` and `boundedSleep`, `buildSnapshot`, the 20-merged check, `calibrate` with the pool, `summarizeRepo`, `canonicalJson`, the headers. Add `functions["api/twin.ts"]` to `vercel.json` (`maxDuration` 60, `includeFiles` `data/repos/*.json`), update `vercel-config.test.ts` for it, and add the function to the `api` build. Confirm the Hobby limit and `includeFiles` in the Vercel docs and note both in `docs/kiro/log.md`.
    - Tests with the recorded pages: the whole path gives a summary that passes `isTwinReply` and whose twin runs in `runScenario`; a 429 whose `retry-after` does not fit gives `rate-limited` at once with no sleep; a clock past the deadline gives `timeout` and keeps the fetched pages, and a retry reads them without a request; a missing token gives `unavailable`; Property 6 (generated records) and Property 7 (cold and warm bytes); no reply or log line contains the token; the pasted repo's calibration lists the pooled multipliers.
    - Measure once by hand, with a real token, one repository near 3,000 PRs and note the page time and the total in `docs/kiro/log.md`; lower `maxPrs` if a Lookup takes over 40 s. Do not commit the token or the cache.
    - _Requirements: 3.1, 3.2, 3.4, 3.7, 3.8, 3.9, 3.11_

- [ ] 11. Connect the any-repo path in the app [routine]
  - Design: "Browser side".
  - _Requirements: 2.5, 2.6, 8.3_
  - [ ] 11.1 `useLookup`, the wait view and the error views
    - `use-lookup.ts` (fetch, 58 s abort, `isTwinReply`, elapsed seconds, cancel), the wait view and the error view with the table's messages, retry where allowed and the three repos for every code; `App` starts a Lookup for a valid unknown address and renders the workspace on success; cancel returns to the start screen with the input kept.
    - Tests with `fetch` stubbed: success opens the workspace for the returned summary; each of the ten codes shows its message and the three repo links; a malformed reply shows `failed`; Cancel aborts the request; elapsed seconds count and no percentage is shown; a repeated address does not repeat the request while the first is open.
    - _Requirements: 2.5, 2.6_

- [ ] 12. Rewrite judge mode [hard]
  - Design: "Judge mode".
  - _Requirements: 8.1, 8.2, 8.3, 8.5_
  - [ ] 12.1 Five steps over the two screens
    - `judge/steps.ts` with five steps and at most two sentences each, `JudgeMode` as the controller, the steps' effects (era year, open twin, ask the sentence through the same code path as typing, focus the ghost tile), the sticky guide offset and the focus moves kept, `JUDGE_STEPS = 5`. Update `router.ts` tests, `judge/steps.test.ts` and `JudgeOffset.test.tsx`.
    - Tests: five steps in order with titles and at most two sentences; step 4 shows the result line and rewritten cards and no request is made; step 5 shows the ghost tile with and without the gate; the whole path with `fetch` failing makes no call; the step is in the address and Back leaves the tour; reduced motion keeps ghosts still.
    - _Requirements: 8.1, 8.2, 8.5_

- [ ] 13. Browser tests, accessibility and the full run [routine]
  - Design: "Testing Strategy".
  - _Requirements: 8.3, 8.4, 8.5, 8.6_
  - [ ] 13.1 Update and add the Playwright specs
    - Update `a11y`, `overflow`, `judge` and `judge-offset` for the new screens; add `start.spec.ts`, `workspace.spec.ts` and `any-repo.spec.ts` as the design lists, with `/api/twin` answered by `page.route` from a recorded summary. axe at 1280 and 375 on: start, scenario, trust, the wait state, one error state, and each judge step. A listener fails any request outside the origin.
    - _Requirements: 8.3, 8.4, 8.5_
  - [ ] 13.2 Run everything and record it
    - `npm run verify`, `npm run build`, `npm run e2e` (and `npm run a11y`) against the real `data/repos/`; fix what fails in the code, never by loosening a test or a fixture. Look at the two screens at 1280 and 375 in the browser against the two PNGs in `docs/design/` and note any difference in `docs/kiro/log.md`. Add the entry for this spec to `docs/kiro/log.md` (the two `ingest` changes, the Vercel notes, the measurement of task 10.2, the judge review findings and where each is fixed).
    - _Requirements: 8.6_

## Notes

- Properties 1 to 7 are tagged `// Feature: resurrection-ui, Property N: <title>` in the test that proves them, with at least 100 cases.
- A repository with a `does-not` verdict stays in the app and is shown as it is, now on the Trust tab and in the slim note; no task hides it or changes a constant.
- Out of scope: private repositories, accounts, saving a scenario, a horizon other than 13 weeks, a parser for free-text what-ifs without AI, streaming progress, and any change to the engine or the calibration.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "2.1", "10.1"] },
    { "id": 2, "tasks": ["3.1", "4.1", "10.2"] },
    { "id": 3, "tasks": ["3.2", "4.2"] },
    { "id": 4, "tasks": ["5.1", "6.1"] },
    { "id": 5, "tasks": ["5.2", "6.2", "7.1"] },
    { "id": 6, "tasks": ["8.1"] },
    { "id": 7, "tasks": ["9.1"] },
    { "id": 8, "tasks": ["9.2"] },
    { "id": 9, "tasks": ["11.1"] },
    { "id": 10, "tasks": ["12.1"] },
    { "id": 11, "tasks": ["13.1"] },
    { "id": 12, "tasks": ["13.2"] }
  ]
}
```
