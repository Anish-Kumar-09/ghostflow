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

/**
 * The mean of a flow over the whole week that starts at `week`: the average of the run's own values of `variable` at
 * every step from `week` up to, but not including, `week + 1`. A rate holds for one step (DYNAMO's KL interval), so this
 * is the flow that actually passed through during that week. A rate read at one instant can mislead: START is 0 at the
 * first step of a run that starts with an empty backlog, however many PRs arrive during the week.
 * Throws when the run has no step at `week` or does not reach `week + 1`, so a partial week is never averaged.
 */
export function readWeekMean(result: RunResult, variable: string, week: number): number {
  const epsilon = 1e-9;
  const first = result.time.findIndex((time) => Math.abs(time - week) < epsilon);
  if (first < 0) throw new Error(`Run ${result.runId} has no step at week ${week}.`);
  if (!result.time.some((time) => Math.abs(time - (week + 1)) < epsilon)) {
    throw new Error(`Run ${result.runId} does not reach the end of week ${week}.`);
  }
  const series = result.variables.find((entry) => entry.name === variable);
  if (series === undefined) throw new Error(`Run ${result.runId} has no variable ${variable}.`);
  let total = 0;
  let steps = 0;
  for (let step = first; step < result.time.length; step++) {
    const time = result.time[step];
    const value = series.values[step];
    if (time === undefined || value === undefined) break;
    if (time >= week + 1 - epsilon) break;
    total += value;
    steps += 1;
  }
  return total / steps;
}
