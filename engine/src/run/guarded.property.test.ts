import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { arbGuardedModel } from '../testing/arb-guarded.testutil.ts';
import { arbSeed, arbSettings } from '../testing/arb-model.testutil.ts';
import { modelOf } from '../testing/base-model.testutil.ts';
import { run } from './run.ts';
import type { RunResult } from './types.ts';

function seriesOf(result: RunResult, name: string): readonly number[] {
  return result.variables.find((variable) => variable.name === name)?.values ?? [];
}

/**
 * Checks Negativity_Tolerance (requirement 8.8) for a Count_Level: every value is at least
 * -1e-9 × max(1, the largest absolute value of the Level in the run). Returns true when a
 * guard emptied the Level, that is when a step took it from a positive value to exactly 0
 * (an unguarded outflow would have taken it below 0).
 */
function expectNonNegative(result: RunResult, name: string): boolean {
  const values = seriesOf(result, name);
  const floor = -1e-9 * Math.max(1, ...values.map(Math.abs));
  const step = values.findIndex((value) => value < floor);
  expect(step, `${name} is ${String(values[step])} at step ${step}, below ${floor}`).toBe(-1);
  return values.some((value, k) => k > 0 && value === 0 && (values[k - 1] ?? 0) > 0);
}

describe('Run properties', () => {
  // Feature: dynamo-interpreter, Property 9: Non-negativity of guarded count levels
  it('Property 9: Non-negativity of guarded count levels', () => {
    // Validates: Requirements 8.8
    let emptied = 0;
    fc.assert(
      fc.property(arbGuardedModel(), arbSettings, arbSeed, (generated, settings, seed) => {
        const outcome = run(modelOf(generated.text), { ...settings, seed });
        if (!outcome.ok) return; // only runs that return a Run_Result are in the property
        const { result } = outcome;
        if (generated.levels.map((level) => expectNonNegative(result, level)).includes(true)) emptied += 1;
      }),
      { numRuns: 100 },
    );
    // The guards bound in some of the runs, so the property was tested where it can fail.
    expect(emptied).toBeGreaterThan(0);
  });

  it('a guard that binds empties the Level without taking it below 0, in either spelling', () => {
    for (const guard of ['MIN(CAP,X.K/DT)', 'CLIP(X.K/DT,CAP,CAP,X.K/DT)']) {
      const text = [
        'SPEC DT=1/LENGTH=4/PRTPER=0/PLTPER=0 (UNITS: week)',
        'C CAP=4 (UNITS: items/week)',
        `R OUT.KL=${guard} (UNITS: items/week)`,
        'L X.K=X.J+(DT)(-OUT.JK) (UNITS: items)',
        'N X=5 (UNITS: items)',
      ].join('\n');
      const outcome = run(modelOf(text));
      if (!outcome.ok) throw new Error(JSON.stringify(outcome.error));
      expect(seriesOf(outcome.result, 'X'), guard).toEqual([5, 1, 0, 0, 0]); // 5 - 4, then the 1 that is left, then nothing
      expect(expectNonNegative(outcome.result, 'X')).toBe(true);
    }
  });
});
