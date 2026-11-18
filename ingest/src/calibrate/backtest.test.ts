import { describe, expect, it } from 'vitest';
import { burstyArrivals, humanCount, syntheticSnapshot, withWeeks, type SyntheticTruth } from '../testing/synthetic.testutil.ts';
import { baselineLevels, runBacktest, verdictOf } from './backtest.ts';
import { errorReport, mape } from './metrics.ts';
import { DEFAULT_GRIDS as G } from './search.ts';
import { trainingView } from './views.ts';

const TRUTH: SyntheticTruth = {
  REVRATE: G.REVRATE[9] ?? 0,
  REVDLY: G.REVDLY[10] ?? 0,
  REWTIM: G.REWTIM[7] ?? 0,
  REVIEWERS: 6,
  DEFH: 0.3,
  arrivals: burstyArrivals(),
};

describe('baselineLevels (criterion 4.4)', () => {
  it('is the mean of training weeks 22 to 25 for merges per week and open WIP', () => {
    const snapshot = withWeeks(syntheticSnapshot(TRUTH), (e) =>
      e.week >= 22 && e.week <= 25
        ? { merged: humanCount([10, 12, 14, 16][e.week - 22] ?? 0), openAtEnd: humanCount([20, 22, 24, 26][e.week - 22] ?? 0) }
        : e.week === 21 || e.week === 26
          ? { merged: humanCount(1000), openAtEnd: humanCount(1000) }
          : {},
    );
    expect(baselineLevels(trainingView(snapshot, 26))).toEqual({ merges: 13, wip: 23 });
  });

  it('does not read weeks at or after the split', () => {
    const base = syntheticSnapshot(TRUTH);
    const changed = withWeeks(base, (e) => (e.week >= 26 ? { merged: humanCount(999), openAtEnd: humanCount(999) } : {}));
    expect(baselineLevels(trainingView(changed, 26))).toEqual(baselineLevels(trainingView(base, 26)));
  });
});

describe('verdictOf (criterion 4.6)', () => {
  const e = (mergesMape: number | null, wipMape: number | null) => ({ mergesMape, wipMape });

  it('is beats-baseline only when the model is lower for both merges and WIP', () => {
    expect(verdictOf(e(0.1, 0.2), e(0.3, 0.4))).toBe('beats-baseline');
  });

  it('is does-not when the model is lower for merges only', () => {
    expect(verdictOf(e(0.1, 0.5), e(0.3, 0.4))).toBe('does-not');
  });

  it('is does-not when the model is lower for WIP only', () => {
    expect(verdictOf(e(0.5, 0.2), e(0.3, 0.4))).toBe('does-not');
  });

  it('is does-not on a tie', () => {
    expect(verdictOf(e(0.3, 0.2), e(0.3, 0.4))).toBe('does-not');
    expect(verdictOf(e(0.1, 0.4), e(0.3, 0.4))).toBe('does-not');
  });

  it('is does-not when either error is undefined (no week had a non-zero actual)', () => {
    expect(verdictOf(e(null, 0.2), e(0.3, 0.4))).toBe('does-not');
    expect(verdictOf(e(0.1, 0.2), e(0.3, null))).toBe('does-not');
  });
});

describe('mape: weeks with an actual of 0 are left out and counted (criterion 4.4)', () => {
  it('skips zero actuals and reports how many weeks were used', () => {
    const result = mape([10, 0, 20, 0], [12, 5, 10, 7]);
    expect(result.weeksUsed).toBe(2);
    expect(result.weeksSkipped).toBe(2);
    expect(result.mape).toBeCloseTo((0.2 + 0.5) / 2, 12);
  });

  it('is null when every actual is 0', () => {
    expect(mape([0, 0], [1, 2])).toEqual({ mape: null, weeksUsed: 0, weeksSkipped: 2 });
  });

  it('errorReport carries the counts for merges and WIP separately', () => {
    const report = errorReport({ merges: [10, 0, 20], wip: [5, 5, 0] }, { merges: [10, 1, 20], wip: [5, 6, 1] });
    expect(report).toMatchObject({ mergesWeeksUsed: 2, wipWeeksUsed: 2, weeks: 3, mergesMape: 0 });
    expect(report.wipMape).toBeCloseTo(0.1, 12);
  });

  it('the backtest leaves out holdout weeks with zero merges and counts the rest', () => {
    const snapshot = withWeeks(syntheticSnapshot(TRUTH), (e) => (e.week === 27 || e.week === 30 ? { merged: humanCount(0) } : {}));
    const view = trainingView(snapshot, 26);
    const constants = { ARRATE: 9, AGSHR: 0, REVIEWERS: 6, DEFH: 0.3, AGSIZE: 1, AGREV: 1, AGDEF: 1, REVRATE: TRUTH.REVRATE, REVDLY: TRUTH.REVDLY, REWTIM: TRUTH.REWTIM };
    const result = runBacktest(snapshot, 26, constants, { BKLG0: 5, REV0: 3, GHOST0: 5 }, baselineLevels(view));
    expect(result.holdoutError.weeks).toBe(13);
    expect(result.holdoutError.mergesWeeksUsed).toBe(11);
    expect(result.holdoutError.wipWeeksUsed).toBe(13);
    expect(result.baselineError.mergesWeeksUsed).toBe(11);
  });
});
