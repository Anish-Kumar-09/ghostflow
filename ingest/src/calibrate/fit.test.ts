import { describe, expect, it, vi } from 'vitest';
import { burstyArrivals, syntheticSnapshot, type SyntheticTruth } from '../testing/synthetic.testutil.ts';
import { fitReviewConstants, fixedConstants } from './fit.ts';
import { measureConstants } from './measure.ts';
import { resolveMultipliers } from './pooled.ts';
import { DEFAULT_GRIDS } from './search.ts';
import { trainingView } from './views.ts';

// A fit with the default grids at the model's own DT takes about 2.5 seconds; a test may fit twice.
vi.setConfig({ testTimeout: 120_000 });

function fitOf(truth: SyntheticTruth) {
  const view = trainingView(syntheticSnapshot(truth), 26);
  const measured = measureConstants(view);
  const fixed = fixedConstants(measured, resolveMultipliers(measured, [], 26).values);
  return { fit: fitReviewConstants(view, fixed), measured };
}

function within10(found: number, truth: number): boolean {
  return Math.abs(found - truth) <= 0.1 * truth;
}

const G = DEFAULT_GRIDS;
// The synthetic data are built so that the DEFH and GHOST0 the calibration measures equal the ones that made them.
// Real data are not: a lagged rework flow makes the measured DEFH about 1% low, and with that bias a rework time of 1.6
// weeks or more comes back 20 to 30% too short (found while writing this test; REVRATE and REVDLY are not affected).
const TRUTHS: Record<string, SyntheticTruth> = {
  'REVRATE 2.38, REVDLY 0.53, REWTIM 1.59 with 6 reviewers and 30% rework': {
    REVRATE: G.REVRATE[9] ?? 0,
    REVDLY: G.REVDLY[10] ?? 0,
    REWTIM: G.REWTIM[7] ?? 0,
    REVIEWERS: 6,
    DEFH: 0.3,
    arrivals: burstyArrivals(),
  },
  'a slower review, a faster rework return and 8 reviewers with 30% rework': {
    REVRATE: G.REVRATE[5] ?? 0,
    REVDLY: G.REVDLY[14] ?? 0,
    REWTIM: G.REWTIM[4] ?? 0,
    REVIEWERS: 8,
    DEFH: 0.3,
    arrivals: burstyArrivals(),
  },
  'a long rework time (2.6 weeks) with 6 reviewers and 30% rework': {
    REVRATE: G.REVRATE[9] ?? 0,
    REVDLY: G.REVDLY[10] ?? 0,
    REWTIM: G.REWTIM[10] ?? 0,
    REVIEWERS: 6,
    DEFH: 0.3,
    arrivals: burstyArrivals(),
  },
};

describe('fitReviewConstants recovers the constants of a synthetic Snapshot (criterion 4.2)', () => {
  for (const [label, truth] of Object.entries(TRUTHS)) {
    it(`recovers REVRATE, REVDLY and REWTIM within 10% for ${label}`, () => {
      const { fit } = fitOf(truth);
      expect(within10(fit.fitted.REVRATE, truth.REVRATE), `REVRATE ${fit.fitted.REVRATE} vs ${truth.REVRATE}`).toBe(true);
      expect(within10(fit.fitted.REVDLY, truth.REVDLY), `REVDLY ${fit.fitted.REVDLY} vs ${truth.REVDLY}`).toBe(true);
      expect(within10(fit.fitted.REWTIM, truth.REWTIM), `REWTIM ${fit.fitted.REWTIM} vs ${truth.REWTIM}`).toBe(true);
      expect(fit.trainingError.mergesMape ?? 1).toBeLessThan(0.02);
      expect(fit.trainingError.wipMape ?? 1).toBeLessThan(0.02);
    });
  }

  it('measures the constants it does not fit from the data', () => {
    const { measured } = fitOf(Object.values(TRUTHS)[0] as SyntheticTruth);
    expect(measured.REVIEWERS).toBe(6);
    expect(measured.AGSHR).toBe(0);
    expect(measured.DEFH).toBeGreaterThan(0.29);
    expect(measured.DEFH).toBeLessThan(0.31);
  });

  it('starts the training run from the state at the start of week 0, with GHOST0 from the first rework rate', () => {
    const { fit } = fitOf(Object.values(TRUTHS)[0] as SyntheticTruth);
    expect(fit.start.BKLG0).toBe(5);
    expect(fit.start.REV0).toBe(3);
    expect(fit.start.GHOST0).toBeGreaterThan(0);
  });

  it('gives the same fit and Run_ID on a second call', () => {
    const truth = Object.values(TRUTHS)[0] as SyntheticTruth;
    expect(fitOf(truth).fit).toEqual(fitOf(truth).fit);
  });

  it('uses the grid option: a one-point grid returns that point', () => {
    const truth = Object.values(TRUTHS)[0] as SyntheticTruth;
    const view = trainingView(syntheticSnapshot(truth), 26);
    const measured = measureConstants(view);
    const fixed = fixedConstants(measured, resolveMultipliers(measured, [], 26).values);
    const fit = fitReviewConstants(view, fixed, { grid: { REVRATE: [2], REVDLY: [0.5], REWTIM: [1.5] } });
    expect(fit.fitted).toEqual({ REVRATE: 2, REVDLY: 0.5, REWTIM: 1.5 });
    expect(fit.evaluations).toBe(1);
  });

  it('throws with the engine error when the engine rejects every grid value', () => {
    const truth = Object.values(TRUTHS)[0] as SyntheticTruth;
    const view = trainingView(syntheticSnapshot(truth), 26);
    const measured = measureConstants(view);
    const fixed = fixedConstants(measured, resolveMultipliers(measured, [], 26).values);
    // A rework time below 3 steps of DT makes the engine reject the DELAY3 stage.
    expect(() => fitReviewConstants(view, fixed, { grid: { REVRATE: [2], REVDLY: [0.5], REWTIM: [0.01] } })).toThrow(/Calibration failed/);
  });
});
