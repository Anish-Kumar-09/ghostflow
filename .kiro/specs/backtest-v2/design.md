# Design: backtest v2 (open PRs, abandon outflow, version and history)

## Root cause

The v1 backtest compares the model's open WIP (`BACKLOG + REVIEW`) with the measured open WIP of the Snapshot. Both sides were wrong in ways the fit cannot repair:

- **Model side.** `delivery.dyn` lets a PR leave only by `START` and `MERGE`. 21 to 24% of the PRs close without merging, so the model keeps them. The training fit pushes `REVRATE` and `REVDLY` to values that hide this inside the 26 training weeks; the holdout weeks carry the same error forward and it compounds.
- **Data side.** `fetchRepo` asks for `MERGED` and `CLOSED` PRs only. A PR open at `asOf` is not in the Snapshot, so `openAtEnd` for the recent weeks (the holdout) is too low by every PR that is open today and was open in that week. The training weeks are hardly affected (those PRs have mostly been closed since), which is why the training error looks fine and the holdout error does not.

The `trainingError` of the brief's third item exists in the v1 files (see `bugfix.md`). It is kept and tested.

## Changes

### Fetch and series (`ingest/`)

- `github/fetch-repo.ts`: `states: [MERGED, CLOSED, OPEN]`. Nothing else in the query changes. The cut-off, paging, adaptive page size, de-duplication and cache rules of the fetch-502 fix are unchanged. The query text is part of the cache key, so all pages are fetched again once.
- `series.ts`: two fields per week.
  - `closedUnmerged: CountSplit` = PRs with `mergedAt` null and `closedAt` in the week.
  - `medianCloseHours: MedianSplit` = median hours from creation to close of those PRs.
  - `openAtEnd` already counts a PR from its creation until it is merged or closed, so an open PR is counted in every week from its creation to the last week. No other field changes. An open PR is in `opened` (and `newWork` or `reworkOpened`) only for its creation week and never in `merged`.
- `github/graphql.ts`: `NO_ANSWER = 0` joins 502, 503 and 504 as a retryable status. `defaultHttp` returns it when `fetch` throws, and `postGraphQL` returns it for a 200 whose body is not a JSON object, so such an answer is retried (2, 4, 8 s) and not cached. Needed to finish the refetch; it changes no value the Snapshot holds.
- Known limit, unchanged by this fix: the same cut-off applies to every state. A PR created more than 30 days before the Window start and still open is not fetched, so `openAtEnd` misses it in every week. The model's start state is measured from the same records, so the miss is the same on both sides of the backtest. A fetch of old open PRs would be a separate change.

### Measurement (`calibrate/measure.ts`, training view only)

- `ABSHR` = PRs closed unmerged in the training weeks over all PRs closed in them (`closedUnmerged + merged`, summed over weeks 0 to 25). 0 when none closed.
- `ABTIM` = median creation-to-close time in weeks of the PRs closed unmerged in the training weeks, raised to `ABTIM_MIN = 0.5` week. `ABTIM_NEUTRAL = 1` when there is none (unused: `ABSHR` is 0 then).
- The same two numbers for agent and human PRs go to the Calibration_File as `abandonment` (`closed`, `closedUnmerged`, `share`, `medianCloseWeeks` per side, the median before the floor). The model has one `ABSHR` and one `ABTIM`: the agent share of PRs is 3 to 8% in the three demo repos, and a per-side constant would add equations beyond the limit for no measured gain. The split is reported, not modelled.
- `ABTIM_MIN`: the abandon rate is `ABSHR / ABTIM` a week from each Level. Explicit integration at DT = 0.025 stays within the 1% DT-stability tolerance for rates up to 0.6 a week in a capacity-bound scenario (tested), and the error grows with the rate (1.2% at 1 a week). The floor limits the rate to `2 x ABSHR`, which is 0.4 to 0.6 for the 21 to 30% unmerged shares of the demo repositories. It is a physical-sense bound like `RATIO_MIN`; a repository whose unmerged PRs close in less than 3.5 days gets a slower abandon rate than measured, and the Calibration_File keeps the unfloored `medianCloseWeeks` so that this is visible.
- `ABTIM` is a median of closed PRs in the training weeks. PRs still open, or closed after the split, are hidden, so slow closures are cut off and the median reads low. The model uses it as the time constant of an exponential, whose mean is the median divided by ln 2 (about 1.44 times larger). Both effects are small next to the other approximations of the hazard form and are not corrected, to keep `ABTIM` a plain measurement.
- `ABSHR` and `ABTIM` are not searched. `REVRATE`, `REVDLY` and `REWTIM` remain the only fitted constants, over the same grids.

### Model (`engine/models/delivery.dyn`)

New equations (5; the model goes from 25 to 30 `L`, `R`, `A`, `N` equations, the limit):

