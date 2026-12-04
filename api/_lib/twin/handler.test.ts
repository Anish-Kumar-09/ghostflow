import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { simulate } from '@reality-twin/ingest';
import { DEFAULT_CONFIG } from '@reality-twin/ingest/src/config.ts';
import type { HttpFn } from '@reality-twin/ingest/src/github/graphql.ts';
import { parsePr } from '@reality-twin/ingest/src/github/parse-pr.ts';
import { buildSnapshot } from '@reality-twin/ingest/src/snapshot.ts';
import { slicedHttp } from '@reality-twin/ingest/src/testing/fake-http.testutil.ts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isTwinReply, LIMITS, type TwinReply } from '../shared/twin-reply.ts';
import { handleTwin } from './handler.ts';
import { generatedNodes, harness, NOW_MS, TOKEN, twinRequest } from './twin.testutil.ts';

const COARSE = { REVRATE: [0.5, 2, 8], REVDLY: [0.2, 1, 4], REWTIM: [0.5, 2, 6] };

async function bodyOf(response: Response): Promise<TwinReply & Record<string, unknown>> {
  return (await response.json()) as TwinReply & Record<string, unknown>;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('handleTwin: the whole path', () => {
  it('turns recorded pages into a summary that passes isTwinReply and runs in the engine', async () => {
    const h = harness();
    const response = await handleTwin(twinRequest('acme/widgets'), h.deps);
    expect(response.status).toBe(200);
    expect(response.headers.get('x-twin-cache')).toBe('miss');
    expect(response.headers.get('cache-control')).toBe('public, s-maxage=86400');
    const reply = await bodyOf(response);
    expect(isTwinReply(reply)).toBe(true);
    if (reply.status !== 'ok') throw new Error('expected ok');
    expect(reply.summary.repo).toBe('acme/widgets');
    expect(reply.notice).toEqual({ windowStart: '2026-02-16', asOf: '2026-11-18', prCount: reply.summary.prCount });
    expect(h.pageRequests.map((r) => r.first)).toEqual([100, 100, 100]);
    for (const preset of reply.summary.presets) {
      const result = simulate(reply.summary.calibration, preset.overrides);
      expect(result.scenario.runId).not.toBe('');
    }
  });

  it('answers a repeat from the cache with no request and the same bytes', async () => {
    const h = harness();
    const first = await (await handleTwin(twinRequest('acme/widgets'), { ...h.deps, grid: COARSE })).text();
    const requests = h.urls.length + h.pageRequests.length;
    const again = await handleTwin(twinRequest('ACME/widgets'), { ...h.deps, grid: COARSE });
    expect(again.headers.get('x-twin-cache')).toBe('hit');
    expect(await again.text()).toBe(first);
    expect(h.urls.length + h.pageRequests.length).toBe(requests);
  });

  it('lists the pooled multipliers when the repository has few agent PRs', async () => {
    const agentNodes = generatedNodes({ login: (i) => (i % 2 === 0 ? 'Copilot' : `dev${i % 5}`), size: (i) => (i % 2 === 0 ? 200 : 40) });
    const pooled = buildSnapshot({
      repo: 'other/pooled',
      asOf: '2026-11-18',
      config: DEFAULT_CONFIG,
      records: agentNodes.map((node) => parsePr(node, DEFAULT_CONFIG)),
    });
    const h = harness();
    const self = { ...pooled, repo: 'acme/widgets' };
    const response = await handleTwin(twinRequest('acme/widgets'), { ...h.deps, grid: COARSE, pool: () => [pooled, self] });
    const reply = await bodyOf(response);
    if (reply.status !== 'ok') throw new Error('expected ok');
    expect([...reply.summary.calibration.pooled].sort()).toEqual(['AGDEF', 'AGREV', 'AGSIZE']);
    expect(reply.summary.calibration.pooledFrom).toBe(1);
  });
});

describe('handleTwin: refusals', () => {
  it.each([
    ['junk', 'bad-name', 400],
    ['a/b/c', 'bad-name', 400],
    ['../x', 'bad-name', 400],
    ['acme/..', 'bad-name', 400],
  ])('%s is %s', async (repo, code, status) => {
    const h = harness();
    const response = await handleTwin(twinRequest(repo), h.deps);
    expect(response.status).toBe(status);
    expect((await bodyOf(response)).code).toBe(code);
    expect(h.urls).toHaveLength(0);
  });

  it('a request with no repo is bad-name', async () => {
    const response = await handleTwin(new Request('https://twin.test/api/twin'), harness().deps);
    expect((await bodyOf(response)).code).toBe('bad-name');
  });

  it('a missing token is unavailable and sends no request', async () => {
    const h = harness({ env: {} });
    const response = await handleTwin(twinRequest('acme/widgets'), h.deps);
    expect(response.status).toBe(503);
    expect((await bodyOf(response)).code).toBe('unavailable');
    expect(h.urls).toHaveLength(0);
  });

  it.each([
    [{ repoStatus: 404 }, 'not-found', 404],
    [{ private: true }, 'private', 404],
    [{ repoStatus: 403, headers: { 'retry-after': '90' } }, 'rate-limited', 429],
    [{ repoStatus: 429 }, 'rate-limited', 429],
    [{ repoStatus: 500 }, 'failed', 502],
    [{ searchStatus: 403, headers: { 'x-ratelimit-reset': String(NOW_MS / 1000 + 300) } }, 'rate-limited', 429],
    [{ searchStatus: 422 }, 'failed', 502],
    [{ totalCount: 99 }, 'too-few', 422],
  ])('REST %j maps to %s', async (rest, code, status) => {
    const h = harness({ rest });
    const response = await handleTwin(twinRequest('acme/widgets'), h.deps);
    expect(response.status).toBe(status);
    const reply = await bodyOf(response);
    expect(isTwinReply(reply)).toBe(true);
    expect(reply.code).toBe(code);
    expect(h.pageRequests).toHaveLength(0);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('a rate limit tells the wait in minutes and in a header', async () => {
    const h = harness({ rest: { repoStatus: 403, headers: { 'x-ratelimit-reset': String(NOW_MS / 1000 + 300) } } });
    const response = await handleTwin(twinRequest('acme/widgets'), h.deps);
    const reply = await bodyOf(response);
    expect(reply.retryAfterSeconds).toBe(300);
    expect(reply.message).toBe("GitHub's rate limit was reached. Try again in about 5 minutes.");
    expect(response.headers.get('retry-after')).toBe('300');
  });

  it('over the cap reads a fair sample of every week instead of refusing, and says what it stands for', async () => {
    const nodes = generatedNodes({ count: 300 });
    const searches: string[] = [];
    const http: HttpFn = async (request) => {
      const query = String((JSON.parse(request.body) as { query: string }).query);
      searches.push(query);
      const weeks = [...query.matchAll(/(w\d+): search\(query: "[^"]*created:(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})"/g)];
      const data: Record<string, unknown> = {};
      for (const [, alias, from, to] of weeks) {
        const start = Date.parse(`${from}T00:00:00Z`);
        const end = Date.parse(`${to}T00:00:00Z`) + 86_400_000;
        const inWeek = nodes.filter((node) => Date.parse(node.createdAt) >= start && Date.parse(node.createdAt) < end);
        data[alias ?? ''] = { issueCount: 400, nodes: inWeek.slice(0, 15) };
      }
      return { status: 200, retryAfter: null, json: { data } };
    };
    const h = harness({ rest: { totalCount: 17_673 }, http });
    const response = await handleTwin(twinRequest('acme/widgets'), h.deps);
    expect(response.status).toBe(200);
    const reply = await bodyOf(response);
    expect(isTwinReply(reply)).toBe(true);
    if (reply.status !== 'ok') throw new Error('expected ok');
    expect(searches.length).toBeGreaterThan(1);
    expect(searches.every((query) => query.startsWith('query Sample'))).toBe(true);
    expect(reply.summary.sampledFrom).toBeGreaterThanOrEqual(400 * 40);
    expect(reply.summary.sampleRead).toBeLessThanOrEqual(15 * 45);
    expect(reply.summary.prCount).toBeGreaterThan(reply.summary.sampleRead ?? 0);
  });

  it('caches the lasting refusals for ten minutes', async () => {
    const h = harness({ rest: { totalCount: 50 } });
    await handleTwin(twinRequest('acme/widgets'), h.deps);
    const again = await handleTwin(twinRequest('acme/widgets'), h.deps);
    expect(again.headers.get('x-twin-cache')).toBe('hit');
    expect(h.urls).toHaveLength(2);
    const later = await handleTwin(twinRequest('acme/widgets'), { ...h.deps, now: () => NOW_MS + 600_000 });
    expect(later.headers.get('x-twin-cache')).toBe('miss');
  });

  it('too few merges in the training weeks is too-few after the pages', async () => {
    const open = generatedNodes({ count: 150 }).map((node) => ({ ...node, mergedAt: null, closedAt: null }));
    const h = harness({ nodes: open, rest: { totalCount: 150 } });
    const reply = await bodyOf(await handleTwin(twinRequest('acme/widgets'), h.deps));
    expect(reply.code).toBe('too-few');
  });

  it('a GraphQL "Could not resolve" (renamed between the calls) is not-found', async () => {
    const http: HttpFn = async () => ({
      status: 200,
      retryAfter: null,
      json: { errors: [{ message: "Could not resolve to a Repository with the name 'acme/widgets'." }] },
    });
    const reply = await bodyOf(await handleTwin(twinRequest('acme/widgets'), harness({ http }).deps));
    expect(reply.code).toBe('not-found');
  });
});

describe('handleTwin: the clock', () => {
  it('a 429 whose retry-after does not fit is rate-limited at once, with no sleep', async () => {
    const http: HttpFn = async () => ({ status: 429, retryAfter: '120', json: null });
    const h = harness({ http });
    const response = await handleTwin(twinRequest('acme/widgets'), h.deps);
    const reply = await bodyOf(response);
    expect(reply.code).toBe('rate-limited');
    expect(reply.retryAfterSeconds).toBe(120);
    expect(h.sleeps).toEqual([]);
  });

  it('a 429 whose wait fits is waited out and the Lookup goes on', async () => {
    const pages = slicedHttp(generatedNodes());
    let calls = 0;
    const http: HttpFn = async (request) => {
      calls += 1;
      return calls === 1 ? { status: 429, retryAfter: '3', json: null } : pages.http(request);
    };
    const h = harness({ http });
    const response = await handleTwin(twinRequest('acme/widgets'), { ...h.deps, grid: COARSE });
    expect(response.status).toBe(200);
    expect(h.sleeps).toEqual([3]);
  });

  it('a clock past the deadline is timeout, keeps the fetched pages, and a retry reads them without a request', async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'twin-deadline-'));
    let clock = NOW_MS;
    const pages = slicedHttp(generatedNodes());
    const http: HttpFn = async (request) => {
      const answer = await pages.http(request);
      clock += 51_000;
      return answer;
    };
    const first = harness({ http, now: () => clock, tmpDir });
    const response = await handleTwin(twinRequest('acme/widgets'), first.deps);
    expect(response.status).toBe(504);
    expect((await bodyOf(response)).code).toBe('timeout');
    expect(pages.requests).toHaveLength(1);

    const retry = harness({ tmpDir });
    const again = await handleTwin(twinRequest('acme/widgets'), { ...retry.deps, grid: COARSE });
    expect(again.status).toBe(200);
    expect(retry.pageRequests.map((r) => r.after)).toEqual(['c100', 'c200']);
  });
});

describe('handleTwin: the per-client limit', () => {
  it('refuses the seventh uncached Lookup from one address; cache hits do not count', async () => {
    const h = harness({ rest: { totalCount: 50 } });
    await handleTwin(twinRequest('acme/r0'), h.deps);
    for (let i = 0; i < 10; i += 1) {
      expect((await handleTwin(twinRequest('acme/r0'), h.deps)).headers.get('x-twin-cache')).toBe('hit');
    }
    for (let i = 1; i < 6; i += 1) expect((await bodyOf(await handleTwin(twinRequest(`acme/r${i}`), h.deps))).code).toBe('too-few');
    const seventh = await handleTwin(twinRequest('acme/r6'), h.deps);
    expect(seventh.status).toBe(429);
    expect((await bodyOf(seventh)).code).toBe('slow-down');
    expect((await bodyOf(await handleTwin(twinRequest('acme/r6', '198.51.100.9'), h.deps))).code).toBe('too-few');
  });
});

describe('handleTwin: the token', () => {
  it('sends the token to GitHub only, and never in a reply, a header or a log line', async () => {
    const lines: string[] = [];
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        lines.push(args.map(String).join(' '));
      });
    }
    const scripts = [{}, { repoStatus: 404 }, { repoStatus: 403 }, { totalCount: 9999 }, { totalCount: 5 }, { repoStatus: 500 }];
    const seen: string[] = [];
    for (const rest of scripts) {
      const h = harness({ rest });
      const response = await handleTwin(twinRequest('acme/widgets'), { ...h.deps, grid: COARSE });
      seen.push(await response.text(), JSON.stringify([...response.headers.entries()]));
    }
    const httpFails: HttpFn = async () => ({ status: 401, retryAfter: null, json: { message: `bad credentials ${TOKEN}` } });
    const failed = await handleTwin(twinRequest('acme/widgets'), harness({ http: httpFails }).deps);
    seen.push(await failed.text());
    for (const text of [...seen, ...lines]) expect(text).not.toContain(TOKEN);
    const sent = harness();
    await handleTwin(twinRequest('acme/widgets'), { ...sent.deps, grid: COARSE });
    expect(sent.urls.every((url) => url.startsWith('https://api.github.com/'))).toBe(true);
  });
});
