import { DEFAULT_CONFIG, type IngestConfig } from '../config.ts';
import { DAY_MS, addMonths, dateMs, mondayOnOrBefore } from '../dates.ts';
import type { PrRecord } from '../types.ts';
import { GitHubServerError, defaultHttp, defaultSleep, postGraphQL, type GithubDeps, type HttpFn } from './graphql.ts';
import { parsePr, type RawPr } from './parse-pr.ts';

/** Days before the Window start that a PR may have been created and still count (requirement 1.1). */
export const LEAD_IN_DAYS = 30;
/**
 * Page sizes, tried in order. A page that still fails after its retries is asked again at the next size,
 * and the size that worked is kept for later pages. A failure at the last size ends the fetch.
 */
export const PAGE_SIZES: readonly number[] = [50, 25, 12, 6];

export const PULL_REQUESTS_QUERY = `query PullRequests($owner: String!, $name: String!, $after: String, $first: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequests(first: $first, after: $after, states: [MERGED, CLOSED, OPEN], orderBy: {field: CREATED_AT, direction: DESC}) {
      pageInfo { hasNextPage endCursor }
      nodes {
        number
        title
        body
        createdAt
        mergedAt
        closedAt
        additions
        deletions
        changedFiles
        author { login __typename }
        labels(first: 10) { nodes { name } }
        reviews(first: 1) { nodes { submittedAt } }
      }
    }
  }
}`;

export interface FetchOptions {
  /** Defaults to `GITHUB_TOKEN` from the environment. */
  readonly token?: string;
  readonly http?: HttpFn;
  readonly sleep?: (seconds: number) => Promise<void>;
  readonly config?: IngestConfig;
  /** Page sizes to try in order (default PAGE_SIZES). */
  readonly pageSizes?: readonly number[];
}

/** The first day of the Window: the Monday on or before `asOf` minus `sinceMonths` months. */
export function windowStartFor(asOf: string, sinceMonths: number): string {
  return mondayOnOrBefore(addMonths(asOf, -sinceMonths));
}

/**
 * Fetches the merged, closed and open PRs of a public repository created from 30 days before the Window start
 * up to and including `asOf`. Pages stop at the first PR older than the cut-off, because the list is
 * ordered newest first. A PR that is still open has mergedAt and closedAt null. Each page is cached, so a repeated call with the same arguments sends no request.
 */
export async function fetchRepo(
  owner: string,
  name: string,
  sinceMonths = 9,
  asOf: string = new Date().toISOString().slice(0, 10),
  options: FetchOptions = {},
): Promise<PrRecord[]> {
  const config = options.config ?? DEFAULT_CONFIG;
  const deps: GithubDeps = {
    token: options.token ?? process.env.GITHUB_TOKEN,
    http: options.http ?? defaultHttp,
    sleep: options.sleep ?? defaultSleep,
    cacheDir: config.cacheDir,
  };
  const pageSizes = options.pageSizes ?? PAGE_SIZES;
  const cutoffMs = dateMs(windowStartFor(asOf, sinceMonths)) - LEAD_IN_DAYS * DAY_MS;
  const endMs = dateMs(asOf) + DAY_MS;

  const byNumber = new Map<number, PrRecord>();
  let after: string | null = null;
  let sizeIndex = 0;
  for (;;) {
    let json: unknown;
    for (;;) {
      const first = pageSizes[sizeIndex] ?? 0;
      try {
        json = await postGraphQL(PULL_REQUESTS_QUERY, { owner, name, after, first }, deps);
        break;
      } catch (error) {
        if (!(error instanceof GitHubServerError)) throw error;
        if (sizeIndex + 1 >= pageSizes.length) {
          const where = after === null ? 'first page' : `page after cursor "${after}"`;
          throw new Error(
            `GitHub kept answering HTTP ${error.status} for the ${where} of ${owner}/${name} at page size ${first}. ` +
              'Run the fetch again later; pages already fetched are cached.',
          );
        }
        sizeIndex += 1;
      }
    }
    const connection = pullRequestsOf(json, owner, name);
    let reachedCutoff = false;
    for (const raw of connection.nodes) {
      const createdMs = Date.parse(raw.createdAt);
      if (createdMs < cutoffMs) {
        reachedCutoff = true;
        break;
      }
      if (createdMs < endMs && !byNumber.has(raw.number)) byNumber.set(raw.number, parsePr(raw, config));
    }
    if (reachedCutoff || !connection.pageInfo.hasNextPage || connection.pageInfo.endCursor === null) break;
    after = connection.pageInfo.endCursor;
  }
  return [...byNumber.values()].sort((a, b) => b.number - a.number);
}

interface Connection {
  readonly nodes: readonly RawPr[];
  readonly pageInfo: { readonly hasNextPage: boolean; readonly endCursor: string | null };
}

function pullRequestsOf(json: unknown, owner: string, name: string): Connection {
  const repository = (json as { data?: { repository?: { pullRequests?: Connection } | null } } | null)?.data?.repository;
  if (repository === null || repository === undefined || repository.pullRequests === undefined) {
    throw new Error(`Repository ${owner}/${name} was not found or is not public.`);
  }
  return repository.pullRequests;
}
