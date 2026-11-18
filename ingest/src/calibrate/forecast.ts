import type { Snapshot } from '../snapshot.ts';
import { WEEKS } from '../weeks.ts';
import { ghostStart, observeOpenState, reworkRate, REWORK_RATE_WEEKS } from './measure.ts';
import type { StartConstants } from './model-run.ts';
import { trainingView } from './views.ts';

/** Weeks the forecast arrival rate is averaged over (criterion 5.1). */
export const FORECAST_WEEKS = 13;

/**
 * The inputs `simulate` starts from: the mean New_Work of the last 13 Snapshot weeks, and the open PRs at the end of the
 * last week. These measure the present. They are taken after the backtest, read the whole Window (a view of 39 weeks)
 * and feed no fit or score, so no fitted constant depends on them.
 */
export function forecastInputs(snapshot: Snapshot, REWTIM: number): StartConstants & { readonly ARRATE: number } {
  const view = trainingView(snapshot, WEEKS);
  const recent = view.series.slice(-FORECAST_WEEKS);
  const ARRATE = recent.length === 0 ? 0 : recent.reduce((total, week) => total + week.newWork.all, 0) / recent.length;
  const state = observeOpenState(view, view.splitMs);
  return {
    ARRATE,
    BKLG0: state.BKLG0,
    REV0: state.REV0,
    GHOST0: ghostStart(reworkRate(view, WEEKS - REWORK_RATE_WEEKS), REWTIM),
  };
}
