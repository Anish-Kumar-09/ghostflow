import { describe, expect, it } from 'vitest';
import { modelOf } from '../testing/base-model.testutil.ts';
import { RunStop, pulseSteps, reach, tableValue } from './builtins.ts';
import { createNoise } from './noise.ts';
import { run } from './run.ts';
import type { RunOptions, RunResult } from './types.ts';

function spec(dt: number, length: number): string {
  return `SPEC DT=${dt}/LENGTH=${length}/PRTPER=0/PLTPER=0 (UNITS: week)`;
}

function text(lines: readonly string[], specLine: string): string {
  return ['*BUILT-INS', specLine, ...lines].join('\n');
}

function succeeded(modelText: string, options?: RunOptions): RunResult {
  const outcome = run(modelOf(modelText), options);
  if (!outcome.ok) throw new Error(`expected a Run_Result: ${JSON.stringify(outcome.error)}`);
  return outcome.result;
}

function failed(modelText: string, options?: RunOptions) {
  const outcome = run(modelOf(modelText), options);
  if (outcome.ok) throw new Error('expected a Run_Error');
  return outcome.error;
}

function values(result: RunResult, name: string): readonly number[] {
  return result.variables.find((variable) => variable.name === name)?.values ?? [];
}

function stopOf(call: () => number): RunStop {
  try {
    call();
  } catch (error) {
    if (error instanceof RunStop) return error;
    throw error;
  }
  throw new Error('expected a RunStop');
}

describe('table lookup (criteria 9.2 and 9.3)', () => {
  const ENTRIES = [0, 10, 40, 90];

  it('gives each entry at its breakpoint, and the straight line between breakpoints', () => {
    for (const fn of ['TABLE', 'TABHL'] as const) {
      const at = (x: number) => tableValue(fn, ENTRIES, x, 0, 3, 1);
      expect([0, 1, 2, 3].map(at)).toEqual([0, 10, 40, 90]);
      expect([0.5, 1.5, 2.25, 2.5].map(at)).toEqual([5, 25, 52.5, 65]);
    }
  });

  it('works with a LOW below 0 and an INC that is not 1', () => {
    const entries = [1, 2, 4, 8, 16];
    const at = (x: number) => tableValue('TABLE', entries, x, -1, 1, 0.5);
    expect([-1, -0.5, 0, 0.5, 1].map(at)).toEqual(entries);
    expect([-0.75, 0.25].map(at)).toEqual([1.5, 6]);
  });

  it('finds the right interval when x / INC rounds the wrong way', () => {
    const at = (x: number) => tableValue('TABLE', [0, 1, 2, 3], x, 0, 0.3, 0.1);
    expect(at(0.3)).toBeCloseTo(3, 12); // 0.3 / 0.1 is 2.9999999999999996
    expect(at(0.2)).toBeCloseTo(2, 12);
    expect(at(0.1)).toBeCloseTo(1, 12);
    expect(at(0.25)).toBeCloseTo(2.5, 12);
  });

  it('makes TABLE stop below LOW, above HIGH and at NaN, with the code and a message that states X, LOW and HIGH', () => {
    for (const x of [-0.5, 3.5, Number.NaN, Infinity, -Infinity]) {
      const stop = stopOf(() => tableValue('TABLE', ENTRIES, x, 0, 3, 1));
      expect(stop.code).toBe('R_TABLE_RANGE');
      expect(stop.message).toContain(`X is ${x}`);
      expect(stop.message).toContain('LOW 0');
      expect(stop.message).toContain('HIGH 3');
    }
    expect(() => tableValue('TABLE', ENTRIES, 0, 0, 3, 1)).not.toThrow();
    expect(() => tableValue('TABLE', ENTRIES, 3, 0, 3, 1)).not.toThrow();
  });

  it('makes TABHL hold its end values outside the range and stop at NaN', () => {
    expect(tableValue('TABHL', ENTRIES, -5, 0, 3, 1)).toBe(0);
    expect(tableValue('TABHL', ENTRIES, -Infinity, 0, 3, 1)).toBe(0);
    expect(tableValue('TABHL', ENTRIES, 3.5, 0, 3, 1)).toBe(90);
    expect(tableValue('TABHL', ENTRIES, Infinity, 0, 3, 1)).toBe(90);
    const stop = stopOf(() => tableValue('TABHL', ENTRIES, Number.NaN, 0, 3, 1));
    expect(stop.code).toBe('R_TABHL_NAN');
    expect(stop.message).toContain('NaN');
  });
});

