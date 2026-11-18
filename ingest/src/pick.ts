import { codeUnitOrder } from './canonical-json.ts';
import type { IngestConfig } from './config.ts';
import { postGraphQL, type GithubDeps } from './github/graphql.ts';

export const SEARCH_QUERY = `query CountAgentPrs($q: String!) { search(query: $q, type: ISSUE, first: 1) { issueCount } }`;

export interface PickedRepo {
  readonly repo: string;
  /** Agent PRs created since the cut-off, summed over every agent account. */
  readonly agentPrs: number;
}

/** The search string for one candidate and one author (`repo:o/n is:pr author:<login> created:>=<since>`). */
export function searchQuery(repo: string, login: string, since: string): string {
  return `repo:${repo} is:pr author:"${login}" created:>=${since}`;
}

/**
 * Counts agent PRs per candidate with one search call per agent account, then ranks by count (highest
 * first) with `owner/name` as the tie-break, and keeps the first `limit`.
 */
export async function pickRepos(
  candidates: readonly string[],
  config: Pick<IngestConfig, 'agentAccounts'>,
  since: string,
  deps: GithubDeps,
  limit = 10,
): Promise<PickedRepo[]> {
  const picked: PickedRepo[] = [];
  for (const repo of candidates) {
    let total = 0;
    for (const login of config.agentAccounts) {
      total += await issueCount(searchQuery(repo, login, since), deps);
    }
    picked.push({ repo, agentPrs: total });
  }
  return picked
    .sort((a, b) => b.agentPrs - a.agentPrs || codeUnitOrder(a.repo, b.repo))
    .slice(0, limit);
}

async function issueCount(q: string, deps: GithubDeps): Promise<number> {
  const json = await postGraphQL(SEARCH_QUERY, { q }, deps);
  const count = (json as { data?: { search?: { issueCount?: unknown } } }).data?.search?.issueCount;
  if (typeof count !== 'number') throw new Error('GitHub search returned no issueCount.');
  return count;
}
