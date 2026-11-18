import { DEFAULT_CONFIG } from '../config.ts';
import { fetchRepo } from '../github/fetch-repo.ts';
import { buildSnapshot } from '../snapshot.ts';
import { DATA_REPOS_DIR, writeSnapshotFile, repoFileStem } from '../repo-files.ts';

/**
 * `npm run fetch -w ingest -- <owner>/<name>`: fetches the repository and writes its Snapshot to
 * `data/repos/`. The one network step in the ingest; `asOf` is today's UTC date.
 */
const repo = process.argv[2];
if (repo === undefined) {
  process.stderr.write('Usage: npm run fetch -w ingest -- <owner>/<name>\n');
  process.exit(1);
}
repoFileStem(repo);
const [owner = '', name = ''] = repo.split('/');
const asOf = new Date().toISOString().slice(0, 10);

const records = await fetchRepo(owner, name, 9, asOf, { config: DEFAULT_CONFIG });
const snapshot = buildSnapshot({ repo, asOf, config: DEFAULT_CONFIG, records });
const path = writeSnapshotFile(DATA_REPOS_DIR, snapshot);
const agentCount = snapshot.agentPrCount;
process.stdout.write(
  `Wrote ${path}: ${records.length} PRs, ${agentCount} agent PRs (lower bound), ${snapshot.series.length} weeks.\n`,
);
