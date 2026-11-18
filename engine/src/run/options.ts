import type { CheckedModel, RunSettings } from '../check/checked-model.ts';
import { compareCodeUnits } from '../text.ts';
import type { RunError } from './types.ts';

/**
 * The checks that a run makes before step 0 on the caller's options: settings, Seed and
 * Override_Set (requirements 7.1 to 7.4, 7.7 and 7.8). The options come from callers that
 * TypeScript may not check, so every value is tested at run time and nothing here throws.
 */

/** The most steps a run may take (requirement 7.2). */
export const MAX_STEPS = 100_000;

/** The largest Seed (requirement 7.4): 2^32 - 1. */
export const MAX_SEED = 4_294_967_295;

const WHOLE_TOLERANCE = 1e-9;

export interface ResolvedOptions {
  /** The effective settings: the caller's values, or the SPEC values for those that are absent or `undefined`. */
  readonly settings: RunSettings;
  /** N, the number of steps after step 0. */
  readonly steps: number;
  /** The print and plot intervals in steps: the whole numbers nearest to PRTPER / DT and PLTPER / DT. */
  readonly printInterval: number;
  readonly plotInterval: number;
  readonly seed: number;
  /** The Override_Set in code-unit order of the Names, with -0 as 0. */
  readonly overrides: readonly { readonly name: string; readonly value: number }[];
}

export type ResolveResult =
  | { readonly ok: true; readonly options: ResolvedOptions }
  | { readonly ok: false; readonly error: RunError };

/** A value written for a message, without throwing for any type. */
function show(value: unknown): string {
  switch (typeof value) {
    case 'number':
    case 'boolean':
    case 'undefined':
      return String(value);
    case 'string':
      return JSON.stringify(value);
    case 'bigint':
      return `${value}n`;
    case 'symbol':
      return 'a symbol';
    case 'function':
      return 'a function';
    case 'object':
      return value === null ? 'null' : Array.isArray(value) ? 'an array' : 'an object';
  }
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

const isFinitePositive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;
const isFiniteNonNegative = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

/** `x / dt`, when it is within the tolerance of a whole number; otherwise a message that says why not. */
function wholeSteps(label: string, x: number, dt: number): { readonly steps: number } | { readonly problem: string } {
  const ratio = x / dt;
  const rounded = Math.round(ratio);
  const steps = rounded === 0 ? 0 : rounded; // -0 becomes 0
  if (Number.isFinite(ratio) && Math.abs(ratio - steps) <= WHOLE_TOLERANCE * Math.max(1, steps)) return { steps };
  return {
    problem: `${label} / DT is ${show(ratio)}, but it must be finite and within 1e-9 × max(1, n) of a whole number n`,
  };
}

type SettingsResult =
  | {
      readonly ok: true;
      readonly settings: RunSettings;
      readonly steps: number;
      readonly printInterval: number;
      readonly plotInterval: number;
    }
  | { readonly ok: false; readonly error: RunError };

/** Step 1 of the validation: every setting is checked, and one Run_Error lists every check that fails. */
function resolveSettings(model: CheckedModel, given: Readonly<Record<string, unknown>>): SettingsResult {
  const effective = (key: keyof RunSettings): unknown => (given[key] === undefined ? model.spec[key] : given[key]);
  const dt = effective('dt');
  const length = effective('length');
  const prtper = effective('prtper');
  const pltper = effective('pltper');

  const problems: string[] = [];
  if (!isFinitePositive(dt)) problems.push(`DT is ${show(dt)}, but it must be a finite Number greater than 0`);
  if (!isFinitePositive(length)) problems.push(`LENGTH is ${show(length)}, but it must be a finite Number greater than 0`);
  if (!isFiniteNonNegative(prtper)) problems.push(`PRTPER is ${show(prtper)}, but it must be a finite Number greater than or equal to 0`);
  if (!isFiniteNonNegative(pltper)) problems.push(`PLTPER is ${show(pltper)}, but it must be a finite Number greater than or equal to 0`);

  // A ratio is checked only when both of its settings are valid.
  let steps = 0;
  let printInterval = 0;
  let plotInterval = 0;
  if (isFinitePositive(dt)) {
    if (isFinitePositive(length)) {
      const found = wholeSteps('LENGTH', length, dt);
      if ('problem' in found) problems.push(found.problem);
      else if (found.steps > MAX_STEPS) problems.push(`LENGTH / DT gives N = ${found.steps} steps, but N must not be greater than ${MAX_STEPS}`);
      else steps = found.steps;
    }
    if (isFiniteNonNegative(prtper)) {
      const found = wholeSteps('PRTPER', prtper, dt);
      if ('problem' in found) problems.push(found.problem);
      else printInterval = found.steps;
    }
    if (isFiniteNonNegative(pltper)) {
      const found = wholeSteps('PLTPER', pltper, dt);
      if ('problem' in found) problems.push(found.problem);
      else plotInterval = found.steps;
    }
  }

  if (problems.length > 0 || !isFinitePositive(dt) || !isFinitePositive(length) || !isFiniteNonNegative(prtper) || !isFiniteNonNegative(pltper)) {
    return { ok: false, error: { code: 'R_SETTINGS', message: `Expected valid run settings, but ${problems.join('; ')}.` } };
  }
  return {
    ok: true,
    settings: { dt, length, prtper: prtper === 0 ? 0 : prtper, pltper: pltper === 0 ? 0 : pltper }, // -0 becomes 0
    steps,
    printInterval,
    plotInterval,
  };
}

function resolveSeed(value: unknown): { readonly seed: number } | RunError {
  if (value === undefined) return { seed: 0 };
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_SEED) return { seed: value === 0 ? 0 : value };
  return { code: 'R_SEED', message: `Expected the Seed to be an integer Number from 0 to ${MAX_SEED}, but found ${show(value)}.` };
}

