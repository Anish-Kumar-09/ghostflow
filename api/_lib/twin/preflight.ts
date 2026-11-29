import { LIMITS } from '../shared/twin-reply.ts';
import { TwinError } from './errors.ts';

/** The REST call the preflight makes. Production passes the global `fetch`; tests pass a fake. */
export type FetchFn = (url: string, init: { headers: Record<string, string>; signal?: AbortSignal }) => Promise<Response>;

export interface PreflightDeps {
  readonly token: string;
  readonly fetchFn: FetchFn;
}

export interface PreflightResult {
  /** GitHub's own spelling of `owner/name`. */
  readonly fullName: string;
  /** PRs created from the lead-in cut-off on, as GitHub search counts them. */
  readonly prCount: number;
}

const REST = 'https://api.github.com';

function headersOf(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'reality-twin-api',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

/** Seconds to wait from `retry-after`, else from `x-ratelimit-reset` (epoch seconds), else 60. */
export function waitOf(response: Response, nowMs: number): number {
  const retryAfter = Number(response.headers.get('retry-after'));
  if (response.headers.get('retry-after') !== null && Number.isFinite(retryAfter) && retryAfter >= 0) return retryAfter;
  const reset = Number(response.headers.get('x-ratelimit-reset'));
  if (response.headers.get('x-ratelimit-reset') !== null && Number.isFinite(reset)) return Math.max(0, reset - nowMs / 1000);
  return 60;
}

async function get(url: string, deps: PreflightDeps, nowMs: number): Promise<unknown> {
  let response: Response;
  try {
    response = await deps.fetchFn(url, { headers: headersOf(deps.token) });
  } catch {
    throw new TwinError('failed');
  }
  if (response.status === 404) throw new TwinError('not-found');
  if (response.status === 403 || response.status === 429) {
    throw new TwinError('rate-limited', { retryAfterSeconds: waitOf(response, nowMs) });
  }
  if (response.status !== 200) throw new TwinError('failed');
  try {
    return (await response.json()) as unknown;
  } catch {
    throw new TwinError('failed');
  }
}

/**
 * Two REST requests before any GraphQL page (design, "Existence and size check"): the repository itself, then the
 * number of PRs created since `since` (the lead-in cut-off, `YYYY-MM-DD`). Throws a TwinError for each refusal, so
 * no page is fetched for a repository that is missing, private, too small or too busy.
 */
export async function preflight(owner: string, name: string, since: string, deps: PreflightDeps, nowMs: number): Promise<PreflightResult> {
  const repo = (await get(`${REST}/repos/${owner}/${name}`, deps, nowMs)) as { private?: unknown; full_name?: unknown } | null;
  if (repo === null || typeof repo !== 'object') throw new TwinError('failed');
  if (repo.private === true) throw new TwinError('private');
  const fullName = typeof repo.full_name === 'string' ? repo.full_name : `${owner}/${name}`;

  const query = `repo:${fullName} type:pr created:>=${since}`;
  const search = (await get(`${REST}/search/issues?q=${encodeURIComponent(query)}&per_page=1`, deps, nowMs)) as {
    total_count?: unknown;
  } | null;
  const prCount = search?.total_count;
  if (typeof prCount !== 'number' || !Number.isInteger(prCount) || prCount < 0) throw new TwinError('failed');
  if (prCount > LIMITS.maxPrs) throw new TwinError('too-busy', { prCount });
  if (prCount < LIMITS.minPrs) throw new TwinError('too-few');
  return { fullName, prCount };
}
