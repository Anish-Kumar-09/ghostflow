import { describe, expect, it } from 'vitest';
import { readAt, readWeekMean } from './read-run.ts';
import { PIPELINE_LAST_WEEK, runScenario } from './run-scenario.ts';
import { fixtureModel, fixtureTwin } from './fixture.testutil.ts';

describe('readWeekMean (the flows of the pipeline picture)', () => {
  const twin = fixtureTwin();
  const model = fixtureModel();
  const { baseline } = runScenario(twin, model, {});

  it('is the mean of the run\'s own step values over the week, not the value at one instant', () => {
    const week = 3;
    const first = baseline.time.findIndex((time) => Math.abs(time - week) < 1e-9);
    const next = baseline.time.findIndex((time) => Math.abs(time - (week + 1)) < 1e-9);
    const values = baseline.variables.find((entry) => entry.name === 'MERGE')?.values ?? [];
    const inWeek = values.slice(first, next);
    expect(inWeek.length).toBe(next - first);
    const mean = inWeek.reduce((total, value) => total + value, 0) / inWeek.length;
    expect(readWeekMean(baseline, 'MERGE', week)).toBeCloseTo(mean, 12);
  });

  it('equals the value itself for a constant flow', () => {
    expect(readWeekMean(baseline, 'ARRIVE', 0)).toBeCloseTo(readAt(baseline, 'ARRIVE', 0), 9);
  });

  it('shows the flow that passed through the week when the backlog is empty at the start (START is 0 at the first step)', () => {
    const empty = { ...twin, calibration: { ...twin.calibration, forecast: { ...twin.calibration.forecast, BKLG0: 0 } } };
    const { baseline: run } = runScenario(empty, model, {});
    expect(readAt(run, 'BACKLOG', 0)).toBe(0);
    expect(readAt(run, 'START', 0)).toBe(0);
    expect(readWeekMean(run, 'START', 0)).toBeGreaterThan(0);
  });

  it('keeps every Level\'s change over a week equal to its inflows minus its outflows, abandonment included', () => {
    for (const week of [0, 4, PIPELINE_LAST_WEEK]) {
      const change = (level: string) => readAt(baseline, level, week + 1) - readAt(baseline, level, week);
      const mean = (flow: string) => readWeekMean(baseline, flow, week);
      const backlog = mean('ARRIVE') + mean('REWK') - mean('START') - mean('ABANDB');
      const review = mean('START') - mean('MERGE') - mean('ABANDR');
      expect(change('BACKLOG')).toBeCloseTo(backlog, 6);
      expect(change('REVIEW')).toBeCloseTo(review, 6);
      expect(change('MERGED')).toBeCloseTo(mean('MERGE'), 6);
    }
  });

  it('throws for a week the run does not complete, and for a variable it does not have', () => {
    expect(() => readWeekMean(baseline, 'MERGE', 13)).toThrow(/does not reach the end of week 13/);
    expect(() => readWeekMean(baseline, 'MERGE', 0.51)).toThrow(/no step at week 0.51/);
    expect(() => readWeekMean(baseline, 'NOPE', 0)).toThrow(/no variable NOPE/);
  });
});
