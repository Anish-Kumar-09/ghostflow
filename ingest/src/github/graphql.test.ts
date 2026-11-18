import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { limited, ok, scriptedHttp, serverError } from '../testing/fake-http.testutil.ts';
import { GitHubServerError, MAX_RETRIES, NO_ANSWER, postGraphQL, type GithubDeps } from './graphql.ts';

function depsWith(http: GithubDeps['http'], sleeps: number[]): GithubDeps {
  return {
    token: 'test-token',
    http,
    sleep: async (seconds) => {
      sleeps.push(seconds);
    },
    cacheDir: mkdtempSync(join(tmpdir(), 'twin-graphql-')),
  };
}

const QUERY = 'query Q { viewer { login } }';

describe('postGraphQL rate limits', () => {
  it('a 429 with retry-after 7 sleeps 7 seconds and retries', async () => {
    const sleeps: number[] = [];
    const { http, requests } = scriptedHttp([limited('7'), ok({ data: { value: 1 } })]);
    const result = await postGraphQL(QUERY, {}, depsWith(http, sleeps));
    expect(result).toEqual({ data: { value: 1 } });
    expect(sleeps).toEqual([7]);
    expect(requests).toHaveLength(2);
  });

  it('a sixth consecutive 429 fails with a message that names the rate limit', async () => {
    const sleeps: number[] = [];
    const { http, requests } = scriptedHttp(Array.from({ length: MAX_RETRIES + 1 }, () => limited('1')));
    await expect(postGraphQL(QUERY, {}, depsWith(http, sleeps))).rejects.toThrow(/GitHub rate limit/);
    expect(requests).toHaveLength(MAX_RETRIES + 1);
    expect(sleeps).toHaveLength(MAX_RETRIES);
  });

  it('a limited response without retry-after waits 60 seconds', async () => {
    const sleeps: number[] = [];
    const { http } = scriptedHttp([limited(null), ok({ data: {} })]);
    await postGraphQL(QUERY, {}, depsWith(http, sleeps));
    expect(sleeps).toEqual([60]);
  });
});

