export const WORKSPACE_NAME = 'ingest';

/** The public API that `mcp/` and the npm scripts use. Everything else is internal to `ingest/`. */
export {
  DATA_REPOS_DIR,
  calibrationPath,
  readAllSnapshots,
  readCalibrationFile,
  readSnapshotFile,
  snapshotPath,
  writeCalibrationFile,
  writeSnapshotFile,
} from './repo-files.ts';
export type { RunResult } from '@reality-twin/engine';
export { calibrate, DEFAULT_TRAIN_WEEKS } from './calibrate/calibrate.ts';
export type { CalibrateOptions } from './calibrate/calibrate.ts';
export type { Calibration, Verdict } from './calibrate/types.ts';
export type { ErrorReport } from './calibrate/metrics.ts';
export { simulate, simulateRepo, baselineOverrides, DEFAULT_SIMULATION_WEEKS, MAX_SIMULATION_WEEKS } from './scenarios/simulate.ts';
export type { SimulationResult } from './scenarios/simulate.ts';
export { compare, valueAtWeek, COMPARE_OUTPUTS, COMPARE_WEEKS } from './scenarios/compare.ts';
export type { Comparison, Delta } from './scenarios/compare.ts';
export { PRESET_IDS, PRESETS, presetById, validateOverrides, SCENARIO_CONSTANTS, moreReviewers } from './scenarios/presets.ts';
export type { Overrides, Preset, PresetId } from './scenarios/presets.ts';
export type { Snapshot } from './snapshot.ts';
export { summarizeRepo } from './summary.ts';
export type { PresetDef, RepoSummary } from './summary.ts';
