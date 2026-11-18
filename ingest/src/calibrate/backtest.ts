import { errorReport, type ErrorReport } from './metrics.ts';
import { runWindow, type StartConstants } from './model-run.ts';
import type { Verdict } from './types.ts';
import { holdoutView, type TrainingView } from './views.ts';
import type { Snapshot } from '../snapshot.ts';

/** Weeks the naive baseline averages (criterion 4.4). */
export const BASELINE_WEEKS = 4;

/** The naive forecast: one number each for merges per week and open WIP, repeated for every holdout week. */
export interface Baseline {
  readonly merges: number;
  readonly wip: number;
}

/** The mean of the last 4 training weeks (weeks 22 to 25 at the default split). Reads the training view only. */
export function baselineLevels(view: TrainingView): Baseline {
  const last = view.series.slice(-BASELINE_WEEKS);
  const mean = (pick: (week: (typeof last)[number]) => number): number =>
    last.length === 0 ? 0 : last.reduce((total, week) => total + pick(week), 0) / last.length;
  return { merges: mean((week) => week.merged.all), wip: mean((week) => week.openAtEnd.all) };
}

/** `beats-baseline` only when the model's MAPE is lower than the baseline's for both outputs (criterion 4.6). */
export function verdictOf(
  model: Pick<ErrorReport, 'mergesMape' | 'wipMape'>,
  baseline: Pick<ErrorReport, 'mergesMape' | 'wipMape'>,
): Verdict {
  const lower = (m: number | null, b: number | null): boolean => m !== null && b !== null && m < b;
  return lower(model.mergesMape, baseline.mergesMape) && lower(model.wipMape, baseline.wipMape) ? 'beats-baseline' : 'does-not';
}

export interface Backtest {
  readonly holdoutError: ErrorReport;
  readonly baselineError: ErrorReport;
  readonly runId: string;
}

/**
 * Runs the model forward over the Holdout_Window with the constants already fixed on the training weeks, the start state
 * observed at the end of training and the actual New_Work of the holdout weeks, and scores it against the actual weekly
 * merges and open WIP. This is the one place that reads the holdout weeks (`holdoutView`). It changes no constant.
 */
export function runBacktest(
  snapshot: Snapshot,
  split: number,
  constants: Readonly<Record<string, number>>,
  start: StartConstants,
  baseline: Baseline,
  dt?: number,
): Backtest {
  const holdout = holdoutView(snapshot, split);
  const weeks = holdout.series.length;
  const actual = {
    merges: holdout.series.map((week) => week.merged.all),
    wip: holdout.series.map((week) => week.openAtEnd.all),
  };
  const run = runWindow(constants, start, holdout.series.map((week) => week.newWork.all), weeks, dt);
  if (!run.ok) throw new Error(`Backtest failed: ${run.error.code}: ${run.error.message}`);
  const flat = (value: number): number[] => actual.merges.map(() => value);
  return {
    holdoutError: errorReport(actual, run.weekly),
    baselineError: errorReport(actual, { merges: flat(baseline.merges), wip: flat(baseline.wip) }),
    runId: run.result.runId,
  };
}
