import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from './config.ts';
import { fetchRepo } from './github/fetch-repo.ts';
import { pagedHttp } from './testing/fake-http.testutil.ts';
import { buildSnapshot, serializeSnapshot } from './snapshot.ts';

const TEST_DATA = fileURLToPath(new URL('../test-data/', import.meta.url));
const pages = {
  first: JSON.parse(readFileSync(`${TEST_DATA}pulls-page-1.json`, 'utf8')) as unknown,
  'cursor-1': JSON.parse(readFileSync(`${TEST_DATA}pulls-page-2.json`, 'utf8')) as unknown,
};
const AS_OF = '2026-11-18';

async function recordedSnapshot() {
  const { http } = pagedHttp(pages);
  const records = await fetchRepo('acme', 'widgets', 9, AS_OF, {
    token: 'test',
    http,
    config: { ...DEFAULT_CONFIG, cacheDir: mkdtempSync(join(tmpdir(), 'twin-snapshot-')) },
    sleep: async () => undefined,
  });
  return buildSnapshot({ repo: 'acme/widgets', asOf: AS_OF, config: DEFAULT_CONFIG, records });
}

describe('buildSnapshot on recorded data', () => {
  it('classifies the recorded PRs, with the revert linked to its original', async () => {
    const snapshot = await recordedSnapshot();
    const byNumber = new Map(snapshot.records.map((record) => [record.number, record] as const));
    expect(byNumber.get(30)?.isAgent).toBe(true);
    expect(byNumber.get(29)?.reworkOf).toBe(30);
    expect(byNumber.get(28)?.reworkOf).toBeNull();
    expect(byNumber.has(31)).toBe(false);
  });

  it('states that the agent count is a lower bound and holds no title or body', async () => {
    const snapshot = await recordedSnapshot();
    expect(snapshot.agentPrCountIsLowerBound).toBe(true);
    expect(snapshot.agentPrCount).toBe(1);
    const text = serializeSnapshot(snapshot);
    expect(text).not.toContain('"title"');
    expect(text).not.toContain('"body"');
  });

  it('puts PR 30 and its revert into week 38 of the Window', async () => {
    const snapshot = await recordedSnapshot();
    expect(snapshot.windowStart).toBe('2026-02-16');
    expect(snapshot.series).toHaveLength(39);
    expect(snapshot.series[38]?.merged).toEqual({ all: 2, agent: 1, human: 1 });
  });

  it('serializes with sorted keys, LF endings and a final newline', async () => {
    const text = serializeSnapshot(await recordedSnapshot());
    expect(text.includes('\r')).toBe(false);
    expect(text.endsWith('\n')).toBe(true);
    const keys = [...text.matchAll(/^ {2}"([^"]+)"/gm)].map((match) => match[1]);
    expect(keys).toEqual([...(keys as string[])].sort());
  });
});
