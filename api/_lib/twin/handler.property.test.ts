import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sha256Hex } from '@reality-twin/ingest/src/hash.ts';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createDayCache } from './cache.ts';
import { handleTwin } from './handler.ts';
import { generatedNodes, harness, twinRequest } from './twin.testutil.ts';

const COARSE = { REVRATE: [0.5, 2, 8], REVDLY: [0.2, 1, 4], REWTIM: [0.5, 2, 6] };
const PR_KEYS = ['authorLogin', 'titleHash', 'labels', 'refs', 'revertsTitleHash', 'records', 'footerMatch', 'firstReviewAt'];

// Logins and titles use letters that are not hex digits, so they cannot appear inside a Run_ID or a hash by chance.
const login = fc.stringMatching(/^zq[g-z]{6,10}$/);
const title = fc.stringMatching(/^Tq[g-z ]{4,20}$/);
const records = fc.record({
  logins: fc.array(login, { minLength: 1, maxLength: 8 }),
  titles: fc.array(title, { minLength: 1, maxLength: 8 }),
  count: fc.integer({ min: 120, max: 200 }),
});

describe('api/twin properties', () => {
  // Feature: resurrection-ui, Property 6: A Lookup reply holds no field of a PR record
  it('a reply holds no PR-record key, no login and no title hash', async () => {
    await fc.assert(
      fc.asyncProperty(records, async ({ logins, titles, count }) => {
        const nodes = generatedNodes({
          count,
          login: (i) => logins[i % logins.length] ?? 'zqghost',
          title: (i) => `${titles[i % titles.length] ?? 'Tqx'} ${i}`,
        });
        const h = harness({ nodes, rest: { totalCount: count } });
        const response = await handleTwin(twinRequest('acme/widgets'), { ...h.deps, grid: COARSE });
        const body = await response.text();
        expect(response.status).toBe(200);
        for (const key of PR_KEYS) expect(body).not.toContain(`"${key}"`);
        for (const name of logins) expect(body).not.toContain(name);
        for (const node of nodes) expect(body).not.toContain(sha256Hex(node.title));
      }),
      { numRuns: 100 },
    );
  }, 300_000);

  // Feature: resurrection-ui, Property 7: Same records, same day, same bytes
  it('two Lookups with the same answers and the same day give the same bytes, cold and warm', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 120, max: 200 }), fc.integer({ min: 0, max: 86_399_999 }), async (count, offset) => {
        const nodes = generatedNodes({ count });
        const day = Date.parse('2026-11-18T00:00:00Z');
        const cold = harness({ nodes, rest: { totalCount: count }, now: () => day + offset });
        const coldBody = await (await handleTwin(twinRequest('acme/widgets'), { ...cold.deps, grid: COARSE })).text();
        const warm = await handleTwin(twinRequest('acme/widgets'), { ...cold.deps, grid: COARSE });
        expect(warm.headers.get('x-twin-cache')).toBe('hit');
        expect(await warm.text()).toBe(coldBody);
        // A second instance with its own caches, at another moment of the same day, also gives the same bytes.
        const other = harness({ nodes, rest: { totalCount: count }, now: () => day + ((offset + 3_600_000) % 86_400_000), tmpDir: mkdtempSync(join(tmpdir(), 'twin-p7-')) });
        const otherBody = await (await handleTwin(twinRequest('acme/widgets'), { ...other.deps, cache: createDayCache(), grid: COARSE })).text();
        expect(otherBody).toBe(coldBody);
      }),
      { numRuns: 100 },
    );
  }, 300_000);
});
