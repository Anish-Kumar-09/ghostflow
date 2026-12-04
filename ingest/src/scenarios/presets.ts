import type { Calibration } from '../calibrate/types.ts';
import { codeUnitOrder } from '../canonical-json.ts';

/** The Scenario_Constants of requirement 5.2: the only constants a scenario may override. */
export const SCENARIO_CONSTANTS = ['AGSHR', 'PRCAP', 'REVIEWERS', 'TESTGATE'] as const;
export type ScenarioConstant = (typeof SCENARIO_CONSTANTS)[number];

/** A set of Scenario_Constant values written as the caller gave them. */
export type Overrides = Readonly<Record<string, number>>;

export interface ConstantRange {
  readonly min?: number;
  readonly max?: number;
  /** When set, the value must be one of these instead of lying between `min` and `max`. */
  readonly values?: readonly number[];
  readonly text: string;
}

export const SCENARIO_RANGES: Readonly<Record<ScenarioConstant, ConstantRange>> = {
  AGSHR: { min: 0, max: 1, text: 'between 0 and 1' },
  PRCAP: { min: 0.1, max: 1, text: 'between 0.1 and 1' },
  REVIEWERS: { min: 1, max: 1000, text: 'between 1 and 1000' },
  TESTGATE: { values: [0, 1], text: '0 or 1' },
};

export function isScenarioConstant(name: string): name is ScenarioConstant {
  return (SCENARIO_CONSTANTS as readonly string[]).includes(name);
}

/**
 * Checks every override before any run starts. Throws `invalid override <NAME>` for a name that is not a
 * Scenario_Constant or a value outside its range (requirement 5.2). Returns a copy with keys in code-unit order.
 */
export function validateOverrides(overrides: Overrides): Overrides {
  const checked: Record<string, number> = {};
  for (const name of Object.keys(overrides).sort(codeUnitOrder)) {
    const value = overrides[name] ?? Number.NaN;
    if (!isScenarioConstant(name)) {
      throw new Error(`invalid override ${name}: not a Scenario_Constant (${SCENARIO_CONSTANTS.join(', ')})`);
    }
    const range = SCENARIO_RANGES[name];
    const inRange = range.values !== undefined
      ? range.values.includes(value)
      : Number.isFinite(value) && value >= (range.min ?? -Infinity) && value <= (range.max ?? Infinity);
    if (!inRange) throw new Error(`invalid override ${name}=${value}: ${name} must be ${range.text}`);
    checked[name] = value;
  }
  return checked;
}

export const PRESET_IDS = ['agents-90', 'agents-40-test-gate', 'agents-40-more-reviewers', 'cap-pr-size'] as const;

/**
 * The reviewer count of the reviewers preset: the calibrated headcount plus 10%, rounded, and at least one more person.
 * A 10% rise on a headcount of 163 is 16 people; a plain "+1" would be invisible in the results.
 */
export function moreReviewers(calibrated: number): number {
  return Math.max(calibrated + 1, Math.round(calibrated * 1.1));
}
export type PresetId = (typeof PRESET_IDS)[number];

export interface Preset {
  readonly id: PresetId;
  readonly label: string;
  /** The override set for one repository. The reviewer preset needs the calibrated headcount. */
  readonly overrides: (calibration: Calibration) => Overrides;
}

/** The four presets of requirement 5.5, each as an override set. */
export const PRESETS: Readonly<Record<PresetId, Preset>> = {
  'agents-90': { id: 'agents-90', label: 'Agents write 90% of PRs', overrides: () => ({ AGSHR: 0.9 }) },
  'agents-40-test-gate': {
    id: 'agents-40-test-gate',
    label: 'Agents write 40% of PRs, plus a test gate',
    overrides: () => ({ AGSHR: 0.4, TESTGATE: 1 }),
  },
  'agents-40-more-reviewers': {
    id: 'agents-40-more-reviewers',
    label: 'Agents write 40% of PRs, plus 10% more reviewers',
    overrides: (calibration) => ({ AGSHR: 0.4, REVIEWERS: moreReviewers(calibration.constants.REVIEWERS ?? 0) }),
  },
  'cap-pr-size': { id: 'cap-pr-size', label: 'Cap PR size', overrides: () => ({ PRCAP: 0.5 }) },
};

export function presetById(id: string): Preset {
  if (!(PRESET_IDS as readonly string[]).includes(id)) {
    throw new Error(`Unknown preset ${id}. Known presets: ${PRESET_IDS.join(', ')}.`);
  }
  return PRESETS[id as PresetId];
}
