import * as fc from 'fast-check';
import { describe, it } from 'vitest';
import { expect } from 'vitest';
import { classify } from './classify.ts';
import { DEFAULT_CONFIG } from './config.ts';
import { buildSeries } from './series.ts';
import { arbRecords } from './testing/records.testutil.ts';
import { WEEKS, WEEK_MS, weekStartMs } from './weeks.ts';

const WINDOW_START = '2026-02-16';

describe('series conservation', () => {
  it('Property 2: weekly merged counts sum to the merges in the Window, and split by agent flag', () => {
    // Feature: twin-core, Property 2: Weekly series conservation
    fc.assert(
      fc.property(arbRecords(), (records) => {
        const series = buildSeries(classify(records, DEFAULT_CONFIG), WINDOW_START);
        const from = weekStartMs(WINDOW_START, 0);
        const to = from + WEEKS * WEEK_MS;
        const mergedInWindow = records.filter((record) => {
          if (record.mergedAt === null) return false;
          const at = Date.parse(record.mergedAt);
          return at >= from && at < to;
        }).length;
        const sum = series.reduce((total, entry) => total + entry.merged.all, 0);
        expect(sum).toBe(mergedInWindow);
        for (const entry of series) {
          expect(entry.merged.all).toBe(entry.merged.agent + entry.merged.human);
        }
      }),
      { numRuns: 100 },
    );
  });
});
