import { existsSync } from 'node:fs';
import { calibrationPath, readCalibrationFile, readSnapshotFile, snapshotPath, writeCalibrationFile } from '../repo-files.ts';
import { sha256Hex } from '../hash.ts';
import { serializeSnapshot, type Snapshot } from '../snapshot.ts';
import { forecastInputs } from './forecast.ts';
import type { Calibration } from './types.ts';

/**
 * Recomputes the start state of the forecast (`forecast.BKLG0`, `forecast.REV0`) and the `staleOpen` report of an existing
 * Calibration_File, and changes nothing else. It is a definition of the start state, not a calibration: no constant is
 * fitted, no backtest is run, the holdout window is not read, and `history`, `version`, the errors, the verdict and the run
 * IDs stay as they are. It refuses a file that was made from another Snapshot.
 */
export function restateStartState(calibration: Calibration, snapshot: Snapshot): Calibration {
  if (calibration.snapshotHash !== sha256Hex(serializeSnapshot(snapshot))) {
    throw new Error(`The calibration of ${calibration.repo} was not made from this Snapshot; calibrate it again first.`);
  }
  const REWTIM = calibration.constants.REWTIM;
  if (REWTIM === undefined) throw new Error(`The calibration of ${calibration.repo} has no REWTIM.`);
  const next = forecastInputs(snapshot, REWTIM, calibration.settings.trainWeeks);
  return {
    ...calibration,
    forecast: { ...calibration.forecast, BKLG0: next.forecast.BKLG0, REV0: next.forecast.REV0 },
    staleOpen: next.staleOpen,
  };
}

export interface RestateRepoResult {
  readonly before: Calibration['forecast'];
  readonly calibration: Calibration;
  readonly path: string;
}

/** `npm run restate`: reads the repository's Snapshot and Calibration_File, restates the start state, and writes the file back. */
export function restateRepo(dir: string, repo: string): RestateRepoResult {
  const snapshotFile = snapshotPath(dir, repo);
  const calibrationFile = calibrationPath(dir, repo);
  if (!existsSync(snapshotFile) || !existsSync(calibrationFile)) {
    throw new Error(`Both ${snapshotFile} and ${calibrationFile} must exist.`);
  }
  const old = readCalibrationFile(calibrationFile);
  const calibration = restateStartState(old, readSnapshotFile(snapshotFile));
  return { before: old.forecast, calibration, path: writeCalibrationFile(dir, calibration) };
}