describe('the step at which an action time is reached (criterion 9.4)', () => {
  it('reaches T at the first step k with k × DT >= T - DT / 2, on, just before and just after the boundary', () => {
    expect(reach(2.5, 1, 10)).toBe(2); // on the boundary: 2 × 1 = 2.5 - 0.5
    expect(reach(2.4999999, 1, 10)).toBe(2); // just before
    expect(reach(2.5000001, 1, 10)).toBe(3); // just after
    expect(reach(1.25, 0.5, 10)).toBe(2);
    expect(reach(1.2499999, 0.5, 10)).toBe(2);
    expect(reach(1.2500001, 0.5, 10)).toBe(3);
    expect([0, 0.5, 0.5000001, 1, 1.5, 10.5].map((t) => reach(t, 1, 10))).toEqual([0, 0, 1, 1, 1, 10]);
  });

  it('reaches a time at or before the start at step 0, and a time beyond the run at no step', () => {
    for (const t of [-5, -Infinity, 0, 0.25]) expect(reach(t, 1, 10), String(t)).toBe(0);
    for (const t of [10.6, 11, 1e300, Infinity, Number.NaN]) expect(reach(t, 1, 10), String(t)).toBe(11);
  });

  it('finds the active steps of PULSE at T + n × I, and stops at the end of the run', () => {
    expect([...pulseSteps(2, 3, 1, 10)]).toEqual([2, 5, 8]);
    expect([...pulseSteps(1, 2, 0.5, 10)]).toEqual([2, 6, 10]);
    expect([...pulseSteps(20, 3, 1, 10)]).toEqual([]);
  });

  it('ends for an interval of 0 or a negative one, which a run rejects before it gets here', () => {
    expect([...pulseSteps(2, 0, 1, 10)]).toEqual([2]);
    expect(pulseSteps(2, -1, 1, 10).size).toBeLessThanOrEqual(11);
  });
});

describe('TABLE and TABHL in a run', () => {
  const model = (call: string) =>
    text(['C W=1 (UNITS: week)', 'T TB=0/10/40/90 (UNITS: 1)', 'A X.K=TIME.K/W (UNITS: 1)', `A Y.K=${call} (UNITS: 1)`], spec(0.5, 4));

  it('interpolates TABHL at every step and holds the end value above HIGH', () => {
    const result = succeeded(model('TABHL(TB,X.K,0,3,1)'));
    expect(values(result, 'X')).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4]);
    expect(values(result, 'Y')).toEqual([0, 5, 10, 25, 40, 65, 90, 90, 90]);
  });

  it('stops a run at a TABLE input above HIGH, with the Name, line, Step and TIME, as DYNAMO stopped', () => {
    const error = failed(model('TABLE(TB,X.K,0,3,1)'));
    expect(error).toMatchObject({ code: 'R_TABLE_RANGE', name: 'Y', line: 6, step: 7, time: 3.5 });
    expect(error.message).toContain('X is 3.5');
    expect(error.message).toContain('LOW 0');
    expect(error.message).toContain('HIGH 3');
    // The same call runs when its input stays within LOW and HIGH.
    expect(values(succeeded(model('TABLE(TB,MIN(X.K,3),0,3,1)')), 'Y')).toEqual([0, 5, 10, 25, 40, 65, 90, 90, 90]);
  });

  it('stops a run at a TABHL input that is NaN, and a TABLE input that is NaN', () => {
    const lines = ['C ZERO=0 (UNITS: items)', 'T TB=0/10/40/90 (UNITS: 1)'];
    const tabhl = failed(text([...lines, 'A Y.K=TABHL(TB,ZERO/ZERO,0,3,1) (UNITS: 1)'], spec(1, 2)));
    expect(tabhl).toMatchObject({ code: 'R_TABHL_NAN', name: 'Y', line: 5, step: 0, time: 0 });
    const table = failed(text([...lines, 'A Y.K=TABLE(TB,ZERO/ZERO,0,3,1) (UNITS: 1)'], spec(1, 2)));
    expect(table).toMatchObject({ code: 'R_TABLE_RANGE', name: 'Y', step: 0 });
  });

  it('holds TABHL at its last entry for an infinite input and stops TABLE', () => {
    const lines = ['C ZERO=0 (UNITS: items)', 'C ONE=1 (UNITS: items)', 'T TB=0/10/40/90 (UNITS: 1)'];
    const held = succeeded(text([...lines, 'A Y.K=TABHL(TB,ONE/ZERO,0,3,1) (UNITS: 1)'], spec(1, 2)));
    expect(values(held, 'Y')).toEqual([90, 90, 90]);
    expect(failed(text([...lines, 'A Y.K=TABLE(TB,ONE/ZERO,0,3,1) (UNITS: 1)'], spec(1, 2))).code).toBe('R_TABLE_RANGE');
  });
});