```
A ABDB.K=MAX(0,MIN(BACKLOG.K/DT,BACKLOG.K*ABSHR/ABTIM))   abandon wanted from the backlog
R ABANDB.KL=ABDB.K
A ABDR.K=MAX(0,MIN(REVIEW.K/DT,REVIEW.K*ABSHR/ABTIM))     abandon wanted from review
R ABANDR.KL=ABDR.K
A ABANDON.K=ABDB.K+ABDR.K                           output
C ABSHR=0.2 (dimensionless)   C ABTIM=1 (week)
```

Changed equations: `BACKLOG` loses `ABANDB`, `REVIEW` loses `ABANDR`. A Level has two outflows, so each one is limited by what the other leaves: `START.KL=MIN(BACKLOG.K/DT-ABDB.K,CAPAC.K)` and `MRGFLO.K=MIN(REVIEW.K/DT-ABDR.K,REVIEW.K/REVTIM.K)`. Since `0 <= ABDB <= BACKLOG/DT`, the difference is never negative, and `BACKLOG` and `REVIEW` cannot go below 0. The `MAX(0, ...)` makes a negative `ABSHR` or `ABTIM` (a scenario override outside the constants' meaning) behave like no abandonment instead of creating PRs; a test checks it.

Why from both Levels: in the data most open PRs have a first review (twenty: 60 in review and 9 waiting at the end of training), so an outflow from the backlog alone would leave abandoned PRs in `REVIEW`.

Why `level * ABSHR / ABTIM`: each open PR is abandoned at a constant hazard. This is the form the brief asks for. It does not make the share of arrivals that is abandoned equal `ABSHR`; the share of arrivals that leaves by abandonment depends on how long a PR waits. The fitted `REVRATE` and `REVDLY` absorb that on the training weeks, which is the honest place for it. The unit checker accepts the equations (`prs * dimensionless / week = prs/week`).

With `ABSHR = 0`: `ABDB = ABDR = 0` (`MIN(x, 0)` for `x >= 0`), `START` and `MRGFLO` equal the v1 expressions bit for bit (`x - 0 = x`), and the Level equations subtract 0. Every v1 variable has the same values in the v2 model for any other constants. A test runs the v1 text (kept as `ingest/src/testing/delivery-v1.dyn.txt`) against v2 with `ABSHR = 0` over generated constants (property).

The default constants change the default run: `ABSHR = 0.2`, `ABTIM = 1` (placeholders, as the other defaults). The v1 equilibrium test now sets `ABSHR = 0`. A new equilibrium test with `ABSHR = 0.2` uses a start state worked out from the flow balance.

### Calibration file (`calibrate/`)

- `types.ts`: `version: number`, `history: HistoryEntry[]`, `historyNote: string`, `abandonment`. `trainingError`, `holdoutError` and `baselineError` stay.
- `history.ts`: `historyFrom(previous)`. A v1 file (no `version`) gives `{version: 1, commit: "cbfac4e", verdict, holdoutWipMape, holdoutMergesMape}`, copied from the file. A versioned file is added to its own history with the commit `unknown`, so a rerun never hides an earlier read of the holdout window. `calibrate()` stays pure: the history is passed in `options.history`. `calibrateRepo` reads the old file in `data/repos/` and passes it.
- `historyNote`: "The holdout window was seen once in v1, so v2 is not a fresh out-of-sample test; the v2 changes were limited to three defects: ..." (or, with no earlier file, a sentence saying there is none).
- `run.ts` prints the training error next to the holdout and baseline lines.
- `version` is 2 (`CALIBRATION_VERSION`).

### Scenarios and MCP

`simulate` takes the calibration `constants` as overrides, so `ABSHR` and `ABTIM` reach the run. A v1 calibration file has neither and the model default applies; the three demo files are regenerated by this work.

## Procedure and honesty

1. Fix, tests, `npm run verify`, review, commit 1.
2. Refetch the three repos (open PRs are new data). One calibration run per repo. The verdict is kept whatever it is.
3. No grid, window, weight or other setting is changed. The holdout window was read in v1; the file says so.

## Testing

- Fetch: query has `OPEN`; recorded page `ingest/test-data/pulls-open-page.json` returns open PRs with null `mergedAt` and `closedAt`, each once.
- Series: `closedUnmerged` and `medianCloseHours` by hand; an open PR is counted from its creation week to week 38; merged PRs are not unmerged closures.
- Measure: `ABSHR`, `ABTIM`, the split, the floor, the empty case, and that events after the split change nothing (by hand).
- Model: ABSHR = 0 equals v1 (property over generated constants); equilibrium with abandonment; conservation of the Level equations; counts never negative at extremes; DT stability; 30 equations.
- Calibration: version 2, `trainingError` next to `holdoutError` and `baselineError`, history copied from a v1 file and extended on a rerun.
