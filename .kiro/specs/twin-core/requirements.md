# Requirements Document

## Introduction

`twin-core` is everything between GitHub and the UI. It fetches a public repository's pull-request history, turns it into weekly delivery metrics, calibrates a DYNAMO model of the team's delivery pipeline to those metrics, backtests the calibration against a later holdout window, runs what-if scenarios, and exposes all of it to Kiro through an MCP server.

The spec reuses `@reality-twin/engine` as it is. The only change to `engine/` is a new model file, `engine/models/delivery.dyn`. There is no UI, no LLM, no private repository and no authentication.

### Glossary

- **Snapshot**: `data/repos/<owner>__<name>.json`, the PR records and weekly series of one repository.
- **Calibration_File**: `data/repos/<owner>__<name>.calibration.json`, the constants, errors and verdict of one repository.
- **Delivery_Model**: `engine/models/delivery.dyn`.
- **Window**: the 39 ISO weeks (UTC, Monday start) that end at the last complete week before the `asOf` date of a fetch. Weeks 0 to 25 are the **Training_Window**; weeks 26 to 38 are the **Holdout_Window**.
- **New_Work**: PRs opened in a week that are not Rework_PRs.
- **Rework_PR**: a PR classified as rework by Requirement 2.2. The Delivery_Model generates Rework_PRs itself, so a model run is fed New_Work only.
- **Scenario_Constant**: a Given_Constant of the Delivery_Model that a scenario may override: `AGSHR`, `REVIEWERS`, `PRCAP`, `TESTGATE`.
- **Run_ID**: the `runId` of an engine Run_Result.
- **Verify**: `npm run verify` (typecheck and all tests).

### Repository constraints these requirements respect

- Simulation contract (`.kiro/steering/simulation-contract.md`): the engine owns every number, runs are deterministic, count levels never go negative, calibration is fitted on the training window and scored on a later holdout that is never tuned on, and an AI or UI layer shows only numbers the engine produced.
- GitHub rules (`.kiro/steering/github-data.md`): public repositories only, read-only, server-side token, cache every response, back off on 403 and 429, ISO weeks in UTC, snapshots with sorted keys and `\n` line endings, only PR metadata that calibration needs.
- Structure and tech steering: `engine/` imports nothing from other workspaces; the engine does no I/O, so file reads and writes live in `ingest/` and `mcp/`; TypeScript strict, Node 22, Vitest and fast-check; files of about 300 lines at most.
- Tests that need GitHub data use recorded data under `ingest/test-data/`, never `engine/fixtures/`, and never the network.

### Correctness properties

Each property is a fast-check test with at least 100 generated cases, tagged `// Feature: twin-core, Property N: <title>`.

| Property | Criterion |
|---|---|
| Snapshot determinism | 2.4 |
| Weekly series conservation | 2.5 |
| Calibration never reads holdout weeks | 4.5 |
| Same snapshot and settings give the same constants and Run_IDs | 4.7 |
| A scenario with no overrides equals the baseline | 5.3 |

## Requirements

### Requirement 1: Fetching a repository's pull requests

**User Story:** As Priya's tooling, I want to pull a public repository's recent PR history once and cache it, so that calibration is repeatable and GitHub is never called from anywhere else.

#### Acceptance Criteria

1. WHEN `fetchRepo(owner, name, sinceMonths = 9)` is called, THE Ingest SHALL return one record for every closed or merged PR created from 30 days before the start of the Window up to the `asOf` date, read-only, through the GitHub GraphQL API with `GITHUB_TOKEN` from the environment, and each record SHALL hold only the fields of `github-data.md`: number, created, merged and closed times, first review time, additions, deletions, changed files, author login and type, labels, whether the body carries a known agent footer, and the PR numbers that the body fixes or follows up.
2. THE Ingest SHALL write every GitHub response to an on-disk cache under `ingest/.cache/` (git-ignored), and a repeated `fetchRepo` call with the same arguments SHALL make no network request.
3. WHEN GitHub answers 403 or 429, THE Ingest SHALL wait the number of seconds in `retry-after` and retry, up to 5 times, and SHALL then fail with a message that names the rate limit.
4. THE Ingest SHALL use the network only inside `fetchRepo` and `pick-repos`; every other function, and every test, SHALL read recorded data from `ingest/test-data/`.

### Requirement 2: Classification, weekly series and snapshots

**User Story:** As an engineering manager, I want agent PRs and ghost work (rework) identified and turned into weekly numbers, so that the twin is calibrated to what my team's pipeline actually did.

#### Acceptance Criteria

