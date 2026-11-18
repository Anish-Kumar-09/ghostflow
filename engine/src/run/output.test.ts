import { describe, expect, it } from 'vitest';
import { modelOf } from '../testing/base-model.testutil.ts';
import { autoScale } from './output.ts';
import { run } from './run.ts';
import type { RunResult } from './types.ts';

/** N = 10 steps; a Print_Step every 3 steps (k = 0, 3, 6, 9) and a Plot_Step every 4 (k = 0, 4, 8). */
const SPEC = 'SPEC DT=0.5/LENGTH=5/PRTPER=1.5/PLTPER=2 (UNITS: week)';

/**
 * STOCK(k) = 10 + k (it gains DT × 2 = 1 at each step), HALF = STOCK / 2 and COVER = STOCK / 40.
 * The PRINT and PLOT Statements are the parameters.
 */
function modelText(print: readonly string[], plot: readonly string[], spec = SPEC, extra: readonly string[] = []): string {
  return [
    '*OUTPUT TEST',
    spec,
    'C RATE=2 (UNITS: items/week)',
    'C CAP=40 (UNITS: items)',
    'L STOCK.K=STOCK.J+(DT)(IN.JK) (UNITS: items)',
    'N STOCK=10 (UNITS: items)',
    'R IN.KL=RATE (UNITS: items/week)',
    'A HALF.K=STOCK.K/2 (UNITS: items)',
    'A COVER.K=STOCK.K/CAP (UNITS: 1)',
    ...extra,
    ...print,
    ...plot,
  ].join('\n');
}

function succeeded(modelTextValue: string): RunResult {
  const outcome = run(modelOf(modelTextValue));
  if (!outcome.ok) throw new Error(`expected a Run_Result: ${JSON.stringify(outcome.error)}`);
  return outcome.result;
}

function values(result: RunResult, name: string): readonly number[] {
  return result.variables.find((variable) => variable.name === name)?.values ?? [];
}

/** True when both arrays hold the same numbers under `Object.is`, so a -0 stays a -0. */
function sameNumbers(actual: readonly number[], expected: readonly number[]): boolean {
  return actual.length === expected.length && actual.every((value, index) => Object.is(value, expected[index]));
}

