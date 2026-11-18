# Design Document: twin-core

## Overview

`twin-core` adds three workspaces' worth of behavior around the unchanged engine: `ingest/` fetches, classifies, buckets and calibrates; `mcp/` serves the result to Kiro; `engine/models/delivery.dyn` is the only engine-side addition. Every number a caller sees comes from an engine Run_Result and carries its Run_ID.

This document designs against `requirements.md` (7 requirements, 37 criteria) and cites criteria by number.

### Decisions the brief left open

| Topic | Decision | Reason |
|---|---|---|
| GitHub API | GraphQL (`pullRequests` with `reviews(first: 1)`, `additions`, `deletions`, `changedFiles`, `author { login __typename }`, `labels`, `body`) through Node's global `fetch` | One request returns every field of `github-data.md`; REST needs a call per PR for size and reviews. No SDK dependency. |
| Fetch window | PRs created from 30 days before the Window start | The 30-day rework lookback and the start state need PRs from before week 0. |
| Window end | `asOf` is an argument; the CLI passes today's date | `Date.now()` stays out of every function that builds a Snapshot, so snapshots are pure functions of their inputs (2.4). |
| Body text | Read at fetch time to set `footerMatch` and `refs`; then dropped from records | The Snapshot holds no free text (2.6). The raw response stays only in the git-ignored cache. |
| Rework in the model | Backtests feed the model New_Work (opened minus Rework_PRs) | The model generates rework itself through `GHOST`. Feeding it all opened PRs would count rework twice. |
| Arrival input | `T ARRTAB` card of 39 entries, read with `TABHL(ARRTAB,TIME.K,0,38,1)` when `USEARR=1`. Ingest replaces that one card in the model text and pads short windows with the last value | Overrides can change only `C` constants, and a table is not one. The Run_ID hashes the substituted text, so a backtest run is as reproducible as any other. |
| Start state | Constants `BKLG0`, `REV0`, `GHOST0` that `N` cards read | Start state then travels as ordinary overrides. |
| `REVIEWERS` | Number of distinct authors of merged PRs in the Training_Window | The records hold author logins and no reviewer logins. Authors review each other, so this is a proxy and is labelled one. "One more reviewer" adds 1 to a count that means something. |
| Equation limit | At most 30 `L`, `R`, `A`, `N` equations; `C` cards, the `T` card and `SPEC`/`PLOT` are not counted | The brief says "about 30 equations" and the model has about 16 constants. |
| Forecast inputs | `ARRATE` and the start state for `simulate` come from the last 13 Snapshot weeks | These measure the present. They are not fitted, and the training-fitted constants stay as they were. |
| MAPE with zero actuals | Weeks whose actual value is 0 are left out of a MAPE, and the count of weeks used is reported | MAPE is undefined at 0. |
| MCP SDK | `@modelcontextprotocol/sdk` 1.32.2 with `zod` (a peer dependency); confirm the version when task 6 starts | The official TypeScript SDK; `npm view` showed 1.32.2 on 2026-11-18. |
| Running TypeScript | Scripts run with Node type stripping (`node ingest/src/cli/fetch.ts`), relative imports end in `.ts`, and `@reality-twin/engine` resolves through the workspace link to `engine/src/index.ts` | Same convention as `engine/scripts`. Node does not strip types under `node_modules`, but a workspace link resolves to the real path under `engine/`. Task 1 proves this with one import before any more code depends on it. |

## Architecture

```mermaid
flowchart LR
  GH["GitHub GraphQL"] --> FETCH["fetchRepo()"]
  FETCH --> CACHE["ingest/.cache"]
  FETCH --> REC["PR records"]
  REC --> CLS["classify: agent, rework"]
  CLS --> SER["weekly series"]
  SER --> SNAP["Snapshot data/repos/o__n.json"]
  SNAP --> CAL["calibrate"]
  DYN["engine/models/delivery.dyn"] --> RUN["engine run()"]
  CAL <--> RUN
  CAL --> CF["Calibration_File"]
  SNAP --> SIM["simulate / compare"]
  CF --> SIM
  SIM <--> RUN
  SIM --> MCP["mcp server (stdio)"]
  MCP --> KIRO["Kiro"]
```

Dependency direction: `mcp` imports `ingest`; `ingest` imports `engine`; `engine` imports nothing. Only `ingest` reads and writes files.

### Module layout

Paths are under `ingest/src/` unless stated. Each file has one responsibility and stays under about 300 lines.