1. THE Ingest SHALL classify a PR as an agent PR when its author login is in the configured agent-account list (default: `Copilot`, `devin-ai-integration[bot]`) or its body matched the configured agent-footer list, and THE Snapshot SHALL record the lists that were used and describe the count as a lower bound.
2. THE Ingest SHALL classify a PR as a Rework_PR, naming the original PR, when its title starts with `Revert "` or its body says `fixes` or `follow-up to` followed by the number of an earlier merged PR in the records, and that earlier PR was merged at most 30 days before the Rework_PR was created.
3. THE Ingest SHALL compute, for each of the 39 weeks of the Window: PRs opened, PRs merged, open PRs at week end, median hours to first review, median hours to merge, median PR size (additions plus deletions), agent share of opened PRs and Rework_PRs opened, and SHALL split every one of them except the agent share into agent and human values.
4. FOR ALL generated PR records, `asOf` dates and configurations, THE Ingest SHALL produce a byte-identical Snapshot file from the same inputs, with sorted keys and `\n` line endings.
5. FOR ALL generated PR records, THE sum of PRs merged over the weekly series SHALL equal the number of merged PR records whose merge time falls inside the Window.
6. THE Snapshot SHALL contain no PR title or body text, only the fields of criterion 1.1 and the classifications of criteria 2.1 and 2.2.
7. WHEN `npm run pick-repos -w ingest` runs, THE Ingest SHALL count agent PRs created in the last 9 months for each repository in `ingest/src/candidates.ts` and print the 10 repositories with the most, with their counts.

### Requirement 3: The delivery model

**User Story:** As a modeler, I want the delivery pipeline written as a small DYNAMO model with explained constants, so that every scenario number comes from the engine and each cause is visible in the equations.

#### Acceptance Criteria

1. THE Delivery_Model SHALL check without Diagnostics, use weeks as its time unit with `DT` at most 0.25, carry a `(UNITS: ...)` declaration on every equation, and have at most 30 `L`, `R`, `A` and `N` equations.
2. THE Delivery_Model SHALL have the Levels `BACKLOG` (PRs opened, not yet in review), `REVIEW`, `MERGED` and `GHOST`, and these flows: human and agent arrivals split by `AGSHR`; review starts limited by `REVIEWERS * REVRATE`; merges after a review delay; ghost generation equal to merges times a defect fraction that differs for agent and human PRs; and rework arrivals taken from ghost generation through `DELAY3` over `REWTIM`, feeding back into `BACKLOG`.
3. THE Delivery_Model SHALL define the agent multipliers for PR size, review time and defect fraction (`AGSIZE`, `AGREV`, `AGDEF`) as `C` constants, SHALL define the Scenario_Constants `AGSHR`, `REVIEWERS`, `PRCAP` (largest relative PR size that is allowed) and `TESTGATE` (0 or 1, lowers the defect fraction at a review-time cost), and SHALL state a real-world meaning and unit for every constant.
4. THE Delivery_Model SHALL take arrivals from the table `ARRTAB` of weekly New_Work when `USEARR` is 1 and from the constant `ARRATE` when it is 0, and SHALL take the start state from the constants `BKLG0`, `REV0` and `GHOST0`, so that the only text a caller ever changes is the `ARRTAB` card.
5. THE Delivery_Model SHALL expose the outputs `LEADTM` (lead time), `REVQ` (review queue), `MERGWK` (merges per week), `GHOST` (ghost work) and `RWSHR` (rework share) as variables, and SHALL plot them.
6. THE Delivery_Model SHALL keep every count Level at or above zero with guarded drains, and halving `DT` SHALL change no output by more than the engine's DT_Stability_Tolerance (1% of the variable's range), both with the default constants and with `AGSHR=0.4`.
7. WHEN `TESTGATE=1` is applied to the default constants, THE Delivery_Model SHALL end with less `GHOST` and a longer review time than with `TESTGATE=0`; WHEN `REVIEWERS` is raised by 1, it SHALL end with a smaller `REVQ`; and the model's header comment SHALL give the one-sentence cause of each direction.

### Requirement 4: Calibration and backtest

**User Story:** As Priya, I want to see how well the twin predicted the last three months it was not fitted on, next to a naive baseline, so that I know how far to trust its forecasts.

#### Acceptance Criteria

