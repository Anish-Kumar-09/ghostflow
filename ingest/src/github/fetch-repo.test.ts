import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, type IngestConfig } from '../config.ts';
import { sha256Hex } from '../hash.ts';
import { buildSnapshot, serializeSnapshot } from '../snapshot.ts';
import { pagedHttp, serverError, slicedHttp } from '../testing/fake-http.testutil.ts';
import { windowStartFor, fetchRepo, PAGE_SIZES, PULL_REQUESTS_QUERY } from './fetch-repo.ts';

const TEST_DATA = fileURLToPath(new URL('../../test-data/', import.meta.url));
const pages = {
  first: JSON.parse(readFileSync(join(TEST_DATA, 'pulls-page-1.json'), 'utf8')) as unknown,
  'cursor-1': JSON.parse(readFileSync(join(TEST_DATA, 'pulls-page-2.json'), 'utf8')) as unknown,
};
const AS_OF = '2026-11-18';

function configWithCache(): IngestConfig {
  return { ...DEFAULT_CONFIG, cacheDir: mkdtempSync(join(tmpdir(), 'twin-fetch-')) };
}

describe('fetchRepo', () => {
  it('computes the Window start and the lead-in cut-off from asOf', () => {
    expect(windowStartFor(AS_OF, 9)).toBe('2026-02-16');
  });

  it('returns the records in the lead-in window, with exactly the criterion 1.1 fields and no body', async () => {
    const { http } = pagedHttp(pages);
    const records = await fetchRepo('acme', 'widgets', 9, AS_OF, { token: 't', http, config: configWithCache() });
    expect(records.map((r) => r.number)).toEqual([30, 29, 28, 20]);
    expect(records.every((r) => !('title' in r) && !('body' in r))).toBe(true);
    expect(records[1]?.revertsTitleHash).toBe(sha256Hex('Add retry to client'));
    expect(records[0]?.footerMatch).toBe(true);
    expect(records[2]?.refs).toEqual([17, 20]);
  });

  it('stops paging at the first PR older than the cut-off and drops PRs created after asOf', async () => {
    const { http, requests } = pagedHttp(pages);
    const records = await fetchRepo('acme', 'widgets', 9, AS_OF, { token: 't', http, config: configWithCache() });
    expect(requests).toHaveLength(2);
    expect(records.find((r) => r.number === 31)).toBeUndefined();
    expect(records.find((r) => r.number === 19)).toBeUndefined();
  });

  it('a second call with the same arguments makes no request', async () => {
    const { http, requests } = pagedHttp(pages);
    const config = configWithCache();
    const first = await fetchRepo('acme', 'widgets', 9, AS_OF, { token: 't', http, config });
    const second = await fetchRepo('acme', 'widgets', 9, AS_OF, { token: 'other', http, config });
    expect(requests).toHaveLength(2);
    expect(second).toEqual(first);
  });

  it('fails with a missing token when nothing is cached', async () => {
    const { http, requests } = pagedHttp(pages);
    await expect(
      fetchRepo('acme', 'widgets', 9, AS_OF, { token: '', http, config: configWithCache() }),
    ).rejects.toThrow(/GITHUB_TOKEN is not set/);
    expect(requests).toHaveLength(0);
  });
});

