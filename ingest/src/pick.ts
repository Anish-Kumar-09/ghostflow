import { codeUnitOrder } from './canonical-json.ts';
import type { IngestConfig } from './config.ts';
import { postGraphQL, type GithubDeps } from './github/graphql.ts';

export const SEARCH_QUERY = `query CountAgentPrs($q: String!) { search(query: $q, type: ISSUE, first: 1) { issueCount } }`;
export const REPO_QUERY = `query ResolveRepo($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { nameWithOwner } }`;

/** What `pickRepos` reads from the config. */
export type PickConfig = Pick<IngestConfig, 'agentAccounts' | 'agentFooters' | 'agentSearchForms'>;

export interface PickedRepo {
  readonly repo: string;
  /** Lower bound of agent PRs created since the cut-off: `accountPrs + footerPrs`. */
  readonly agentPrs: number;
  /** PRs authored by an agent account. */
  readonly accountPrs: number;
  /** PRs with an agent footer in the body whose author is not an agent account. */
  readonly footerPrs: number;
}

export interface UnavailableRepo {
  readonly repo: string;
  /** GitHub's message, or what differed (such as the name the repository moved to). */
  readonly reason: string;
}

export interface PickResult {
  readonly picked: PickedRepo[];
  readonly unavailable: UnavailableRepo[];
}

/** The `author:` qualifier value for each distinct agent account: the configured search form, or the quoted login. */
export function agentSearchForms(config: Pick<IngestConfig, 'agentAccounts' | 'agentSearchForms'>): string[] {
  const forms = config.agentAccounts.map((login) => config.agentSearchForms[login] ?? `"${login}"`);
  return [...new Set(forms)];
}

/** `repo:o/n is:pr author:<form> created:>=<since>`. */
export function accountQuery(repo: string, form: string, since: string): string {
  return `repo:${repo} is:pr author:${form} created:>=${since}`;
}

/** `repo:o/n is:pr ("F1" OR "F2") in:body -author:<form>... created:>=<since>`; agent accounts are left out so no PR is counted twice. */
export function footerQuery(repo: string, footers: readonly string[], forms: readonly string[], since: string): string {
  const anyFooter = footers.map((footer) => `"${footer}"`).join(' OR ');
  const exclusions = forms.map((form) => ` -author:${form}`).join('');
  return `repo:${repo} is:pr (${anyFooter}) in:body${exclusions} created:>=${since}`;
}

/**
 * Counts agent PRs per candidate: PRs from the agent accounts (one search per distinct account form)
 * plus PRs with a configured footer in the body. The sum is a lower bound, because search matches
 * whole words and only the footers on the list. Ranks by count (highest first) with `owner/name` as
 * the tie-break and keeps the first `limit`. A candidate GitHub rejects or has moved is returned in
 * `unavailable` and is not ranked.
 */
export async function pickRepos(
  candidates: readonly string[],
  config: PickConfig,
  since: string,
  deps: GithubDeps,
  limit = 10,
): Promise<PickResult> {
  const forms = agentSearchForms(config);
  const picked: PickedRepo[] = [];
  const unavailable: UnavailableRepo[] = [];
  for (const repo of candidates) {
    try {
      const reason = await unavailableReason(repo, deps);
      if (reason !== null) {
        unavailable.push({ repo, reason });
        continue;
      }
      let accountPrs = 0;
      for (const form of forms) accountPrs += await issueCount(accountQuery(repo, form, since), deps);
      const footerPrs =
        config.agentFooters.length === 0 ? 0 : await issueCount(footerQuery(repo, config.agentFooters, forms, since), deps);
      picked.push({ repo, agentPrs: accountPrs + footerPrs, accountPrs, footerPrs });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!message.startsWith(GRAPHQL_ERROR_PREFIX)) throw error;
      unavailable.push({ repo, reason: message.slice(GRAPHQL_ERROR_PREFIX.length) });
    }
  }
  picked.sort((a, b) => b.agentPrs - a.agentPrs || codeUnitOrder(a.repo, b.repo));
  unavailable.sort((a, b) => codeUnitOrder(a.repo, b.repo));
  return { picked: picked.slice(0, limit), unavailable };
}

/** The error text `postGraphQL` puts in front of a GraphQL error message. */
const GRAPHQL_ERROR_PREFIX = 'GitHub GraphQL error: ';

/** Null when the repository resolves under the name given; otherwise why it cannot be searched. */
async function unavailableReason(repo: string, deps: GithubDeps): Promise<string | null> {
  const [owner = '', name = ''] = repo.split('/');
  const json = await postGraphQL(REPO_QUERY, { owner, name }, deps);
  const resolved = (json as { data?: { repository?: { nameWithOwner?: unknown } | null } }).data?.repository?.nameWithOwner;
  if (typeof resolved !== 'string') return 'GitHub did not resolve the repository.';
  if (resolved.toLowerCase() !== repo.toLowerCase()) return `moved to ${resolved}`;
  return null;
}

async function issueCount(q: string, deps: GithubDeps): Promise<number> {
  const json = await postGraphQL(SEARCH_QUERY, { q }, deps);
  const count = (json as { data?: { search?: { issueCount?: unknown } } }).data?.search?.issueCount;
  if (typeof count !== 'number') throw new Error('GitHub search returned no issueCount.');
  return count;
}
