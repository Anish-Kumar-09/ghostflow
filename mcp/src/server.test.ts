import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { writeSnapshotFile } from '@reality-twin/ingest';
import { burstyArrivals, syntheticSnapshot, type SyntheticTruth } from '@reality-twin/ingest/src/testing/synthetic.testutil.ts';
import { createServer } from './server.ts';

const TRUTH: SyntheticTruth = { REVRATE: 2, REVDLY: 0.5, REWTIM: 2, REVIEWERS: 6, DEFH: 0.3, arrivals: burstyArrivals() };
const dirs: string[] = [];
afterAll(() => {
  for (const path of dirs) rmSync(path, { recursive: true, force: true });
});

async function connected(dir: string): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer(dir).connect(serverSide);
  const client = new Client({ name: 'twin-test', version: '0.0.0' });
  await client.connect(clientSide);
  return client;
}

describe('the stdio server (requirements 6.1 and 6.3)', () => {
  it('lists the four tools and calls list_repos through an MCP client', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rt-server-'));
    dirs.push(dir);
    writeSnapshotFile(dir, syntheticSnapshot(TRUTH, 'o/synthetic'));
    const client = await connected(dir);

    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(['calibrate', 'compare', 'list_repos', 'simulate']);

    const result = await client.callTool({ name: 'list_repos', arguments: {} });
    const text = (result.content as { type: string; text: string }[])[0]?.text ?? '';
    const parsed = JSON.parse(text) as { repos: { repo: string; hasCalibration: boolean }[] };
    expect(parsed.repos).toEqual([expect.objectContaining({ repo: 'o/synthetic', hasCalibration: false })]);
    await client.close();
  });

  it('returns a tool error, not a crash, when a repository has no Snapshot', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rt-server-empty-'));
    dirs.push(dir);
    const client = await connected(dir);
    const result = await client.callTool({ name: 'simulate', arguments: { repo: 'o/missing' } });
    expect(result.isError).toBe(true);
    const text = (result.content as { type: string; text: string }[])[0]?.text ?? '';
    expect(text).toMatch(/Run npm run calibrate -w ingest -- o\/missing first/);
    await client.close();
  });

  it('rejects an out-of-range week count with a tool error before any run', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rt-server-weeks-'));
    dirs.push(dir);
    const client = await connected(dir);
    const result = await client.callTool({ name: 'simulate', arguments: { repo: 'o/x', weeks: 99 } });
    expect(result.isError).toBe(true);
    await client.close();
  });
});
