import { restateRepo } from '../calibrate/restate.ts';
import { DATA_REPOS_DIR, repoFileStem } from '../repo-files.ts';

/**
 * `npm run restate -w ingest -- <owner>/<name>`: recomputes only the start state of the forecast and the stale open PR report
 * in the repository's Calibration_File. It does not calibrate, fit, backtest or touch the history, and it makes no network request.
 */
const repo = process.argv[2];
if (repo === undefined) {
  process.stderr.write('Usage: npm run restate -w ingest -- <owner>/<name>\n');
  process.exit(1);
}
repoFileStem(repo);
try {
  const { before, calibration, path } = restateRepo(DATA_REPOS_DIR, repo);
  const stale = calibration.staleOpen;
  process.stdout.write(
    `Wrote ${path}\n  BKLG0 ${before.BKLG0} -> ${calibration.forecast.BKLG0}, REV0 ${before.REV0} -> ${calibration.forecast.REV0}\n` +
      (stale === null
        ? '  No PR merged in training, so none is called stale.\n'
        : `  ${stale.stale} of ${stale.openPrs} open PRs are older than ${stale.cutoffWeeks.toFixed(2)} weeks (p95 of time to merge) and are left out.\n`),
  );
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
