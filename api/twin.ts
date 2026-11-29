import { tmpdir } from 'node:os';
import { defaultSleep, NO_ANSWER, type HttpFn } from '@reality-twin/ingest/src/github/graphql.ts';
import { createDayCache } from './_lib/twin/cache.ts';
import { handleTwin } from './_lib/twin/handler.ts';
import { defaultPool } from './_lib/twin/pool.ts';
import { createThrottle } from './_lib/twin/throttle.ts';

/** One GraphQL page may take this long before it counts as no answer (and is retried by `postGraphQL`). */
const PAGE_TIMEOUT_MS = 20_000;

const http: HttpFn = async (request) => {
  try {
    const response = await fetch(request.url, {
      method: 'POST',
      headers: { ...request.headers },
      body: request.body,
      signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
    });
    const json: unknown = await response.json().catch(() => null);
    return { status: response.status, retryAfter: response.headers.get('retry-after'), json };
  } catch {
    return { status: NO_ANSWER, retryAfter: null, json: null };
  }
};

// Per instance: the day cache and the client window live as long as the instance does.
const cache = createDayCache();
const throttle = createThrottle();

/** `GET /api/twin?repo=owner/name`: the counts and calibration of any public repository, or an error in words. */
export function GET(request: Request): Promise<Response> {
  return handleTwin(request, {
    env: process.env,
    fetchFn: (url, init) => fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(PAGE_TIMEOUT_MS) }),
    http,
    sleep: defaultSleep,
    now: Date.now,
    pool: defaultPool,
    cache,
    throttle,
    tmpDir: tmpdir(),
  });
}