describe('print data (requirement 10.7)', () => {
  it('lists the PRINT Names in PRINT order across the PRINT Statements, in source order', () => {
    const result = succeeded(modelText(['PRINT STOCK', 'PRINT COVER,IN'], []));
    expect(result.print.names).toEqual(['STOCK', 'COVER', 'IN']);
    expect(result.print.rows[0]?.values).toEqual([10, 0.25, 2]); // the values follow the Names
    expect(succeeded(modelText(['PRINT COVER,IN', 'PRINT HALF', 'PRINT STOCK'], [])).print.names).toEqual(['COVER', 'IN', 'HALF', 'STOCK']);
  });

  it('has a row for each Print_Step: k = 0, p, 2p, … up to N', () => {
    const result = succeeded(modelText(['PRINT STOCK,IN'], [])); // p = 1.5 / 0.5 = 3, N = 10
    expect(result.print.rows).toEqual([
      { time: 0, values: [10, 2] },
      { time: 1.5, values: [13, 2] },
      { time: 3, values: [16, 2] },
      { time: 4.5, values: [19, 2] },
    ]);
  });

  it('ends with the last Step when N is a whole multiple of p', () => {
    const result = succeeded(modelText(['PRINT STOCK'], [], 'SPEC DT=0.5/LENGTH=6/PRTPER=1.5/PLTPER=0 (UNITS: week)')); // N = 12
    expect(result.print.rows.map((row) => row.time)).toEqual([0, 1.5, 3, 4.5, 6]);
    expect(result.print.rows.map((row) => row.values[0])).toEqual([10, 13, 16, 19, 22]);
  });

  it('has a row at every Step when PRTPER equals DT, and only Step 0 when PRTPER is longer than LENGTH', () => {
    const every = succeeded(modelText(['PRINT STOCK'], [], 'SPEC DT=0.5/LENGTH=2/PRTPER=0.5/PLTPER=0 (UNITS: week)'));
    expect(every.print.rows.map((row) => row.time)).toEqual([0, 0.5, 1, 1.5, 2]);
    const once = succeeded(modelText(['PRINT STOCK'], [], 'SPEC DT=0.5/LENGTH=2/PRTPER=10/PLTPER=0 (UNITS: week)'));
    expect(once.print.rows).toEqual([{ time: 0, values: [10] }]);
  });

  it('has no rows when PRTPER is 0, and still lists the Names', () => {
    const result = succeeded(modelText(['PRINT STOCK,IN'], [], 'SPEC DT=0.5/LENGTH=5/PRTPER=0/PLTPER=2 (UNITS: week)'));
    expect(result.print).toEqual({ names: ['STOCK', 'IN'], rows: [] });
  });

  it('has no Names without a PRINT Statement, and then rows that hold only the TIME when PRTPER is above 0', () => {
    expect(succeeded(modelText([], [])).print).toEqual({
      names: [],
      rows: [0, 1.5, 3, 4.5].map((time) => ({ time, values: [] })), // a value for each PRINT Variable: none
    });
    expect(succeeded(modelText([], [], 'SPEC DT=0.5/LENGTH=5/PRTPER=0/PLTPER=0 (UNITS: week)')).print).toEqual({ names: [], rows: [] });
  });

  it('copies every TIME and value from the series, with no rounding', () => {
    // The Level gains 0.05 at each step, which does not sum exactly: the printed values are the series values, bit for bit.
    const text = modelText(['PRINT COVER,STOCK,NEGZ'], [], 'SPEC DT=0.5/LENGTH=5/PRTPER=0.5/PLTPER=0 (UNITS: week)', ['A NEGZ.K=-0*1 (UNITS: 1)']).replace('RATE=2', 'RATE=0.1');
    const result = succeeded(text);
    expect(result.print.rows).toHaveLength(11);
    result.print.rows.forEach((row, k) => {
      expect(Object.is(row.time, result.time[k]), `TIME at Step ${k}`).toBe(true);
      expect(sameNumbers(row.values, [values(result, 'COVER')[k] ?? Number.NaN, values(result, 'STOCK')[k] ?? Number.NaN, values(result, 'NEGZ')[k] ?? Number.NaN]), `values at Step ${k}`).toBe(true);
    });
    expect(Object.is(values(result, 'NEGZ')[0], -0)).toBe(true); // the premise: the series holds -0
    expect(Object.is(result.print.rows[0]?.values[2], -0)).toBe(true);
  });

  it('takes only Step 0 for a PRTPER that is positive but rounds to 0 steps', () => {
    const result = succeeded(modelText(['PRINT STOCK'], [], 'SPEC DT=1/LENGTH=4/PRTPER=1E-12/PLTPER=0 (UNITS: week)'));
    expect(result.print.rows).toEqual([{ time: 0, values: [10] }]);
  });
});

