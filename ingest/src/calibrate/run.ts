import { existsSync, readFileSync } from 'node:fs';
import { calibrationPath, readAllSnapshots, readSnapshotFile, snapshotPath, writeCalibrationFile } from '../repo-files.ts';
import { calibrate, type CalibrateOptions } from './calibrate.ts';
import { historyFrom, type PreviousCalibration } from './history.ts';
import type { ErrorReport } from './metrics.ts';
import type { Calibration } from './types.ts';

export interface CalibrateRepoResult {
  readonly calibration: Calibration;
  readonly path: string;
}

/**
 * `npm run calibrate`: reads the repository's Snapshot and every other Snapshot in `dir` (for pooled multipliers),
 * calibrates, and writes the Calibration_File next to the Snapshot. It reads and writes files and does nothing else:
 * no network request is made anywhere in the calibration (criterion 4.1).
 */
export function calibrateRepo(dir: string, repo: string, options: Omit<CalibrateOptions, 'pool'> = {}): CalibrateRepoResult {
  const path = snapshotPath(dir, repo);
  if (!existsSync(path)) throw new Error(`Run npm run fetch -w ingest -- ${repo} first (no Snapshot at ${path}).`);
  const snapshot = readSnapshotFile(path);
  const pool = readAllSnapshots(dir).filter((other) => other.repo !== snapshot.repo);
  const previousPath = calibrationPath(dir, repo);
  const previous = existsSync(previousPath) ? (JSON.parse(readFileSync(previousPath, 'utf8')) as PreviousCalibration) : undefined;
  const calibration = calibrate(snapshot, { history: historyFrom(previous), ...options, pool });
  return { calibration, path: writeCalibrationFile(dir, calibration) };
}

function percent(value: number | null): string {
  return value === null ? 'n/a (no week with a non-zero actual)' : `${(value * 100).toFixed(1)}%`;
}

function errorLine(label: string, error: ErrorReport): string {
  return `  ${label}: merges per week ${percent(error.mergesMape)} (${error.mergesWeeksUsed} of ${error.weeks} weeks), open PRs ${percent(error.wipMape)} (${error.wipWeeksUsed} of ${error.weeks} weeks)`;
}

/** The verdict in plain words, as the calibrate-repo skill asks for (step 4). */
export function describeCalibration(calibration: Calibration): string {
  const { settings, pooled, pooledFrom, verdict } = calibration;
  const lines = [
    `${calibration.repo}: fitted on weeks 0 to ${settings.trainWeeks - 1}, scored on the next ${settings.holdoutWeeks} weeks.`,
    'Mean absolute percentage error on the holdout weeks (lower is better):',
    errorLine('training', calibration.trainingError),
    errorLine('model   ', calibration.holdoutError),
    errorLine('baseline', calibration.baselineError),
    pooled.length === 0
      ? 'Pooled constants: none (this repository has enough agent PRs of its own).'
      : `Pooled constants: ${pooled.join(', ')} ${pooledFrom === 0 ? '(no other Snapshot qualified, so they are 1)' : `(mean of ${pooledFrom} other Snapshot${pooledFrom === 1 ? '' : 's'})`}.`,
    verdict === 'beats-baseline'
      ? 'Verdict: beats-baseline. The model is closer than the naive baseline for both merges per week and open PRs.'
      : 'Verdict: does-not. The model is not closer than the naive baseline for both merges per week and open PRs; show it that way.',
  ];
  return `${lines.join('\n')}\n`;
}