describe('postGraphQL token and errors', () => {
  it('a missing token fails before any request and does not print a token', async () => {
    const { http, requests } = scriptedHttp([]);
    const error = await postGraphQL(QUERY, {}, { ...depsWith(http, []), token: undefined }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(/GITHUB_TOKEN is not set/);
    expect(requests).toHaveLength(0);
  });

  it('sends the token only in the Authorization header', async () => {
    const { http, requests } = scriptedHttp([ok({ data: {} })]);
    await postGraphQL(QUERY, {}, depsWith(http, []));
    expect(requests[0]?.headers.Authorization).toBe('Bearer test-token');
    expect(requests[0]?.body).not.toContain('test-token');
  });

  it('a GraphQL errors array fails with the first message', async () => {
    const { http } = scriptedHttp([ok({ errors: [{ message: 'Field x is missing' }] })]);
    await expect(postGraphQL(QUERY, {}, depsWith(http, []))).rejects.toThrow('Field x is missing');
  });
});

describe('postGraphQL server errors', () => {
  it('retries a 502 with the 2, 4 and 8 second schedule and succeeds on the fourth attempt', async () => {
    const sleeps: number[] = [];
    const { http, requests } = scriptedHttp([serverError(502), serverError(502), serverError(502), ok({ data: { value: 1 } })]);
    const result = await postGraphQL(QUERY, {}, depsWith(http, sleeps));
    expect(result).toEqual({ data: { value: 1 } });
    expect(sleeps).toEqual([2, 4, 8]);
    expect(requests).toHaveLength(4);
  });

  it('two 502 answers then success sleeps 2 and 4', async () => {
    const sleeps: number[] = [];
    const { http } = scriptedHttp([serverError(502), serverError(502), ok({ data: {} })]);
    await postGraphQL(QUERY, {}, depsWith(http, sleeps));
    expect(sleeps).toEqual([2, 4]);
  });

  it.each([502, 503, 504])('a fourth consecutive %i fails with GitHubServerError after exactly 4 requests', async (status) => {
    const sleeps: number[] = [];
    const { http, requests } = scriptedHttp(Array.from({ length: 4 }, () => serverError(status)));
    const error = await postGraphQL(QUERY, {}, depsWith(http, sleeps)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GitHubServerError);
    expect((error as GitHubServerError).status).toBe(status);
    expect((error as Error).message).toBe(`GitHub responded with HTTP ${status} after 4 attempts.`);
    expect(requests).toHaveLength(4);
    expect(sleeps).toEqual([2, 4, 8]);
  });

  it.each([400, 401, 404, 500])('a %i is not retried', async (status) => {
    const sleeps: number[] = [];
    const { http, requests } = scriptedHttp([serverError(status), ok({ data: {} })]);
    await expect(postGraphQL(QUERY, {}, depsWith(http, sleeps))).rejects.toThrow(`GitHub responded with HTTP ${status}.`);
    expect(requests).toHaveLength(1);
    expect(sleeps).toEqual([]);
  });

  it('a 502 response is never cached', async () => {
    const deps = depsWith(scriptedHttp([serverError(502), ok({ data: { value: 2 } })]).http, []);
    await postGraphQL(QUERY, {}, deps);
    const { http, requests } = scriptedHttp([]);
    expect(await postGraphQL(QUERY, {}, { ...deps, http })).toEqual({ data: { value: 2 } });
    expect(requests).toHaveLength(0);
  });

  it('server-error attempts and rate-limit retries are counted apart', async () => {
    const sleeps: number[] = [];
    const { http } = scriptedHttp([serverError(502), limited('1'), serverError(503), limited('1'), serverError(502), ok({ data: {} })]);
    await postGraphQL(QUERY, {}, depsWith(http, sleeps));
    expect(sleeps).toEqual([2, 1, 4, 1, 8]);
  });
});

describe('postGraphQL answers that are not usable (backtest-v2 refetch)', () => {
  const noBody = { status: 200, retryAfter: null, json: null } as const;
  const noConnection = { status: NO_ANSWER, retryAfter: null, json: null } as const;

  it('retries a 200 without a JSON body and does not cache it', async () => {
    const sleeps: number[] = [];
    const deps = depsWith(scriptedHttp([noBody, ok({ data: { value: 2 } })]).http, sleeps);
    expect(await postGraphQL(QUERY, {}, deps)).toEqual({ data: { value: 2 } });
    expect(sleeps).toEqual([2]);
    // The cache holds the good answer, not the null: a second call makes no request.
    const again = scriptedHttp([]);
    expect(await postGraphQL(QUERY, {}, { ...deps, http: again.http })).toEqual({ data: { value: 2 } });
    expect(again.requests).toHaveLength(0);
  });

  it('retries a failed connection on the 2, 4 and 8 second schedule, then throws a GitHubServerError that says so', async () => {
    const sleeps: number[] = [];
    const { http, requests } = scriptedHttp([noConnection, noConnection, noConnection, noConnection]);
    const error = await postGraphQL(QUERY, {}, depsWith(http, sleeps)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GitHubServerError);
    expect((error as Error).message).toMatch(/no usable answer after 4 attempts/);
    expect(sleeps).toEqual([2, 4, 8]);
    expect(requests).toHaveLength(4);
  });

  it('never caches a null answer', async () => {
    const deps = depsWith(scriptedHttp([noBody, noBody, noBody, noBody]).http, []);
    await postGraphQL(QUERY, {}, deps).catch(() => undefined);
    const next = scriptedHttp([ok({ data: { value: 3 } })]);
    expect(await postGraphQL(QUERY, {}, { ...deps, http: next.http })).toEqual({ data: { value: 3 } });
    expect(next.requests).toHaveLength(1);
  });
});
