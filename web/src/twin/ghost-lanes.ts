import type { RunResult } from '@reality-twin/engine';
import type { ScenarioRuns } from './run-scenario.ts';

/** One run drawn as one lane of the ghost view. */
export interface GhostLane {
  readonly key: string;
  readonly label: string;
  readonly run: RunResult;
}

/** The label of the Baseline lane. */
export const TODAY = 'Today';
/** The label of the Scenario lane when the caller gives none. */
export const YOUR_SCENARIO = 'Your scenario';

/**
 * The lanes for a pair of runs: the Baseline first, then any earlier scenarios the caller wants beside it (judge mode keeps
 * "40% agents" next to "40% agents plus the gate"), then the Scenario. A Scenario with the Baseline's Run_ID is the same
 * run, so it gets no lane of its own.
 */
export function ghostLanes(runs: ScenarioRuns, scenarioLabel: string = YOUR_SCENARIO, earlier: readonly GhostLane[] = []): readonly GhostLane[] {
  const lanes: GhostLane[] = [{ key: 'baseline', label: TODAY, run: runs.baseline }, ...earlier];
  if (runs.scenario.runId !== runs.baseline.runId) lanes.push({ key: 'scenario', label: scenarioLabel, run: runs.scenario });
  return lanes;
}
