# Bugfix: the v1 backtest fails on open WIP (two structural defects)

## Introduction

The v1 calibration of the three demo repositories (commit `cbfac4e`, 2026-11-18) has the verdict `does-not` for all three. Holdout open-WIP MAPE: twentyhq/twenty 867% (baseline 31%), supabase/supabase 191% (157%), grafana/grafana 71% (79%). Merges per week is close to or better than the baseline (twenty 18.8% against 38.9%). The errors come from two definitional defects found in the data, not from the fit:

1. **Missing outflow.** 21 to 24% of the fetched PRs close without merging (twenty 2,490 of 11,560; supabase 1,809 of 7,561; grafana 3,855 of 16,883). `delivery.dyn` has no flow for them, so the model keeps every one as open WIP for ever.
2. **Survivorship in the data.** `fetchRepo` asks for `states: [MERGED, CLOSED]` only. A PR that is still open at `asOf` is never fetched, so the measured open WIP of the recent weeks (the holdout) misses every PR that is open today.

A third item in the brief, "the calibration file reports no training error", does not hold. The three v1 files at `cbfac4e` already carry `trainingError` (twenty 29.3% merges, 34.7% WIP; supabase 35.3%, 14.2%; grafana 51.2%, 28.4%), and the task 7.3 log entry reports it. What is missing is a version and a history, so a reader cannot tell a v1 file from a v2 file or see that the holdout window was already seen once. This spec keeps `trainingError` (with a test that it stays) and adds the version and history.

## Current behavior

1.1 WHEN `fetchRepo` runs THEN the query asks for `states: [MERGED, CLOSED]`, so no open PR is in the Snapshot, and `openAtEnd` of every week at the end of the Window misses the PRs still open at `asOf`.
1.2 WHEN a PR closes without merging THEN no equation of `delivery.dyn` removes it: `BACKLOG` and `REVIEW` only lose PRs by `START` and `MERGE`, so the model's open WIP only grows with abandoned PRs.
1.3 WHEN the Snapshot is built THEN the series holds no count of PRs closed without merging and no time to close for them, so nothing can be measured for an outflow.
1.4 WHEN a Calibration_File is written THEN it has no version and no record of an earlier calibration, so a second calibration of the same repository would overwrite the first without a trace.
1.5 WHEN a request gets no usable answer (the connection times out, or a 200 comes with a body that is not JSON) THEN `defaultHttp` throws or returns a null body, the fetch stops, and the null body is written to the cache, so every rerun stops at once with "Repository ... was not found". This was found while refetching for 2.1: twenty failed this way until the cache entry was deleted by hand.

## Expected behavior

2.1 `fetchRepo` SHALL request `states: [MERGED, CLOSED, OPEN]` with the same fields and the same cut-off rule. An open PR has `mergedAt` and `closedAt` null. Every PR is returned once.
2.2 Each `WeekEntry` SHALL hold `closedUnmerged` (PRs whose `closedAt` falls in the week and whose `mergedAt` is null, split agent and human) and `medianCloseHours` (hours from creation to close for those PRs, split agent and human, null when none). A merged PR is not counted in either. An open PR counts in `openAtEnd` of every week from the week it was created to the last week of the Window, and in no other series field except `opened`, `newWork` or `reworkOpened` of its creation week.
2.3 `delivery.dyn` SHALL have an outflow of abandoned PRs from `BACKLOG` and from `REVIEW`, each `level * ABSHR / ABTIM` (PRs per week), between 0 and what the level holds, and limited so that the level's other outflow can still use the rest. `ABSHR` (share of closed PRs that close without merging, dimensionless) and `ABTIM` (median weeks from creation to close of those PRs) are constants a scenario may override. `BACKLOG` and `REVIEW` still change only through their rates. The model still checks, has at most 30 `L`, `R`, `A` and `N` equations, a `(UNITS: ...)` on every equation, and stays flat at equilibrium.
2.4 The calibration SHALL measure `ABSHR` and `ABTIM` on the Training_Window only: `ABSHR` is the unmerged closures over all closures of the training weeks, `ABTIM` is the median creation-to-close time of the PRs closed unmerged in the training weeks, in weeks. They are measured, never fitted, and the holdout is not read for them. The same measure split agent and human SHALL be written to the Calibration_File as `abandonment`, where a side has data.
2.5 The Calibration_File SHALL keep `trainingError` (merges and WIP MAPE on the training weeks), next to `holdoutError` and `baselineError`, and SHALL have `"version": 2` and a `history` list holding the v1 entry `{"version":1,"commit":"cbfac4e","verdict":...,"holdoutWipMape":...,"holdoutMergesMape":...}` copied from the v1 file, and a sentence `historyNote` saying that the holdout window was seen once in v1 and that the v2 changes are limited to the defects above.
2.6 With `ABSHR = 0` the model SHALL give the same values as the v1 model for every variable the v1 model has, for any other constants and any arrivals.
2.7 A request with no usable answer SHALL be retried like a 502 (2, 4 and 8 seconds, at most 4 attempts, then a `GitHubServerError` that says GitHub gave no usable answer), and such an answer SHALL never be cached.

## Unchanged behavior

3.1 The search grids, the training and holdout windows, the fit loss weights, the baseline, the verdict rule and every other setting of the calibration stay as in v1. The holdout window is read once, by the backtest, after the constants are fixed.
3.2 Only the constants named in 2.3 and 2.4 are added. `REVRATE`, `REVDLY` and `REWTIM` are still the only fitted constants.
3.3 Classification, rework detection, the agent flag and the rework window are unchanged. An open PR is never a Rework_PR's original (the original must be merged).
3.4 The engine, its semantics version and `engine/fixtures/` are unchanged. No title or body is stored.
3.5 A model run is still determined by the model text hash, constants, time settings, seed and engine version (simulation contract 2). The v2 model text has a new hash, so v2 Run_IDs differ from v1 ones; v1 Run_IDs stay reproducible from the v1 text.
3.6 Tests use fake HTTP and recorded data and make no network call.
