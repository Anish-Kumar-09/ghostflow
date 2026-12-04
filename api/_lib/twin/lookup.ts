import { calibrate, summarizeRepo, type Snapshot } from '@reality-twin/ingest';
import { DEFAULT_CONFIG } from '@reality-twin/ingest/src/config.ts';
import { addDays } from '@reality-twin/ingest/src/dates.ts';
import { fetchRepo, LEAD_IN_DAYS, windowStartFor } from '@reality-twin/ingest/src/github/fetch-repo.ts';
import { fetchSampled } from '@reality-twin/ingest/src/github/fetch-sampled.ts';
import type { HttpFn } from '@reality-twin/ingest/src/github/graphql.ts';
import type { Grids } from '@reality-twin/ingest/src/calibrate/search.ts';
import { buildSnapshot } from '@reality-twin/ingest/src/snapshot.ts';
import { LIMITS, type TwinOkReply } from '../shared/twin-reply.ts';
import { RateLimited, Timeout, TwinError } from './errors.ts';
import type { PoolFn } from './pool.ts';
import { preflight, type FetchFn } from './preflight.ts';

/** Nine months back from `asOf`: the 39-week window of the preloaded repositories. */
export const SINCE_MONTHS = 9;
/** Pages of 100 first, then the fallbacks of `ingest` (design, "Page size"). */
export const LOOKUP_PAGE_SIZES: readonly number[] = [100, 50, 25, 12, 6];
/** Weeks 0 to 25 are the training weeks of `calibrate`. */
const TRAINING_WEEKS = 26;
const REPO_ID = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export interface LookupDeps {
  readonly token: string;
  readonly fetchFn: FetchFn;
  readonly http: HttpFn;
  readonly sleep: (seconds: number) => Promise<void>;
  readonly now: () => number;
  readonly pool: PoolFn;
  /** The page cache folder of today. */
  readonly pageDir: string;
  /** Tests only: a coarse search grid, as the ingest property tests use, so a property can run 100 Lookups. */
  readonly grid?: Grids;
}

/**
 * Wraps the GraphQL HTTP function and the sleep with the deadline (design, "Rate limit"). `postGraphQL` keeps its own
 * retries; only its clock is bounded. A sleep that does not fit after a 403/429 is `RateLimited`; any other sleep that
 * does not fit, and any request after the deadline, is `Timeout`.
 */
export function bounded(deps: Pick<LookupDeps, 'http' | 'sleep' | 'now'>, deadline: number): { http: HttpFn; sleep: (seconds: number) => Promise<void> } {
  let lastStatus = 0;
  return {
    http: async (request) => {
      if (deps.now() >= deadline) throw new Timeout();
      const response = await deps.http(request);
      lastStatus = response.status;
      return response;
    },
    sleep: async (seconds) => {
      const left = deadline - deps.now();
      if (seconds * 1000 >= left) {
        if (lastStatus === 403 || lastStatus === 429) throw new RateLimited(seconds);
        throw new Timeout();
      }
      await deps.sleep(seconds);
    },
  };
}

/** Maps what `fetchRepo` throws to a Lookup code. Messages of caught errors are never passed on. */
export function codeOfFetchError(error: unknown): TwinError {
  if (error instanceof TwinError) return error;
  if (error instanceof Timeout) return new TwinError('timeout');
  if (error instanceof RateLimited) return new TwinError('rate-limited', { retryAfterSeconds: error.retryAfterSeconds });
  const text = error instanceof Error ? error.message : '';
  if (/Could not resolve to a Repository|was not found or is not public/i.test(text)) return new TwinError('not-found');
  if (/rate limit/i.test(text)) return new TwinError('rate-limited');
  return new TwinError('failed');
}

function mergedInTraining(snapshot: Snapshot): number {
  return snapshot.series.filter((entry) => entry.week < TRAINING_WEEKS).reduce((sum, entry) => sum + entry.merged.all, 0);
}

/**
 * Steps 5 to 8 of the design's flow: preflight, pages, Snapshot, the 20-merged check, calibration with the pool,
 * summary. Throws a TwinError for every refusal.
 */
export async function lookup(owner: string, name: string, deps: LookupDeps): Promise<TwinOkReply> {
  const startMs = deps.now();
  const deadline = startMs + LIMITS.deadlineMs;
  const asOf = new Date(startMs).toISOString().slice(0, 10);
  const windowStart = windowStartFor(asOf, SINCE_MONTHS);
  const since = addDays(windowStart, -LEAD_IN_DAYS);

  const checked = await preflight(owner, name, since, { token: deps.token, fetchFn: deps.fetchFn }, startMs);
  const repo = REPO_ID.test(checked.fullName) ? checked.fullName : `${owner}/${name}`;
  const [fullOwner = owner, fullName = name] = repo.split('/');

  const clock = bounded(deps, deadline);
  const options = {
    token: deps.token,
    http: clock.http,
    sleep: clock.sleep,
    config: { ...DEFAULT_CONFIG, cacheDir: deps.pageDir },
    pageSizes: LOOKUP_PAGE_SIZES,
  };
  // A busy repository is read as a fair sample (the same number of PRs from every week), not refused.
  const sampled = checked.prCount > LIMITS.maxPrs;
  let records;
  let sampledFrom: number | undefined;
  let sampleRead = 0;
  try {
    if (sampled) {
      const sample = await fetchSampled(fullOwner, fullName, SINCE_MONTHS, asOf, options);
      records = sample.records;
      sampledFrom = sample.totalCount;
      sampleRead = sample.readCount;
    } else {
      records = await fetchRepo(fullOwner, fullName, SINCE_MONTHS, asOf, options);
    }
  } catch (error) {
    throw codeOfFetchError(error);
  }

  const snapshot = buildSnapshot({ repo, asOf, sinceMonths: SINCE_MONTHS, config: DEFAULT_CONFIG, records });
  if (snapshot.records.length < LIMITS.minPrs || mergedInTraining(snapshot) < LIMITS.minTrainingMerged) {
    throw new TwinError('too-few');
  }
  const pool = deps.pool().filter((other) => other.repo.toLowerCase() !== repo.toLowerCase());
  const calibration = calibrate(snapshot, deps.grid === undefined ? { pool } : { pool, grid: deps.grid });
  const base = summarizeRepo(snapshot, calibration);
  const summary = sampledFrom === undefined ? base : { ...base, sampledFrom, sampleRead };
  return {
    status: 'ok',
    summary,
    notice: { windowStart: summary.windowStart, asOf: summary.asOf, prCount: summary.prCount },
  };
}
