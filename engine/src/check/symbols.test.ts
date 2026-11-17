import { describe, expect, it } from 'vitest';
import { sortDiagnostics, type Diagnostic } from '../diagnostics.ts';
import { parse } from '../parse/parse.ts';
import { BASE_MODEL, summary, withLines } from '../testing/base-model.testutil.ts';
import { RESERVED_NAMES, collectSymbols } from './symbols.ts';

function symbolsOf(text: string) {
  const parsed = parse(text);
  if (!parsed.ok) throw new Error(`parse Diagnostics: ${JSON.stringify(parsed.diagnostics)}`);
  const raw: Diagnostic[] = [];
  const table = collectSymbols(parsed.ast, raw);
  // The pass appends in its own order; `check` sorts, and so do these tests.
  return { table, diagnostics: sortDiagnostics(raw), ast: parsed.ast };
}

const LINE = BASE_MODEL.length; // the extra lines start on the next line

describe('collectSymbols: definitions (requirement 4.1)', () => {
  it('maps every defined Name to its Kind and its defining Equation, with no Diagnostic for the base model', () => {
    const { table, diagnostics } = symbolsOf(BASE_MODEL.join('\n'));
    expect(diagnostics).toEqual([]);
    expect(table.excluded.size).toBe(0);
    const kinds = [...table.byName.values()].map((info) => `${info.name}:${info.kind}`);
    expect(kinds).toEqual([
      'RATE:given',
      'CAP:given',
      'LAGT:given',
      'TB:table',
      'INV:level',
      'IN:rate',
      'OUT:rate',
      'COVER:auxiliary',
      'STOCK0:computed',
    ]);
    expect(table.byName.get('INV')?.initial?.line).toBe(9);
    expect(table.byName.get('STOCK0')?.equation.line).toBe(6);
    expect(table.byName.get('IN')?.initial).toBeNull();
  });

  it('reports a second definition of a Name by L, R, A, C or T at that Equation and leaves it out of later passes', () => {
    const extra = [
      'R IN.KL=1 (UNITS: items/week)', // second R
      'A INV.K=1 (UNITS: items)', // A for a Level
      'T RATE=1/2 (UNITS: 1)', // T for a Given_Constant
      'C COVER=1 (UNITS: 1)', // C for an Auxiliary
    ];
    const text = withLines(...extra);
    const { diagnostics, table } = symbolsOf(text);
    expect(summary(diagnostics)).toEqual([
      `${LINE + 1}:3:C_DUPLICATE`,
      `${LINE + 2}:3:C_DUPLICATE`,
      `${LINE + 3}:3:C_DUPLICATE`,
      `${LINE + 4}:3:C_DUPLICATE`,
    ]);
    expect(diagnostics[0]?.message).toContain("'IN'");
    expect(diagnostics[0]?.message).toContain('line 10');
    expect([...table.excluded].map((equation) => equation.line)).toEqual([LINE + 1, LINE + 2, LINE + 3, LINE + 4]);
    expect(table.byName.get('IN')?.equation.line).toBe(10);
    expect(table.byName.get('INV')?.kind).toBe('level');
  });

  it('reports every later definition when a Name is defined three times', () => {
    const { diagnostics } = symbolsOf(withLines('A COVER.K=1 (UNITS: 1)', 'A COVER.K=2 (UNITS: 1)'));
    expect(summary(diagnostics)).toEqual([`${LINE + 1}:3:C_DUPLICATE`, `${LINE + 2}:3:C_DUPLICATE`]);
    expect(diagnostics[1]?.message).toContain('line 12');
  });

  it('does not count an N Equation as a second definition', () => {
    const { diagnostics } = symbolsOf(withLines('N IN=1 (UNITS: items/week)'));
    expect(diagnostics).toEqual([]);
  });
});

