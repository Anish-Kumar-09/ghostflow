import type { Snapshot } from '../snapshot.ts';
import { WEEKS } from '../weeks.ts';
import {
  ghostStart,
  reworkRate,
  REWORK_RATE_WEEKS,
  staleCutoffWeeks,
  startStateWithoutStale,
  type StaleOpenPrs,
} from './measure.ts';
import type { StartConstants } from './model-run.ts';
import { trainingView } from './views.ts';

/** Weeks the forecast arrival rate is averaged over (criterion 5.1). */
export const FORECAST_WEEKS = 13;

export interface ForecastResult {
  readonly forecast: StartConstants & { readonly ARRATE: number };
  /** The open PRs the start state left out because they were older than the stale cutoff; null when no PR merged in training. */
  readonly staleOpen: StaleOpenPrs | null;
}

/**
 * The inputs `simulate` starts from: the mean New_Work of the last 13 Snapshot weeks, and the open PRs at the end of the
 * last week. These measure the present. They are taken after the backtest, read the whole Window (a view of 39 weeks)
 * and feed no fit or score, so no fitted constant depends on them.
 *
 * Open PRs older than the stale cutoff are not counted in `BKLG0` and `REV0` (they are reported as `staleOpen`). The cutoff is
 * the 95th percentile of the time to merge of the PRs merged in the `trainWeeks` training weeks, so it is a definition of the
 * start state fixed from training data, not a tuned value. A long-stale PR is not in the flow the model describes; counting
 * it made the model merge it all in the first step.
 */
export function forecastInputs(snapshot: Snapshot, REWTIM: number, trainWeeks: number): ForecastResult {
  const view = trainingView(snapshot, WEEKS);
  const recent = view.series.slice(-FORECAST_WEEKS);
  const ARRATE = recent.length === 0 ? 0 : recent.reduce((total, week) => total + week.newWork.all, 0) / recent.length;
  const cutoff = staleCutoffWeeks(trainingView(snapshot, trainWeeks));
  const { state, stale } = startStateWithoutStale(view, cutoff, view.splitMs);
  return {
    forecast: {
      ARRATE,
      BKLG0: state.BKLG0,
      REV0: state.REV0,
      GHOST0: ghostStart(reworkRate(view, WEEKS - REWORK_RATE_WEEKS), REWTIM),
    },
    staleOpen: stale,
  };
}