| File | Responsibility | Criteria |
|---|---|---|
| `config.ts` | Default agent accounts and footers, cache directory, GitHub endpoint | 2.1 |
| `github/graphql.ts` | One POST with token, `retry-after` backoff | 1.1, 1.3 |
| `github/cache.ts` | Key a request by a hash of its body, read and write cache files | 1.2 |
| `github/parse-pr.ts` | Raw GraphQL node to PR record; sets `footerMatch` and `refs`; drops the body | 1.1, 2.6 |
| `github/fetch-repo.ts` | `fetchRepo`: paging, window cut-off, cache use | 1.1, 1.2, 1.4 |
| `classify.ts` | `isAgentPr`, `findRework` | 2.1, 2.2 |
| `weeks.ts` | ISO week index (UTC, Monday), medians | 2.3 |
| `series.ts` | Weekly series with agent/human split and New_Work | 2.3, 2.5 |
| `snapshot.ts` | `buildSnapshot`, canonical serialization, read and write | 2.4, 2.6 |
| `model/delivery.ts` | Load `delivery.dyn`, replace the `ARRTAB` card, run with options, read outputs | 3.4, 3.5 |
| `calibrate/measure.ts` | Constants measured from a window | 4.2 |
| `calibrate/search.ts` | Coordinate search over fixed grids | 4.2 |
| `calibrate/pooled.ts` | Pooled agent multipliers from all Snapshots | 4.3 |
| `calibrate/backtest.ts` | Holdout run, MAPE, naive baseline, verdict | 4.4, 4.6 |
| `calibrate/calibrate.ts` | `calibrate(snapshot, split)`; the only reader of window data goes through `trainingView` | 4.1, 4.5, 4.7 |
| `scenarios/simulate.ts` | `simulate`, override validation | 5.1, 5.2, 5.3, 5.6 |
| `scenarios/compare.ts` | `compare` at weeks 4, 8, 13 | 5.4 |
| `scenarios/presets.ts` | The four presets | 5.5 |
| `repo-files.ts` | Paths and JSON read/write for `data/repos/` (LF, sorted keys) | 2.4, 4.6 |
| `cli/fetch.ts`, `cli/calibrate.ts`, `cli/pick-repos.ts` | The three npm scripts | 2.7, 7.1 |
| `candidates.ts` | Hand-maintained candidate repositories for `pick-repos` | 2.7 |
| `../test-data/` | Recorded GraphQL pages and a small recorded Snapshot | 1.4 |
| `mcp/src/tools.ts`, `mcp/src/server.ts` | Tool handlers; stdio server | 6.1, 6.2 |

## Components and Interfaces

### Fetch (`github/`)

```ts
fetchRepo(owner: string, name: string, sinceMonths?: number, asOf?: string): Promise<PrRecord[]>
```

The `asOf` argument is an ISO date; the CLI passes today. The function pages through `pullRequests(states: [MERGED, CLOSED], orderBy: CREATED_AT desc)` until a PR is created before the cut-off. The cache key is a SHA-256 of the request body (query and variables), so a repeated call reads files only. A response with status 403 or 429 waits `retry-after` seconds (or 60 when the header is missing), retries up to 5 times, then throws an error that names the rate limit. Tests inject the HTTP function and read recorded pages from `ingest/test-data/`.

### Classification (`classify.ts`)

`isAgentPr(record, config)` is true when `authorLogin` is in `config.agentAccounts` or `footerMatch` is set. `footerMatch` is set at parse time from `config.agentFooters` (case-insensitive substring). `findRework(records)` returns a map from a Rework_PR number to the original number: a title that starts `Revert "` is matched to the merged PR whose title is quoted, which parse time keeps as `revertsTitle`; a body that says `fixes #N` or `follow-up to #N` is matched through `refs`. The original must be merged in the records and at most 30 days before the Rework_PR's `createdAt`.

### Weekly series and Snapshot (`series.ts`, `snapshot.ts`)

The series has one entry per week 0 to 38 with `opened`, `newWork`, `merged`, `openAtEnd`, `reworkOpened`, `medianFirstReviewHours`, `medianMergeHours`, `medianSize` and `agentShare`. Every field except `agentShare` has `{ all, agent, human }` values; a median of no PRs is `null`. A merge counts in the week of `mergedAt`, an open in the week of `createdAt`, and `openAtEnd` counts PRs created by the week's end and neither merged nor closed by it. A week of the Window is a half-open interval `[Monday 00:00 UTC, next Monday 00:00 UTC)`.

