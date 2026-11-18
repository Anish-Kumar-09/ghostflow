import { cacheKey, readCached, writeCached } from './cache.ts';

/** A request as the HTTP function sees it. The body is the exact text that is hashed for the cache. */
export interface HttpRequest {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

export interface HttpResponse {
  readonly status: number;
  /** The `retry-after` header, or null when absent. */
  readonly retryAfter: string | null;
  /** The parsed JSON body, or null when the body is not JSON. */
  readonly json: unknown;
}

export type HttpFn = (request: HttpRequest) => Promise<HttpResponse>;

export interface GithubDeps {
  /** From `GITHUB_TOKEN`. Never printed. */
  readonly token: string | undefined;
  readonly http: HttpFn;
  /** Waits this many seconds. Injected so tests run without waiting. */
  readonly sleep: (seconds: number) => Promise<void>;
  readonly cacheDir: string;
}

export const GRAPHQL_URL = 'https://api.github.com/graphql';
/** Retries after the first attempt, so a request is sent at most six times. */
export const MAX_RETRIES = 5;
/** Used when a 403 or 429 comes without etry-after. */
export const DEFAULT_RETRY_AFTER_SECONDS = 60;
/** The status of a request that got no usable answer: the connection failed or timed out, or a 200 had no JSON body. */
export const NO_ANSWER = 0;
/** Statuses GitHub's gateway answers when a query is too expensive to finish in time, and NO_ANSWER. They are transient. */
export const RETRYABLE_SERVER_STATUSES: readonly number[] = [502, 503, 504, NO_ANSWER];
/** Requests sent for one query when the gateway keeps answering 502, 503 or 504. */
export const SERVER_ERROR_ATTEMPTS = 4;
/** Seconds waited before attempts 2, 3 and 4. */
export const SERVER_BACKOFF_SECONDS: readonly number[] = [2, 4, 8];

/** Thrown when GitHub still answers 502, 503 or 504 after every attempt. The caller may try a cheaper query. */
export class GitHubServerError extends Error {
  readonly status: number;
  constructor(status: number, attempts: number) {
    super(status === NO_ANSWER ? `GitHub gave no usable answer after ${attempts} attempts.` : `GitHub responded with HTTP ${status} after ${attempts} attempts.`);
    this.name = 'GitHubServerError';
    this.status = status;
  }
}

/**
 * POSTs one GraphQL query. A cached response returns with no request and no token check.
 * A 403 or 429 waits `retry-after` seconds and retries; the sixth consecutive limited response fails.
 * A 502, 503 or 504, a failed connection or a 200 without a JSON body waits 2, 4 and 8 seconds and retries; the fourth one throws `GitHubServerError`.
 * The two kinds are counted apart. Only a complete 200 without GraphQL errors is cached.
 */
export async function postGraphQL(query: string, variables: Readonly<Record<string, unknown>>, deps: GithubDeps): Promise<unknown> {
  const body = JSON.stringify({ query, variables });
  const key = cacheKey(body);
  const cached = readCached(deps.cacheDir, key);
  if (cached !== undefined) return cached;

  if (deps.token === undefined || deps.token === '') {
    throw new Error('GITHUB_TOKEN is not set. Put it in the server environment or .env, never in the repository.');
  }
  const headers = {
    Authorization: `Bearer ${deps.token}`,
    'Content-Type': 'application/json',
    'User-Agent': 'reality-twin-ingest',
  };

  let limited = 0;
  let serverErrors = 0;
  for (;;) {
    const answer = await deps.http({ url: GRAPHQL_URL, headers, body });
    // A 200 whose body is not a JSON object is a cut-off answer: it is retried and never cached.
    const response = answer.status === 200 && (typeof answer.json !== 'object' || answer.json === null) ? { ...answer, status: NO_ANSWER } : answer;
    if (response.status === 403 || response.status === 429) {
      if (limited >= MAX_RETRIES) {
        throw new Error(
          `GitHub rate limit: still limited after ${limited + 1} attempts (last retry-after: ${response.retryAfter ?? 'missing'}).`,
        );
      }
      limited += 1;
      await deps.sleep(parseRetryAfter(response.retryAfter));
      continue;
    }
    if (RETRYABLE_SERVER_STATUSES.includes(response.status)) {
      serverErrors += 1;
      if (serverErrors >= SERVER_ERROR_ATTEMPTS) throw new GitHubServerError(response.status, serverErrors);
      await deps.sleep(SERVER_BACKOFF_SECONDS[serverErrors - 1] ?? 0);
      continue;
    }
    if (response.status !== 200) throw new Error(`GitHub responded with HTTP ${response.status}.`);
    const firstError = graphqlError(response.json);
    if (firstError !== null) throw new Error(`GitHub GraphQL error: ${firstError}`);
    writeCached(deps.cacheDir, key, response.json);
    return response.json;
  }
}

/** Seconds from a `retry-after` value; 60 when it is missing or not a number. */
export function parseRetryAfter(value: string | null): number {
  if (value === null) return DEFAULT_RETRY_AFTER_SECONDS;
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : DEFAULT_RETRY_AFTER_SECONDS;
}

function graphqlError(json: unknown): string | null {
  if (typeof json !== 'object' || json === null || !('errors' in json)) return null;
  const errors = (json as { errors: unknown }).errors;
  if (!Array.isArray(errors) || errors.length === 0) return null;
  const first: unknown = errors[0];
  const message = typeof first === 'object' && first !== null && 'message' in first ? String(first.message) : 'unknown error';
  return message;
}

/** The HTTP function used in production: Node's global `fetch`. */
export const defaultHttp: HttpFn = async (request) => {
  try {
    const response = await fetch(request.url, { method: 'POST', headers: { ...request.headers }, body: request.body });
    const json: unknown = await response.json().catch(() => null);
    return { status: response.status, retryAfter: response.headers.get('retry-after'), json };
  } catch {
    return { status: NO_ANSWER, retryAfter: null, json: null };
  }
};

export const defaultSleep = (seconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, seconds * 1000));