describe('fetchRepo with open PRs (backtest-v2 2.1)', () => {
  const openPages = {
    first: JSON.parse(readFileSync(join(TEST_DATA, 'pulls-open-page.json'), 'utf8')) as unknown,
  };

  it('asks for merged, closed and open PRs', () => {
    expect(PULL_REQUESTS_QUERY).toContain('states: [MERGED, CLOSED, OPEN]');
  });

  it('returns a PR still open with mergedAt and closedAt null, next to merged and closed PRs, each once', async () => {
    const { http, requests } = pagedHttp(openPages);
    const records = await fetchRepo('acme', 'widgets', 9, AS_OF, { token: 't', http, config: configWithCache() });
    expect(requests).toHaveLength(1);
    expect(records.map((r) => r.number)).toEqual([40, 39, 38, 37]);
    const open = records.filter((r) => r.mergedAt === null && r.closedAt === null);
    expect(open.map((r) => r.number)).toEqual([40, 39]);
    expect(records.find((r) => r.number === 38)?.closedAt).toBe('2026-11-14T09:00:00Z');
    expect(records.find((r) => r.number === 40)?.firstReviewAt).toBe('2026-11-17T09:00:00Z');
    expect(records.every((r) => !('title' in r) && !('body' in r))).toBe(true);
  });

  it('puts the open PRs in the open WIP of every week from their creation to the last week of the Snapshot', async () => {
    const { http } = pagedHttp(openPages);
    const records = await fetchRepo('acme', 'widgets', 9, AS_OF, { token: 't', http, config: configWithCache() });
    const snapshot = buildSnapshot({ repo: 'acme/widgets', asOf: AS_OF, config: DEFAULT_CONFIG, records });
    const last = snapshot.series[snapshot.series.length - 1];
    // The last week of the Window (week 38) ends on 2026-11-16, so #40 (created that day) is outside it, and #39 is the open PR it counts.
    const weekOf = (iso: string): number => Math.floor((Date.parse(iso) - Date.parse(`${snapshot.windowStart}T00:00:00Z`)) / (7 * 86_400_000));
    const created39 = weekOf('2026-11-12T09:00:00Z');
    expect(snapshot.series[created39 - 1]?.openAtEnd.all).toBe(0);
    expect(snapshot.series[created39]?.openAtEnd.all).toBeGreaterThanOrEqual(1);
    expect(last?.openAtEnd.all).toBeGreaterThanOrEqual(1);
    // #38 closes unmerged in its own week and is counted there, #37 is merged and is not.
    const closedWeek = weekOf('2026-11-14T09:00:00Z');
    expect(snapshot.series[closedWeek]?.closedUnmerged.all).toBe(1);
    expect(snapshot.series.reduce((total, week) => total + week.closedUnmerged.all, 0)).toBe(1);
  });
});

/** `count` PR nodes, numbered `count` down to 1, created one per day back from 2026-11-10 (all inside the lead-in window). */
function syntheticNodes(count: number): unknown[] {
  return Array.from({ length: count }, (_, i) => {
    const number = count - i;
    const created = new Date(Date.UTC(2026, 10, 10) - i * 86_400_000).toISOString();
    return {
      number,
      title: `PR ${number}`,
      body: number % 7 === 0 ? 'Generated with Claude Code' : 'Plain change.',
      createdAt: created,
      mergedAt: number % 5 === 0 ? null : created,
      closedAt: created,
      additions: number,
      deletions: 1,
      changedFiles: 1,
      author: { login: number % 3 === 0 ? 'copilot-swe-agent' : 'alice', __typename: number % 3 === 0 ? 'Bot' : 'User' },
      labels: { nodes: [] },
      reviews: { nodes: [] },
    };
  });
}

function options(http: ReturnType<typeof slicedHttp>['http'], sleeps: number[] = []) {
  return {
    token: 't',
    http,
    config: configWithCache(),
    sleep: async (seconds: number) => {
      sleeps.push(seconds);
    },
  };
}