`serializeSnapshot` writes JSON with keys sorted by code-unit comparison, two-space indent and `\n` line endings. Records are sorted by `number`. The same function writes Calibration_Files.

### The Delivery_Model (`engine/models/delivery.dyn`)

Weekly time, `DT = 0.125`. Sketch of the structure, to be checked and refined in task 3:

| Group | Cards |
|---|---|
| Levels | `L BACKLOG`, `L REVIEW`, `L MERGED`, `L GHOST` |
| Rates | `OPENH`, `OPENA` (human and agent arrivals), `START` (`MIN(BACKLOG.K/DT, CAPAC.K)`), `MERGE` (`MIN(REVIEW.K/DT, REVIEW.K/REVTIM.K)`), `GENG` (merges times `DEFRAC.K`), `REWK` (`DELAY3(GENG.JK, REWTIM)`) |
| Auxiliaries | `ARRIVE` (table or constant), `SIZEMX` (size mix, `MIN(…, PRCAP)`), `CAPAC` (`REVIEWERS*REVRATE/SIZEMX.K`), `REVTIM` (human delay with agent factor plus `TESTGATE*TGDLY`), `DEFRAC` (mixed defect fraction times `1-TESTGATE*TGCUT`), `LEADTM`, `REVQ`, `MERGWK`, `RWSHR` |
| Constants | `ARRATE`, `USEARR`, `AGSHR`, `REVIEWERS`, `REVRATE`, `REVDLY`, `REWTIM`, `DEFH`, `AGSIZE`, `AGREV`, `AGDEF`, `PRCAP`, `TESTGATE`, `TGCUT`, `TGDLY`, `BKLG0`, `REV0`, `GHOST0` |
| Table | `T ARRTAB` with 39 weekly values |

Simplifications, stated in the model header: one set of Levels, with the agent share of PRs in the pipeline equal to `AGSHR` of arrivals; `LEADTM` is Little's law, `(BACKLOG+REVIEW)/MAX(MERGE rate, small)`; `TABHL` interpolates linearly between weekly values. Rework arrivals add to `BACKLOG` as they are generated by `REWK`. `GHOST` is the content of the delay, `GHOST.J+DT*(GENG.JK-REWK.JK)`; task 3 must show that it equals the engine's `DELAY3` content (set `GHOST0` so the delay starts in equilibrium) and the model-reviewer must check it.

`MIN(…, X/DT)` guards make every drain at most what its Level holds. The `DELAY3` output cannot exceed its content for a non-negative input.

### Calibration (`calibrate/`)

`calibrate(snapshot, options)` takes a `trainWeeks` split (default 26). All access to window data goes through `trainingView(snapshot, split)`, a function that returns a copy holding only weeks and records before the split. Only three places in `calibrate/` receive a whole Snapshot: `pooled.ts` (other Snapshots, each read through its own `trainingView`), `backtest.ts` (the holdout, once, after the constants are fixed) and `forecast.ts` (the whole Window, after the backtest, feeding no fit). Every measurement and fit step receives a `TrainingView`, so the holdout cannot be read by accident (4.5).

