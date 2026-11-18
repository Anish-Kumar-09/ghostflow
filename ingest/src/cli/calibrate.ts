import { calibrateRepo, describeCalibration } from '../calibrate/run.ts';
import { DATA_REPOS_DIR, repoFileStem } from '../repo-files.ts';

/**
 * `npm run calibrate -w ingest -- <owner>/<name>`: calibrates the repository's Snapshot and writes its
 * Calibration_File to `data/repos/`. It makes no network request.
 */
const repo = process.argv[2];
if (repo === undefined) {
  process.stderr.write('Usage: npm run calibrate -w ingest -- <owner>/<name>\n');
  process.exit(1);
}
repoFileStem(repo);
try {
  const { calibration, path } = calibrateRepo(DATA_REPOS_DIR, repo);
  process.stdout.write(`Wrote ${path}\n${describeCalibration(calibration)}`);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
