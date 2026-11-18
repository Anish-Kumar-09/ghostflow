import { PARAMETERS, parameterNamed, type ParameterSpec } from '@reality-twin/api/shared/parameters';
import { wholePercent } from '../format.ts';
import type { PresetDef, TwinRepo } from '../data/types.ts';
import { baselineOverrides } from './run-scenario.ts';

/** The current value of each Scenario_Constant, by name. */
export type Controls = Readonly<Record<string, number>>;

export interface RejectedControl {
  readonly name: string;
  readonly reason: string;
}

/** The calibrated value of each Scenario_Constant for one repository: what the controls show when nothing is changed. */
export function calibratedControls(twin: TwinRepo): Controls {
  const base = baselineOverrides(twin);
  const controls: Record<string, number> = {};
  for (const parameter of PARAMETERS) controls[parameter.name] = base[parameter.name] ?? parameter.min;
  return controls;
}

/** Why `value` cannot be set on `spec`, or null when it can: not a number, outside the range, or not whole. */
export function controlProblem(spec: ParameterSpec, value: number): string | null {
  if (!Number.isFinite(value)) return `${spec.label}: the value is not a number`;
  if (value < spec.min || value > spec.max) return `${spec.label} (${spec.name}) must be between ${spec.min} and ${spec.max}`;
  if (spec.integer && !Number.isInteger(value)) return `${spec.label} (${spec.name}) must be a whole number`;
  return null;
}

/**
 * The range one slider offers for one repository. REVIEWERS runs from half to twice the calibrated headcount (rounded,
 * kept within the lever's own range); every other lever keeps the parameter list's range.
 */
export function leverRange(spec: ParameterSpec, calibrated: Controls): { readonly min: number; readonly max: number } {
  const value = calibrated[spec.name];
  if (spec.name !== 'REVIEWERS' || value === undefined) return { min: spec.min, max: spec.max };
  return { min: Math.max(spec.min, Math.round(value * 0.5)), max: Math.min(spec.max, Math.round(value * 2)) };
}

/** True when the calibrated value is itself outside what the lever accepts (a team with more reviewers than the range). */
export function calibratedOutsideRange(spec: ParameterSpec, calibrated: Controls): boolean {
  const value = calibrated[spec.name];
  return value === undefined || controlProblem(spec, value) !== null;
}

/** The controls that differ from the calibrated values, as an override set. A run with none has the Baseline's Run_ID. */
export function changedOverrides(controls: Controls, calibrated: Controls): Record<string, number> {
  const overrides: Record<string, number> = {};
  for (const parameter of PARAMETERS) {
    const value = controls[parameter.name];
    if (value !== undefined && value !== calibrated[parameter.name]) overrides[parameter.name] = value;
  }
  return overrides;
}

/**
 * Sets the named controls on top of the calibrated values. An entry that is not a Scenario_Constant or that the lever does
 * not accept is not applied and is returned as rejected with the reason; the others are applied.
 */
export function applyOverrides(
  calibrated: Controls,
  overrides: Readonly<Record<string, number>>,
): { readonly controls: Controls; readonly rejected: readonly RejectedControl[] } {
  const controls: Record<string, number> = { ...calibrated };
  const rejected: RejectedControl[] = [];
  for (const name of Object.keys(overrides).sort()) {
    const value = overrides[name] ?? Number.NaN;
    const spec = parameterNamed(name);
    if (spec === undefined) {
      rejected.push({ name, reason: `${name} is not a lever the twin has` });
      continue;
    }
    const problem = controlProblem(spec, value);
    if (problem !== null) rejected.push({ name, reason: problem });
    else controls[name] = value;
  }
  return { controls, rejected };
}

/** Whether the controls are exactly the calibrated values with the preset's overrides on top. */
export function matchesPreset(controls: Controls, calibrated: Controls, preset: PresetDef): boolean {
  const expected = { ...calibrated, ...preset.overrides };
  return PARAMETERS.every((parameter) => controls[parameter.name] === expected[parameter.name]);
}

/** A control value as text: a percent for the two shares, "On" or "Off" for a 0/1 gate, a whole number otherwise. */
export function formatControl(spec: ParameterSpec, value: number): string {
  if (isSwitch(spec)) return value === 1 ? 'On' : 'Off';
  if (spec.name === 'AGSHR' || spec.name === 'PRCAP') return wholePercent(value);
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

/** A 0/1 lever is drawn as a switch, not a slider. */
export function isSwitch(spec: ParameterSpec): boolean {
  return spec.integer && spec.min === 0 && spec.max === 1;
}
