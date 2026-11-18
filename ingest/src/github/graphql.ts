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
/** Used when a 403 or 429 comes without `retry-after`. */
export const DEFAULT_RETRY_AFTER_SECONDS = 60;

/**
 * POSTs one GraphQL query. A cached response returns with no request and no token check.
 * A 403 or 429 waits `retry-after` seconds and retries; the sixth consecutive limited response fails.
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

  for (let attempt = 0; ; attempt++) {
    const response = await deps.http({ url: GRAPHQL_URL, headers, body });
    if (response.status === 403 || response.status === 429) {
      if (attempt >= MAX_RETRIES) {
        throw new Error(
          `GitHub rate limit: still limited after ${attempt + 1} attempts (last retry-after: ${response.retryAfter ?? 'missing'}).`,
        );
      }
      await deps.sleep(parseRetryAfter(response.retryAfter));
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
  const response = await fetch(request.url, { method: 'POST', headers: { ...request.headers }, body: request.body });
  const json: unknown = await response.json().catch(() => null);
  return { status: response.status, retryAfter: response.headers.get('retry-after'), json };
};

export const defaultSleep = (seconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, seconds * 1000));