function resolveOverrides(model: CheckedModel, value: unknown): { readonly overrides: ResolvedOptions['overrides'] } | RunError {
  if (value === undefined) return { overrides: [] };
  const givenNames = model.constants.filter((constant) => constant.kind === 'given').map((constant) => constant.name);
  const listing = givenNames.length === 0 ? 'The model has no Given_Constants.' : `The Given_Constants are ${givenNames.join(', ')}.`;
  if (!isRecord(value) || Array.isArray(value)) {
    return {
      code: 'R_OVERRIDE',
      message: `Expected the Override_Set to be an object that maps the Names of Given_Constants to finite Numbers, but found ${show(value)}. ${listing}`,
    };
  }

  const known = new Set(givenNames);
  const keys = Object.keys(value).sort(compareCodeUnits);
  const unknown = keys.filter((key) => !known.has(key));
  if (unknown.length > 0) {
    return {
      code: 'R_OVERRIDE',
      message: `Expected each override key to be the Name of a Given_Constant, but found ${unknown.map((key) => JSON.stringify(key)).join(', ')}. ${listing}`,
    };
  }
  const bad = keys.filter((key) => {
    const entry = value[key];
    return typeof entry !== 'number' || !Number.isFinite(entry);
  });
  if (bad.length > 0) {
    return {
      code: 'R_OVERRIDE',
      message: `Expected a finite Number as the override value of each Given_Constant, but ${bad.join(', ')} ${bad.length === 1 ? 'has' : 'have'} another value.`,
    };
  }
  return {
    overrides: keys.map((name) => {
      const entry = value[name];
      return { name, value: typeof entry === 'number' && entry !== 0 ? entry : 0 };
    }),
  };
}

/** Steps 1 to 3 of the validation before step 0: the first failing check returns its Run_Error. */
export function resolveOptions(model: CheckedModel, options: unknown): ResolveResult {
  const given: Readonly<Record<string, unknown>> = isRecord(options) ? options : {};

  const settings = resolveSettings(model, given);
  if (!settings.ok) return settings;
  const seed = resolveSeed(given.seed);
  if ('code' in seed) return { ok: false, error: seed };
  const overrides = resolveOverrides(model, given.overrides);
  if ('code' in overrides) return { ok: false, error: overrides };

  return {
    ok: true,
    options: {
      settings: settings.settings,
      steps: settings.steps,
      printInterval: settings.printInterval,
      plotInterval: settings.plotInterval,
      seed: seed.seed,
      overrides: overrides.overrides,
    },
  };
}
