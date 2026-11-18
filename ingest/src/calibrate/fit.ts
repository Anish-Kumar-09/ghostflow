import { errorReport, fitLoss, type ErrorReport } from './metrics.ts';
import { ghostStart, startOfWindow, type Measured } from './measure.ts';
import { runWindow, type StartConstants } from './model-run.ts';
import { coordinateSearch, DEFAULT_GRIDS, type Fitted, type Grids } from './search.ts';
import type { TrainingView } from './views.ts';
import type { Multipliers } from './pooled.ts';

/** The measured constants a model run needs, with the agent multipliers resolved (own or pooled). */
export type FixedConstants = Pick<Measured, 'ARRATE' | 'AGSHR' | 'REVIEWERS' | 'DEFH' | 'ABSHR' | 'ABTIM'> & Multipliers;

export function fixedConstants(measured: Measured, multipliers: Multipliers): FixedConstants {
  return {
    ARRATE: measured.ARRATE,
    AGSHR: measured.AGSHR,
    REVIEWERS: measured.REVIEWERS,
    DEFH: measured.DEFH,
    ABSHR: measured.ABSHR,
    ABTIM: measured.ABTIM,
    AGSIZE: multipliers.AGSIZE,
    AGREV: multipliers.AGREV,
    AGDEF: multipliers.AGDEF,
  };
}

export interface Fit {
  readonly fitted: Fitted;
  /** The start state of the training run, measured at the start of week 0. */
  readonly start: StartConstants;
  readonly trainingError: ErrorReport;
  /** Run_ID of the training run with the fitted constants. */
  readonly trainingRunId: string;
  readonly loss: number;
  readonly sweeps: number;
  readonly evaluations: number;
}

export interface FitOptions {
  /** Grids for the search; tests pass coarse ones. */
  readonly grid?: Grids;
  /** Replaces the DT of the model file. Only tests set it, to run faster. */
  readonly dt?: number;
}

/** The weekly series the training fit is scored on, read from the training view only. */
export function trainingActuals(view: TrainingView): { readonly merges: number[]; readonly wip: number[]; readonly arrivals: number[] } {
  return {
    merges: view.series.map((week) => week.merged.all),
    wip: view.series.map((week) => week.openAtEnd.all),
    arrivals: view.series.map((week) => week.newWork.all),
  };
}

/**
 * Fits `REVRATE`, `REVDLY` and `REWTIM` on the training weeks (criterion 4.2). Each evaluation runs `delivery.dyn` with
 * `USEARR=1` and the training `ARRTAB`, from the start of week 0, and scores the weekly merges and open WIP against the
 * data. The start of the rework delay depends on `REWTIM`, so `GHOST0` is recomputed for every candidate.
 */
export function fitReviewConstants(view: TrainingView, fixed: FixedConstants, options: FitOptions = {}): Fit {
  const begin = startOfWindow(view);
  const actual = trainingActuals(view);
  const startFor = (REWTIM: number): StartConstants => ({
    BKLG0: begin.BKLG0,
    REV0: begin.REV0,
    GHOST0: ghostStart(begin.reworkRate, REWTIM),
  });

  let firstError: string | undefined;
  const evaluate = (candidate: Fitted): number => {
    const run = runWindow({ ...fixed, ...candidate }, startFor(candidate.REWTIM), actual.arrivals, view.split, options.dt);
    if (!run.ok) {
      firstError ??= `${run.error.code}: ${run.error.message}`;
      return Number.POSITIVE_INFINITY;
    }
    return fitLoss(errorReport(actual, run.weekly));
  };

  const search = coordinateSearch(options.grid ?? DEFAULT_GRIDS, evaluate);
  if (!Number.isFinite(search.loss)) {
    throw new Error(`Calibration failed: the engine rejected every value of the review constants (${firstError ?? 'no error given'}).`);
  }
  const start = startFor(search.fitted.REWTIM);
  const final = runWindow({ ...fixed, ...search.fitted }, start, actual.arrivals, view.split, options.dt);
  if (!final.ok) throw new Error(`Calibration failed: ${final.error.code}: ${final.error.message}`);
  return {
    fitted: search.fitted,
    start,
    trainingError: errorReport(actual, final.weekly),
    trainingRunId: final.result.runId,
    loss: search.loss,
    sweeps: search.sweeps,
    evaluations: search.evaluations,
  };
}