describe('plot data (requirement 10.8)', () => {
  it('gives { times: [], plots: [] } when PLTPER is 0, whatever PLOT Statements the model has', () => {
    const result = succeeded(modelText([], ['PLOT STOCK=S(0,50)/HALF=H'], 'SPEC DT=0.5/LENGTH=5/PRTPER=1.5/PLTPER=0 (UNITS: week)'));
    expect(result.plot).toEqual({ times: [], plots: [] });
  });

  it('has the TIME of each Plot_Step: k = 0, p, 2p, … up to N', () => {
    const result = succeeded(modelText([], ['PLOT STOCK=S(0,50)'])); // p = 2 / 0.5 = 4, N = 10
    expect(result.plot.times).toEqual([0, 2, 4]);
    expect(succeeded(modelText([], [], 'SPEC DT=0.5/LENGTH=6/PRTPER=0/PLTPER=2 (UNITS: week)')).plot.times).toEqual([0, 2, 4, 6]);
    expect(succeeded(modelText([], [], 'SPEC DT=0.5/LENGTH=2/PRTPER=0/PLTPER=0.5 (UNITS: week)')).plot.times).toEqual([0, 0.5, 1, 1.5, 2]);
  });

  it('has a Plot_Step time and no PLOT Statement when the model has none', () => {
    expect(succeeded(modelText([], [])).plot).toEqual({ times: [0, 2, 4], plots: [] });
  });

  it('keeps the PLOT Statements, the Scale_Groups and the entries in the order written, with the given limits and their five scale values', () => {
    const result = succeeded(modelText([], ['PLOT STOCK=S(0,50)/HALF=H,IN=N(0,10)', 'PLOT COVER=C(-1,1)']));
    expect(result.plot).toEqual({
      times: [0, 2, 4],
      plots: [
        {
          groups: [
            {
              low: 0,
              high: 50,
              scale: [0, 12.5, 25, 37.5, 50],
              series: [{ name: 'STOCK', symbol: 'S', values: [10, 14, 18] }],
            },
            {
              low: 0,
              high: 10,
              scale: [0, 2.5, 5, 7.5, 10],
              series: [
                { name: 'HALF', symbol: 'H', values: [5, 7, 9] },
                { name: 'IN', symbol: 'N', values: [2, 2, 2] },
              ],
            },
          ],
        },
        {
          groups: [
            {
              low: -1,
              high: 1,
              scale: [-1, -0.5, 0, 0.5, 1],
              series: [{ name: 'COVER', symbol: 'C', values: [10 / 40, 14 / 40, 18 / 40] }],
            },
          ],
        },
      ],
    });
  });

  it('writes the group fields in the order low, high, scale, series', () => {
    const group = succeeded(modelText([], ['PLOT STOCK=S(0,50)'])).plot.plots[0]?.groups[0];
    expect(Object.keys(group ?? {})).toEqual(['low', 'high', 'scale', 'series']);
    expect(Object.keys(group?.series[0] ?? {})).toEqual(['name', 'symbol', 'values']);
  });

  it('computes the scale values as LOW + k × (HIGH - LOW) / 4, in that order of operations', () => {
    for (const [low, high] of [[0.1, 0.7], [-3.3, 9.9], [1e-7, 1e7], [-1e21, 1e21], [5e-324, 1], [-0.3, -0.1]] as const) {
      const text = modelText([], [`PLOT STOCK=S(${String(low).toUpperCase()},${String(high).toUpperCase()})`]); // the exponent is written with E
      const group = succeeded(text).plot.plots[0]?.groups[0];
      expect(group?.low).toBe(low);
      expect(group?.high).toBe(high);
      const expected = [low, low + (high - low) / 4, low + 2 * (high - low) / 4, low + 3 * (high - low) / 4, high];
      expect(sameNumbers(group?.scale ?? [], expected), `(${low},${high}) gives ${JSON.stringify(group?.scale)}`).toBe(true);
    }
  });

  it('copies each TIME and value from the series, with no rounding, and the given limits as written', () => {
    const text = modelText([], ['PLOT COVER=C,STOCK=S,NEGZ=Z(-0,1)'], 'SPEC DT=0.5/LENGTH=5/PRTPER=0/PLTPER=0.5 (UNITS: week)', ['A NEGZ.K=-0*1 (UNITS: 1)']).replace('RATE=2', 'RATE=0.1');
    const result = succeeded(text);
    const group = result.plot.plots[0]?.groups[0];
    expect(result.plot.times).toHaveLength(11);
    expect(sameNumbers(result.plot.times, result.time)).toBe(true);
    for (const entry of group?.series ?? []) {
      expect(sameNumbers(entry.values, values(result, entry.name)), entry.name).toBe(true);
    }
    expect(Object.is(group?.series[2]?.values[0], -0)).toBe(true); // the premise: -0 is in the series
    expect(Object.is(group?.low, -0)).toBe(true); // a given limit is copied as written
    expect(Object.is(group?.scale[0], -0)).toBe(true);
    expect(group?.scale[4]).toBe(1);
  });

  it('takes only Step 0 for a PLTPER that is positive but rounds to 0 steps', () => {
    const result = succeeded(modelText([], ['PLOT STOCK=S(0,50)'], 'SPEC DT=1/LENGTH=4/PRTPER=0/PLTPER=1E-12 (UNITS: week)'));
    expect(result.plot.times).toEqual([0]);
    expect(result.plot.plots[0]?.groups[0]?.series[0]?.values).toEqual([10]);
  });
});

