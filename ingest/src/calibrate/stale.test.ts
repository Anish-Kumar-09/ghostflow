import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fileURLToPath } from 'node:url';
import { calibrationPath, readCalibrationFile, readSnapshotFile, snapshotPath, writeCalibrationFile, writeSnapshotFile } from '../repo-files.ts';
import type { Snapshot } from '../snapshot.ts';
import { at, hand, handSnapshot } from '../testing/hand-records.testutil.ts';
import { arbSnapshot } from '../testing/arb-snapshot.testutil.ts';
import { calibrate } from './calibrate.ts';
import { forecastInputs } from './forecast.ts';
import { observeOpenState, splitOpenState, STALE_PERCENTILE, staleCutoffWeeks, startStateWithoutStale } from './measure.ts';
import { restateRepo, restateStartState } from './restate.ts';
import { trainingView } from './views.ts';

// The property test builds whole Snapshots and the data test reads three of them, which is slow on a loaded machine.
vi.setConfig({ testTimeout: 120_000 });

const DAYS = 1 / 7;

/**
 * 20 PRs merged in weeks 0 to 2 take 1 day (10 PRs), 2 days (9 PRs) and 10 days (1 PR). In nearest-rank order the 95th
 * percentile is rank 19 of 20, which is 2 days. A PR created in the training weeks and merged only in the holdout is hidden
 * from the training view, so its 5 weeks to merge cannot move the cutoff.
 */
function merges(): ReturnType<typeof hand>[] {
  const records: ReturnType<typeof hand>[] = [];
  let number = 1;
  for (let i = 0; i < 10; i += 1) records.push(hand({ number: number++, author: 'alice', created: at(0, 0), merged: at(0, 1) }));
  for (let i = 0; i < 9; i += 1) records.push(hand({ number: number++, author: 'bob', created: at(1, 0), merged: at(1, 2) }));
  records.push(hand({ number: number++, author: 'carol', created: at(2, 0), merged: at(2, 3, 0) }));
  // Created in week 25 (training), merged in week 30 (holdout): the training view hides the merge.
  records.push(hand({ number: number++, author: 'dave', created: at(25, 0), merged: at(30, 0) }));
  return records;
}

/** The open PRs at the end of the Window (the start of week 39), with their ages: 1.5 d, 2 d, 3 d, 9 weeks, 20 weeks. */
function openAtEnd(): ReturnType<typeof hand>[] {
  return [
    hand({ number: 101, author: 'erin', created: at(38, 5, 12) }), // 1.5 days, no review: fresh, waiting
    hand({ number: 102, author: 'erin', created: at(38, 5), review: at(38, 5, 1) }), // exactly 2 days: fresh, in review
    hand({ number: 103, author: 'erin', created: at(38, 4) }), // 3 days: stale, waiting
    hand({ number: 104, author: 'erin', created: at(30, 0), review: at(30, 1) }), // 9 weeks: stale, in review
    hand({ number: 105, author: 'erin', created: at(19, 0) }), // 20 weeks: stale, waiting
  ];
}

function snapshot(): Snapshot {
  return handSnapshot('o/stale', [...merges(), ...openAtEnd()]);
}

describe('staleCutoffWeeks', () => {
  it('is the 95th percentile (nearest rank) of the weeks to merge of the PRs merged in the training view', () => {
    expect(STALE_PERCENTILE).toBe(0.95);
    expect(staleCutoffWeeks(trainingView(snapshot(), 26))).toBeCloseTo(2 * DAYS, 12);
  });

  it('reads only the training weeks: a merge in the holdout changes nothing', () => {
    const without = handSnapshot('o/stale', [...merges().slice(0, 20), ...openAtEnd()]);
    expect(staleCutoffWeeks(trainingView(snapshot(), 26))).toBe(staleCutoffWeeks(trainingView(without, 26)));
  });

  it('is null when no PR merged', () => {
    expect(staleCutoffWeeks(trainingView(handSnapshot('o/none', [hand({ number: 1, author: 'a', created: at(0, 0) })]), 26))).toBeNull();
  });
});

