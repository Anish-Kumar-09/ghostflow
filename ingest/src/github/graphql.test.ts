import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { limited, ok, scriptedHttp } from '../testing/fake-http.testutil.ts';
import { MAX_RETRIES, postGraphQL, type GithubDeps } from './graphql.ts';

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