describe('collectSymbols: N Equations (requirement 4.1)', () => {
  it('reports an N Equation for an Auxiliary, a Table or a Given_Constant', () => {
    const text = withLines('N COVER=1 (UNITS: 1)', 'N TB=1 (UNITS: 1)', 'N RATE=1 (UNITS: items/week)');
    const { diagnostics, table } = symbolsOf(text);
    expect(summary(diagnostics)).toEqual([
      `${LINE + 1}:3:C_INITIAL_NOT_ALLOWED`,
      `${LINE + 2}:3:C_INITIAL_NOT_ALLOWED`,
      `${LINE + 3}:3:C_INITIAL_NOT_ALLOWED`,
    ]);
    expect(diagnostics[0]?.message).toContain("'COVER'");
    expect(diagnostics[0]?.message).toContain('Auxiliary');
    expect(diagnostics[1]?.message).toContain('Table');
    expect(diagnostics[2]?.message).toContain('Given_Constant');
    expect(table.excluded.size).toBe(3);
  });

  it('reports an N Equation for a Rate defined by DELAY1 or DELAY3, and not for other Rates', () => {
    const delayed = withLines(
      'R LAG1.KL=DELAY1(IN.JK,LAGT) (UNITS: items/week)',
      'N LAG1=1 (UNITS: items/week)',
      'R LAG3.KL=DELAY3(IN.JK,LAGT) (UNITS: items/week)',
      'N LAG3=1 (UNITS: items/week)',
    );
    expect(summary(symbolsOf(delayed).diagnostics)).toEqual([`${LINE + 2}:3:C_INITIAL_NOT_ALLOWED`, `${LINE + 4}:3:C_INITIAL_NOT_ALLOWED`]);
    expect(symbolsOf(delayed).diagnostics[0]?.message).toContain('DELAY1 or DELAY3');

    const plain = withLines('N IN=1 (UNITS: items/week)', 'R MIXED.KL=DELAY3(IN.JK,LAGT)+1 (UNITS: items/week)', 'N MIXED=1 (UNITS: items/week)');
    const { diagnostics, table } = symbolsOf(plain);
    expect(diagnostics).toEqual([]);
    expect(table.byName.get('IN')?.initial?.line).toBe(LINE + 1);
    expect(table.byName.get('MIXED')?.initial?.line).toBe(LINE + 3);
  });

  it('gives a Level or a Rate its initial value from the N Equation, and a new Name its Computed_Constant Kind', () => {
    const { table } = symbolsOf(withLines('N OUT=2 (UNITS: items/week)', 'N EXTRA=7 (UNITS: week)'));
    expect(table.byName.get('OUT')?.initial?.line).toBe(LINE + 1);
    expect(table.byName.get('EXTRA')?.kind).toBe('computed');
    expect(table.byName.get('EXTRA')?.equation.line).toBe(LINE + 2);
  });

  it('reports a second N Equation for a Name, keeping the first', () => {
    const text = withLines('N INV=1 (UNITS: items)', 'N STOCK0=5 (UNITS: items)');
    const { diagnostics, table } = symbolsOf(text);
    expect(summary(diagnostics)).toEqual([`${LINE + 1}:3:C_INITIAL_DUPLICATE`, `${LINE + 2}:3:C_INITIAL_DUPLICATE`]);
    expect(diagnostics[0]?.message).toContain('line 9');
    expect(diagnostics[1]?.message).toContain('line 6');
    expect(table.byName.get('INV')?.initial?.line).toBe(9);
    expect(table.excluded.size).toBe(2);
  });

  it('reports both a disallowed N Equation and a later one for the same Name', () => {
    const { diagnostics } = symbolsOf(withLines('N COVER=1 (UNITS: 1)', 'N COVER=2 (UNITS: 1)'));
    expect(summary(diagnostics)).toEqual([`${LINE + 1}:3:C_INITIAL_NOT_ALLOWED`, `${LINE + 2}:3:C_INITIAL_DUPLICATE`]);
  });

  it('keeps the first definition of a Name when a later duplicate is excluded, so its N Equation still applies', () => {
    const { diagnostics, table } = symbolsOf(withLines('L INV.K=INV.J+(DT)(IN.JK) (UNITS: items)', 'N RATE=1 (UNITS: items/week)'));
    expect(summary(diagnostics)).toEqual([`${LINE + 1}:3:C_DUPLICATE`, `${LINE + 2}:3:C_INITIAL_NOT_ALLOWED`]);
    expect(table.byName.get('INV')?.initial?.line).toBe(9);
  });
});

describe('collectSymbols: Reserved_Names (requirement 4.2)', () => {
  it('lists DT, TIME, LENGTH, PRTPER, PLTPER and every Built_In', () => {
    expect([...RESERVED_NAMES].sort()).toEqual(
      ['CLIP', 'DELAY1', 'DELAY3', 'DT', 'LENGTH', 'MAX', 'MIN', 'NOISE', 'PLTPER', 'PRTPER', 'PULSE', 'RAMP', 'SMOOTH', 'STEP', 'SWITCH', 'TABHL', 'TABLE', 'TIME'].sort(),
    );
  });

  it('reports an Equation of any type that defines a Reserved_Name, at the Equation', () => {
    const extra = [
      'C DT=5 (UNITS: week)',
      'A MIN.K=1 (UNITS: 1)',
      'N LENGTH=3 (UNITS: week)',
      'C TIME=1 (UNITS: week)',
      'T TABLE=1/2 (UNITS: 1)',
      'R NOISE.KL=1 (UNITS: items/week)',
      'L PLTPER.K=PLTPER.J+(DT)(IN.JK) (UNITS: items)',
    ];
    const { diagnostics, table } = symbolsOf(withLines(...extra));
    expect(summary(diagnostics)).toEqual(extra.map((_, index) => `${LINE + 1 + index}:3:C_RESERVED`));
    expect(diagnostics[0]?.message).toContain("'DT'");
    expect(table.excluded.size).toBe(0);
  });

  it('reports a Reserved_Name once per Equation', () => {
    const { diagnostics } = symbolsOf(withLines('C DT=1 (UNITS: week)', 'C DT=2 (UNITS: week)'));
    expect(summary(diagnostics)).toEqual([
      `${LINE + 1}:3:C_RESERVED`,
      `${LINE + 2}:3:C_DUPLICATE`,
      `${LINE + 2}:3:C_RESERVED`,
    ]);
  });
});

describe('collectSymbols: results', () => {
  it('does not modify the AST', () => {
    const parsed = parse(withLines('R IN.KL=1 (UNITS: items/week)', 'N COVER=1 (UNITS: 1)'));
    if (!parsed.ok) throw new Error('parse');
    const copy = structuredClone(parsed.ast);
    collectSymbols(parsed.ast, []);
    expect(parsed.ast).toEqual(copy);
  });

});
