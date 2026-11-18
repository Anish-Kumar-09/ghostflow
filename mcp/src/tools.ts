import { existsSync } from 'node:fs';
import {
  calibrate,
  calibrationPath,
  COMPARE_OUTPUTS,
  COMPARE_WEEKS,
  compare,
  DATA_REPOS_DIR,
  readAllSnapshots,
  readCalibrationFile,
  readSnapshotFile,
  simulate,
  simulateRepo,
  snapshotPath,
  valueAtWeek,
  type CalibrateOptions,
  type Overrides,
  type RunResult,
  type SimulationResult,
} from '@reality-twin/ingest';

/**
 * One number a tool returns, with the variable it is, the week it belongs to (null for a whole window), and the
 * Run_ID of the engine run it came from. A number with no engine run behind it (a measured constant, the naive
 * baseline) has `runId: null`, so a caller can always tell which numbers the engine computed (requirement 6.2).
 */
export interface Figure {
  readonly variable: string;
  readonly week: number | null;
  readonly value: number | null;
  readonly runId: string | null;
  /** Which of the runs or sides the number belongs to, when a tool returns more than one. */
  readonly side?: string;
}

export interface RepoEntry {
  readonly repo: string;
  readonly asOf: string;
  readonly hasCalibration: boolean;
}

/** The Snapshots in `dir`, with whether each one has a Calibration_File. Reads files only. */
export function listRepos(dir: string = DATA_REPOS_DIR): { readonly repos: readonly RepoEntry[] } {
  return {
    repos: readAllSnapshots(dir).map((snapshot) => ({
      repo: snapshot.repo,
      asOf: snapshot.asOf,
      hasCalibration: existsSync(calibrationPath(dir, snapshot.repo)),
    })),
  };
}

export interface SimulateArgs {
  readonly repo: string;
  readonly overrides?: Overrides;
  readonly weeks?: number;
}

/** The Figures of one run at the compared weeks (up to the run's length), for the five outputs of criterion 3.5. */
function runFigures(run: RunResult, side: string, weeks: number): Figure[] {
  const figures: Figure[] = [];
  for (const week of COMPARE_WEEKS.filter((w) => w <= weeks)) {
    for (const variable of COMPARE_OUTPUTS) {
      figures.push({ variable, week, value: valueAtWeek(run, variable, week), runId: run.runId, side });
    }
  }
  return figures;
}

function errorFigures(result: SimulationResult): Figure[] {
  const { holdoutError, baselineError } = result.calibration;
  return [
    { variable: 'holdout.mergesMape', week: null, value: holdoutError.mergesMape, runId: result.calibration.holdoutRunId, side: 'holdout' },
    { variable: 'holdout.wipMape', week: null, value: holdoutError.wipMape, runId: result.calibration.holdoutRunId, side: 'holdout' },
    { variable: 'baseline.mergesMape', week: null, value: baselineError.mergesMape, runId: null, side: 'naive-baseline' },
    { variable: 'baseline.wipMape', week: null, value: baselineError.wipMape, runId: null, side: 'naive-baseline' },
  ];
}

/**
 * `simulate`: the calibrated baseline and the scenario at weeks 4, 8 and 13, with the verdict and the holdout and
 * baseline errors from the Calibration_File (requirements 5.6 and 6.2). Reads files only.
 */
export function simulateTool(args: SimulateArgs, dir: string = DATA_REPOS_DIR): {
  readonly repo: string;
  readonly overrides: readonly string[];
  readonly verdict: string;
  readonly figures: readonly Figure[];
} {
  const result = simulateRepo(args.repo, args.overrides ?? {}, args.weeks, dir);
  return {
    repo: result.repo,
    overrides: result.overrides,
    verdict: result.calibration.verdict,
    figures: [
      ...runFigures(result.baseline, 'baseline', result.weeks),
      ...runFigures(result.scenario, 'scenario', result.weeks),
      ...errorFigures(result),
    ],
  };
}

export interface CalibrateArgs {
  readonly repo: string;
  readonly trainWeeks?: number;
}

