/**
 * Writes the recorded test data of twin-app: one Snapshot and its Calibration_File under `web/test-data/repos/`.
 * It uses the synthetic Snapshot of twin-core's calibration tests, so the data come from the model and not from GitHub.
 * Run once, from the repository root: `node web/test-data/make-fixture.ts`. The output is committed; tests only read it.
 */
import { fileURLToPath } from 'node:url';
import { calibrate, writeCalibrationFile, writeSnapshotFile } from '@reality-twin/ingest';
import { burstyArrivals, syntheticSnapshot, type SyntheticTruth } from '../../ingest/src/testing/synthetic.testutil.ts';
import { DEFAULT_GRIDS as G } from '../../ingest/src/calibrate/search.ts';

const TRUTH: SyntheticTruth = {
  REVRATE: G.REVRATE[9] ?? 0,
  REVDLY: G.REVDLY[10] ?? 0,
  REWTIM: G.REWTIM[7] ?? 0,
  REVIEWERS: 6,
  DEFH: 0.3,
  arrivals: burstyArrivals(),
};

const dir = fileURLToPath(new URL('./repos/', import.meta.url));
const snapshot = syntheticSnapshot(TRUTH, 'twin-app/fixture');
const snapshotFile = writeSnapshotFile(dir, snapshot);
const calibration = calibrate(snapshot);
const calibrationFile = writeCalibrationFile(dir, calibration);
process.stdout.write(`Wrote ${snapshotFile}\nWrote ${calibrationFile}\n`);
