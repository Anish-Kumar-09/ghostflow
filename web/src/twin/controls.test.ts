import { PARAMETERS, parameterNamed } from '@reality-twin/api/shared/parameters';
import { describe, expect, it } from 'vitest';
import { fixtureTwin } from './fixture.testutil.ts';
import {
  applyOverrides,
  calibratedControls,
  calibratedOutsideRange,
  changedOverrides,
  controlProblem,
  formatControl,
  isSwitch,
  leverRange,
  matchesPreset,
} from './controls.ts';

const twin = fixtureTwin();
const calibrated = calibratedControls(twin);
const spec = (name: string) => {
  const found = parameterNamed(name);
  if (found === undefined) throw new Error(name);
  return found;
};

describe('controls (criteria 3.1, 3.2)', () => {
  it('starts at the calibrated value of every Scenario_Constant', () => {
    expect(Object.keys(calibrated).sort()).toEqual(PARAMETERS.map((parameter) => parameter.name).sort());
    expect(calibrated.REVIEWERS).toBe(twin.calibration.constants.REVIEWERS);
    expect(calibrated.AGSHR).toBe(twin.calibration.constants.AGSHR);
    expect(calibrated.TESTGATE).toBe(0);
    expect(calibrated.PRCAP).toBe(1);
  });

  it('has no override when every control is at its calibrated value', () => {
    expect(changedOverrides(calibrated, calibrated)).toEqual({});
    expect(changedOverrides({ ...calibrated, AGSHR: 0.4 }, calibrated)).toEqual({ AGSHR: 0.4 });
  });

  it('refuses a value outside the range, a fraction for a whole constant, and a value that is not a number', () => {
    expect(controlProblem(spec('AGSHR'), 1.5)).toContain('between 0 and 1');
    expect(controlProblem(spec('AGSHR'), -0.1)).not.toBeNull();
    expect(controlProblem(spec('REVIEWERS'), 2.5)).toContain('whole number');
    expect(controlProblem(spec('REVIEWERS'), 1001)).toContain('REVIEWERS');
    expect(controlProblem(spec('REVIEWERS'), 1000)).toBeNull();
    expect(controlProblem(spec('TESTGATE'), 0.5)).not.toBeNull();
    expect(controlProblem(spec('PRCAP'), Number.NaN)).toContain('not a number');
    expect(controlProblem(spec('AGSHR'), 0.4)).toBeNull();
  });

  it('applies the valid overrides and returns the rest as rejected with the constant named', () => {
    const { controls, rejected } = applyOverrides(calibrated, { AGSHR: 0.4, TESTGATE: 0.5, COFFEE: 3 });
    expect(controls.AGSHR).toBe(0.4);
    expect(controls.TESTGATE).toBe(0);
    expect(rejected.map((entry) => entry.name)).toEqual(['COFFEE', 'TESTGATE']);
    expect(rejected[0]?.reason).toContain('not a lever');
  });

  it('recognises a preset by its resulting controls', () => {
    for (const preset of twin.presets) {
      const { controls, rejected } = applyOverrides(calibrated, preset.overrides);
      expect(rejected).toEqual([]);
      expect(matchesPreset(controls, calibrated, preset)).toBe(true);
      expect(matchesPreset(calibrated, calibrated, preset)).toBe(false);
    }
  });

  it('shows shares as percent, the gate as On or Off and reviewers as a whole number', () => {
    expect(formatControl(spec('AGSHR'), 0.4)).toBe('40%');
    expect(formatControl(spec('PRCAP'), 0.5)).toBe('50%');
    expect(formatControl(spec('TESTGATE'), 1)).toBe('On');
    expect(formatControl(spec('TESTGATE'), 0)).toBe('Off');
    expect(formatControl(spec('REVIEWERS'), 7)).toBe('7');
    expect(PARAMETERS.filter(isSwitch).map((parameter) => parameter.name)).toEqual(['TESTGATE']);
  });

  it('knows when the calibrated value is outside what a lever accepts', () => {
    expect(calibratedOutsideRange(spec('REVIEWERS'), calibrated)).toBe(false);
    expect(calibratedOutsideRange(spec('REVIEWERS'), { ...calibrated, REVIEWERS: 1500 })).toBe(true);
    expect(calibratedOutsideRange(spec('REVIEWERS'), { ...calibrated, REVIEWERS: 358 })).toBe(false);
  });

  it('offers REVIEWERS from half to twice the calibrated headcount, within 1 to 1000, and every other lever its own range', () => {
    expect(leverRange(spec('REVIEWERS'), { ...calibrated, REVIEWERS: 163 })).toEqual({ min: 82, max: 326 });
    expect(leverRange(spec('REVIEWERS'), { ...calibrated, REVIEWERS: 1 })).toEqual({ min: 1, max: 2 });
    expect(leverRange(spec('REVIEWERS'), { ...calibrated, REVIEWERS: 1500 })).toEqual({ min: 750, max: 1000 });
    expect(leverRange(spec('AGSHR'), calibrated)).toEqual({ min: 0, max: 1 });
  });
});