1. **Measure** on the training view: `ARRATE` is the mean New_Work per week; `AGSHR` the agent share of opened PRs; `REVIEWERS` the distinct authors of merged PRs; `DEFH` the human Rework_PRs opened per human PR merged; `AGDEF` the agent value of the same ratio divided by `DEFH`; `AGSIZE` and `AGREV` the ratios of agent to human median size and median hours to merge; the start state from the PRs open at the start of week 0 (those without a first review go to `BKLG0`, the rest to `REV0`). Rework attribution is by the week the Rework_PR was created, so a training-week original whose fix arrives after the split is not counted, which biases `DEFH` down a little and leaks nothing.
2. **Fit** `REVRATE`, `REVDLY` and `REWTIM` by coordinate search: fixed grids (`REVRATE` 0.5 to 8 PRs/week per reviewer, `REVDLY` 0.1 to 4 weeks, `REWTIM` 0.5 to 6 weeks), start from the grid midpoints, sweep each coordinate to its best grid value in a fixed order, stop when a full sweep changes nothing or after 10 sweeps. The loss is `0.5*MAPE(merges/week) + 0.5*MAPE(open WIP)` over the training weeks, where each evaluation runs `delivery.dyn` with `USEARR=1` and the training `ARRTAB`. Ties go to the lower grid index.
3. **Pool**: when the training view has fewer than 20 agent PRs, `AGSIZE`, `AGREV` and `AGDEF` are the mean of the measured values over every Snapshot in `data/repos/` that has at least 20 agent PRs (the repository's own value, when it qualifies, included); when none qualifies the multipliers are 1 and flagged. Pooled constants are listed under `pooled` in the Calibration_File.
4. **Backtest**: run for 13 weeks with the fitted and measured constants, the start state observed at the end of week 25, and the holdout `ARRTAB`. Compare `MERGWK` and open WIP (`BACKLOG+REVIEW`) with the actual weekly values. The baseline repeats the mean of training weeks 22 to 25 for every holdout week. The verdict is `beats-baseline` when the model's MAPE is below the baseline's for both outputs.
5. **Forecast inputs**: after the backtest, `forecast` in the Calibration_File records `ARRATE` and the start state measured on the last 13 Snapshot weeks. They are measurements of the present and change none of the fitted constants.

### Scenarios (`scenarios/`)

`simulate(repoId, overrides, weeks = 13)` reads the Snapshot and Calibration_File, builds the override set `{ calibrated constants, forecast ARRATE and start state, USEARR=0, ...overrides }`, runs `delivery.dyn` twice (without and with the user's overrides) and returns `{ baseline, scenario, calibration: { verdict, holdoutError, baselineError } }`. With empty overrides the two run inputs are the same object values, so the Run_IDs match (5.3). Overrides are checked against `SCENARIO_RANGES` (`AGSHR` 0 to 1, `REVIEWERS` 1 to 50, `PRCAP` 0.1 to 1, `TESTGATE` 0 or 1) before any run. `compare(a, b)` reads the five outputs of criterion 3.5 at the steps for weeks 4, 8 and 13 and returns `{ week, variable, a, b, delta }` entries with both Run_IDs. Presets are constants in `presets.ts`; `REVIEWERS` raised by 1 is expressed as `{ REVIEWERS: calibrated + 1 }` when the preset is applied.

### MCP server (`mcp/`)

`tools.ts` has four pure handlers (`list_repos`, `simulate`, `calibrate`, `compare`) over the `ingest` API; `server.ts` registers them with the SDK on stdio. Output values are objects `{ variable, week, value, runId }`, so a number never appears without its source. `calibrate` re-runs calibration from the existing Snapshot and returns the Calibration_File content; it never writes files. `.kiro/settings/mcp.json` runs `node mcp/src/server.ts` from the workspace root.

## Data Models

```ts
interface PrRecord {
  number: number;
  createdAt: string;            // ISO 8601 UTC
  mergedAt: string | null;
  closedAt: string | null;
  firstReviewAt: string | null;
  additions: number; deletions: number; changedFiles: number;
  authorLogin: string; authorType: string;   // GraphQL __typename: User, Bot, ...
  labels: string[];
  footerMatch: boolean;
  refs: number[];               // PR numbers named by "fixes" / "follow-up to"
  revertsTitle: string | null;  // the quoted title of a Revert "..." PR
  isAgent: boolean;             // set by classify
  reworkOf: number | null;      // set by classify
}

interface Snapshot {
  repo: string;                 // "owner/name"
  asOf: string; windowStart: string; weeks: 39;
  agentAccounts: string[]; agentFooters: string[];
  agentPrCount: number;         // lower bound
  records: PrRecord[];
  series: WeeklySeries[];
}

interface Calibration {
  repo: string; snapshotHash: string; engineVersion: number;
  settings: { trainWeeks: number; holdoutWeeks: number };
  constants: Record<string, number>;
  pooled: string[];             // names taken from the pool; non-empty with pooledFrom 0 means the neutral value 1
  pooledFrom: number;           // Snapshots the pooled mean was taken over
  start: { training: StartConstants; holdout: StartConstants };   // BKLG0, REV0, GHOST0 of the two backtest runs
  forecast: StartConstants & { ARRATE: number };
  trainingError: ErrorReport;
  holdoutError:  ErrorReport;
  baselineError: ErrorReport;
  verdict: 'beats-baseline' | 'does-not';
  runIds: { training: string; holdout: string };
}

// A MAPE is null when no week had a non-zero actual. Weeks used are counted per output.
interface ErrorReport {
  mergesMape: number | null; wipMape: number | null;
  mergesWeeksUsed: number; wipWeeksUsed: number; weeks: number;
}

interface SimulationResult {
  repo: string; weeks: number; overrides: Record<string, number>;
  baseline: RunResult; scenario: RunResult;       // engine Run_Results
  calibration: { verdict: Calibration['verdict']; holdoutError: Calibration['holdoutError']; baselineError: Calibration['baselineError'] };
}
```

## Correctness Properties

Each property is one fast-check test with `numRuns: 100` or more.

### Property 1: Snapshot determinism
*For any* generated PR records, `asOf` date and configuration, building and serializing the Snapshot twice, the second time from records shuffled and deep-copied, gives byte-identical text, and that text has no `\r`. **Validates: Requirements 2.4**

### Property 2: Weekly series conservation
*For any* generated PR records, the sum of `merged.all` over the 39 weeks equals the number of records whose `mergedAt` lies inside the Window, and `merged.all` equals `merged.agent + merged.human` in every week. **Validates: Requirements 2.5**

### Property 3: Calibration never reads holdout weeks
*For any* generated Snapshot and split point, replacing every series value of weeks at or after the split, and every record created at or after the split, with different generated values leaves the fitted and measured constants and the training error unchanged. **Validates: Requirements 4.5**

### Property 4: Calibration determinism
*For any* generated Snapshot and settings, two calibrations return deeply equal Calibration_Files, including every Run_ID. **Validates: Requirements 4.7**

### Property 5: No overrides equals baseline
*For any* generated Snapshot and week count from 1 to 26, a call of `simulate` with no overrides, and a call that sets each Scenario_Constant to its calibrated value, returns a scenario Run_Result deeply equal to the baseline. **Validates: Requirements 5.3**

Generators for properties 3 to 5 build small Snapshots (weeks of 0 to 12 PRs, split points 8 to 30) from a seeded recorded-style generator in `ingest/src/testing/*.testutil.ts`; the search grids are coarse in tests (a `grid` option) so 100 cases stay within the task-gate timeout.

## Error Handling

| Situation | Behavior |
|---|---|
| Missing `GITHUB_TOKEN` | `fetchRepo` throws `GITHUB_TOKEN is not set`; nothing is printed of the token |
| 403 or 429 after 5 retries | Throws an error that names the rate limit and the `retry-after` last seen |
| GraphQL `errors` array in a 200 response | Throws with the first message |
| Snapshot or Calibration_File missing | `simulate`, `compare` and `calibrate` throw `Run npm run fetch -w ingest -- <repo> first` / `npm run calibrate ... first` |
| Override not a Scenario_Constant or out of range | Throws `invalid override <NAME>`; no run starts |
| Engine Run_Error during a fit step | The step's loss is infinite and that grid value loses; if every value fails, calibration throws with the engine error |

## Testing Strategy

- Vitest through the root config, fast-check 4.10.2, tests next to their modules, helpers in `*.testutil.ts`.
- **Recorded data.** `ingest/test-data/` holds a few recorded GraphQL pages of a small public repository (written once by a script run by a human with a token, then committed) and one hand-sized Snapshot. HTTP is injected into `fetchRepo`, so no test touches the network or `GITHUB_TOKEN`.
- **Examples.** Rate-limit backoff with an injected clock and responses (1.3); cache hit makes no request (1.2); the classification examples of 2.1 and 2.2 with a 29-day and a 31-day case; week boundaries at Sunday 23:59:59 and Monday 00:00 UTC (2.3); the Snapshot has no `title` or `body` key (2.6); the model checks, has at most 30 equations, and each equation has units (3.1); shocks of 3.7 and DT halving of 3.6 run through `run()` on `delivery.dyn`; the baseline, `compare` deltas and presets of Requirement 5.
- **Calibration sanity.** A synthetic Snapshot generated by running `delivery.dyn` with known constants is calibrated, and the fit must recover `REVRATE`, `REVDLY` and `REWTIM` within 10%. This is the evidence that the search works before it meets real data.
- **No fixtures under `engine/fixtures/`.** Tests that write files use `mkdtempSync`.
- **Task order that keeps Verify green.** Each task adds code with its tests and leaves earlier tests untouched. The `ingest/package.json` scripts are added in the task that creates their entry file, so no script ever points at a missing file. Data under `data/repos/` is generated in the last task; no test reads it, so a refresh cannot break Verify.
