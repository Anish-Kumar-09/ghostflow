import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RawPr } from '@reality-twin/ingest/src/github/parse-pr.ts';
import { slicedHttp } from '@reality-twin/ingest/src/testing/fake-http.testutil.ts';
import type { HttpFn } from '@reality-twin/ingest/src/github/graphql.ts';
import { createDayCache } from './cache.ts';
import type { TwinDeps } from './handler.ts';
import type { FetchFn } from './preflight.ts';
import { createThrottle } from './throttle.ts';

/** The instant every test Lookup runs at: asOf 2026-11-18, Window start 2026-02-16, lead-in cut-off 2026-01-17. */
export const NOW_MS = Date.parse('2026-11-18T12:00:00Z');
export const TOKEN = 'ghp_test_token_never_shown_0123456789';
const DAY = 86_400_000;

export interface NodeOptions {
  readonly count?: number;
  readonly login?: (i: number) => string;
  readonly title?: (i: number) => string;
  readonly size?: (i: number) => number;
}

/**
 * PR nodes in GraphQL's shape, newest first, spread evenly from the lead-in cut-off to the day before asOf. Four in
 * five merge two days after they open, one in ten closes unmerged, the rest stay open; one in eight reverts the PR
 * before it.
 */
export function generatedNodes(options: NodeOptions = {}): RawPr[] {
  const count = options.count ?? 240;
  const first = Date.parse('2026-01-18T09:00:00Z');
  const last = Date.parse('2026-11-16T09:00:00Z');
  const nodes: RawPr[] = [];
  for (let i = 0; i < count; i += 1) {
    const created = first + Math.floor(((last - first) * i) / Math.max(1, count - 1));
    const kind = i % 10;
    const merged = kind < 8 ? new Date(created + 2 * DAY).toISOString() : null;
    const closed = kind === 8 ? new Date(created + 3 * DAY).toISOString() : merged;
    const title = options.title?.(i) ?? `Change ${i}`;
    nodes.push({
      number: 1000 + i,
      title: i % 8 === 7 ? `Revert "${options.title?.(i - 1) ?? `Change ${i - 1}`}"` : title,
      body: i % 5 === 0 ? `Follow-up to #${999 + i}` : 'Plain change.',
      createdAt: new Date(created).toISOString(),
      mergedAt: merged,
      closedAt: closed,
      additions: options.size?.(i) ?? 20 + (i % 7) * 15,
      deletions: 5,
      changedFiles: 2,
      author: { login: options.login?.(i) ?? `dev${i % 6}`, __typename: 'User' },
      labels: { nodes: [] },
      reviews: { nodes: kind < 9 ? [{ submittedAt: new Date(created + DAY / 2).toISOString() }] : [] },
    });
  }
  return nodes.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export interface RestScript {
  readonly repoStatus?: number;
  readonly private?: boolean;
  readonly fullName?: string;
  readonly searchStatus?: number;
  readonly totalCount?: number;
  readonly headers?: Record<string, string>;
}

/** A REST fake for the preflight: the repository call and the search call, recorded. */
export function fakeRest(script: RestScript = {}): { fetchFn: FetchFn; urls: string[]; headers: Record<string, string>[] } {
  const urls: string[] = [];
  const headers: Record<string, string>[] = [];
  const fetchFn: FetchFn = async (url, init) => {
    urls.push(url);
    headers.push(init.headers);
    const json = (status: number, body: unknown): Response =>
      new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...(script.headers ?? {}) } });
    if (url.includes('/search/issues')) return json(script.searchStatus ?? 200, { total_count: script.totalCount ?? 240 });
    return json(script.repoStatus ?? 200, { full_name: script.fullName ?? 'acme/widgets', private: script.private ?? false });
  };
  return { fetchFn, urls, headers };
}

export interface Harness {
  readonly deps: TwinDeps;
  readonly urls: string[];
  readonly pageRequests: { first: number; after: string | null }[];
  readonly sleeps: number[];
}

/** Handler deps with fakes everywhere: REST, GraphQL pages, clock, sleep, pool, cache, throttle and temp folder. */
export function harness(options: { rest?: RestScript; nodes?: readonly unknown[]; http?: HttpFn; now?: () => number; env?: Record<string, string | undefined>; tmpDir?: string } = {}): Harness {
  const rest = fakeRest(options.rest);
  const sliced = slicedHttp(options.nodes ?? generatedNodes());
  const sleeps: number[] = [];
  return {
    deps: {
      env: options.env ?? { GITHUB_TOKEN: TOKEN },
      fetchFn: rest.fetchFn,
      http: options.http ?? sliced.http,
      sleep: async (seconds) => {
        sleeps.push(seconds);
      },
      now: options.now ?? (() => NOW_MS),
      pool: () => [],
      cache: createDayCache(),
      throttle: createThrottle(),
      tmpDir: options.tmpDir ?? mkdtempSync(join(tmpdir(), 'twin-api-')),
    },
    urls: rest.urls,
    pageRequests: sliced.requests,
    sleeps,
  };
}

export function twinRequest(repo: string, client = '203.0.113.7'): Request {
  return new Request(`https://twin.test/api/twin?repo=${encodeURIComponent(repo)}`, { headers: { 'x-forwarded-for': `${client}, 10.0.0.1` } });
}
