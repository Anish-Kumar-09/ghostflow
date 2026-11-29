import { canonicalJson } from '@reality-twin/ingest/src/canonical-json.ts';
import type { Grids } from '@reality-twin/ingest/src/calibrate/search.ts';
import type { HttpFn } from '@reality-twin/ingest/src/github/graphql.ts';
import { LIMITS } from '../shared/twin-reply.ts';
import { cacheKeyOf, pageDirOf, REFUSAL_TTL_MS, type CachedReply, type DayCache } from './cache.ts';
import { CACHED_REFUSALS, STATUS_OF, TwinError } from './errors.ts';
import { lookup } from './lookup.ts';
import type { PoolFn } from './pool.ts';
import type { FetchFn } from './preflight.ts';
import { clientOf, type Throttle } from './throttle.ts';

export interface TwinDeps {
  readonly env: Readonly<Record<string, string | undefined>>;
  /** REST, for the preflight. */
  readonly fetchFn: FetchFn;
  /** GraphQL, for the pages. */
  readonly http: HttpFn;
  readonly sleep: (seconds: number) => Promise<void>;
  readonly now: () => number;
  readonly pool: PoolFn;
  readonly cache: DayCache;
  readonly throttle: Throttle;
  readonly tmpDir: string;
  /** Tests only (see `LookupDeps.grid`). */
  readonly grid?: Grids;
}

const REPO_ID = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/;

/** `owner/name` with each part a valid GitHub name and neither part `.` or `..`, else null. */
export function repoOf(value: string | null): { owner: string; name: string } | null {
  if (value === null) return null;
  const match = REPO_ID.exec(value.trim());
  if (match === null) return null;
  const [, owner = '', name = ''] = match;
  if (owner === '.' || owner === '..' || name === '.' || name === '..') return null;
  return { owner, name };
}

function send(reply: CachedReply, cache: 'hit' | 'miss' | null, retryAfterSeconds?: number): Response {
  const ok = reply.status === 200;
  const headers: Record<string, string> = {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': ok ? `public, s-maxage=${LIMITS.cacheSeconds}` : 'no-store',
  };
  if (cache !== null) headers['x-twin-cache'] = cache;
  if (retryAfterSeconds !== undefined) headers['retry-after'] = String(Math.ceil(retryAfterSeconds));
  return new Response(reply.body, { status: reply.status, headers });
}

function errorReply(error: TwinError): CachedReply {
  return { status: STATUS_OF[error.code], body: canonicalJson(error.reply()) };
}

/**
 * `GET /api/twin?repo=owner/name` (design, "`api/twin`"). Every dependency is injected; nothing here reads the
 * clock, the network or the disk on its own. The token is read from `env` and passed down; no reply holds it.
 */
export async function handleTwin(request: Request, deps: TwinDeps): Promise<Response> {
  const parsed = repoOf(new URL(request.url).searchParams.get('repo'));
  if (parsed === null) return send(errorReply(new TwinError('bad-name')), null);

  const token = deps.env.GITHUB_TOKEN;
  if (token === undefined || token.trim() === '') return send(errorReply(new TwinError('unavailable')), null);

  const nowMs = deps.now();
  const key = cacheKeyOf(`${parsed.owner}/${parsed.name}`, nowMs);
  const cached = deps.cache.get(key, nowMs);
  if (cached !== undefined) return send(cached, 'hit');

  if (!deps.throttle.take(clientOf(request), nowMs)) {
    return send(errorReply(new TwinError('slow-down')), 'miss');
  }

  try {
    const reply = await lookup(parsed.owner, parsed.name, {
      token,
      fetchFn: deps.fetchFn,
      http: deps.http,
      sleep: deps.sleep,
      now: deps.now,
      pool: deps.pool,
      pageDir: pageDirOf(deps.tmpDir, nowMs),
      ...(deps.grid === undefined ? {} : { grid: deps.grid }),
    });
    const ok: CachedReply = { status: 200, body: canonicalJson(reply) };
    deps.cache.set(key, ok, nowMs, null);
    return send(ok, 'miss');
  } catch (caught) {
    const error = caught instanceof TwinError ? caught : new TwinError('failed');
    const reply = errorReply(error);
    if (CACHED_REFUSALS.includes(error.code)) deps.cache.set(key, reply, nowMs, REFUSAL_TTL_MS);
    return send(reply, 'miss', error.retryAfterSeconds);
  }
}
