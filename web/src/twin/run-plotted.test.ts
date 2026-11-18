import { linePrint } from '@reality-twin/engine';
import { describe, expect, it } from 'vitest';
import { fixtureModel, fixtureTwin } from './fixture.testutil.ts';
import { readAt } from './read-run.ts';
import { runPlotted, runScenario } from './run-scenario.ts';

describe('runPlotted (criterion 4.6)', () => {
  const twin = fixtureTwin();
  const model = fixtureModel();
  const overrides = { AGSHR: 0.4, TESTGATE: 1 };

  it('has plot data for the line printer, which the plain run does not', () => {
    const plain = runScenario(twin, model, overrides);
    const plotted = runPlotted(twin, model, overrides);
    expect(plain.scenario.plot.plots).toEqual([]);
    const text = linePrint(plotted.scenario, 0);
    expect(text).toContain('LEADTM');
    expect(text.split('\n').length).toBeGreaterThan(10);
  });

  it('has its own Run_ID, because PLTPER is part of a run, and the same values at whole weeks', () => {
    const plain = runScenario(twin, model, overrides);
    const plotted = runPlotted(twin, model, overrides);
    expect(plotted.scenario.runId).not.toBe(plain.scenario.runId);
    for (const variable of ['LEADTM', 'REVQ', 'MERGWK', 'GHOST', 'RWSHR']) {
      for (const week of [0, 4, 8, 13]) {
        expect(readAt(plotted.scenario, variable, week)).toBe(readAt(plain.scenario, variable, week));
        expect(readAt(plotted.baseline, variable, week)).toBe(readAt(plain.baseline, variable, week));
      }
    }
  });
});
