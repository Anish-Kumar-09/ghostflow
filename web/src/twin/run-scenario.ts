import { run, type CheckedModel, type RunResult } from '@reality-twin/engine';
import { PARAMETERS, parameterNamed } from '@reality-twin/api/shared/parameters';
import type { TwinRepo } from '../data/types.ts';

/** The longest run the model supports (its SPEC LENGTH, twin-core requirement 3.5). */
export const MAX_WEEKS = 38;
/** A scenario runs 13 weeks by default (twin-core criterion 5.1). */
export const DEFAULT_WEEKS = 13;

/** The last week the pipeline picture can show: a week's flows are the mean over that whole week, which must lie inside the run. */
export const PIPELINE_LAST_WEEK = DEFAULT_WEEKS - 1;

export interface ScenarioRuns {
  readonly baseline: RunResult;
  readonly scenario: RunResult;
}

/**
 * Checks every override against `PARAMETERS` before any run starts. Throws `invalid override <NAME>` for a name that is
 * not a Scenario_Constant, and for a value that is not finite, outside its range, or not whole when the constant is
 * whole. Returns a copy in code-unit order of name.
 */
export function checkOverrides(overrides: Readonly<Record<string, number>>): Record<string, number> {
  const checked: Record<string, number> = {};
  for (const name of Object.keys(overrides).sort()) {
    const value = overrides[name] ?? Number.NaN;
    const parameter = parameterNamed(name);
    if (parameter === undefined) {
      throw new Error(`invalid override ${name}: not a Scenario_Constant (${PARAMETERS.map((p) => p.name).join(', ')})`);
    }
    const whole = !parameter.integer || Number.isInteger(value);
    const inRange = Number.isFinite(value) && value >= parameter.min && value <= parameter.max;
    if (!inRange || !whole) {
      throw new Error(`invalid override ${name}=${value}: ${name} must be between ${parameter.min} and ${parameter.max}${parameter.integer ? ', whole' : ''}`);
    }
    checked[name] = value;
  }
  return checked;
}

/**
 * The override set of the baseline: the calibrated constants, the forecast inputs, and `USEARR=0` so that ARRATE drives
 * the arrivals. PRCAP and TESTGATE are not calibrated; their baseline values are the neutral ones (no size cap, no test
 * gate). This is the same set as twin-core's `baselineOverrides`, so a scenario with no overrides has the same Run_ID.
 */
export function baselineOverrides(twin: TwinRepo): Record<string, number> {
  const { constants, forecast } = twin.calibration;
  return { PRCAP: 1, TESTGATE: 0, ...constants, ...forecast, USEARR: 0 };
}

function runOnce(model: CheckedModel, weeks: number, overrides: Readonly<Record<string, number>>, pltper = 0): RunResult {
  const outcome = run(model, { seed: 0, length: weeks, prtper: 0, pltper, overrides });
  if (!outcome.ok) throw new Error(`simulation failed: ${outcome.error.code}: ${outcome.error.message}`);
  return outcome.result;
}

/**
 * Runs the calibrated Delivery_Model twice for `weeks` weeks: the baseline, and the baseline with the user's overrides.
 * Checks the overrides first. Reads no file and makes no network request, so it runs in the browser.
 */
export function runScenario(
  twin: TwinRepo,
  model: CheckedModel,
  overrides: Readonly<Record<string, number>> = {},
  weeks: number = DEFAULT_WEEKS,
  pltper = 0,
): ScenarioRuns {
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > MAX_WEEKS) {
    throw new Error(`Expected weeks from 1 to ${MAX_WEEKS}, but found ${weeks}.`);
  }
  const checked = checkOverrides(overrides);
  const base = baselineOverrides(twin);
  return {
    baseline: runOnce(model, weeks, base, pltper),
    scenario: runOnce(model, weeks, { ...base, ...checked }, pltper),
  };
}

/** The line printer needs plot data, which the engine records only when PLTPER is above 0. */
export const PLOT_PERIOD = 1;

/**
 * The same two runs as `runScenario` with a plot interval of one week, so that `linePrint` has data. PLTPER is part of a
 * run's identity, so these runs have Run_IDs of their own; their values at whole weeks equal those of the plain runs.
 */
export function runPlotted(
  twin: TwinRepo,
  model: CheckedModel,
  overrides: Readonly<Record<string, number>> = {},
  weeks: number = DEFAULT_WEEKS,
): ScenarioRuns {
  return runScenario(twin, model, overrides, weeks, PLOT_PERIOD);
}
