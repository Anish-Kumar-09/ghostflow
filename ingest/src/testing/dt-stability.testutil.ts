import type { RunResult } from '@reality-twin/engine';

/** The DT_Stability_Tolerance of the engine: D(v) must be at most 1% of the range of v. */
export const DT_STABILITY_TOLERANCE = 0.01;

export interface Stability {
  readonly name: string;
  readonly d: number;
}

/**
 * D(v) of every Variable of run A against run B, which has half the DT and every other input equal:
 * `max over the steps k of A of abs(A_v(k) - B_v(2k)) / S(v)`, with `S(v)` the range of A_v
 * (at least 1e-9 times the larger of 1 and its largest magnitude). Same definition as the engine's own test helper.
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
