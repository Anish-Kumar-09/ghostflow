import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { ClassifiedPr } from '../classify.ts';
import { DAY_MS } from '../dates.ts';
import type { Snapshot } from '../snapshot.ts';
import { arbSnapshot } from '../testing/arb-snapshot.testutil.ts';
import { weekStartMs } from '../weeks.ts';
import { calibrate, type CalibrateOptions } from './calibrate.ts';
import { measureConstants } from './measure.ts';
import type { Grids } from './search.ts';
import { trainingView } from './views.ts';

/** Coarse grids and a coarse DT keep 100 cases inside the task-gate timeout. The fit is the same algorithm. */
const GRIDS: Grids = { REVRATE: [0.5, 2, 8], REVDLY: [0.2, 1, 4], REWTIM: [0.5, 2, 6] };
const FAST: CalibrateOptions = { grid: GRIDS, dt: 0.125 };
/** 100 generated Snapshots, each calibrated twice, take about 15 seconds. */
const TIMEOUT = 240_000;

function shift(timestamp: string, days: number): string {
  return new Date(Date.parse(timestamp) + days * DAY_MS).toISOString().replace('.000Z', 'Z');
}

/**
 * The Snapshot with every holdout value replaced: series weeks at or after the split come from `other`, records created
 * at or after the split come from `other`, and every merge, close and first-review time of a training PR that falls at
 * or after the split is moved later (an open PR is given a merge after the split).
 */
function replaceHoldout(snapshot: Snapshot, other: Snapshot, split: number): Snapshot {
  const splitMs = weekStartMs(snapshot.windowStart, split);
  const later = (timestamp: string | null): string | null =>
    timestamp !== null && Date.parse(timestamp) >= splitMs ? shift(timestamp, 9) : timestamp;
  const training: ClassifiedPr[] = snapshot.records
    .filter((record) => Date.parse(record.createdAt) < splitMs)
    .map((record) => {
      const stillOpen = record.mergedAt === null && record.closedAt === null;
      const mergedAt = stillOpen ? shift(new Date(splitMs).toISOString().replace('.000Z', 'Z'), 3) : later(record.mergedAt);
      return {
        ...record,
        mergedAt,
        closedAt: stillOpen ? mergedAt : later(record.closedAt),
        firstReviewAt: later(record.firstReviewAt),
      };
    });
  const holdout: ClassifiedPr[] = other.records
    .filter((record) => Date.parse(record.createdAt) >= splitMs)
    .map((record) => ({ ...record, number: 100_000 + record.number }));
  return {
    ...snapshot,
    records: [...training, ...holdout],
    series: [...snapshot.series.slice(0, split), ...other.series.slice(split)],
  };
}

describe('Calibration properties', () => {
  it('Property 3: replacing every holdout value leaves the fitted and measured constants unchanged', () => {
    // Feature: twin-core, Property 3: Calibration never reads holdout weeks
    fc.assert(
      fc.property(arbSnapshot(), arbSnapshot(), fc.integer({ min: 8, max: 30 }), (snapshot, other, split) => {
        // The pool is read too: replacing the holdout of the pooled Snapshot must change nothing either.
        const before = calibrate(snapshot, { ...FAST, trainWeeks: split, pool: [other] });
        const after = calibrate(replaceHoldout(snapshot, other, split), {
          ...FAST,
          trainWeeks: split,
          pool: [replaceHoldout(other, snapshot, split)],
        });
        expect(after.constants).toEqual(before.constants);
        expect(after.pooled).toEqual(before.pooled);
        expect(after.pooledFrom).toBe(before.pooledFrom);
        expect(after.trainingError).toEqual(before.trainingError);
        expect(after.start).toEqual(before.start);
        expect(after.runIds.training).toBe(before.runIds.training);
      }),
      { numRuns: 100 },
    );
  }, TIMEOUT);

  it('Property 3 has teeth: the holdout error does change when the holdout is replaced', () => {
    // A guard for the property above: the replacement is not a no-op, or the property would pass for any code.
    let changed = 0;
    fc.assert(
      fc.property(arbSnapshot(), arbSnapshot(), (snapshot, other) => {
        const options: CalibrateOptions = { ...FAST, trainWeeks: 20 };
        const before = calibrate(snapshot, options);
        const after = calibrate(replaceHoldout(snapshot, other, 20), options);
        if (JSON.stringify(after.holdoutError) !== JSON.stringify(before.holdoutError)) changed += 1;
      }),
      { numRuns: 30 },
    );
    expect(changed).toBeGreaterThan(0);
  }, TIMEOUT);

  it('Property 3 has teeth: without the view, the shifted training times would change the measurements', () => {
    // The training view hides every time at or after the split. Measure the same replaced records without that hiding:
    // if the measurements still came out equal, the censoring would not be what keeps Property 3 true.
    let changed = 0;
    fc.assert(
      fc.property(arbSnapshot(), arbSnapshot(), (snapshot, other) => {
        const replaced = replaceHoldout(snapshot, other, 20);
        const hidden = trainingView(replaced, 20);
        const raw = { ...hidden, records: replaced.records.filter((r) => Date.parse(r.createdAt) < hidden.splitMs) };
        const a = measureConstants(hidden);
        const b = measureConstants(raw);
        if (a.REVIEWERS !== b.REVIEWERS || a.AGREV !== b.AGREV) changed += 1;
      }),
      { numRuns: 50 },
    );
    expect(changed).toBeGreaterThan(0);
  }, TIMEOUT);

  it('Property 4: two calibrations of the same Snapshot and settings are deeply equal, Run_IDs included', () => {
    // Feature: twin-core, Property 4: Calibration determinism
    fc.assert(
      fc.property(
        arbSnapshot(),
        arbSnapshot(),
        fc.integer({ min: 8, max: 30 }),
        fc.boolean(),
        (snapshot, pooledFrom, split, withPool) => {
          const options: CalibrateOptions = { ...FAST, trainWeeks: split, ...(withPool ? { pool: [pooledFrom] } : {}) };
          const first = calibrate(snapshot, options);
          const second = calibrate(structuredClone(snapshot), {
            ...options,
            ...(withPool ? { pool: [structuredClone(pooledFrom)] } : {}),
          });
          expect(second).toEqual(first);
        },
      ),
      { numRuns: 100 },
    );
  }, TIMEOUT);
});
