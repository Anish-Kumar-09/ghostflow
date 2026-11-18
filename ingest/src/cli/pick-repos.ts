import { DEFAULT_CONFIG } from '../config.ts';
import { windowStartFor, LEAD_IN_DAYS } from '../github/fetch-repo.ts';
import { addDays } from '../dates.ts';
import { CANDIDATES } from '../candidates.ts';
import { defaultHttp, defaultSleep } from '../github/graphql.ts';
import { pickRepos } from '../pick.ts';

/**
 * `npm run pick-repos -w ingest`: prints the ten candidates with the most agent PRs in the Window
 * (plus the lead-in). Read-only; writes nothing.
 */
const asOf = new Date().toISOString().slice(0, 10);
const since = addDays(windowStartFor(asOf, 9), -LEAD_IN_DAYS);
const token = process.env.GITHUB_TOKEN;
const deps = { token, http: defaultHttp, sleep: defaultSleep, cacheDir: DEFAULT_CONFIG.cacheDir };

const top = await pickRepos(CANDIDATES, DEFAULT_CONFIG, since, deps, 10);
const lines = top.map((entry, index) => `${index + 1}. ${entry.repo}  ${entry.agentPrs} agent PRs since ${since}`);
process.stdout.write(`${lines.join('\n')}\n`);
