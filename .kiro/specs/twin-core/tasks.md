# Implementation Plan: twin-core

## Overview

These tasks build `ingest/`, `mcp/` and `engine/models/delivery.dyn` as design.md describes: 7 top-level tasks, in order. Each top-level task ends with `npm run verify` green. Tests that need GitHub data use recorded data under `ingest/test-data/`, never the network and never `engine/fixtures/`. Each subtask adds its code together with the tests that show its criteria. Tags: **[hard]** is model design or calibration and backtest work; **[routine]** is everything else.

## Rules

- Do not change `engine/` except to add `engine/models/delivery.dyn`. If the engine seems wrong, stop and report it.
- Never edit, create, stage or commit anything under `engine/fixtures/`, and never edit anything under `data/repos/` by hand; regenerate it with the commands.
- Never tune a constant, a grid, a window or a weight after seeing holdout error.
- Never print or commit `GITHUB_TOKEN`.
- Windows dev machine: write every file with `\n` line endings, sort only with an explicit comparator, and give commands for PowerShell.

## Tasks

- [x] 1. Set up `ingest/` and implement `fetchRepo` [routine]
  - Design: "Decisions the brief left open", "Fetch (`github/`)", "Testing Strategy".
  - _Requirements: 1.1, 1.2, 1.3, 1.4_
  - [x] 1.1 Prepare the workspace
    - Give `ingest/` a `tsconfig` for library files and one for tests and scripts, as `engine/` has, and reference both from the root `tsconfig.json`; add `@reality-twin/engine` as a dependency; add `ingest/.cache/` to `.gitignore`.
    - Write `ingest/src/config.ts` (default agent accounts `Copilot` and `devin-ai-integration[bot]`, default footer list, cache directory).
    - Prove the toolchain once: a test imports `run` from `@reality-twin/engine` and runs `engine/models/workforce-inventory.dyn`; a one-line script run with `node` does the same under type stripping. If either fails, stop and report before more code depends on it.
    - _Requirements: 1.4_
  - [x] 1.2 Implement the fetch path
    - `github/graphql.ts` (one POST, token from env, injected HTTP function, `retry-after` backoff with 5 retries and an injected sleep), `github/cache.ts` (SHA-256 of the request body as file name), `github/parse-pr.ts` (raw node to `PrRecord`, sets `footerMatch`, `refs` and `revertsTitle`, drops the body) and `github/fetch-repo.ts` (paging, 30-day lead-in cut-off, `asOf`).
    - `ingest/test-data/`: recorded GraphQL pages of a small public repository, written by `scripts/record-test-data.ts` when `GITHUB_TOKEN` is available. When it is not, write small pages by hand in the GraphQL response shape and say so in `ingest/test-data/README.md`.
    - Tests: the record has exactly the fields of criterion 1.1 and no body; a second call with the same arguments makes no request; a 429 with `retry-after: 7` sleeps 7 seconds, retries, and a sixth consecutive 429 fails with a message that names the rate limit; a missing token fails without printing a token.
    - _Requirements: 1.1, 1.2, 1.3, 1.4_

- [x] 2. Classify, build weekly series, write snapshots, add `pick-repos` [routine]
  - Design: "Classification", "Weekly series and Snapshot", Properties 1 and 2.
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 7.1_
  - [x] 2.1 Implement classification
    - `classify.ts`: `isAgentPr` and `findRework`, as the design states. Tests: an agent account, a footer match, neither; a rework PR 29 days and one 31 days after the original; `Revert "..."`; `fixes #N` where `N` is not a merged PR in the records is not rework.
    - _Requirements: 2.1, 2.2_
  - [x] 2.2 Implement the weekly series
    - `weeks.ts` and `series.ts` as the design states, with the agent/human split and New_Work. Tests: Sunday 23:59:59 and Monday 00:00 UTC land in different weeks; a median of no PRs is `null`; `agent + human = all` in every field.
    - Add `ingest/src/testing/records.testutil.ts` (a PR-record generator) and write Property 2 (series conservation).
    - _Requirements: 2.3, 2.5_
  - [x] 2.3 Implement the Snapshot and `npm run fetch`
    - `snapshot.ts`, `repo-files.ts` (sorted keys, `\n`, records sorted by number) and `cli/fetch.ts`; add `"fetch": "node src/cli/fetch.ts"` to `ingest/package.json`. The CLI passes today's date as `asOf`.
    - Tests: a recorded-data Snapshot has no `title` or `body` key and states that the agent count is a lower bound; write Property 1 (determinism, with shuffled and deep-copied input).
    - _Requirements: 2.1, 2.4, 2.6, 7.1_
  - [x] 2.4 Implement `npm run pick-repos`
    - `candidates.ts` (a hand-maintained list of about 30 public repositories that are known to use coding agents) and `cli/pick-repos.ts`: for each candidate and each agent account, one GitHub search call (`repo:o/n is:pr author:<login> created:>=<date>`), summed, ranked by count with `owner/name` as the tie-break, top 10 printed. Add `"pick-repos"` to `ingest/package.json`. The test uses an injected HTTP function and checks order, tie-break and the cut at 10.
    - _Requirements: 2.7, 7.1_

