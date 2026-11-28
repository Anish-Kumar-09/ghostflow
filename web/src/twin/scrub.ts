import type { ParameterSpec } from '@reality-twin/api/shared/parameters';
import { controlProblem } from './controls.ts';

export type ScrubKey =
  | 'ArrowLeft'
  | 'ArrowRight'
  | 'ArrowUp'
  | 'ArrowDown'
  | 'PageUp'
  | 'PageDown'
  | 'Home'
  | 'End'
  | 'Space';

/** The ends a chip scrubs between. Defaults to the Parameter_List range of the Lever. */
export interface ScrubRange {
  readonly min: number;
  readonly max: number;
}

/** Pixels of horizontal drag for one step. */
export const PX_PER_STEP = 8;
/** Page Up and Page Down move this many steps. */
export const PAGE_STEPS = 10;

const EPSILON = 1e-9;

function rangeOf(spec: ParameterSpec, range?: ScrubRange): ScrubRange {
  return range ?? { min: spec.min, max: spec.max };
}

/** Removes the float noise of a grid computation: 0.1 + 0.05 is 0.15000000000000002. */
function tidy(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

function clamp(spec: ParameterSpec, value: number, range: ScrubRange): number {
  const bounded = Math.min(range.max, Math.max(range.min, tidy(value)));
  return spec.integer ? Math.round(bounded) : bounded;
}

/** A 0/1 Lever is a switch. */
function isSwitchSpec(spec: ParameterSpec): boolean {
  return spec.integer && spec.min === 0 && spec.max === 1;
}

/** The grid index of `value`: how many steps it lies above the Parameter_List minimum. */
function indexOf(spec: ParameterSpec, value: number): number {
  return (value - spec.min) / spec.step;
}

function valueAt(spec: ParameterSpec, index: number): number {
  return spec.min + index * spec.step;
}

/** The value one key press gives: one step for an arrow, ten for a page key, the range's ends for Home and End. */
export function stepValue(spec: ParameterSpec, value: number, key: ScrubKey, range?: ScrubRange): number {
  const ends = rangeOf(spec, range);
  if (isSwitchSpec(spec)) {
    if (key === 'Space') return value === 1 ? 0 : 1;
    if (key === 'ArrowRight' || key === 'ArrowUp' || key === 'PageUp' || key === 'End') return 1;
    if (key === 'ArrowLeft' || key === 'ArrowDown' || key === 'PageDown' || key === 'Home') return 0;
    return value;
  }
  const index = indexOf(spec, clamp(spec, value, ends));
  switch (key) {
    case 'Home':
      return clamp(spec, ends.min, ends);
    case 'End':
      return clamp(spec, ends.max, ends);
    case 'ArrowRight':
    case 'ArrowUp':
      return clamp(spec, valueAt(spec, Math.floor(index + EPSILON) + 1), ends);
    case 'ArrowLeft':
    case 'ArrowDown':
      return clamp(spec, valueAt(spec, Math.ceil(index - EPSILON) - 1), ends);
    case 'PageUp':
      return clamp(spec, valueAt(spec, Math.floor(index + EPSILON) + PAGE_STEPS), ends);
    case 'PageDown':
      return clamp(spec, valueAt(spec, Math.ceil(index - EPSILON) - PAGE_STEPS), ends);
    case 'Space':
      return clamp(spec, value, ends);
  }
}

/** The value after a horizontal drag of `deltaPx` from `startValue`: whole steps only, clamped, whole for a whole Lever. */
export function dragValue(
  spec: ParameterSpec,
  startValue: number,
  deltaPx: number,
  pxPerStep: number = PX_PER_STEP,
  range?: ScrubRange,
): number {
  const ends = rangeOf(spec, range);
  const steps = Math.trunc(deltaPx / pxPerStep);
  if (steps === 0) return clamp(spec, startValue, ends);
  const start = Math.round(indexOf(spec, clamp(spec, startValue, ends)));
  return clamp(spec, valueAt(spec, start + steps), ends);
}

/**
 * Reads a typed value. It is refused, not clamped, when it is not a plain decimal number, lies outside the Parameter_List
 * range, or is not whole for a whole Lever; the reason is the text to show next to the chip.
 */
export function parseTyped(
  spec: ParameterSpec,
  text: string,
): { readonly ok: true; readonly value: number } | { readonly ok: false; readonly reason: string } {
  const trimmed = text.trim().replace(',', '.');
  if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(trimmed)) {
    return { ok: false, reason: `${spec.name} needs a number between ${spec.min} and ${spec.max}` };
  }
  const value = Number(trimmed);
  const problem = controlProblem(spec, value);
  if (problem !== null) return { ok: false, reason: problem };
  return { ok: true, value: Object.is(value, -0) ? 0 : value };
}