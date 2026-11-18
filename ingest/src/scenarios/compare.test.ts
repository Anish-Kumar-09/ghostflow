import { describe, expect, it, vi } from 'vitest';
import { calibrate } from '../calibrate/calibrate.ts';
import { DEFAULT_GRIDS as G } from '../calibrate/search.ts';
import { burstyArrivals, syntheticSnapshot, type SyntheticTruth } from '../testing/synthetic.testutil.ts';
import { compare, COMPARE_OUTPUTS, COMPARE_WEEKS } from './compare.ts';
import { simulate } from './simulate.ts';

vi.setConfig({ testTimeout: 120_000 });

const TRUTH: SyntheticTruth = {
  REVRATE: G.REVRATE[9] ?? 0,
  REVDLY: G.REVDLY[10] ?? 0,
  REWTIM: G.REWTIM[7] ?? 0,
  REVIEWERS: 6,
  DEFH: 0.3,
  arrivals: burstyArrivals(),
};

const calibration = calibrate(syntheticSnapshot(TRUTH), {
  grid: { REVRATE: [TRUTH.REVRATE], REVDLY: [TRUTH.REVDLY], REWTIM: [TRUTH.REWTIM] },
});

describe('compare (criterion 5.4)', () => {
  const sim = simulate(calibration, { AGSHR: 0.4 }, 13);

  it('compares the five outputs at weeks 4, 8 and 13', () => {
    expect(COMPARE_WEEKS).toEqual([4, 8, 13]);
    const result = compare(sim.baseline, sim.scenario);
    expect(result.deltas).toHaveLength(3 * COMPARE_OUTPUTS.length);
    expect(new Set(result.deltas.map((d) => d.variable))).toEqual(new Set(COMPARE_OUTPUTS));
  });

  it('each delta equals scenario minus baseline, read straight from the two Run_Results', () => {
    const result = compare(sim.baseline, sim.scenario);
    for (const entry of result.deltas) {
      const series = (run: typeof sim.baseline): readonly number[] =>
        run.variables.find((v) => v.name === entry.variable)?.values ?? [];
      const step = Math.round(entry.week / sim.baseline.settings.dt);
      expect(entry.a).toBe(series(sim.baseline)[step]);
      expect(entry.b).toBe(series(sim.scenario)[step]);
      expect(entry.delta).toBe(entry.b - entry.a);
    }
  });

  it('returns both Run_IDs with the deltas', () => {
    const result = compare(sim.baseline, sim.scenario);
    expect(result.aRunId).toBe(sim.baseline.runId);
    expect(result.bRunId).toBe(sim.scenario.runId);
    expect(result.aRunId).not.toBe(result.bRunId);
  });

  it('a comparison of a run with itself has zero deltas', () => {
    const same = compare(sim.baseline, sim.baseline);
    expect(same.deltas.every((d) => d.delta === 0)).toBe(true);
  });

  it('refuses a run too short to reach week 13', () => {
    const short = simulate(calibration, {}, 4).baseline;
    expect(() => compare(short, sim.scenario)).toThrow(/has no TIME at week 8/);
  });
});