describe('the start state without stale open PRs', () => {
  const view = trainingView(snapshot(), 39);
  const cutoff = staleCutoffWeeks(trainingView(snapshot(), 26));

  it('counts a PR as old as the cutoff, and drops a PR strictly older', () => {
    const split = splitOpenState(view, view.splitMs, cutoff ?? 0);
    expect(split.fresh).toEqual({ BKLG0: 1, REV0: 1 });
    expect(split.staleWaiting).toBe(2);
    expect(split.staleInReview).toBe(1);
  });

  it('reports what it left out, and the counts add up to the PRs open at that moment', () => {
    const { state, stale } = startStateWithoutStale(view, cutoff, view.splitMs);
    expect(state).toEqual({ BKLG0: 1, REV0: 1 });
    expect(stale).toEqual({
      percentile: 0.95,
      cutoffWeeks: cutoff,
      openPrs: 5,
      stale: 3,
      staleWaiting: 2,
      staleInReview: 1,
    });
    // The unchanged count of every open PR is still what observeOpenState finds.
    const all = observeOpenState(view, view.splitMs);
    expect(all.BKLG0 + all.REV0).toBe(5);
  });

  it('calls nothing stale when no PR merged in training', () => {
    const { state, stale } = startStateWithoutStale(view, null, view.splitMs);
    expect(stale).toBeNull();
    expect(state).toEqual(observeOpenState(view, view.splitMs));
  });

  it('is a partition for any Snapshot and any cutoff: fresh plus stale is every open PR, and a larger cutoff keeps more', () => {
    fc.assert(
      fc.property(arbSnapshot(), fc.double({ min: 0, max: 60, noNaN: true }), fc.double({ min: 0, max: 60, noNaN: true }), (snap, a, b) => {
        const open = trainingView(snap, 39);
        const all = observeOpenState(open, open.splitMs);
        const [low, high] = a <= b ? [a, b] : [b, a];
        const small = splitOpenState(open, open.splitMs, low);
        const large = splitOpenState(open, open.splitMs, high);
        expect(small.fresh.BKLG0 + small.staleWaiting).toBe(all.BKLG0);
        expect(small.fresh.REV0 + small.staleInReview).toBe(all.REV0);
        expect(large.fresh.BKLG0).toBeGreaterThanOrEqual(small.fresh.BKLG0);
        expect(large.fresh.REV0).toBeGreaterThanOrEqual(small.fresh.REV0);
        expect(splitOpenState(open, open.splitMs, Number.POSITIVE_INFINITY).fresh).toEqual(all);
      }),
      { numRuns: 50 },
    );
  });
});

describe('calibrate and restate', () => {
  const snap = snapshot();

  it('puts the stale report in the Calibration_File and the fresh counts in the forecast', () => {
    const { forecast, staleOpen } = forecastInputs(snap, 6, 26);
    expect(forecast.BKLG0).toBe(1);
    expect(forecast.REV0).toBe(1);
    expect(staleOpen?.stale).toBe(3);
  });

  it('restates only forecast.BKLG0, forecast.REV0 and staleOpen: nothing fitted, scored or recorded as history changes', () => {
    const calibration = calibrate(snap, { grid: { REVRATE: [2, 4], REVDLY: [0.1, 0.2], REWTIM: [2, 4] } });
    // An old file: every open PR counted, no staleOpen.
    const all = observeOpenState(trainingView(snap, 39), trainingView(snap, 39).splitMs);
    const old = { ...calibration, forecast: { ...calibration.forecast, BKLG0: all.BKLG0, REV0: all.REV0 }, staleOpen: null };
    const restated = restateStartState(old, snap);
    expect(restated.forecast).toEqual({ ...old.forecast, BKLG0: 1, REV0: 1 });
    expect(restated.staleOpen?.stale).toBe(3);
    const { forecast: _f, staleOpen: _s, ...rest } = restated;
    const { forecast: _of, staleOpen: _os, ...oldRest } = old;
    expect(rest).toEqual(oldRest);
    // The calibration itself writes the same file.
    expect(restated).toEqual(calibration);
  });

  it('refuses a calibration that was made from another Snapshot', () => {
    const calibration = calibrate(snap, { grid: { REVRATE: [2], REVDLY: [0.1], REWTIM: [2] } });
    const other = handSnapshot('o/stale', [...merges()]);
    expect(() => restateStartState(calibration, other)).toThrow(/not made from this Snapshot/);
  });
});

describe('restateRepo', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('rewrites the file in place and leaves the rest byte-identical', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rt-restate-'));
    dirs.push(dir);
    const snap = snapshot();
    writeSnapshotFile(dir, snap);
    const calibration = calibrate(snap, { grid: { REVRATE: [2], REVDLY: [0.1], REWTIM: [2] } });
    writeCalibrationFile(dir, { ...calibration, forecast: { ...calibration.forecast, BKLG0: 3, REV0: 2 }, staleOpen: null });
    const { before, path } = restateRepo(dir, snap.repo);
    expect(before.BKLG0).toBe(3);
    expect(readCalibrationFile(path)).toEqual(calibration);
  });
});

describe('the committed Calibration_Files', () => {
  const dir = fileURLToPath(new URL('../../../data/repos/', import.meta.url));
  const repos = ['twentyhq/twenty', 'supabase/supabase', 'grafana/grafana'];

  it.each(repos)('%s: the start state is the Snapshot with no PR older than the p95 time to merge, and nothing else is restated', (repo) => {
    const committed = readCalibrationFile(calibrationPath(dir, repo));
    const restated = restateStartState(committed, readSnapshotFile(snapshotPath(dir, repo)));
    expect(restated).toEqual(committed);
    expect(committed.staleOpen).not.toBeNull();
    const stale = committed.staleOpen;
    expect(stale?.stale).toBe((stale?.staleWaiting ?? 0) + (stale?.staleInReview ?? 0));
    expect(committed.forecast.BKLG0 + committed.forecast.REV0 + (stale?.stale ?? 0)).toBe(stale?.openPrs);
    // The fitted and scored fields are the v2 values: the start of the training and holdout runs did not move.
    expect(committed.version).toBe(2);
    expect(committed.history).toHaveLength(1);
  });
});