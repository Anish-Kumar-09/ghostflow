import { describe, expect, it } from 'vitest';
import { compare, PRESET_IDS, PRESETS, simulate } from '@reality-twin/ingest';
import { fixtureModel, fixtureTwin } from './fixture.testutil.ts';
import { runScenario } from './run-scenario.ts';

/**
 * The browser runner must give the same Run_IDs, Run_Results and delta rows as twin-core's `simulate` for the same
 * overrides. A drift between the two copies of the recipe fails here (criterion 3.4).
 */
describe('runScenario agrees with twin-core simulate (criteria 3.3, 3.4)', () => {
  const twin = fixtureTwin();
  const model = fixtureModel();
  const cases: Record<string, Record<string, number>> = { 'no overrides': {} };
  for (const id of PRESET_IDS) cases[id] = PRESETS[id].overrides(twin.calibration);

  for (const [name, overrides] of Object.entries(cases)) {
    it(`matches simulate for ${name}`, () => {
      const expected = simulate(twin.calibration, overrides, 13);
      const actual = runScenario(twin, model, overrides, 13);
      expect(actual.baseline.runId).toBe(expected.baseline.runId);
      expect(actual.scenario.runId).toBe(expected.scenario.runId);
      expect(actual.baseline).toEqual(expected.baseline);
      expect(actual.scenario).toEqual(expected.scenario);
      expect(compare(actual.baseline, actual.scenario)).toEqual(compare(expected.baseline, expected.scenario));
    });
  }
});
