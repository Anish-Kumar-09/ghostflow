// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { fixtureModel, fixtureTwin } from '../app.testutil.ts';
import { useScenarioRuns } from './use-scenario-runs.ts';

describe('useScenarioRuns (design, "Error Handling")', () => {
  const twin = fixtureTwin();
  const model = fixtureModel();

  it('runs a baseline and a scenario, and keeps the last good runs when the next controls fail', () => {
    const { result, rerender } = renderHook(({ overrides }) => useScenarioRuns(twin, model, overrides), {
      initialProps: { overrides: { TESTGATE: 1 } as Record<string, number> },
    });
    expect(result.current.error).toBeNull();
    const good = result.current.runs;
    expect(good?.scenario.runId).not.toBe(good?.baseline.runId);

    rerender({ overrides: { AGSHR: 5 } });
    expect(result.current.error).toContain('AGSHR');
    expect(result.current.runs).toBe(good);

    rerender({ overrides: {} });
    expect(result.current.error).toBeNull();
    expect(result.current.runs?.scenario.runId).toBe(result.current.runs?.baseline.runId);
  });

  it('does not run again for an equal override set', () => {
    const { result, rerender } = renderHook(({ overrides }) => useScenarioRuns(twin, model, overrides), {
      initialProps: { overrides: { TESTGATE: 1 } as Record<string, number> },
    });
    const first = result.current.runs;
    rerender({ overrides: { TESTGATE: 1 } });
    expect(result.current.runs).toBe(first);
  });
});
