import type { RunResult } from '@reality-twin/engine';

/** The weeks at which the two runs are compared (criterion 5.4). */
export const COMPARE_WEEKS = [4, 8, 13] as const;

/** The outputs of criterion 3.5, each compared in every compared week. */
export const COMPARE_OUTPUTS = ['LEADTM', 'REVQ', 'MERGWK', 'GHOST', 'RWSHR'] as const;

export interface Delta {
  readonly week: number;
  readonly variable: string;
  /** The value in run `a` at that week. */
  readonly a: number;
  /** The value in run `b` at that week. */
  readonly b: number;
  /** `b` minus `a`. */
  readonly delta: number;
}

export interface Comparison {
  readonly aRunId: string;
  readonly bRunId: string;
  readonly deltas: readonly Delta[];
}

/** The step index of TIME equal to `week`, read from the run's own TIME array. */
function stepOf(result: RunResult, week: number): number {
  const index = result.time.findIndex((time) => Math.abs(time - week) < 1e-9);
  if (index < 0) throw new Error(`Run ${result.runId} has no TIME at week ${week}; it needs at least ${week} weeks.`);
  return index;
}

function valueAt(result: RunResult, variable: string, step: number): number {
  const found = result.variables.find((entry) => entry.name === variable);
  const value = found?.values[step];
  if (value === undefined) throw new Error(`Run ${result.runId} has no value of ${variable} at step ${step}.`);
  return value;
}

/** The value of `variable` at `week` in one run, read from the run's own TIME array. */
export function valueAtWeek(result: RunResult, variable: string, week: number): number {
  return valueAt(result, variable, stepOf(result, week));
}

/**
 * Compares two engine runs of the same model at weeks 4, 8 and 13: for each output of criterion 3.5 and each week, `b`
 * minus `a`. Both values are read straight from the Run_Results, and both Run_IDs are returned with the deltas.
 */
export function compare(a: RunResult, b: RunResult): Comparison {
  const deltas: Delta[] = [];
  for (const week of COMPARE_WEEKS) {
    const stepA = stepOf(a, week);
    const stepB = stepOf(b, week);
    for (const variable of COMPARE_OUTPUTS) {
      const valueA = valueAt(a, variable, stepA);
      const valueB = valueAt(b, variable, stepB);
      deltas.push({ week, variable, a: valueA, b: valueB, delta: valueB - valueA });
    }
  }
  return { aRunId: a.runId, bRunId: b.runId, deltas };
}
