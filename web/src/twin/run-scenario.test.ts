import { describe, expect, it } from 'vitest';
import { readAt } from './read-run.ts';
import { runScenario } from './run-scenario.ts';
import { fixtureModel, fixtureTwin } from './fixture.testutil.ts';

describe('runScenario and readAt (criterion 3.3)', () => {
  const twin = fixtureTwin();
  const model = fixtureModel();

  it('returns a Baseline and a Scenario, each with a Run_ID', () => {
    const { baseline, scenario } = runScenario(twin, model, {});
    expect(baseline.runId).toMatch(/\S/);
    expect(scenario.runId).toMatch(/\S/);
    expect(baseline.time.at(-1)).toBe(13);
  });

  it('moves the outputs when a test gate is on, and the Run_ID changes with any override', () => {
    const { baseline, scenario } = runScenario(twin, model, { TESTGATE: 1 });
    expect(scenario.runId).not.toBe(baseline.runId);
    expect(readAt(scenario, 'LEADTM', 13)).not.toBe(readAt(baseline, 'LEADTM', 13));
    expect(runScenario(twin, model, { AGSHR: 0.4 }).scenario.runId).not.toBe(baseline.runId);
  });

  it('refuses an unknown name, AGSHR=1.5 and TESTGATE=0.5 before any run, naming the constant', () => {
    expect(() => runScenario(twin, model, { BKLG0: 10 })).toThrow(/invalid override BKLG0/);
    expect(() => runScenario(twin, model, { AGSHR: 1.5 })).toThrow(/invalid override AGSHR=1\.5/);
    expect(() => runScenario(twin, model, { TESTGATE: 0.5 })).toThrow(/invalid override TESTGATE=0\.5/);
  });

  it('refuses a number of weeks outside 1 to 38', () => {
    expect(() => runScenario(twin, model, {}, 0)).toThrow(/weeks/);
    expect(() => runScenario(twin, model, {}, 39)).toThrow(/weeks/);
  });
});

describe('readAt (criterion 3.3)', () => {
  const twin = fixtureTwin();
  const { baseline } = runScenario(twin, fixtureModel(), {});

  it('reads a variable at a week that is a step', () => {
    expect(Number.isFinite(readAt(baseline, 'MERGWK', 8))).toBe(true);
  });

  it('throws for a missing variable', () => {
    expect(() => readAt(baseline, 'NOPE', 8)).toThrow(/has no variable NOPE/);
  });

  it('throws for a week that is not a step of the run', () => {
    expect(() => readAt(baseline, 'MERGWK', 99)).toThrow(/has no step at week 99/);
  });
});
