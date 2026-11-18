import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from './config.ts';
import type { HttpFn } from './github/graphql.ts';
import { pickRepos } from './pick.ts';

/** Answers each search with the count for its repository and author from `counts`. */
function countingHttp(counts: Record<string, number>): { http: HttpFn; queries: string[] } {
  const queries: string[] = [];
  const http: HttpFn = async (request) => {
    const q = (JSON.parse(request.body) as { variables: { q: string } }).variables.q;
    queries.push(q);
    const repo = /^repo:(\S+)/.exec(q)?.[1] ?? '';
    const login = /author:"([^"]+)"/.exec(q)?.[1] ?? '';
    const count = login === 'Copilot' ? (counts[repo] ?? 0) : 0;
    return { status: 200, retryAfter: null, json: { data: { search: { issueCount: count } } } };
  };
  return { http, queries };
}

const deps = (http: HttpFn) => ({
  token: 'test',
  http,
  sleep: async () => undefined,
  cacheDir: mkdtempSync(join(tmpdir(), 'twin-pick-')),
});

describe('pickRepos', () => {
  it('ranks by agent PRs, breaks ties by owner/name, and keeps the first ten', async () => {
    const counts: Record<string, number> = { 'a/tie': 10, 'b/tie': 10 };
    const candidates = ['o/r1', 'o/r2', 'o/r3', 'o/r4', 'o/r5', 'o/r6', 'o/r7', 'o/r8', 'o/r9', 'o/r10', 'b/tie', 'a/tie'];
    candidates.forEach((repo, index) => {
      if (!(repo in counts)) counts[repo] = index < 10 ? index + 1 : 0;
    });
    const { http, queries } = countingHttp(counts);
    const top = await pickRepos(candidates, DEFAULT_CONFIG, '2026-02-16', deps(http), 10);
    expect(top.map((entry) => entry.repo)).toEqual([
      'a/tie',
      'b/tie',
      'o/r10',
      'o/r9',
      'o/r8',
      'o/r7',
      'o/r6',
      'o/r5',
      'o/r4',
      'o/r3',
    ]);
    expect(queries).toHaveLength(candidates.length * DEFAULT_CONFIG.agentAccounts.length);
  });

  it('builds the search with is:pr, the author and the cut-off date', async () => {
    const { http, queries } = countingHttp({ 'o/r1': 3 });
    await pickRepos(['o/r1'], DEFAULT_CONFIG, '2026-02-16', deps(http));
    expect(queries[0]).toBe('repo:o/r1 is:pr author:"Copilot" created:>=2026-02-16');
    expect(queries[1]).toBe('repo:o/r1 is:pr author:"devin-ai-integration[bot]" created:>=2026-02-16');
  });
});
