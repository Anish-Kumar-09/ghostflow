// Feature: twin-app, Property 5: Same controls, same runs; no overrides is the baseline
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fixtureModel, fixtureTwin } from './fixture.testutil.ts';
import { runScenario } from './run-scenario.ts';

const twin = fixtureTwin();
const model = fixtureModel();

/** Drops the keys that a generator left undefined, so that only chosen overrides reach the runner. */
function defined(overrides: Record<string, number | undefined>): Record<string, number> {
  return Object.fromEntries(Object.entries(overrides).filter((entry): entry is [string, number] => entry[1] !== undefined));
}

const arbOverrides = fc.record({
  AGSHR: fc.option(fc.double({ min: 0, max: 1, noNaN: true }), { nil: undefined }),
  REVIEWERS: fc.option(fc.integer({ min: 1, max: 50 }), { nil: undefined }),
  PRCAP: fc.option(fc.double({ min: 0.1, max: 1, noNaN: true }), { nil: undefined }),
  TESTGATE: fc.option(fc.constantFrom(0, 1), { nil: undefined }),
});

/** The calibrated value of each Scenario_Constant; PRCAP and TESTGATE have their neutral baseline values. */
const calibrated: Record<string, number> = {
  AGSHR: twin.calibration.constants.AGSHR ?? 0,
  REVIEWERS: twin.calibration.constants.REVIEWERS ?? 1,
  PRCAP: 1,
  TESTGATE: 0,
};

describe('Property 5: same controls, same runs; no overrides is the baseline', () => {
  it('gives equal Run_Results and Run_IDs for the same overrides', () => {
    fc.assert(
      fc.property(arbOverrides, (choice) => {
        const overrides = defined(choice);
        const first = runScenario(twin, model, overrides);
        const second = runScenario(twin, model, overrides);
        expect(second.scenario.runId).toBe(first.scenario.runId);
        expect(second).toEqual(first);
      }),
      { numRuns: 100 },
    );
  }, 120_000);

  it('gives a scenario equal to the baseline when no constant changes or each is set to its calibrated value', () => {
    fc.assert(
      fc.property(fc.subarray(Object.keys(calibrated)), (names) => {
        const overrides = Object.fromEntries(names.map((name) => [name, calibrated[name] ?? 0]));
        const { baseline, scenario } = runScenario(twin, model, overrides);
        expect(scenario.runId).toBe(baseline.runId);
        expect(scenario).toEqual(baseline);
      }),
      { numRuns: 100 },
    );
  }, 120_000);
});
