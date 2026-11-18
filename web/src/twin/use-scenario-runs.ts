import { useMemo, useRef } from 'react';
import type { CheckedModel } from '@reality-twin/engine';
import type { TwinRepo } from '../data/types.ts';
import { runScenario, type ScenarioRuns } from './run-scenario.ts';

export interface ScenarioOutcome {
  /** The runs for the current controls, or the last good runs when the current ones failed. Null only before any good run. */
  readonly runs: ScenarioRuns | null;
  /** The engine's error code and message (or the check's) for the current controls; null when they ran. */
  readonly error: string | null;
}

/**
 * Runs the Baseline and the Scenario in the browser whenever the overrides change. An engine `Run_Error` does not blank the
 * screen: the error is returned next to the last good runs (design, "Error Handling").
 */
export function useScenarioRuns(twin: TwinRepo, model: CheckedModel, overrides: Readonly<Record<string, number>>): ScenarioOutcome {
  const lastGood = useRef<ScenarioRuns | null>(null);
  const key = JSON.stringify(overrides);
  const outcome = useMemo(() => {
    try {
      return { runs: runScenario(twin, model, JSON.parse(key) as Record<string, number>), error: null };
    } catch (error) {
      return { runs: null, error: error instanceof Error ? error.message : String(error) };
    }
  }, [twin, model, key]);
  if (outcome.runs !== null) lastGood.current = outcome.runs;
  return { runs: outcome.runs ?? lastGood.current, error: outcome.error };
}
