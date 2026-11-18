import type { RunResult } from '@reality-twin/engine';

/**
 * The value of `variable` at `week` in one run. Throws when the run has no such variable or no step at that week, so a
 * chart or a card cannot show a number that the engine did not compute.
 */
export function readAt(result: RunResult, variable: string, week: number): number {
  const step = result.time.findIndex((time) => Math.abs(time - week) < 1e-9);
  if (step < 0) throw new Error(`Run ${result.runId} has no step at week ${week}.`);
  const series = result.variables.find((entry) => entry.name === variable);
  if (series === undefined) throw new Error(`Run ${result.runId} has no variable ${variable}.`);
  const value = series.values[step];
  if (value === undefined) throw new Error(`Run ${result.runId} has no value of ${variable} at week ${week}.`);
  return value;
}