const FITTED = new Set(['REVRATE', 'REVDLY', 'REWTIM']);

/**
 * `calibrate` from the existing Snapshot, with no network request and no file written (requirement 6.1). Pooled
 * multipliers come from the other Snapshots in `dir`. A fitted constant carries the training run's Run_ID; a measured
 * one has none.
 */
export function calibrateTool(
  args: CalibrateArgs,
  dir: string = DATA_REPOS_DIR,
  options: Pick<CalibrateOptions, 'grid'> = {},
): {
  readonly repo: string;
  readonly verdict: string;
  readonly pooled: readonly string[];
  readonly figures: readonly Figure[];
} {
  const path = snapshotPath(dir, args.repo);
  if (!existsSync(path)) throw new Error(`Run npm run fetch -w ingest -- ${args.repo} first (no Snapshot at ${path}).`);
  const snapshot = readSnapshotFile(path);
  const pool = readAllSnapshots(dir).filter((other) => other.repo !== snapshot.repo);
  const calibration = calibrate(snapshot, {
    pool,
    ...(args.trainWeeks === undefined ? {} : { trainWeeks: args.trainWeeks }),
    ...(options.grid === undefined ? {} : { grid: options.grid }),
  });
  const constantFigures = Object.entries(calibration.constants).map(([variable, value]) => ({
    variable,
    week: null,
    value,
    runId: FITTED.has(variable) ? calibration.runIds.training : null,
    side: 'constant',
  }));
  return {
    repo: calibration.repo,
    verdict: calibration.verdict,
    pooled: calibration.pooled,
    figures: [
      ...constantFigures,
      { variable: 'pooledFrom', week: null, value: calibration.pooledFrom, runId: null, side: 'constant' },
      { variable: 'trainWeeks', week: null, value: calibration.settings.trainWeeks, runId: null, side: 'settings' },
      { variable: 'holdout.mergesMape', week: null, value: calibration.holdoutError.mergesMape, runId: calibration.runIds.holdout, side: 'holdout' },
      { variable: 'holdout.wipMape', week: null, value: calibration.holdoutError.wipMape, runId: calibration.runIds.holdout, side: 'holdout' },
      { variable: 'baseline.mergesMape', week: null, value: calibration.baselineError.mergesMape, runId: null, side: 'naive-baseline' },
      { variable: 'baseline.wipMape', week: null, value: calibration.baselineError.wipMape, runId: null, side: 'naive-baseline' },
    ],
  };
}

export interface CompareArgs {
  readonly repo: string;
  /** The overrides of run `a` and run `b`. Each run is a scenario of the calibrated model. */
  readonly a: Overrides;
  readonly b: Overrides;
  readonly weeks?: number;
}

/**
 * `compare`: two scenarios of one repository, at weeks 4, 8 and 13. Each delta is `b` minus `a` and carries no
 * Run_ID of its own; the two Run_IDs are returned next to the deltas.
 */
export function compareTool(args: CompareArgs, dir: string = DATA_REPOS_DIR): {
  readonly aRunId: string;
  readonly bRunId: string;
  readonly figures: readonly Figure[];
} {
  const path = calibrationPath(dir, args.repo);
  if (!existsSync(path)) throw new Error(`Run npm run calibrate -w ingest -- ${args.repo} first (no Calibration_File at ${path}).`);
  const calibration = readCalibrationFile(path);
  const runA = simulate(calibration, args.a, args.weeks).scenario;
  const runB = simulate(calibration, args.b, args.weeks).scenario;
  const comparison = compare(runA, runB);
  const figures: Figure[] = comparison.deltas.flatMap((entry) => [
    { variable: entry.variable, week: entry.week, value: entry.a, runId: comparison.aRunId, side: 'a' },
    { variable: entry.variable, week: entry.week, value: entry.b, runId: comparison.bRunId, side: 'b' },
    { variable: entry.variable, week: entry.week, value: entry.delta, runId: null, side: 'delta' },
  ]);
  return { aRunId: comparison.aRunId, bRunId: comparison.bRunId, figures };
}
