import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { calibrate, type CalibrateOptions } from '../calibrate/calibrate.ts';
import type { Calibration } from '../calibrate/types.ts';
import { DEFAULT_GRIDS as G } from '../calibrate/search.ts';
import { writeCalibrationFile } from '../repo-files.ts';
import { burstyArrivals, syntheticSnapshot, type SyntheticTruth } from '../testing/synthetic.testutil.ts';
import { moreReviewers, presetById, PRESET_IDS, PRESETS, SCENARIO_CONSTANTS, validateOverrides } from './presets.ts';
import { simulate, simulateRepo } from './simulate.ts';

vi.setConfig({ testTimeout: 120_000 });

const TRUTH: SyntheticTruth = {
  REVRATE: G.REVRATE[9] ?? 0,
  REVDLY: G.REVDLY[10] ?? 0,
  REWTIM: G.REWTIM[7] ?? 0,
  REVIEWERS: 6,
  DEFH: 0.3,
  arrivals: burstyArrivals(),
};

/** A calibration of one small synthetic repository, with one grid value per fitted constant to keep the test quick. */
const OPTIONS: CalibrateOptions = {
  grid: { REVRATE: [TRUTH.REVRATE], REVDLY: [TRUTH.REVDLY], REWTIM: [TRUTH.REWTIM] },
};
const calibration: Calibration = calibrate(syntheticSnapshot(TRUTH, 'o/synthetic'), OPTIONS);

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe('simulate (criteria 5.1, 5.2, 5.3, 5.6)', () => {
  it('returns a baseline and a scenario Run_Result, each with its Run_ID', () => {
    const result = simulate(calibration, { AGSHR: 0.4 });
    expect(result.baseline.runId).toMatch(/^[0-9a-f]{64}$/);
    expect(result.scenario.runId).toMatch(/^[0-9a-f]{64}$/);
    expect(result.weeks).toBe(13);
    expect(result.repo).toBe('o/synthetic');
  });

  it('starts from the forecast state with USEARR=0 and ARRATE of the last 13 weeks', () => {
    const result = simulate(calibration, {});
    const overrides = Object.fromEntries(result.baseline.overrides.map((o) => [o.name, o.value]));
    expect(overrides.USEARR).toBe(0);
    expect(overrides.ARRATE).toBe(calibration.forecast.ARRATE);
    expect(overrides.BKLG0).toBe(calibration.forecast.BKLG0);
    expect(overrides.REV0).toBe(calibration.forecast.REV0);
    expect(overrides.GHOST0).toBe(calibration.forecast.GHOST0);
  });

  it('a scenario of AGSHR=0.4 differs from the baseline', () => {
    const result = simulate(calibration, { AGSHR: 0.4 });
    expect(result.overrides).toEqual(['AGSHR=0.4']);
    expect(result.scenario.runId).not.toBe(result.baseline.runId);
    // The synthetic repository has no agent PRs, so its agent multipliers are the neutral 1 and merges do not move.
    // AGSHR still changes the agent arrival flow OPENA, which is zero in the baseline.
    const flow = (run: typeof result.baseline): readonly number[] => run.variables.find((v) => v.name === 'OPENA')?.values ?? [];
    expect(flow(result.baseline).every((value) => value === 0)).toBe(true);
    expect(flow(result.scenario).some((value) => value > 0)).toBe(true);
  });

  it.each([
    ['an unknown name', { SPEED: 2 }, 'invalid override SPEED'],
    ['AGSHR above 1', { AGSHR: 1.5 }, 'invalid override AGSHR'],
    ['TESTGATE at 0.5', { TESTGATE: 0.5 }, 'invalid override TESTGATE'],
    ['PRCAP below 0.1', { PRCAP: 0.05 }, 'invalid override PRCAP'],
    ['REVIEWERS of 0', { REVIEWERS: 0 }, 'invalid override REVIEWERS'],
  ])('rejects %s before any run starts, naming the constant', (_label, overrides, message) => {
    expect(() => simulate(calibration, overrides)).toThrow(message);
  });

  it('carries the verdict and the holdout and baseline errors of the Calibration_File', () => {
    const result = simulate(calibration, {});
    expect(result.calibration.verdict).toBe(calibration.verdict);
    expect(result.calibration.holdoutError).toEqual(calibration.holdoutError);
    expect(result.calibration.baselineError).toEqual(calibration.baselineError);
    expect(result.calibration.holdoutRunId).toBe(calibration.runIds.holdout);
  });

  it('accepts only whole weeks from 1 to 38', () => {
    expect(() => simulate(calibration, {}, 0)).toThrow(/weeks from 1 to 38/);
    expect(() => simulate(calibration, {}, 39)).toThrow(/weeks from 1 to 38/);
    expect(() => simulate(calibration, {}, 2.5)).toThrow(/weeks from 1 to 38/);
    expect(simulate(calibration, {}, 1).weeks).toBe(1);
  });

  it('validates the overrides with the range table', () => {
    expect(validateOverrides({ TESTGATE: 1, AGSHR: 0 })).toEqual({ AGSHR: 0, TESTGATE: 1 });
    expect(() => validateOverrides({ AGSHR: Number.NaN })).toThrow(/invalid override AGSHR/);
    expect(SCENARIO_CONSTANTS).toEqual(['AGSHR', 'PRCAP', 'REVIEWERS', 'TESTGATE']);
  });

  it('simulateRepo reads the Calibration_File and tells the user to calibrate first when it is missing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rt-simulate-'));
    dirs.push(dir);
    expect(() => simulateRepo('o/synthetic', {}, 13, dir)).toThrow(/npm run calibrate -w ingest -- o\/synthetic first/);
    writeCalibrationFile(dir, calibration);
    expect(simulateRepo('o/synthetic', { AGSHR: 0.4 }, 13, dir).scenario.runId).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('presets (criterion 5.5)', () => {
  it('provides the four presets as override sets', () => {
    expect(PRESET_IDS).toHaveLength(4);
    expect(PRESETS['agents-90'].overrides(calibration)).toEqual({ AGSHR: 0.9 });
    expect(PRESETS['agents-40-test-gate'].overrides(calibration)).toEqual({ AGSHR: 0.4, TESTGATE: 1 });
    expect(PRESETS['cap-pr-size'].overrides(calibration)).toEqual({ PRCAP: 0.5 });
  });

  it('raises the calibrated REVIEWERS by 10%, and by at least one, in the reviewer preset', () => {
    expect(PRESETS['agents-40-more-reviewers'].overrides(calibration)).toEqual({
      AGSHR: 0.4,
      REVIEWERS: Math.round((calibration.constants.REVIEWERS ?? 0) * 1.1),
    });
    expect(moreReviewers(163)).toBe(179);
    expect(moreReviewers(291)).toBe(320);
    expect(moreReviewers(358)).toBe(394);
    expect(moreReviewers(4)).toBe(5);
    expect(moreReviewers(1)).toBe(2);
    expect(PRESETS['agents-40-more-reviewers'].label).toBe('Agents write 40% of PRs, plus 10% more reviewers');
  });

  it('each preset passes validation and runs', () => {
    for (const id of PRESET_IDS) {
      const result = simulate(calibration, presetById(id).overrides(calibration));
      expect(result.scenario.runId).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('names the known presets for an unknown id', () => {
    expect(() => presetById('everything')).toThrow(/Known presets: agents-90/);
  });
});

// Feature: twin-core, Property 5: No overrides equals baseline
describe('Property 5: no overrides equals baseline (criterion 5.3)', () => {
  it('for any week count from 1 to 26, the scenario with no overrides equals the baseline, Run_ID included', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 26 }), (weeks) => {
        const result = simulate(calibration, {}, weeks);
        expect(result.scenario).toEqual(result.baseline);
        expect(result.scenario.runId).toBe(result.baseline.runId);
      }),
      { numRuns: 100 },
    );
  });

  it('setting each Scenario_Constant to the value the baseline already uses changes nothing', () => {
    const baseline = simulate(calibration, {}, 13).baseline;
    const current = Object.fromEntries(baseline.overrides.map((o) => [o.name, o.value]));
    const same = Object.fromEntries(SCENARIO_CONSTANTS.map((name) => [name, current[name] ?? 0]));
    const withSame = simulate(calibration, same, 13);
    expect(withSame.scenario.runId).toBe(baseline.runId);
    expect(withSame.scenario).toEqual(baseline);
  });
});
