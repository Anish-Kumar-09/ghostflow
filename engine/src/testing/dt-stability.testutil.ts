import type { RunResult } from '../run/types.ts';

/** D(v) of one Variable (the DT_Stability_Tolerance row of the requirements). */
export interface Stability {
  readonly name: string;
  readonly d: number;
}

/** The tolerance of the DT_Stability_Tolerance row: D(v) must be at most 1% of the range of v. */
export const DT_STABILITY_TOLERANCE = 0.01;

/**
 * D(v) for every Level, Auxiliary and Rate v of run A, against run B, which has half the DT and
 * every other input equal: `D(v) = max over the steps k of A of abs(A_v(k) - B_v(2k)) / S(v)`,
 * with `S(v) = max(max A_v - min A_v, 1e-9 * max(1, max abs(A_v)))`. The list follows the order
 * of the Variables of run A.
 */
export function dtStability(a: RunResult, b: RunResult): Stability[] {
  return a.variables.map((variable) => {
    const other = b.variables.find((candidate) => candidate.name === variable.name);
    if (other === undefined) throw new Error(`run B has no Variable ${variable.name}`);
    let largest = Number.NEGATIVE_INFINITY;
    let smallest = Number.POSITIVE_INFINITY;
    let largestMagnitude = 0;
    for (const value of variable.values) {
      largest = Math.max(largest, value);
      smallest = Math.min(smallest, value);
      largestMagnitude = Math.max(largestMagnitude, Math.abs(value));
    }
    const scale = Math.max(largest - smallest, 1e-9 * Math.max(1, largestMagnitude));
    let d = 0;
    variable.values.forEach((value, k) => {
      const half = other.values[2 * k];
      if (half === undefined) throw new Error(`run B has no step ${2 * k} for ${variable.name}`);
      d = Math.max(d, Math.abs(value - half) / scale);
    });
    return { name: variable.name, d };
  });
}

/** The entries with the largest D(v) first, for a failure message that lists the worst Variables. */
export function worstFirst(stability: readonly Stability[]): Stability[] {
  return [...stability].sort((x, y) => y.d - x.d || (x.name < y.name ? -1 : x.name > y.name ? 1 : 0));
}
