import { describe, expect, it } from 'vitest';
import { modelOf } from '../testing/base-model.testutil.ts';
import { run } from './run.ts';
import type { RunOptions, RunResult } from './types.ts';

const DT = 0.5;
const SPEC = `SPEC DT=${DT}/LENGTH=10/PRTPER=0/PLTPER=0 (UNITS: week)`;

const MODEL = ['*STAGES', SPEC,
  'C RATE=5 (UNITS: items/week)', // 3
  'C W=1 (UNITS: week)', // 4
  'C D1=4 (UNITS: week)', // 5
  'C D3=6 (UNITS: week)', // 6
  'L INV.K=INV.J+(DT)(IN.JK) (UNITS: items)', // 7
  'N INV=100 (UNITS: items)', // 8
  'R IN.KL=RATE*TIME.K/W (UNITS: items/week)', // 9
  'N IN=7 (UNITS: items/week)', // 10
  'A DRIVE.K=INV.K/2 (UNITS: items)', // 11
  'A SM1.K=SMOOTH(INV.K,D1) (UNITS: items)', // 12
  'A SM2.K=SMOOTH(DRIVE.K,D1) (UNITS: items)', // 13
  'A SM3.K=SMOOTH(IN.JK,D1) (UNITS: items/week)', // 14
  'R DEL1.KL=DELAY1(IN.JK,D1) (UNITS: items/week)', // 15
  'R DEL3.KL=DELAY3(IN.JK,D3) (UNITS: items/week)', // 16
].join('\n');

function succeeded(options?: RunOptions): RunResult {
  const outcome = run(modelOf(MODEL), options);
  if (!outcome.ok) throw new Error(`expected a Run_Result: ${JSON.stringify(outcome.error)}`);
  return outcome.result;
}

function failed(options?: RunOptions) {
  const outcome = run(modelOf(MODEL), options);
  if (outcome.ok) throw new Error('expected a Run_Error');
  return outcome.error;
}

function values(result: RunResult, name: string): readonly number[] {
  return result.variables.find((variable) => variable.name === name)?.values ?? [];
}

/** Two series are equal to within 1e-12 of their size. */
function expectClose(actual: readonly number[], expected: readonly number[], label: string): void {
  expect(actual, label).toHaveLength(expected.length);
  expected.forEach((value, index) => {
    expect(Math.abs((actual[index] ?? Number.NaN) - value), `${label} at step ${index}`).toBeLessThanOrEqual(1e-12 * Math.max(1, Math.abs(value)));
  });
}

// The recurrences of criteria 9.5 to 9.7, written out from the requirement and not from the Interpreter.

/** SMOOTH(X,D): S(0) = x0, S(k) = S(k-1) + (DT / D) × (x(k-1) - S(k-1)). */
function smoothed(input: readonly number[], x0: number, d: number): number[] {
  const out = [x0];
  for (let k = 1; k < input.length; k += 1) {
    const previous = out[k - 1] ?? Number.NaN;
    out.push(previous + (DT / d) * ((input[k - 1] ?? Number.NaN) - previous));
  }
  return out;
}

/** DELAY1(R,D): C(0) = r0 × D, C(k) = C(k-1) + DT × (r(k-1) - V(k-1)), V(k) = C(k) / D. */
function delayed1(input: readonly number[], r0: number, d: number): number[] {
  let content = r0 * d;
  const out = [content / d];
  for (let k = 1; k < input.length; k += 1) {
    content += DT * ((input[k - 1] ?? Number.NaN) - content / d);
    out.push(content / d);
  }
  return out;
}

/** DELAY3(R,D): three first-order stages of time E = D / 3, each starting at r0 × E; the value is the third outflow. */
function delayed3(input: readonly number[], r0: number, d: number): number[] {
  const e = d / 3;
  const stages = [r0 * e, r0 * e, r0 * e];
  const out = [(stages[2] ?? Number.NaN) / e];
  for (let k = 1; k < input.length; k += 1) {
    const outflows = stages.map((content) => content / e);
    const inflows = [input[k - 1] ?? Number.NaN, outflows[0] ?? Number.NaN, outflows[1] ?? Number.NaN];
    for (let s = 0; s < 3; s += 1) stages[s] = (stages[s] ?? Number.NaN) + DT * ((inflows[s] ?? Number.NaN) - (outflows[s] ?? Number.NaN));
    out.push((stages[2] ?? Number.NaN) / e);
  }
  return out;
}

