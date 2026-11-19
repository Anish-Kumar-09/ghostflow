import { ENGINE_SEMANTICS_VERSION } from '@reality-twin/engine';
import { canonicalJson } from '../canonical-json.ts';
import { sha256Hex } from '../hash.ts';
import { serializeSnapshot, type Snapshot } from '../snapshot.ts';
import { WEEKS } from '../weeks.ts';
import { baselineLevels, runBacktest, verdictOf } from './backtest.ts';
import { fitReviewConstants, fixedConstants } from './fit.ts';
import { forecastInputs } from './forecast.ts';
import { FIRST_NOTE, HISTORY_NOTE } from './history.ts';
import { endOfTraining, ghostStart, measureConstants } from './measure.ts';
import { resolveMultipliers } from './pooled.ts';
import type { Grids } from './search.ts';
import type { HistoryEntry, Calibration } from './types.ts';
import { trainingView } from './views.ts';

/**
 * Calibration entry point. Everything that measures or fits reads the data through `trainingView`, which holds only
 * the Training_Window (requirement 4.5); the holdout is read once, by the backtest, after the constants are fixed.
 */
export { trainingView, holdoutView, MIN_SPLIT } from './views.ts';
export type { TrainingView, HoldoutView } from './views.ts';

/** Weeks of the Training_Window by default (criterion 4.1): weeks 0 to 25, with weeks 26 to 38 held out. */
export const DEFAULT_TRAIN_WEEKS = 26;

/** The version of the Calibration_File. 1 was the first backtest; 2 fetches open PRs and models abandoned PRs. */
export const CALIBRATION_VERSION = 2;

export interface CalibrateOptions {
  readonly trainWeeks?: number;
  /** Other Snapshots, for the pooled agent multipliers when this one has fewer than 20 agent PRs. */
  readonly pool?: readonly Snapshot[];
  /** Search grids. Tests pass coarse ones. */
  readonly grid?: Grids;
  /** Replaces the DT of the model file. Only tests set it, to run faster. */
  readonly dt?: number;
  /** The earlier calibrations of this repository (`historyFrom` of its old file). The calibration only copies them into its file. */
  readonly history?: readonly HistoryEntry[];
}

/**
 * Fits and scores one repository (requirements 4.1 to 4.7): measures constants and fits the review constants on the
 * training weeks, runs the model over the holdout weeks, and sets the verdict. It does no I/O and makes no network
 * request; the same Snapshot, pool and options always give the same Calibration, Run_IDs included.
 */
export function calibrate(snapshot: Snapshot, options: CalibrateOptions = {}): Calibration {
  const split = options.trainWeeks ?? DEFAULT_TRAIN_WEEKS;
  const history = options.history ?? [];
  const view = trainingView(snapshot, split);

  const measured = measureConstants(view);
  const multipliers = resolveMultipliers(measured, options.pool ?? [], split);
  const fixed = fixedConstants(measured, multipliers.values);
  const fit = fitReviewConstants(view, fixed, {
    ...(options.grid === undefined ? {} : { grid: options.grid }),
    ...(options.dt === undefined ? {} : { dt: options.dt }),
  });

  // The constants are fixed from here on. The end-of-training state is still read through the training view.
  const constants = { ...fixed, ...fit.fitted };
  const end = endOfTraining(view);
  const holdoutStart = { BKLG0: end.BKLG0, REV0: end.REV0, GHOST0: ghostStart(end.reworkRate, fit.fitted.REWTIM) };
  const backtest = runBacktest(snapshot, split, constants, holdoutStart, baselineLevels(view), options.dt);
  const { forecast, staleOpen } = forecastInputs(snapshot, fit.fitted.REWTIM, split);

  return {
    repo: snapshot.repo,
    version: CALIBRATION_VERSION,
    history,
    historyNote: history.length === 0 ? FIRST_NOTE : HISTORY_NOTE,
    snapshotHash: sha256Hex(serializeSnapshot(snapshot)),
    engineVersion: ENGINE_SEMANTICS_VERSION,
    settings: { trainWeeks: split, holdoutWeeks: WEEKS - split },
    constants,
    abandonment: measured.abandonment,
    pooled: multipliers.pooled,
    pooledFrom: multipliers.pooledFrom,
    start: { training: fit.start, holdout: holdoutStart },
    forecast,
    staleOpen,
    trainingError: fit.trainingError,
    holdoutError: backtest.holdoutError,
    baselineError: backtest.baselineError,
    verdict: verdictOf(backtest.holdoutError, backtest.baselineError),
    runIds: { training: fit.trainingRunId, holdout: backtest.runId },
  };
}

/** The bytes written to `data/repos/`: sorted keys, two-space indent, `\n` line endings. */
export function serializeCalibration(calibration: Calibration): string {
  return canonicalJson(calibration);
}
