# Tasks: backtest v2

- [x] 1. Write the regression tests first (they fail on the v1 code)
  - Fetch asks for OPEN and returns open PRs; series `closedUnmerged`, `medianCloseHours`, open WIP from creation to the last week; measure `ABSHR`, `ABTIM`; model with `ABSHR = 0` equals v1; calibration version, history and training error.
  - _Requirements: 1.1 to 1.4_

- [x] 2. Fetch open PRs and measure unmerged closures
  - `fetch-repo.ts` states, `series.ts` fields, `measure.ts` constants and `abandonment`; `graphql.ts` retries an answer with no usable body and never caches it (found while refetching).
  - _Requirements: 2.1, 2.2, 2.4, 3.3_

- [x] 3. Add the abandon outflow to `delivery.dyn`
  - Use the `write-dyn-model` skill. `model:check` passes, 30 equations, units on every equation, equilibrium with abandonment, DT stability, counts never negative, ABSHR = 0 equals v1.
  - _Requirements: 2.3, 2.6, 3.4, 3.5_

- [x] 4. Version, history and training error in the Calibration_File
  - `types.ts`, `history.ts`, `calibrate.ts`, `run.ts`.
  - _Requirements: 2.5, 3.1, 3.2_

- [x] 5. Verify, review and commit the fix
  - `npm run verify` passes. The model-reviewer reviews the model and code change. Log the defects in `docs/kiro/log.md`. Commit `Fix backtest defects: open PRs, abandon outflow, training error (bugfix spec)`.

- [x] 6. Recalibrate the three demo repositories once
  - Use the `calibrate-repo` skill. Refetch twentyhq/twenty, supabase/supabase and grafana/grafana (token from `gh auth token`, never printed). One `npm run calibrate` per repo. No search grid, window, weight or other setting changes. Keep the verdicts.
  - _Requirements: 3.1, 3.2_

- [x] 7. Review and commit the calibration
  - The model-reviewer reviews the calibration change. Log v1 to v2 errors per repo and the verdicts in `docs/kiro/log.md`. `npm run verify` passes. Commit `Recalibrate demo repositories (backtest v2)`.
