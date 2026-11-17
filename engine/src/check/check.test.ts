import { describe, expect, it } from 'vitest';
import { check } from './check.ts';
import { parse } from '../parse/parse.ts';
import { BASE_MODEL, checkText, diagnosticsOf, edit, modelOf, summary, withLines } from '../testing/base-model.testutil.ts';
import { deepEqual } from '../testing/deep-equal.testutil.ts';

/** True when the value holds only plain objects, arrays, strings, numbers, booleans and null. */
function isPlainData(root: unknown): boolean {
  const pending: unknown[] = [root];
  while (pending.length > 0) {
    const value = pending.pop();
    if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') continue;
    if (typeof value !== 'object') return false; // undefined, functions, symbols and bigints
    const prototype = Object.getPrototypeOf(value);
    if (Array.isArray(value)) {
      if (prototype !== Array.prototype) return false;
      pending.push(...value);
    } else {
      if (prototype !== Object.prototype) return false;
      pending.push(...Object.values(value));
    }
  }
  return true;
}

const LINE = BASE_MODEL.length;

describe('check: the Checked_Model (requirements 4.11, 5.1, 5.2)', () => {
  it('returns a Checked_Model for the base model, with the Normalized_Model_Text and the title', () => {
    const model = modelOf(BASE_MODEL.join('\n'));
    expect(model.kind).toBe('CheckedModel');
    expect(model.normalizedText).toBe(BASE_MODEL.join('\n'));
    expect(model.title).toBe('CHECKER BASE MODEL');
    expect(model.spec).toEqual({ dt: 1, length: 10, prtper: 2, pltper: 1 });
    expect(model.ast.statements).toHaveLength(BASE_MODEL.length);
  });

  it('lists constants, tables and variables in source order with their lines, units and links', () => {
    const model = modelOf(BASE_MODEL.join('\n'));
    expect(model.constants.map((c) => `${c.name}:${c.kind}:${c.line}:${c.units}`)).toEqual([
      'RATE:given:3:items/week',
      'CAP:given:4:items/week',
      'LAGT:given:5:week',
      'STOCK0:computed:6:items',
    ]);
    expect(model.constants.map((c) => c.value)).toEqual([5, 4, 6, null]);
    expect(model.constants.map((c) => c.rhs?.kind ?? null)).toEqual([null, null, null, 'num']);
    expect(model.tables).toEqual([{ name: 'TB', line: 7, units: '1', values: [0, 1, 2] }]);
    expect(model.variables.map((v) => `${v.name}:${v.kind}:${v.line}:${v.units}`)).toEqual([
      'INV:level:8:items',
      'IN:rate:10:items/week',
      'OUT:rate:11:items/week',
      'COVER:auxiliary:12:1',
    ]);
    expect(model.variables.map((v) => v.initial?.line ?? null)).toEqual([9, null, null, null]);
    expect(model.variables[0]?.initial?.rhs).toMatchObject({ kind: 'ref', name: 'STOCK0' });
    expect(model.variables.map((v) => v.stateful)).toEqual([null, null, null, null]);
  });

  it('records PRINT names in PRINT order and PLOT groups with their entries and scales', () => {
    const model = modelOf(
      edit((lines) => {
        lines[12] = 'PRINT OUT,INV';
        lines.push('PRINT IN', 'PLOT INV=I(0,500)/IN=N,OUT=O');
      }),
    );
    expect(model.printNames).toEqual(['OUT', 'INV', 'IN']);
    expect(model.plots).toEqual([
      { groups: [{ entries: [{ name: 'INV', symbol: 'I' }, { name: 'IN', symbol: 'N' }, { name: 'OUT', symbol: 'O' }], scale: null }] },
      {
        groups: [
          { entries: [{ name: 'INV', symbol: 'I' }], scale: { low: 0, high: 500 } },
          { entries: [{ name: 'IN', symbol: 'N' }, { name: 'OUT', symbol: 'O' }], scale: null },
        ],
      },
    ]);
  });

  it('marks the Variables whose whole right side is SMOOTH, DELAY1 or DELAY3', () => {
    const model = modelOf(
      withLines(
        'A SMO.K=SMOOTH(COVER.K,LAGT) (UNITS: 1)',
        'R DEL1.KL=DELAY1(IN.JK,LAGT) (UNITS: items/week)',
        'R DEL3.KL=DELAY3(IN.JK,LAGT) (UNITS: items/week)',
      ),
    );
    expect(model.variables.slice(4).map((v) => `${v.name}:${v.stateful}`)).toEqual(['SMO:SMOOTH', 'DEL1:DELAY1', 'DEL3:DELAY3']);
  });

  it('gives each constant a description: the Comment without its Units_Declaration, blank-trimmed', () => {
    const model = modelOf(
      edit((lines) => {
        lines[2] = 'C RATE=5 arrivals (UNITS: items/week) per team';
        lines[3] = 'C CAP=4 (UNITS: items/week) maximum shipments';
        lines[4] = 'C LAGT=6 (UNITS: week)';
        lines[5] = 'N STOCK0=100 opening stock (UNITS: items)';
      }),
    );
    expect(model.constants.map((c) => c.description)).toEqual(['arrivals  per team', 'maximum shipments', '', 'opening stock']);
  });

  it('uses an empty title when there is no title Statement', () => {
    expect(modelOf(edit((lines) => void lines.splice(0, 1))).title).toBe('');
  });

  it('holds only plain objects, arrays, strings, numbers, booleans and null', () => {
    expect(isPlainData(modelOf(BASE_MODEL.join('\n')))).toBe(true);
    expect(isPlainData(new Map())).toBe(false);
    expect(isPlainData({ a: [new Set()] })).toBe(false);
  });
});