1. WHEN `npm run calibrate -w ingest -- <owner>/<name>` runs on an existing Snapshot, THE Calibration SHALL fit on the Training_Window and score on the Holdout_Window, and SHALL make no network request.
2. THE Calibration SHALL measure `ARRATE`, `AGSHR`, `REVIEWERS` (the number of distinct authors of merged PRs, as a stated proxy for reviewers), `DEFH`, `AGSIZE`, `AGREV`, `AGDEF` and the start state directly from the Training_Window, and SHALL fit `REVRATE`, `REVDLY` and `REWTIM` by a deterministic coordinate search over fixed grids that minimizes the mean of the MAPE of merges per week and the MAPE of open WIP over the Training_Window, with every evaluation run by the engine on the Delivery_Model with `USEARR=1`.
3. WHEN the Training_Window holds fewer than 20 agent PRs, THE Calibration SHALL take `AGSIZE`, `AGREV` and `AGDEF` from the pooled values of all Snapshots in `data/repos/` and SHALL flag them as pooled in the Calibration_File.
4. THE Calibration SHALL run the Delivery_Model forward over the Holdout_Window with the Training_Window constants, the start state observed at the end of the Training_Window and the actual New_Work series of the Holdout_Window, and SHALL report the MAPE of merges per week and of open WIP next to the error of a naive baseline that repeats the average of the last 4 training weeks.
5. FOR ALL generated Snapshots and split points, THE fitted constants SHALL be identical when every Holdout_Window value of the Snapshot is replaced by different values.
6. THE Calibration_File SHALL hold the constants, which of them were pooled, the Training_Window error, the Holdout_Window error, the baseline error and a verdict that is `beats-baseline` only when the model's holdout MAPE is lower than the baseline's for both merges per week and open WIP, and `does-not` otherwise.
7. FOR ALL generated Snapshots and settings, THE Calibration SHALL give the same constants, the same errors and the same Run_IDs when run twice.

### Requirement 5: Scenarios

**User Story:** As Priya, I want to run "agents write 40% of our PRs" and its guardrail variants against my team's calibrated twin and see what changes at weeks 4, 8 and 13.

#### Acceptance Criteria

1. WHEN `simulate(repo, overrides, weeks = 13)` is called, THE Scenarios SHALL return a baseline and a scenario Run_Result of the calibrated Delivery_Model, each with its Run_ID, starting from the state observed in the last Snapshot week, with `USEARR=0` and `ARRATE` set to the mean New_Work per week of the last 13 Snapshot weeks.
2. IF an override names a variable that is not a Scenario_Constant, or a value outside that constant's range, THEN THE Scenarios SHALL reject the call and name the constant.
3. FOR ALL generated Snapshots and week counts, THE scenario Run_Result of a call with no overrides SHALL be identical to the baseline Run_Result, including the Run_ID.
4. WHEN `compare(a, b)` is called with two Run_Results, THE Scenarios SHALL return the delta of every output of criterion 3.5 at weeks 4, 8 and 13, with both Run_IDs.
5. THE Scenarios SHALL provide the presets "Agents write 40% of PRs" (`AGSHR=0.4`), "...plus a test gate" (`AGSHR=0.4`, `TESTGATE=1`), "...plus one more reviewer" (`AGSHR=0.4`, `REVIEWERS` raised by 1) and "Cap PR size" (`PRCAP=0.5`), each as an override set.
6. THE result of `simulate` SHALL include the repository's verdict and holdout error from its Calibration_File next to the forecast.

### Requirement 6: MCP server

**User Story:** As a Kiro user building the app, I want to run the twin from Kiro, so that I can try a scenario without leaving the editor.

#### Acceptance Criteria

1. THE `mcp/` workspace SHALL provide a stdio MCP server with the tools `list_repos`, `simulate`, `calibrate` (from an existing Snapshot, without network) and `compare`.
2. THE server SHALL return every number together with the Run_ID and the variable name it came from.
3. THE workspace SHALL register the server in `.kiro/settings/mcp.json` so that Kiro starts it with one command.

### Requirement 7: Commands and demo repositories

**User Story:** As a developer following the workspace skills, I want the documented commands and three calibrated demo repositories, so that the app has real, honestly scored twins to show.

#### Acceptance Criteria

1. THE `ingest` workspace SHALL provide `npm run pick-repos -w ingest`, `npm run fetch -w ingest -- <owner>/<name>` (writes the Snapshot) and `npm run calibrate -w ingest -- <owner>/<name>` (writes the Calibration_File), and `npm run model:check -w engine -- engine/models/delivery.dyn` SHALL pass.
2. THE repository SHALL contain, under `data/repos/`, the Snapshot and Calibration_File of three demo repositories that a human chose from the `pick-repos` output, each written by the commands of criterion 7.1 and never by hand.
3. THE file `docs/kiro/log.md` SHALL hold one line for each demo repository with its verdict, holdout error and baseline error, including every `does-not` verdict, with no constant or window adjusted after the holdout error was seen.
