import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, type IngestConfig } from '../config.ts';
import { sha256Hex } from '../hash.ts';
import { pagedHttp } from '../testing/fake-http.testutil.ts';
import { windowStartFor, fetchRepo } from './fetch-repo.ts';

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