describe('fetchRepo adaptive page size', () => {
  const nodes = syntheticNodes(120);

  it('asks for at most 10 labels and takes the page size as a variable', () => {
    expect(PAGE_SIZES).toEqual([50, 25, 12, 6]);
    expect(PULL_REQUESTS_QUERY).toContain('labels(first: 10)');
    expect(PULL_REQUESTS_QUERY).toContain('first: $first');
  });

  it('a page that fails at 50 is retried at 25, later pages stay at 25, and the Snapshot equals the no-failure run', async () => {
    const clean = slicedHttp(nodes);
    const cleanRecords = await fetchRepo('acme', 'widgets', 9, AS_OF, options(clean.http));
    expect(clean.requests.map((r) => r.first)).toEqual([50, 50, 50]);

    const sleeps: number[] = [];
    const failing = slicedHttp(nodes, 25);
    const records = await fetchRepo('acme', 'widgets', 9, AS_OF, options(failing.http, sleeps));
    expect(failing.requests.map((r) => r.first)).toEqual([50, 50, 50, 50, 25, 25, 25, 25, 25]);
    expect(sleeps).toEqual([2, 4, 8]);

    expect(records.map((r) => r.number)).toEqual(Array.from({ length: 120 }, (_, i) => 120 - i));
    expect(records).toEqual(cleanRecords);
    const snapshotOf = (r: typeof records) =>
      serializeSnapshot(buildSnapshot({ repo: 'acme/widgets', asOf: AS_OF, config: DEFAULT_CONFIG, records: r }));
    expect(snapshotOf(records)).toBe(snapshotOf(cleanRecords));
  });

  it('halves down to 6 and keeps the size that worked', async () => {
    const { http, requests } = slicedHttp(nodes, 6);
    const records = await fetchRepo('acme', 'widgets', 9, AS_OF, options(http));
    expect(records).toHaveLength(120);
    const sizes = [...new Set(requests.map((r) => r.first))];
    expect(sizes).toEqual([50, 25, 12, 6]);
    expect(requests.filter((r) => r.first === 50)).toHaveLength(4);
    expect(requests.slice(-3).every((r) => r.first === 6)).toBe(true);
  });

  it('fails below 6 with the page cursor and the last page size in the message', async () => {
    const pageTwo = syntheticNodes(120);
    // First page works at any size up to 50; every request after the first cursor fails.
    const inner = slicedHttp(pageTwo);
    const requests: { first: number; after: string | null }[] = [];
    const http: typeof inner.http = async (request) => {
      const variables = (JSON.parse(request.body) as { variables: { first: number; after: string | null } }).variables;
      requests.push(variables);
      return variables.after === null ? inner.http(request) : serverError(502);
    };
    const error = await fetchRepo('acme', 'widgets', 9, AS_OF, options(http)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(/cursor "c50"/);
    expect((error as Error).message).toMatch(/page size 6/);
    expect((error as Error).message).toMatch(/502/);
    expect(requests.filter((r) => r.after === 'c50').map((r) => r.first)).toEqual([
      ...Array<number>(4).fill(50),
      ...Array<number>(4).fill(25),
      ...Array<number>(4).fill(12),
      ...Array<number>(4).fill(6),
    ]);
  });

  it('names the first page when the failure is on the first request', async () => {
    const http = slicedHttp(nodes, 0).http;
    await expect(fetchRepo('acme', 'widgets', 9, AS_OF, options(http))).rejects.toThrow(/first page .*page size 6/);
  });

  it('does not halve the page for an error that is not a server error', async () => {
    const requests: number[] = [];
    const http: ReturnType<typeof slicedHttp>['http'] = async (request) => {
      requests.push((JSON.parse(request.body) as { variables: { first: number } }).variables.first);
      return { status: 404, retryAfter: null, json: null };
    };
    await expect(fetchRepo('acme', 'widgets', 9, AS_OF, options(http))).rejects.toThrow(/HTTP 404/);
    expect(requests).toEqual([50]);
  });

  it('a PR that appears on two pages is returned once', async () => {
    const overlapping = {
      first: {
        data: { repository: { pullRequests: { pageInfo: { hasNextPage: true, endCursor: 'cursor-1' }, nodes: syntheticNodes(3) } } },
      },
      'cursor-1': {
        data: { repository: { pullRequests: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: syntheticNodes(4) } } },
      },
    };
    const { http } = pagedHttp(overlapping);
    const records = await fetchRepo('acme', 'widgets', 9, AS_OF, { token: 't', http, config: configWithCache() });
    expect(records.map((r) => r.number)).toEqual([4, 3, 2, 1]);
  });

  it('a cached page is not served for a different page size', async () => {
    const config = configWithCache();
    const small = slicedHttp(nodes, 25);
    await fetchRepo('acme', 'widgets', 9, AS_OF, { token: 't', http: small.http, config, sleep: async () => undefined });
    const big = slicedHttp(nodes);
    await fetchRepo('acme', 'widgets', 9, AS_OF, { token: 't', http: big.http, config, sleep: async () => undefined });
    expect(big.requests.map((r) => r.first)).toEqual([50, 50, 50]);
  });
});

describe('fetchRepo pageSizes option (resurrection-ui 1.1)', () => {
  const nodes = syntheticNodes(120);

  it('asks for the first listed size, and falls back to the next one on a 502', async () => {
    const { http, requests } = slicedHttp(nodes, 50);
    const records = await fetchRepo('acme', 'widgets', 9, AS_OF, { ...options(http), pageSizes: [100, 50] });
    expect(requests[0]?.first).toBe(100);
    expect(requests.slice(-2).every((r) => r.first === 50)).toBe(true);
    expect(records).toHaveLength(120);
  });

  it('keeps 100 when the server accepts it', async () => {
    const { http, requests } = slicedHttp(nodes);
    await fetchRepo('acme', 'widgets', 9, AS_OF, { ...options(http), pageSizes: [100, 50] });
    expect(requests.map((r) => r.first)).toEqual([100, 100]);
  });

  it('is the default list when the option is absent', async () => {
    const { http, requests } = slicedHttp(nodes);
    await fetchRepo('acme', 'widgets', 9, AS_OF, options(http));
    expect(requests[0]?.first).toBe(PAGE_SIZES[0]);
  });
});