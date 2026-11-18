import { DEFAULT_CONFIG } from '../config.ts';
import { windowStartFor, LEAD_IN_DAYS } from '../github/fetch-repo.ts';
import { addDays } from '../dates.ts';
import { CANDIDATES } from '../candidates.ts';
import { defaultHttp, defaultSleep } from '../github/graphql.ts';
import { pickRepos, type PickResult } from '../pick.ts';

/** The text `pick-repos` prints: the ranking, a lower-bound note, and the candidates GitHub could not search. */
function formatPick(result: PickResult, since: string): string {
  const lines = result.picked.map(
    (entry, index) =>
      `${index + 1}. ${entry.repo}  ${entry.agentPrs} agent PRs since ${since} (${entry.accountPrs} by agent accounts, ${entry.footerPrs} with an agent footer)`,
  );
  lines.push('', 'Counts are lower bounds: they cover the configured agent accounts and footers only.');
  if (result.unavailable.length > 0) {
    lines.push('', 'Unavailable (not ranked):');
    for (const entry of result.unavailable) lines.push(`- ${entry.repo}: ${entry.reason}`);
  }
  return `${lines.join('\n')}\n`;
}

/**
 * `npm run pick-repos -w ingest`: prints the ten candidates with the most agent PRs in the Window
 * (plus the lead-in). Read-only; writes nothing.
 */
const asOf = new Date().toISOString().slice(0, 10);
const since = addDays(windowStartFor(asOf, 9), -LEAD_IN_DAYS);
const token = process.env.GITHUB_TOKEN;
const deps = { token, http: defaultHttp, sleep: defaultSleep, cacheDir: DEFAULT_CONFIG.cacheDir };

const result = await pickRepos(CANDIDATES, DEFAULT_CONFIG, since, deps, 10);
process.stdout.write(formatPick(result, since));