describe('check: Diagnostics (requirement 4.11)', () => {
  it('returns the Diagnostics and no Checked_Model when any pass reports one', () => {
    const result = checkText(withLines('R IN.KL=1 (UNITS: items/week)'));
    expect(result.ok).toBe(false);
    expect('model' in result).toBe(false);
    expect(summary(diagnosticsOf(withLines('R IN.KL=1 (UNITS: items/week)')))).toEqual([`${LINE + 1}:3:C_DUPLICATE`]);
  });

  it('returns every Diagnostic of one call, ordered by line, then column, then code', () => {
    const found = diagnosticsOf(
      withLines(
        'N INV=1 (UNITS: items)', // second N Equation
        'C DT=1 (UNITS: week)', // Reserved_Name
        'C DT=2 (UNITS: week)', // Reserved_Name and duplicate at one position
        'N COVER=1 (UNITS: 1)', // N Equation of an Auxiliary
      ),
    );
    expect(summary(found)).toEqual([
      `${LINE + 1}:3:C_INITIAL_DUPLICATE`,
      `${LINE + 2}:3:C_RESERVED`,
      `${LINE + 3}:3:C_DUPLICATE`,
      `${LINE + 3}:3:C_RESERVED`,
      `${LINE + 4}:3:C_INITIAL_NOT_ALLOWED`,
    ]);
  });

  it('puts a lower code first when two Diagnostics share a position (compared by code units)', () => {
    const found = diagnosticsOf(withLines('C DT=1 (UNITS: week)', 'C DT=2 (UNITS: week)'));
    const atSecond = found.filter((d) => d.line === LINE + 2).map((d) => d.code);
    expect(atSecond).toEqual(['C_DUPLICATE', 'C_RESERVED']);
  });

  it('does not modify the parsed model it checks', () => {
    for (const text of [BASE_MODEL.join('\n'), withLines('R IN.KL=1 (UNITS: items/week)')]) {
      const parsed = parse(text);
      if (!parsed.ok) throw new Error('parse');
      const copy = structuredClone(parsed);
      check(parsed);
      expect(deepEqual(parsed, copy)).toBe(true);
    }
  });
});
