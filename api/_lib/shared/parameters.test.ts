import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { check, listGivenConstants, parse } from '@reality-twin/engine';
import { SCENARIO_CONSTANTS } from '@reality-twin/ingest';
import { SCENARIO_RANGES } from '@reality-twin/ingest/src/scenarios/presets.ts';
import { PARAMETERS, parameterNamed } from './parameters.ts';

const modelText = readFileSync(new URL('../../../engine/models/delivery.dyn', import.meta.url), 'utf8');

describe('PARAMETERS (criterion 6.4)', () => {
  it('lists exactly the Scenario_Constants of twin-core', () => {
    expect(PARAMETERS.map((parameter) => parameter.name).sort()).toEqual([...SCENARIO_CONSTANTS].sort());
  });

  it('has the same ranges that twin-core validates overrides against', () => {
    for (const parameter of PARAMETERS) {
      const range = SCENARIO_RANGES[parameter.name];
      if (range.values !== undefined) {
        expect(range.values).toEqual([0, 1]);
        expect([parameter.min, parameter.max]).toEqual([0, 1]);
      } else {
        expect(parameter.min).toBe(range.min);
        expect(parameter.max).toBe(range.max);
      }
    }
  });

  it('names only given constants that the delivery model reports', () => {
    const parsed = parse(modelText);
    if (!parsed.ok) throw new Error('delivery.dyn does not parse');
    const checked = check(parsed);
    if (!checked.ok) throw new Error('delivery.dyn does not check');
    const given = new Set(listGivenConstants(checked.model).map((entry) => entry.name));
    for (const parameter of PARAMETERS) expect(given.has(parameter.name)).toBe(true);
  });

  it('finds a parameter by name and returns undefined for others', () => {
    expect(parameterNamed('AGSHR')?.max).toBe(1);
    expect(parameterNamed('ARRATE')).toBeUndefined();
  });
});
