import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from './config.ts';
import { addDays } from './dates.ts';
import { serializeSnapshot, buildSnapshot } from './snapshot.ts';
import { arbRecords } from './testing/records.testutil.ts';
import type { PrRecord } from './types.ts';

const arbAsOf = fc.integer({ min: 0, max: 364 }).map((days) => addDays('2026-06-01', days));

describe('Snapshot determinism', () => {
  it('Property 1: shuffled and deep-copied records give byte-identical text with no carriage return', () => {
    // Feature: twin-core, Property 1: Snapshot determinism
    fc.assert(
      fc.property(
        arbRecords().chain((records) =>
          fc
            .shuffledSubarray(records, { minLength: records.length, maxLength: records.length })
            .map((shuffled): [PrRecord[], PrRecord[]] => [records, shuffled]),
        ),
        arbAsOf,
        (pair, asOf) => {
          const [records, shuffled] = pair;
          const first = serializeSnapshot(
            buildSnapshot({ repo: 'o/n', asOf, config: DEFAULT_CONFIG, records }),
          );
          const second = serializeSnapshot(
            buildSnapshot({ repo: 'o/n', asOf, config: DEFAULT_CONFIG, records: structuredClone(shuffled) }),
          );
          expect(second).toBe(first);
          expect(first.includes('\r')).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });
});
