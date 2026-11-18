import { existsSync } from 'node:fs';
import type { RunResult } from '@reality-twin/engine';
import { runDelivery } from '../model/delivery.ts';
import type { Calibration } from '../calibrate/types.ts';
import type { ErrorReport } from '../calibrate/metrics.ts';
import { calibrationPath, DATA_REPOS_DIR, readCalibrationFile } from '../repo-files.ts';
import { validateOverrides, type Overrides } from './presets.ts';

/** The longest run the model supports: its SPEC LENGTH (requirement 3.5 and the Window of 39 weeks). */
export const MAX_SIMULATION_WEEKS = 38;

/** Weeks a scenario runs by default (criterion 5.1). */
export const DEFAULT_SIMULATION_WEEKS = 13;

export interface SimulationResult {
  readonly repo: string;
  readonly weeks: number;
  /** The user's overrides, as `NAME=value` text, in code-unit order of name. */
  readonly overrides: readonly string[];
  /** The forecast inputs the runs start from: ARRATE and the start state of the last Snapshot week. */
  readonly forecast: Calibration['forecast'];
  readonly baseline: RunResult;
  readonly scenario: RunResult;
  /** The verdict and the errors of the repository's Calibration_File, shown next to the forecast (criterion 5.6). */
  readonly calibration: {
    readonly verdict: Calibration['verdict'];
    readonly holdoutError: ErrorReport;
    readonly baselineError: ErrorReport;
    readonly holdoutRunId: string;
  };
}

/**
 * The override set of the baseline: every calibrated constant, the forecast inputs, and `USEARR=0` so that ARRATE drives
 * the arrivals (criterion 5.1). The four Scenario_Constants are always set, so a scenario that gives one of them its
 * baseline value has the same override list, and so the same Run_ID (criterion 5.3). PRCAP and TESTGATE are not
 * calibrated; their baseline values are the model's neutral ones: no size cap and no test gate.
 */
export function baselineOverrides(calibration: Calibration): Record<string, number> {
  return { PRCAP: 1, TESTGATE: 0, ...calibration.constants, ...calibration.forecast, USEARR: 0 };
}

function runOrThrow(options: { weeks: number; overrides: Overrides }): RunResult {
  const outcome = runDelivery({ length: options.weeks, prtper: 0, pltper: 0, overrides: options.overrides });
  if (!outcome.ok) throw new Error(`simulation failed: ${outcome.error.code}: ${outcome.error.message}`);
  return outcome.result;
}

/**
 * Runs the calibrated Delivery_Model twice, without and with the user's overrides, for `weeks` weeks from the forecast
 * state. The overrides are checked against the Scenario_Constant ranges before any run starts. With no overrides, both
 * runs get identical inputs, so their Run_IDs match (criterion 5.3). Reads no file and makes no network request.
 */
export function simulate(
  calibration: Calibration,
  overrides: Overrides = {},
  weeks: number = DEFAULT_SIMULATION_WEEKS,
): SimulationResult {
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > MAX_SIMULATION_WEEKS) {
    throw new Error(`Expected weeks from 1 to ${MAX_SIMULATION_WEEKS}, but found ${weeks}.`);
  }
  const checked = validateOverrides(overrides);
  const base = baselineOverrides(calibration);
  const baseline = runOrThrow({ weeks, overrides: base });
  const scenario = runOrThrow({ weeks, overrides: { ...base, ...checked } });
  return {
    repo: calibration.repo,
    weeks,
    overrides: Object.keys(checked).map((name) => `${name}=${checked[name]}`),
    forecast: calibration.forecast,
    baseline,
    scenario,
    calibration: {
      verdict: calibration.verdict,
      holdoutError: calibration.holdoutError,
      baselineError: calibration.baselineError,
      holdoutRunId: calibration.runIds.holdout,
    },
  };
}

/** Reads the repository's Calibration_File from `dir` and simulates with it. */
export function simulateRepo(
  repo: string,
  overrides: Overrides = {},
  weeks: number = DEFAULT_SIMULATION_WEEKS,
  dir: string = DATA_REPOS_DIR,
): SimulationResult {
  const path = calibrationPath(dir, repo);
  if (!existsSync(path)) throw new Error(`Run npm run calibrate -w ingest -- ${repo} first (no Calibration_File at ${path}).`);
  return simulate(readCalibrationFile(path), overrides, weeks);
}