describe('auto-scale (requirement 10.9)', () => {
  it('gives LOW 100 and HIGH 180 for plotted values from 100 to 140.87', () => {
    // d = 10 reaches only 140, so the next candidate, 20, is the smallest: n = 5, LOW = 5 × 20, HIGH = 9 × 20.
    expect(autoScale(100, 140.87)).toEqual({ low: 100, high: 180 });
  });

  it('takes v - R/2 and v + R/2 with R = max(1, abs(v)) when all plotted values are one value v', () => {
    expect(autoScale(0, 0)).toEqual({ low: -0.5, high: 0.5 }); // R = 1, d = 0.25
    expect(autoScale(5, 5)).toEqual({ low: 2, high: 10 }); // 2.5 to 7.5, d = 2
    expect(autoScale(-250, -250)).toEqual({ low: -400, high: 0 }); // R = 250: -375 to -125, d = 100
    expect(autoScale(-0, 0)).toEqual({ low: -0.5, high: 0.5 }); // -0 is the value 0
  });

  it('chooses the limits of a negative range', () => {
    expect(autoScale(-90, -10)).toEqual({ low: -100, high: 0 }); // d = 20 reaches only -20, d = 25 reaches 0
    expect(autoScale(-1000, -900)).toEqual({ low: -1000, high: -900 }); // d = 25, and LOW is the smallest value itself
    expect(autoScale(-3, 7)).toEqual({ low: -5, high: 15 }); // d = 2.5 reaches only 5
  });

  it('uses the mantissas 1, 2, 2.5 and 5, each in several decades', () => {
    // [min, max, LOW, HIGH, d]: d = (HIGH - LOW) / 4 is the smallest m × 10^e for which n × d and (n + 4) × d cover min and max.
    const cases: readonly (readonly [number, number, number, number, number])[] = [
      [0, 4, 0, 4, 1], // M = 1
      [0, 8, 0, 8, 2], // M = 2
      [0, 10, 0, 10, 2.5], // M = 2.5
      [0, 20, 0, 20, 5], // M = 5
      [0, 0.04, 0, 0.04, 0.01], // M = 1
      [0, 800, 0, 800, 200], // M = 2
      [0, 0.1, 0, 0.1, 0.025], // M = 2.5
      [0, 1.8e7, 0, 2e7, 5e6], // M = 5: d = 1e6, 2e6 and 2.5e6 reach only 4e6, 8e6 and 1e7
      [0, 5e6, 0, 8e6, 2e6], // M = 2: 5e6 / 4 = 1.25e6, and d = 1e6 reaches only 4e6
      [3, 11, 2.5, 12.5, 2.5], // n = 1: d = 2 gives n = 1 and HIGH = 10, which is below 11
    ];
    for (const [min, max, low, high, d] of cases) {
      const found = autoScale(min, max);
      expect(found, `${min} to ${max}`).toEqual({ low, high });
      expect((found.high - found.low) / 4, `d for ${min} to ${max}`).toBeCloseTo(d, 12);
    }
  });

  it('writes LOW and HIGH as the doubles nearest n × d and (n + 4) × d, not as products that were rounded', () => {
    // 3 × 0.1 is 0.30000000000000004 and 7 × 0.1 is 0.7000000000000001, which are not the doubles nearest 0.3 and 0.7.
    expect(3 * 0.1).not.toBe(0.3);
    expect(7 * 0.1).not.toBe(0.7);
    const found = autoScale(0.3, 0.7);
    expect(Object.is(found.low, 0.3)).toBe(true);
    expect(Object.is(found.high, 0.7)).toBe(true);
    expect(23 * 0.1).not.toBe(2.3);
    expect(autoScale(2.3, 2.7)).toEqual({ low: 2.3, high: 2.7 });
    expect(autoScale(1.1, 1.5)).toEqual({ low: 1.1, high: 1.5 });
    // A decimal exponent far from 0 is converted the same way.
    expect(autoScale(3e-7, 7e-7)).toEqual({ low: 3e-7, high: 7e-7 });
    expect(autoScale(3e21, 7e21)).toEqual({ low: 3e21, high: 7e21 });
  });

  it('covers every plotted value, with a range between 1 and 8/3 of the plotted range, over a grid of minima and spans', () => {
    const minima = [-12345.678, -1000, -3.3, -0.7, 0, 0.001, 0.3, 2.3, 99.9, 1e6, 1e-6, 123456789];
    const spans = [1e-6, 0.01, 0.3, 1, 7.7, 40.87, 1000, 1e7];
    let checked = 0;
    for (const min of minima) {
      for (const span of spans) {
        const max = min + span;
        if (!(max > min)) continue;
        const { low, high } = autoScale(min, max);
        const label = `${min} to ${max}`;
        expect(low <= min, `LOW ${low} of ${label}`).toBe(true);
        expect(high >= max, `HIGH ${high} of ${label}`).toBe(true);
        expect((high - low) / (max - min), `the width for ${label}`).toBeGreaterThanOrEqual(1 - 1e-9);
        expect((high - low) / (max - min), `the width for ${label}`).toBeLessThanOrEqual((8 / 3) * (1 + 1e-9));
        checked += 1;
      }
    }
    expect(checked).toBe(minima.length * spans.length);
  });

  it('ends, and gives the plotted extremes, when the range is not finite or cannot be divided', () => {
    expect(autoScale(-Number.MAX_VALUE, Number.MAX_VALUE)).toEqual({ low: -Number.MAX_VALUE, high: Number.MAX_VALUE }); // max - min overflows
    expect(autoScale(0, Number.MIN_VALUE)).toEqual({ low: 0, high: Number.MIN_VALUE }); // a quarter of the range underflows to 0
  });

  it('chooses the limits of a Scale_Group from its values at the Plot_Steps, and only for a group that gives none', () => {
    // STOCK is 10, 14 and 18 at the Plot_Steps (k = 0, 4, 8) and 20 at the last Step, which is not one.
    const one = succeeded(modelText([], ['PLOT STOCK=S'])).plot.plots[0]?.groups[0];
    expect(one?.low).toBe(10);
    expect(one?.high).toBe(18);
    expect(one?.scale).toEqual([10, 12, 14, 16, 18]);
    expect(autoScale(10, 20)).toEqual({ low: 10, high: 20 }); // the premise: the value at the last Step would change the limits

    // The group takes the smallest and the largest value of all its Variables: HALF is 5 at Step 0, STOCK is 18 at Step 8.
    const two = succeeded(modelText([], ['PLOT STOCK=S,HALF=H'])).plot.plots[0]?.groups[0];
    expect([two?.low, two?.high]).toEqual([5, 25]);
    expect(two?.scale).toEqual([5, 10, 15, 20, 25]);

    // All the values are one value: IN is 2 at every Step.
    const equal = succeeded(modelText([], ['PLOT IN=N'])).plot.plots[0]?.groups[0];
    expect([equal?.low, equal?.high]).toEqual([1, 3]);
    expect(equal?.scale).toEqual([1, 1.5, 2, 2.5, 3]);

    // Each Scale_Group has its own limits: the first is auto-scaled, the second keeps the limits written.
    const groups = succeeded(modelText([], ['PLOT STOCK=S/HALF=H(0,100)'])).plot.plots[0]?.groups ?? [];
    expect(groups.map((group) => [group.low, group.high])).toEqual([[10, 18], [0, 100]]);
  });
});
