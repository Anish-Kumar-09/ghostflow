import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PARAMETERS, parameterNamed, type ParameterSpec } from '@reality-twin/api/shared/parameters';
import { PAGE_STEPS, PX_PER_STEP, dragValue, parseTyped, stepValue, type ScrubKey } from './scrub.ts';

const KEYS: ScrubKey[] = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', 'Space'];
const spec = (name: string): ParameterSpec => {
  const found = parameterNamed(name);
  if (found === undefined) throw new Error(name);
  return found;
};

function onGrid(parameter: ParameterSpec, value: number): boolean {
  const steps = (value - parameter.min) / parameter.step;
  return Math.abs(steps - Math.round(steps)) < 1e-6;
}

describe('stepValue, dragValue and parseTyped (criterion 4.4)', () => {
  // Feature: resurrection-ui, Property 1: A scrubbed or typed value always lies inside its Lever's range
  it('Property 1: any sequence of keys and drags stays inside the range, on the grid, whole when the Lever is whole', () => {
    const action = fc.oneof(
      fc.constantFrom(...KEYS).map((key) => ({ key })),
      fc.integer({ min: -2000, max: 2000 }).map((delta) => ({ delta })),
    );
    fc.assert(
      fc.property(
        fc.constantFrom(...PARAMETERS),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.array(action, { maxLength: 25 }),
        (parameter, fraction, actions) => {
          let value = parameter.min + fraction * (parameter.max - parameter.min);
          value = parameter.integer ? Math.round(value) : Number(value.toFixed(4));
          for (const act of actions) {
            const before = value;
            value = 'key' in act ? stepValue(parameter, value, act.key) : dragValue(parameter, value, act.delta);
            expect(value).toBeGreaterThanOrEqual(parameter.min);
            expect(value).toBeLessThanOrEqual(parameter.max);
            // A key that does nothing (Space on a number) or a drag of zero leaves a calibrated, off-grid value as it was.
            if (value !== before) expect(onGrid(parameter, value)).toBe(true);
            if (parameter.integer) expect(Number.isInteger(value)).toBe(true);
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: resurrection-ui, Property 1: A scrubbed or typed value always lies inside its Lever's range
  it('Property 1: parseTyped returns ok only for a value inside the range, and whole when the Lever is whole', () => {
    fc.assert(
      fc.property(fc.constantFrom(...PARAMETERS), fc.double({ min: -50, max: 1200, noNaN: true }), (parameter, number) => {
        const result = parseTyped(parameter, String(number));
        if (result.ok) {
          expect(result.value).toBeGreaterThanOrEqual(parameter.min);
          expect(result.value).toBeLessThanOrEqual(parameter.max);
          if (parameter.integer) expect(Number.isInteger(result.value)).toBe(true);
        } else {
          expect(result.reason.length).toBeGreaterThan(0);
        }
      }),
      { numRuns: 300 },
    );
  });

  it('steps by one step for an arrow, ten for a page key, and to the ends for Home and End', () => {
    const agshr = spec('AGSHR');
    expect(stepValue(agshr, 0.1, 'ArrowRight')).toBe(0.15);
    expect(stepValue(agshr, 0.1, 'ArrowUp')).toBe(0.15);
    expect(stepValue(agshr, 0.1, 'ArrowLeft')).toBe(0.05);
    expect(stepValue(agshr, 0.1, 'PageUp')).toBe(0.6);
    expect(stepValue(agshr, 0.1, 'PageDown')).toBe(0);
    expect(stepValue(agshr, 0.5, 'Home')).toBe(0);
    expect(stepValue(agshr, 0.5, 'End')).toBe(1);
    expect(stepValue(agshr, 1, 'ArrowRight')).toBe(1);
    expect(PAGE_STEPS).toBe(10);
  });

  it('moves from an off-grid calibrated value to the next grid value, not a full step past it', () => {
    const agshr = spec('AGSHR');
    expect(stepValue(agshr, 0.0842, 'ArrowRight')).toBe(0.1);
    expect(stepValue(agshr, 0.0842, 'ArrowLeft')).toBe(0.05);
  });

  it('keeps REVIEWERS whole and inside a narrower range when one is given', () => {
    const reviewers = spec('REVIEWERS');
    expect(stepValue(reviewers, 163, 'ArrowRight')).toBe(164);
    expect(stepValue(reviewers, 163, 'End', { min: 82, max: 326 })).toBe(326);
    expect(stepValue(reviewers, 326, 'ArrowRight', { min: 82, max: 326 })).toBe(326);
    expect(stepValue(reviewers, 90, 'PageDown', { min: 82, max: 326 })).toBe(82);
  });

  it('toggles TESTGATE by every key and by Space', () => {
    const gate = spec('TESTGATE');
    expect(stepValue(gate, 0, 'Space')).toBe(1);
    expect(stepValue(gate, 1, 'Space')).toBe(0);
    for (const key of ['ArrowRight', 'ArrowUp', 'PageUp', 'End'] as const) expect(stepValue(gate, 0, key)).toBe(1);
    for (const key of ['ArrowLeft', 'ArrowDown', 'PageDown', 'Home'] as const) expect(stepValue(gate, 1, key)).toBe(0);
  });

  it('turns a drag of 40 px into five steps, in whole steps only', () => {
    const agshr = spec('AGSHR');
    expect(PX_PER_STEP).toBe(8);
    expect(dragValue(agshr, 0.1, 40)).toBe(0.35);
    expect(dragValue(agshr, 0.35, -40)).toBe(0.1);
    expect(dragValue(agshr, 0.1, 7)).toBe(0.1);
    expect(dragValue(agshr, 0.1, 15)).toBe(0.15);
    expect(dragValue(agshr, 0.9, 400)).toBe(1);
    expect(dragValue(spec('REVIEWERS'), 10, 24)).toBe(13);
  });

  it('refuses a typed value outside the range or not a number, and does not clamp it', () => {
    const agshr = spec('AGSHR');
    expect(parseTyped(agshr, '7')).toMatchObject({ ok: false });
    expect(parseTyped(agshr, '-0.1')).toMatchObject({ ok: false });
    expect(parseTyped(agshr, 'abc')).toMatchObject({ ok: false });
    expect(parseTyped(agshr, '')).toMatchObject({ ok: false });
    expect(parseTyped(agshr, '40%')).toMatchObject({ ok: false });
    expect(parseTyped(agshr, '0.4')).toEqual({ ok: true, value: 0.4 });
    expect(parseTyped(agshr, ' 0,25 ')).toEqual({ ok: true, value: 0.25 });
    expect(parseTyped(agshr, '1')).toEqual({ ok: true, value: 1 });
  });

  it('accepts only whole numbers for REVIEWERS and 0 or 1 for TESTGATE', () => {
    expect(parseTyped(spec('REVIEWERS'), '12')).toEqual({ ok: true, value: 12 });
    expect(parseTyped(spec('REVIEWERS'), '12.5')).toMatchObject({ ok: false });
    expect(parseTyped(spec('REVIEWERS'), '0')).toMatchObject({ ok: false });
    expect(parseTyped(spec('REVIEWERS'), '1001')).toMatchObject({ ok: false });
    expect(parseTyped(spec('TESTGATE'), '1')).toEqual({ ok: true, value: 1 });
    expect(parseTyped(spec('TESTGATE'), '2')).toMatchObject({ ok: false });
  });
});