- [x] 3. Write the delivery model `engine/models/delivery.dyn` [hard]
  - Use the `write-dyn-model` skill for the whole task. Design: "The Delivery_Model", Requirements 3.1 to 3.7.
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7_
  - [x] 3.1 Write the model
    - Follow the skill's loop: plan Levels, flows and constants first; write the cards; run `npm run model:check -w engine -- engine/models/delivery.dyn` after every save until it is clean. The header comment gives the simplifications of the design and the cause of each shock direction (criterion 3.7). Default constants are plausible placeholders for a 10-person team and are replaced by calibration.
    - Write `ingest/src/model/delivery.ts`: load the file, replace the `ARRTAB` card with a given series (padded to 39 entries), run with options and return named outputs.
    - Tests: the model checks without Diagnostics, has at most 30 `L`, `R`, `A`, `N` equations, units on every equation (3.1); the substituted text differs from the file only in the `ARRTAB` card (3.4); the five outputs exist and the model has a `PLOT` (3.5).
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5_
  - [x] 3.2 Prove the model behaves
    - Equilibrium: with `USEARR=0`, `REWTIM` and start-state constants set so the system starts balanced, every Level stays flat. Count Levels never go negative with `AGSHR=0.4`. Halving `DT` changes no output by more than 1% of its range, with the defaults and with `AGSHR=0.4`. Shocks of criterion 3.7, each with a one-sentence cause in the test name. Show that `GHOST` equals the `DELAY3` content, or fix `GHOST0`.
    - _Requirements: 3.6, 3.7_
  - [x] 3.3 Review with the `model-reviewer` agent
    - Ask the `model-reviewer` agent to review `engine/models/delivery.dyn` and `ingest/src/model/delivery.ts`. Fix every blocker and should-fix finding, rerun the checks, and ask again until the verdict is APPROVE. Record the final verdict in `docs/kiro/log.md`.
    - _Requirements: 3.1, 3.2, 3.3, 3.6, 3.7_

- [x] 4. Calibrate and backtest [hard]
  - Design: "Calibration (`calibrate/`)", Properties 3 and 4. Follow the `calibrate-repo` skill's rules: never tune on the holdout.
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7_
  - [x] 4.1 Measure constants behind `trainingView`
    - `calibrate/calibrate.ts` skeleton with `trainingView(snapshot, split)`, `calibrate/measure.ts` (the measured constants of criterion 4.2 and the start state) and `calibrate/pooled.ts` (criterion 4.3). Tests with a small recorded Snapshot: each measured value against a hand-computed one; fewer than 20 agent PRs gives pooled and flagged multipliers.
    - _Requirements: 4.2, 4.3, 4.5_
  - [x] 4.2 Fit the review constants
    - `calibrate/search.ts`: the coordinate search of the design, with a `grid` option for tests. Test: a synthetic Snapshot made by running `delivery.dyn` with known `REVRATE`, `REVDLY` and `REWTIM` is recovered within 10%.
    - _Requirements: 4.2_
  - [x] 4.3 Backtest, verdict and `npm run calibrate`
    - `calibrate/backtest.ts`, the Calibration_File writer and `cli/calibrate.ts`; add `"calibrate"` to `ingest/package.json`. Tests: the baseline is the mean of training weeks 22 to 25; the verdict is `beats-baseline` only when both MAPEs are lower; weeks with an actual of 0 are left out and counted; the command makes no network call.
    - Write Property 3 (replace holdout values and records, constants unchanged, over random split points) and Property 4 (two calibrations deeply equal, Run_IDs included).
    - _Requirements: 4.1, 4.4, 4.5, 4.6, 4.7_
  - [x] 4.4 Review with the `model-reviewer` agent
    - Ask the `model-reviewer` agent to review the `calibrate/` code, its tests and the backtest verdict logic against simulation-contract rule 6 and the `calibrate-repo` skill. Fix every blocker and should-fix finding until the verdict is APPROVE. Record it in `docs/kiro/log.md`.
    - _Requirements: 4.1, 4.2, 4.4, 4.5, 4.6_