describe('SMOOTH (criterion 9.5)', () => {
  it('smooths a Level from its initial value', () => {
    const result = succeeded();
    expectClose(values(result, 'SM1'), smoothed(values(result, 'INV'), 100, 4), 'SM1');
    expect(values(result, 'SM1')[0]).toBe(100);
  });

  it('smooths an Auxiliary from its step-0 value', () => {
    const result = succeeded();
    expect(values(result, 'SM2')[0]).toBe(50);
    expectClose(values(result, 'SM2'), smoothed(values(result, 'DRIVE'), 50, 4), 'SM2');
  });

  it('smooths a Rate from its initial value, and then from its recorded values', () => {
    const result = succeeded();
    expect(values(result, 'IN')[0]).toBe(0); // the recorded value at step 0
    expect(values(result, 'SM3').slice(0, 3)).toEqual([7, 6.125, 5.671875]); // S(0) is the initial value 7, x(0) is the recorded 0
    expectClose(values(result, 'SM3'), smoothed(values(result, 'IN'), 7, 4), 'SM3');
  });
});

describe('DELAY1 and DELAY3 (criteria 9.6 and 9.7)', () => {
  it('delays a Rate with one stage of time D, starting at r0 × D', () => {
    const result = succeeded();
    expect(values(result, 'DEL1').slice(0, 3)).toEqual([7, 6.125, 5.671875]);
    expectClose(values(result, 'DEL1'), delayed1(values(result, 'IN'), 7, 4), 'DEL1');
  });

  it('delays a Rate with three stages of time D / 3, each starting at r0 × E', () => {
    const result = succeeded();
    // Stage contents by hand (E = 2, r0 = 7, DT = 0.5, IN = 0, 2.5, 5): C(0) = 14, 14, 14, then 10.5, 14, 14, then 9.125, 13.125, 14,
    // then 9.34375, 12.125, 13.78125. The value is the third content divided by E.
    expect(values(result, 'DEL3').slice(0, 4)).toEqual([7, 7, 7, 6.890625]);
    expectClose(values(result, 'DEL3'), delayed3(values(result, 'IN'), 7, 6), 'DEL3');
  });

  it('gives the same results for a repeat, whatever other runs did in between', () => {
    const first = JSON.stringify(succeeded());
    succeeded({ overrides: { D1: 8, D3: 9 } });
    expect(JSON.stringify(succeeded())).toBe(first);
  });

  it('follows an override of a time argument', () => {
    const result = succeeded({ overrides: { D1: 8, D3: 9 } });
    expectClose(values(result, 'SM1'), smoothed(values(result, 'INV'), 100, 8), 'SM1');
    expectClose(values(result, 'DEL1'), delayed1(values(result, 'IN'), 7, 8), 'DEL1');
    expectClose(values(result, 'DEL3'), delayed3(values(result, 'IN'), 7, 9), 'DEL3');
  });
});

describe('the stage time check (criterion 7.5)', () => {
  it('fails before step 0 when an override makes a stage time shorter than DT, naming each Variable, its line, the time and DT', () => {
    const error = failed({ overrides: { D1: 0.25 } });
    expect(error.code).toBe('R_STAGE_TIME');
    for (const [name, line, call] of [['SM1', 12, 'SMOOTH'], ['SM2', 13, 'SMOOTH'], ['SM3', 14, 'SMOOTH'], ['DEL1', 15, 'DELAY1']] as const) {
      expect(error.message).toContain(`${name} (line ${line}) has a ${call} stage time of 0.25`);
    }
    expect(error.message).not.toContain('DEL3');
    expect(error.message).toContain('DT (0.5)');
  });

  it('uses one third of the time argument of DELAY3', () => {
    const error = failed({ overrides: { D3: 1 } });
    expect(error.code).toBe('R_STAGE_TIME');
    expect(error.message).toContain('DEL3 (line 16) has a DELAY3 stage time of 0.3333333333333333');
    expect(succeeded({ overrides: { D3: 1.5 } }).constants.find((c) => c.name === 'D3')?.value).toBe(1.5); // 1.5 / 3 = DT
    expect(succeeded({ overrides: { D1: 0.5 } })).toBeDefined(); // a stage time equal to DT
  });

  it('allows a stage time below DT by less than 1e-9 × DT, and rejects one below it by more', () => {
    expect(succeeded({ overrides: { D3: 1.5 * (1 - 5e-10) } })).toBeDefined();
    expect(failed({ overrides: { D3: 1.5 * (1 - 2e-9) } }).code).toBe('R_STAGE_TIME');
  });

  it('lists the stages with the PULSE intervals, in source order', () => {
    const withPulse = [MODEL, 'C INTERVAL=3 (UNITS: week)', 'A P.K=PULSE(5,D1,INTERVAL) (UNITS: items)'].join('\n');
    const outcome = run(modelOf(withPulse), { overrides: { D1: 0.25, INTERVAL: 0.25 } });
    if (outcome.ok) throw new Error('expected a Run_Error');
    expect(outcome.error.code).toBe('R_STAGE_TIME');
    const message = outcome.error.message;
    expect(message.indexOf('SM1 (line 12)')).toBeLessThan(message.indexOf('DEL1 (line 15)'));
    expect(message.indexOf('DEL1 (line 15)')).toBeLessThan(message.indexOf('P (line 18) has a PULSE interval of 0.25'));
  });
});