describe('STEP, RAMP and PULSE in a run (criterion 9.4)', () => {
  const stepModel = text(['C T0=2.5 (UNITS: week)', 'A S.K=STEP(10,T0) (UNITS: items)'], spec(1, 5));

  it('starts STEP at the step where its action time is reached, within DT / 2', () => {
    expect(values(succeeded(stepModel), 'S')).toEqual([0, 0, 10, 10, 10, 10]);
    expect(values(succeeded(stepModel, { overrides: { T0: 2.4999999 } }), 'S')).toEqual([0, 0, 10, 10, 10, 10]);
    expect(values(succeeded(stepModel, { overrides: { T0: 2.5000001 } }), 'S')).toEqual([0, 0, 0, 10, 10, 10]);
  });

  it('moves the step of STEP when an override changes its action time', () => {
    const at = (t0: number) => values(succeeded(stepModel, { overrides: { T0: t0 } }), 'S');
    expect(at(0)).toEqual([10, 10, 10, 10, 10, 10]);
    expect(at(1.5)).toEqual([0, 10, 10, 10, 10, 10]);
    expect(at(-3)).toEqual([10, 10, 10, 10, 10, 10]);
    expect(at(100)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('gives RAMP the value 0 at the step where its action time is reached, and the slope times the time after it', () => {
    const rampModel = text(['C T0=2.5 (UNITS: week)', 'C SLOPE=3 (UNITS: items/week)', 'A R.K=RAMP(SLOPE,T0) (UNITS: items)'], spec(1, 5));
    expect(values(succeeded(rampModel), 'R')).toEqual([0, 0, 0, 3, 6, 9]);
    const halves = text(['C T0=2.5 (UNITS: week)', 'C SLOPE=3 (UNITS: items/week)', 'A R.K=RAMP(SLOPE,T0) (UNITS: items)'], spec(0.5, 4));
    // T0 is reached at step 5 (5 × 0.5 >= 2.5 - 0.25), and RAMP is S × (k - 5) × DT after that.
    expect(values(succeeded(halves), 'R')).toEqual([0, 0, 0, 0, 0, 0, 1.5, 3, 4.5]);
  });

  it('gives PULSE the value of H at the steps where T + n × I is reached, and 0 at every other step', () => {
    const pulseModel = text(
      ['C T0=2 (UNITS: week)', 'C INTERVAL=3 (UNITS: week)', 'A P.K=PULSE(5,T0,INTERVAL) (UNITS: items)'],
      spec(1, 10),
    );
    expect(values(succeeded(pulseModel), 'P')).toEqual([0, 0, 5, 0, 0, 5, 0, 0, 5, 0, 0]);
    expect(values(succeeded(pulseModel, { overrides: { T0: 3, INTERVAL: 4 } }), 'P')).toEqual([0, 0, 0, 5, 0, 0, 0, 5, 0, 0, 0]);
  });

  it('evaluates H of STEP and PULSE at every step, so NOISE draws at steps where they return 0', () => {
    const noisy = text(
      [
        'C T0=2 (UNITS: week)',
        'C INTERVAL=3 (UNITS: week)',
        'A S.K=STEP(NOISE(),T0) (UNITS: 1)',
        'A P.K=PULSE(NOISE(),T0,INTERVAL) (UNITS: 1)',
      ],
      spec(1, 10),
    );
    const next = createNoise(0);
    const n = Array.from({ length: 22 }, () => next());
    const result = succeeded(noisy);
    // Each step draws once for S and once for P, in that order, whether or not the call returns 0.
    expect(values(result, 'S')).toEqual(Array.from({ length: 11 }, (_, k) => (k >= 2 ? n[2 * k] : 0)));
    expect(values(result, 'P')).toEqual(Array.from({ length: 11 }, (_, k) => ([2, 5, 8].includes(k) ? n[2 * k + 1] : 0)));
  });

  it('does not stop on an H that is not finite while the call returns 0, but stops where it becomes the result', () => {
    const lines = ['C ZERO=0 (UNITS: items)', 'C ONE=1 (UNITS: items)', 'C T0=2 (UNITS: week)', 'C INTERVAL=3 (UNITS: week)'];
    const step = failed(text([...lines, 'A S.K=STEP(ONE/ZERO,T0) (UNITS: 1)'], spec(1, 10)));
    expect(step).toMatchObject({ code: 'R_NON_FINITE', name: 'S', step: 2 });
    const pulse = failed(text([...lines, 'A P.K=PULSE(ONE/ZERO,T0,INTERVAL) (UNITS: 1)'], spec(1, 10)));
    expect(pulse).toMatchObject({ code: 'R_NON_FINITE', name: 'P', step: 2 });
  });
});

describe('the PULSE interval check (criterion 7.5)', () => {
  const lines = ['C T0=2 (UNITS: week)', 'C INTERVAL=3 (UNITS: week)', 'A P.K=PULSE(5,T0,INTERVAL) (UNITS: items)'];
  const model = text(lines, spec(1, 10));

  it('fails before step 0 for an interval below DT, naming the Variable, its line, the interval and DT', () => {
    const error = failed(model, { overrides: { INTERVAL: 0.5 } });
    expect(error.code).toBe('R_STAGE_TIME');
    expect(error.message).toContain('P (line 5)');
    expect(error.message).toContain('PULSE interval of 0.5');
    expect(error.message).toContain('DT (1)');
  });

  it('fails for an interval of 0 or a negative one without looping', () => {
    expect(failed(model, { overrides: { INTERVAL: 0 } }).code).toBe('R_STAGE_TIME');
    expect(failed(model, { overrides: { INTERVAL: -2 } }).code).toBe('R_STAGE_TIME');
  });

  it('runs for an interval below DT by less than 1e-9 × DT, and fails below it by more', () => {
    expect(values(succeeded(model, { overrides: { INTERVAL: 1 - 5e-10 } }), 'P')).toHaveLength(11);
    expect(values(succeeded(model, { overrides: { INTERVAL: 1 } }), 'P')).toHaveLength(11);
    expect(failed(model, { overrides: { INTERVAL: 1 - 2e-9 } }).code).toBe('R_STAGE_TIME');
  });

  it('names every Variable with a short interval, in source order', () => {
    const two = text([...lines, 'A Q.K=PULSE(1,T0,INTERVAL)+PULSE(2,T0,2*INTERVAL) (UNITS: items)'], spec(1, 10));
    const error = failed(two, { overrides: { INTERVAL: 0.25 } });
    expect(error.message).toContain('P (line 5)');
    expect(error.message).toContain('Q (line 6) has a PULSE interval of 0.25');
    expect(error.message).toContain('Q (line 6) has a PULSE interval of 0.5');
    expect(error.message.indexOf('P (line 5)')).toBeLessThan(error.message.indexOf('Q (line 6)'));
  });

  it('is made after the constants and before every other Initialization_Item', () => {
    const badConstant = text([...lines, 'C HUGE=1E400 (UNITS: items)'], spec(1, 10));
    expect(failed(badConstant, { overrides: { INTERVAL: 0.5 } }).code).toBe('R_NON_FINITE');
    const badVariable = text([...lines, 'C ONE=1 (UNITS: items)', 'C ZERO=0 (UNITS: items)', 'A BAD.K=ONE/ZERO (UNITS: 1)'], spec(1, 10));
    expect(failed(badVariable).code).toBe('R_NON_FINITE');
    expect(failed(badVariable, { overrides: { INTERVAL: 0.5 } }).code).toBe('R_STAGE_TIME');
  });
});