- [x] 5. Implement scenarios [routine]
  - Design: "Scenarios (`scenarios/`)", Property 5.
  - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6_
  - [x] 5.1 Implement `simulate`, its validation and the presets
    - `scenarios/simulate.ts` and `scenarios/presets.ts`. Tests on a small recorded Snapshot with its Calibration_File: baseline and scenario each have a Run_ID; `AGSHR=0.4` differs from the baseline; an unknown name, `AGSHR=1.5` and `TESTGATE=0.5` are rejected naming the constant; the result carries the verdict and the holdout and baseline errors; each of the four presets is the override set of criterion 5.5.
    - _Requirements: 5.1, 5.2, 5.5, 5.6_
  - [x] 5.2 Implement `compare` and Property 5
    - `scenarios/compare.ts`. Tests: deltas at weeks 4, 8 and 13 equal scenario minus baseline read straight from the two Run_Results, and both Run_IDs are returned. Write Property 5.
    - _Requirements: 5.3, 5.4_

- [x] 6. Implement the MCP server [routine]
  - Design: "MCP server (`mcp/`)".
  - _Requirements: 6.1, 6.2, 6.3_
  - [x] 6.1 Write the tool handlers
    - Add `@modelcontextprotocol/sdk` and `zod` to `mcp/package.json` (confirm the version first, per the design). `mcp/src/tools.ts`: `list_repos`, `simulate`, `calibrate`, `compare`. Tests: every number in an output is an object with `variable`, `week`, `value` and `runId`; `calibrate` writes no file and makes no network request; `list_repos` lists the Snapshots in a temporary directory.
    - _Requirements: 6.1, 6.2_
  - [x] 6.2 Add the stdio server and register it
    - `mcp/src/server.ts` and the entry in `.kiro/settings/mcp.json`. Test: an SDK client connected through the in-memory transport lists the four tools and calls `list_repos`. Start the real server once by hand with `node mcp/src/server.ts` and note the result in `docs/kiro/log.md`.
    - _Requirements: 6.1, 6.3_

- [ ] 7. Pick, fetch and calibrate the three demo repositories [routine]
  - HUMAN APPROVAL REQUIRED in 7.1. Requires `GITHUB_TOKEN` in `.env`.
  - _Requirements: 7.1, 7.2, 7.3_
  - [ ] 7.1 Pick the repositories
    - Run `npm run pick-repos -w ingest`, print the top 10 with their counts, and stop. A human chooses three, preferring at least 50 agent PRs and steady weekly activity over 9 months. Do not continue until the choice is written in the task's notes or in `docs/kiro/log.md`; if no human answers, report the list and finish the session here.
    - _Requirements: 7.2_
  - [ ] 7.2 Fetch and calibrate
    - For each chosen repository run `npm run fetch -w ingest -- <owner>/<name>` and then `npm run calibrate -w ingest -- <owner>/<name>`. Do not rerun with different settings after reading a holdout error. Run `npm run model:check -w engine -- engine/models/delivery.dyn`, and one `simulate` with `AGSHR=0.4` per repository, and state the direction of the change in one causal sentence.
    - _Requirements: 7.1, 7.2_
  - [ ] 7.3 Record the verdicts and verify
    - Append to `docs/kiro/log.md` one line per repository: date, `owner/name`, verdict, holdout MAPE for merges per week and open WIP, baseline MAPE for both, and which constants were pooled. A `does-not` verdict is logged as it is. Run `npm run verify`.
    - _Requirements: 7.3_

## Notes

- No task is optional. The five properties are those of the brief; each test calls `fc.assert(fc.property(...), { numRuns: 100 })` or more and starts with `// Feature: twin-core, Property N: <title>`.
- The task-gate hook runs `npm run verify` after every task and subtask and times out after 300 seconds. Keep property-test Snapshots small and use the `grid` option in tests.
- Every one of the 37 criteria is cited by at least one task.
- If task 7 shows a `does-not` verdict for a repository, keep it only if the UI will show that honestly; do not change weights, windows or constants.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["2.1"] },
    { "id": 3, "tasks": ["2.2"] },
    { "id": 4, "tasks": ["2.3"] },
    { "id": 5, "tasks": ["2.4"] },
    { "id": 6, "tasks": ["3.1"] },
    { "id": 7, "tasks": ["3.2"] },
    { "id": 8, "tasks": ["3.3"] },
    { "id": 9, "tasks": ["4.1"] },
    { "id": 10, "tasks": ["4.2"] },
    { "id": 11, "tasks": ["4.3"] },
    { "id": 12, "tasks": ["4.4"] },
    { "id": 13, "tasks": ["5.1"] },
    { "id": 14, "tasks": ["5.2"] },
    { "id": 15, "tasks": ["6.1"] },
    { "id": 16, "tasks": ["6.2"] },
    { "id": 17, "tasks": ["7.1"] },
    { "id": 18, "tasks": ["7.2"] },
    { "id": 19, "tasks": ["7.3"] }
  ]
}
```
