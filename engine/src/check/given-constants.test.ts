import { describe, expect, it } from 'vitest';
import { run } from '../run/run.ts';
import { BASE_MODEL, modelOf } from '../testing/base-model.testutil.ts';
import { deepEqual } from '../testing/deep-equal.testutil.ts';
import { listGivenConstants } from './given-constants.ts';

const MODEL = [
  '*GIVEN',
  'SPEC DT=1/LENGTH=4/PRTPER=0/PLTPER=0 (UNITS: week)',
  'C DEVS=10 arrivals (UNITS: items/week) per team', // 3
  'N SPARE=DEVS*2 (UNITS: items/week)', // 4: a Computed_Constant, which is not listed
  'C NEG=-0 (UNITS: items)', // 5
  'C LAGT=2.5 (UNITS:   week  )', // 6
  'C ZED=3 (UNITS: 1)', // 7
  'R IN.KL=DEVS (UNITS: items/week)',
].join('\n');

describe('Given_Constant listing (requirement 7.6)', () => {
  it('lists each C Equation in source order with its Name, value, units, line and description', () => {
    const listing = listGivenConstants(modelOf(MODEL));
    expect(listing.map((entry) => entry.name)).toEqual(['DEVS', 'NEG', 'LAGT', 'ZED']);
    expect(listing).toEqual([
      { name: 'DEVS', value: 10, units: 'items/week', line: 3, description: 'arrivals  per team' },
      { name: 'NEG', value: -0, units: 'items', line: 5, description: '' },
      { name: 'LAGT', value: 2.5, units: 'week', line: 6, description: '' },
      { name: 'ZED', value: 3, units: '1', line: 7, description: '' },
    ]);
  });

  it('keeps -0 as -0 and leaves out the Computed_Constants', () => {
    const listing = listGivenConstants(modelOf(MODEL));
    expect(Object.is(listing[1]?.value, -0)).toBe(true);
    expect(listing.some((entry) => entry.name === 'SPARE')).toBe(false);
  });

  it('writes the fields in the order name, value, units, line, description', () => {
    expect(Object.keys(listGivenConstants(modelOf(MODEL))[0] ?? {})).toEqual(['name', 'value', 'units', 'line', 'description']);
  });

  it('lists the Given_Constants of the base model', () => {
    expect(listGivenConstants(modelOf(BASE_MODEL.join('\n'))).map((entry) => `${entry.name}:${entry.value}:${entry.units}:${entry.line}`)).toEqual([
      'RATE:5:items/week:3',
      'CAP:4:items/week:4',
      'LAGT:6:week:5',
    ]);
  });

  it('is empty for a model without Given_Constants', () => {
    const model = modelOf(['SPEC DT=1/LENGTH=4/PRTPER=0/PLTPER=0 (UNITS: week)', 'R IN.KL=5 (UNITS: items/week)'].join('\n'));
    expect(listGivenConstants(model)).toEqual([]);
  });

  it('gives the Model_Text values whatever a run did with overrides, and does not change the model', () => {
    const model = modelOf(MODEL);
    const copy = structuredClone(model);
    const before = listGivenConstants(model);
    run(model, { overrides: { DEVS: 99, LAGT: 7 } });
    expect(listGivenConstants(model)).toEqual(before);
    expect(deepEqual(model, copy)).toBe(true);
  });
});
