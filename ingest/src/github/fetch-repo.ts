import { DEFAULT_CONFIG, type IngestConfig } from '../config.ts';
import { DAY_MS, addMonths, dateMs, mondayOnOrBefore } from '../dates.ts';
import type { PrRecord } from '../types.ts';
import { defaultHttp, defaultSleep, postGraphQL, type GithubDeps, type HttpFn } from './graphql.ts';
import { parsePr, type RawPr } from './parse-pr.ts';

/** Days before the Window start that a PR may have been created and still count (requirement 1.1). */
export const LEAD_IN_DAYS = 30;
export const PAGE_SIZE = 100;

export const PULL_REQUESTS_QUERY = `query PullRequests($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequests(first: ${PAGE_SIZE}, after: $after, states: [MERGED, CLOSED], orderBy: {field: CREATED_AT, direction: DESC}) {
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
        labels(first: 20) { nodes { name } }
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
}

/** The first day of the Window: the Monday on or before `asOf` minus `sinceMonths` months. */
export function windowStartFor(asOf: string, sinceMonths: number): string {
  return mondayOnOrBefore(addMonths(asOf, -sinceMonths));
}

/**
 * Fetches the closed or merged PRs of a public repository created from 30 days before the Window start
 * up to and including `asOf`. Pages stop at the first PR older than the cut-off, because the list is
 * ordered newest first. Each page is cached, so a repeated call with the same arguments sends no request.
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
  const cutoffMs = dateMs(windowStartFor(asOf, sinceMonths)) - LEAD_IN_DAYS * DAY_MS;
  const endMs = dateMs(asOf) + DAY_MS;

  const records: PrRecord[] = [];
  let after: string | null = null;
  for (;;) {
    const json = await postGraphQL(PULL_REQUESTS_QUERY, { owner, name, after }, deps);
    const connection = pullRequestsOf(json, owner, name);
    let reachedCutoff = false;
    for (const raw of connection.nodes) {
      const createdMs = Date.parse(raw.createdAt);
      if (createdMs < cutoffMs) {
        reachedCutoff = true;
        break;
      }
      if (createdMs < endMs) records.push(parsePr(raw, config));
    }
    if (reachedCutoff || !connection.pageInfo.hasNextPage || connection.pageInfo.endCursor === null) break;
    after = connection.pageInfo.endCursor;
  }
  return records;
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
