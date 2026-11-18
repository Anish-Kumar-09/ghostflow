import { describe, expect, it } from 'vitest';
import type { Diagnostic } from '../diagnostics.ts';
import { parse } from '../parse/parse.ts';
import { BASE_MODEL, checkText, edit, modelOf, summary, withLines, without } from '../testing/base-model.testutil.ts';
import { DIMENSIONLESS, divideUnits, multiplyUnits, normalizeUnit, singleUnit, unitsEqual, writeUnit, type Unit } from './unit-algebra.ts';

/** The normalized form of a unit expression written as a Units_Declaration of a C Equation. */
function unitOf(text: string): Unit {
  const parsed = parse(`C X=1 (UNITS: ${text})`);
  if (!parsed.ok) throw new Error(`the unit text '${text}' has Diagnostics: ${JSON.stringify(parsed.diagnostics)}`);
  const statement = parsed.ast.statements[0];
  if (statement?.kind !== 'C' || statement.comment.units === null) throw new Error(`no Units_Declaration in '${text}'`);
  return normalizeUnit(statement.comment.units.expr);
}

describe('normalized unit forms (requirement 6.3)', () => {
  it('gives prs/week, PRS*week^-1 and 1/week*prs one form, written prs*week^-1', () => {
    const forms = ['prs/week', 'PRS*week^-1', '1/week*prs'].map(unitOf);
    for (const form of forms) {
      expect(unitsEqual(form, forms[0] ?? [])).toBe(true);
      expect(writeUnit(form)).toBe('prs*week^-1');
    }
  });

  it('applies * and / from left to right, so prs/week*day equals prs*day/week', () => {
    const left = unitOf('prs/week*day');
    expect(unitsEqual(left, unitOf('prs*day/week'))).toBe(true);
    expect(writeUnit(left)).toBe('day*prs*week^-1');
    expect(writeUnit(unitOf('a/b*c'))).toBe('a*b^-1*c');
    expect(writeUnit(unitOf('a/(b*c)'))).toBe('a*b^-1*c^-1');
  });

  it('gives 1, Dimensionless and prs/prs the empty form, written 1', () => {
    for (const text of ['1', 'Dimensionless', 'DIMENSIONLESS', 'prs/prs', 'dimensionless^3', '1^2', 'prs^0', '(prs/week)^0']) {
      const form = unitOf(text);
      expect(form, text).toEqual([]);
      expect(unitsEqual(form, DIMENSIONLESS), text).toBe(true);
      expect(writeUnit(form), text).toBe('1');
    }
  });

  it('treats Unit_Names that differ only in the case of A to Z as one Name, written in lower case', () => {
    expect(unitsEqual(unitOf('Week'), unitOf('WEEK'))).toBe(true);
    expect(writeUnit(unitOf('Items/WEEK'))).toBe('items*week^-1');
    expect(writeUnit(unitOf('a_B1/c'))).toBe('a_b1*c^-1');
  });

  it('adds the exponents of a Name and removes a Name whose exponents add to 0', () => {
    expect(writeUnit(unitOf('a*a*b/a'))).toBe('a*b');
    expect(writeUnit(unitOf('a^2*b/b'))).toBe('a^2');
    expect(unitOf('a*b/a/b')).toEqual([]);
  });

  it('reads signed exponents', () => {
    expect(writeUnit(unitOf('a^-2'))).toBe('a^-2');
    expect(unitsEqual(unitOf('a^+2'), unitOf('a^2'))).toBe(true);
    expect(unitsEqual(unitOf('a^-2*a^2'), DIMENSIONLESS)).toBe(true);
    expect(writeUnit(unitOf('a^2/a^-1'))).toBe('a^3');
    expect(writeUnit(unitOf('a ^ -1'))).toBe('a^-1');
  });

  it('multiplies every exponent of a group by the exponent of the group', () => {
    expect(writeUnit(unitOf('(a*b^-1)^2'))).toBe('a^2*b^-2');
    expect(writeUnit(unitOf('((a^2)^3)^-1'))).toBe('a^-6');
    expect(writeUnit(unitOf('a/(b/c)'))).toBe('a*b^-1*c');
    expect(writeUnit(unitOf('(a*b)^2/(a)'))).toBe('a*b^2');
    expect(writeUnit(unitOf('(a)'))).toBe('a');
  });

  it('sorts the Names by code units, not by the order of writing', () => {
    expect(writeUnit(unitOf('week/items*prs'))).toBe('items^-1*prs*week');
    expect(writeUnit(unitOf('b_1*b1*B'))).toBe('b*b1*b_1');
  });

  it('compares forms: a different Name or exponent is a different unit', () => {
    expect(unitsEqual(unitOf('prs'), unitOf('prs^2'))).toBe(false);
    expect(unitsEqual(unitOf('prs'), unitOf('day'))).toBe(false);
    expect(unitsEqual(unitOf('prs'), DIMENSIONLESS)).toBe(false);
    expect(unitsEqual(unitOf('prs*day'), unitOf('prs'))).toBe(false);
  });

  it('multiplies, divides and builds the Time_Unit as values, without changing its arguments', () => {
    const items = unitOf('items');
    const week = singleUnit('Week');
    expect(writeUnit(week)).toBe('week');
    expect(writeUnit(divideUnits(items, week))).toBe('items*week^-1');
    expect(writeUnit(multiplyUnits(divideUnits(items, week), week))).toBe('items');
    expect(writeUnit(items)).toBe('items');
    expect(unitsEqual(multiplyUnits(DIMENSIONLESS, week), week)).toBe(true);
  });

  it('keeps exponents exact when groups nest deeply', () => {
    const nested = `${'('.repeat(10)}a^99${')^99'.repeat(10)}`;
    expect(writeUnit(unitOf(nested))).toBe(`a^${99n ** 11n}`);
  });

  it('normalizes a deeply nested expression without recursion', () => {
    const depth = 300;
    expect(writeUnit(unitOf(`${'('.repeat(depth)}a${')'.repeat(depth)}`))).toBe('a');
    const chain = Array.from({ length: 200 }, (_, index) => (index % 2 === 0 ? 'a' : 'b')).join('*');
    expect(writeUnit(unitOf(chain))).toBe('a^100*b^100');
  });
});

// ---------------------------------------------------------------------------------------
// The unit pass (requirements 6.1, 6.2 and 6.4 to 6.6)
// ---------------------------------------------------------------------------------------

const LINE = BASE_MODEL.length;

/** The Diagnostics of the unit pass (codes `U_...`) for a text; other passes may report more. */
function unitDiagnostics(text: string): Diagnostic[] {
  const result = checkText(text);
  return result.ok ? [] : result.diagnostics.filter((d) => d.code.startsWith('U_'));
}

/** The 1-based column of the first `needle` in line `line` of `text`. */
function columnIn(text: string, line: number, needle: string): number {
  const lineText = text.split('\n')[line - 1] ?? '';
  const index = lineText.indexOf(needle);
  if (index === -1) throw new Error(`${needle} is not in line ${line}: ${lineText}`);
  return index + 1;
}

/** The base model plus `extra` lines and one Equation `PROBE` with the right side `rhs` and declared units `units`. */
function probe(rhs: string, units: string, head: 'A' | 'R' = 'A', extra: readonly string[] = []): { text: string; line: number } {
  const equation = `${head} PROBE.${head === 'A' ? 'K' : 'KL'}=${rhs} (UNITS: ${units})`;
  return { text: [...BASE_MODEL, ...extra, equation].join('\n'), line: LINE + extra.length + 1 };
}

interface Case {
  readonly rhs: string;
  readonly units: string;
  /** Where the one U_MISMATCH is expected: the first occurrence of this text in the line. Absent: no Diagnostic. */
  readonly at?: string;
  readonly head?: 'A' | 'R';
  readonly extra?: readonly string[];
}

function expectCases(cases: readonly Case[]): void {
  for (const { rhs, units, at, head, extra } of cases) {
    const { text, line } = probe(rhs, units, head, extra);
    const found = unitDiagnostics(text);
    if (at === undefined) expect(found, `${rhs} (${units})`).toEqual([]);
    else expect(summary(found), `${rhs} (${units})`).toEqual([`${line}:${columnIn(text, line, at)}:U_MISMATCH`]);
  }
}

describe('unit derivation, one rule at a time (criterion 6.4)', () => {
  it('gives a reference the units declared for its Name, and DT and TIME the Time_Unit', () => {
    expectCases([
      { rhs: 'INV.K', units: 'items' },
      { rhs: 'INV.K', units: 'week', at: 'INV' },
      { rhs: 'RATE', units: 'items/week' },
      { rhs: 'STOCK0', units: 'items' },
      { rhs: 'LAGT', units: 'week' },
      { rhs: 'DT', units: 'week' },
      { rhs: 'TIME.K', units: 'week' },
      { rhs: 'DT', units: 'items', at: 'DT' },
    ]);
  });

  it('multiplies and divides units, and keeps them through unary signs and parentheses', () => {
    expectCases([
      { rhs: 'IN.JK*LAGT', units: 'items' },
      { rhs: 'INV.K/LAGT', units: 'items/week' },
      { rhs: 'INV.K/INV.K', units: '1' },
      { rhs: 'RATE/RATE*STOCK0', units: 'items' },
      { rhs: 'INV.K*IN.JK', units: 'items', at: 'INV' },
      { rhs: '-(INV.K)', units: 'items' },
      { rhs: '+INV.K', units: 'items' },
      { rhs: '-(INV.K)', units: 'week', at: '-' },
    ]);
  });

  it('requires equal units on both sides of + and -, and reports the mismatch at the operator', () => {
    expectCases([
      { rhs: 'INV.K+STOCK0', units: 'items' },
      { rhs: 'INV.K+IN.JK', units: 'items', at: '+' },
      { rhs: 'INV.K-IN.JK', units: 'items', at: '-' },
    ]);
    const { text, line } = probe('INV.K+IN.JK', 'items');
    const message = unitDiagnostics(text)[0]?.message ?? '';
    expect(message).toContain("'items'");
    expect(message).toContain("'items*week^-1'");
    expect(unitDiagnostics(text)[0]?.line).toBe(line);
  });

  it('requires equal units for the arguments of MIN and MAX, reporting at the call', () => {
    expectCases([
      { rhs: 'MIN(INV.K,STOCK0)', units: 'items' },
      { rhs: 'MAX(INV.K,IN.JK)', units: 'items', at: 'MAX' },
      { rhs: 'MIN(IN.JK,INV.K)', units: 'items/week', at: 'MIN' },
    ]);
  });

  it('requires equal units for arguments 1 and 2 of CLIP, and for arguments 3 and 4, which are only compared', () => {
    expectCases([
      { rhs: 'CLIP(INV.K,STOCK0,COVER.K,COVER.K)', units: 'items' },
      { rhs: 'CLIP(INV.K,STOCK0,0,COVER.K)', units: 'items' },
      { rhs: 'CLIP(INV.K,STOCK0,INV.K,IN.JK)', units: 'items', at: 'CLIP' },
      { rhs: 'CLIP(INV.K,IN.JK,COVER.K,COVER.K)', units: 'items', at: 'CLIP' },
      { rhs: 'CLIP(INV.K,STOCK0,IN.JK,IN.JK)', units: 'items' },
    ]);
  });

  it('requires equal units for arguments 1 and 2 of SWITCH, and any units for argument 3', () => {
    expectCases([
      { rhs: 'SWITCH(INV.K,STOCK0,IN.JK)', units: 'items' },
      { rhs: 'SWITCH(INV.K,STOCK0,0)', units: 'items' },
      { rhs: 'SWITCH(INV.K,IN.JK,0)', units: 'items', at: 'SWITCH' },
    ]);
  });

  it('gives TABLE and TABHL the units of the Table, and arguments 3 to 5 the units of argument 2', () => {
    const items = ['T TBI=1/2/3 (UNITS: items)'];
    expectCases([
      { rhs: 'TABHL(TB,COVER.K,0,2,1)', units: '1' },
      { rhs: 'TABLE(TB,INV.K,0,100,50)', units: '1' },
      { rhs: 'TABHL(TBI,COVER.K,0,2,1)', units: 'items', extra: items },
      { rhs: 'TABHL(TBI,COVER.K,0,2,1)', units: '1', at: 'TABHL', extra: items },
      { rhs: 'TABHL(TB,COVER.K,0,2,1)', units: 'items', at: 'TABHL' },
      { rhs: 'TABLE(TB,COVER.K,0,LAGT,1)', units: '1', at: 'TABLE' }, // HIGH has units week, not those of argument 2
    ]);
  });

  it('gives STEP and PULSE the units of argument 1, and requires the Time_Unit for their time arguments', () => {
    expectCases([
      { rhs: 'STEP(INV.K,LAGT)', units: 'items' },
      { rhs: 'STEP(5,LAGT)', units: 'items' },
      { rhs: 'STEP(INV.K,INV.K)', units: 'items', at: 'STEP' },
      { rhs: 'STEP(INV.K,LAGT)', units: 'week', at: 'STEP' },
      { rhs: 'PULSE(IN.JK,LAGT,LAGT)', units: 'items/week' },
      { rhs: 'PULSE(IN.JK,LAGT,RATE)', units: 'items/week', at: 'PULSE' },
      { rhs: 'PULSE(IN.JK,CAP,LAGT)', units: 'items/week', at: 'PULSE' },
    ]);
  });

  it('gives RAMP the units of its slope times the Time_Unit', () => {
    expectCases([
      { rhs: 'RAMP(RATE,LAGT)', units: 'items' },
      { rhs: 'RAMP(RATE,LAGT)', units: 'items/week', at: 'RAMP' },
      { rhs: 'RAMP(RATE,RATE)', units: 'items', at: 'RAMP' },
      { rhs: 'RAMP(3,LAGT)', units: 'items' },
    ]);
  });

  it('gives SMOOTH, DELAY1 and DELAY3 the units of argument 1, and requires the Time_Unit for argument 2', () => {
    expectCases([
      { rhs: 'SMOOTH(INV.K,LAGT)', units: 'items' },
      { rhs: 'SMOOTH(INV.K,LAGT)', units: 'week', at: 'SMOOTH' },
      { rhs: 'SMOOTH(INV.K,CAP)', units: 'items', at: 'SMOOTH' },
      { rhs: 'DELAY3(IN.JK,LAGT)', units: 'items/week', head: 'R' },
      { rhs: 'DELAY1(IN.JK,3)', units: 'items/week', head: 'R' },
      { rhs: 'DELAY1(IN.JK,CAP)', units: 'items/week', head: 'R', at: 'DELAY1' },
      { rhs: 'DELAY3(IN.JK,LAGT)', units: 'items', head: 'R', at: 'DELAY3' },
    ]);
  });

  it('gives NOISE no units', () => {
    expectCases([
      { rhs: 'NOISE()', units: '1' },
      { rhs: 'NOISE()*INV.K', units: 'items' },
      { rhs: 'NOISE()', units: 'items', at: 'NOISE' },
    ]);
  });
});

describe('literals take the units that their position requires (criterion 6.5)', () => {
  it('accepts the six examples of the criterion', () => {
    expectCases([
      { rhs: 'INV.K+5', units: 'items' }, // the 5 has the units of Y
      { rhs: 'STEP(10,5)', units: 'items/week' }, // the 5 has the Time_Unit
      { rhs: 'TABLE(TB,INV.K,0,100,50)', units: '1' }, // the range literals have the units of X
      { rhs: '1000+STEP(200,5)', units: 'items' }, // the 1000 and the 200 have the declared units
      { rhs: 'STOCK0*(1+STEP(0.2,10))', units: 'items' }, // the 1 and the 0.2 are dimensionless, the 10 has the Time_Unit
      { rhs: 'INV.K*(0+1)', units: 'items' }, // the 0 and the 1 are dimensionless
    ]);
  });

  it('requires the declared units of the right side from a Literal_Expression', () => {
    expectCases([
      { rhs: '5', units: 'items' },
      { rhs: '-(2+3)', units: 'items/week' },
      { rhs: 'MIN(0,1)', units: 'week' },
      { rhs: 'STEP(200,10)', units: 'items' },
      { rhs: 'RAMP(2,10)', units: 'items' },
      { rhs: 'PULSE(5,10,2)', units: 'items/week' },
      { rhs: 'CLIP(1,2,INV.K,STOCK0)', units: 'week' }, // arguments 3 and 4 are outside the Literal_Expression
    ]);
  });

  it('gives a literal operand of * and / no units, and a product of literals is not a Literal_Expression', () => {
    expectCases([
      { rhs: '2*3', units: '1' },
      { rhs: '2*3', units: 'items', at: '2' },
      { rhs: 'INV.K*2', units: 'items' },
      { rhs: 'INV.K/2', units: 'items' },
      { rhs: '2/INV.K', units: 'items', at: '2' },
    ]);
  });

  it('gives a literal the units of its partner in a group, and requires the Time_Unit of a literal time argument', () => {
    expectCases([
      { rhs: 'MAX(0,INV.K)', units: 'items' },
      { rhs: 'MAX(0,INV.K)', units: 'week', at: 'MAX' },
      { rhs: '(INV.K+1)-2', units: 'items' },
      { rhs: 'SMOOTH(INV.K,4)', units: 'items' },
    ]);
  });
});

describe('Units_Declarations (criteria 6.1 and 6.2)', () => {
  it('reports a missing Units_Declaration on each type of Equation, at its Body, and on the SPEC Statement', () => {
    const cases: readonly [name: string, line: number, column: number, edit: (lines: string[]) => void][] = [
      ['C', 4, 3, (lines) => void (lines[3] = 'C CAP=4')],
      ['T', 7, 3, (lines) => void (lines[6] = 'T TB=0/1/2')],
      ['L', 8, 3, (lines) => void (lines[7] = 'L INV.K=INV.J+(DT)(IN.JK-OUT.JK)')],
      ['R', 10, 3, (lines) => void (lines[9] = 'R IN.KL=RATE')],
      ['A', 12, 3, (lines) => void (lines[11] = 'A COVER.K=INV.K/STOCK0')],
      ['N of a Computed_Constant', 6, 3, (lines) => void (lines[5] = 'N STOCK0=100')],
      ['SPEC', 2, 6, (lines) => void (lines[1] = 'SPEC DT=1/LENGTH=10/PRTPER=2/PLTPER=1')],
    ];
    for (const [name, line, column, change] of cases) {
      const found = unitDiagnostics(edit(change));
      expect(summary(found), name).toEqual([`${line}:${column}:U_MISSING`]);
    }
  });

  it('does not require a Units_Declaration on the N Equation of a Level or Rate, nor on PRINT and PLOT', () => {
    expect(unitDiagnostics(edit((lines) => void (lines[8] = 'N INV=STOCK0')))).toEqual([]);
    expect(unitDiagnostics(withLines('N IN=RATE'))).toEqual([]);
    expect(unitDiagnostics(edit((lines) => void (lines[12] = 'PRINT INV,IN,OUT (UNITS: bogus*units^3)')))).toEqual([]);
  });

  it('requires the SPEC Units_Declaration to be a single Unit_Name with exponent 1, and takes it as the Time_Unit', () => {
    const withSpecUnits = (units: string) => edit((lines) => void (lines[1] = `SPEC DT=1/LENGTH=10/PRTPER=2/PLTPER=1 (UNITS: ${units})`));
    for (const [units, written] of [['items/week', 'items*week^-1'], ['1', '1'], ['week^2', 'week^2'], ['Dimensionless', '1']] as const) {
      const found = unitDiagnostics(withSpecUnits(units));
      expect(summary(found), units).toEqual(['2:6:U_TIME_UNIT']);
      expect(found[0]?.message, units).toContain(`'${written}'`);
    }
    expect(modelOf(BASE_MODEL.join('\n')).timeUnit).toBe('week');
    expect(modelOf(withSpecUnits('Week')).timeUnit).toBe('week');
    expect(modelOf(withSpecUnits('week*day/day')).timeUnit).toBe('week');
  });

  it('reports an N Equation whose declaration differs from the L Equation, stating both units', () => {
    const found = unitDiagnostics(edit((lines) => void (lines[8] = 'N INV=STOCK0 (UNITS: items/week)')));
    expect(summary(found)).toEqual(['9:3:U_INITIAL_UNITS']);
    expect(found[0]?.message).toContain("'items'");
    expect(found[0]?.message).toContain("'items*week^-1'");
    const rate = unitDiagnostics(withLines('N IN=RATE (UNITS: items)'));
    expect(summary(rate)).toEqual([`${LINE + 1}:3:U_INITIAL_UNITS`]);
  });

  it('reports an N Equation whose right side differs from the declared units, at the right side', () => {
    const text = edit((lines) => void (lines[8] = 'N INV=RATE (UNITS: items)'));
    expect(summary(unitDiagnostics(text))).toEqual([`9:${columnIn(text, 9, 'RATE')}:U_MISMATCH`]);
    const rate = withLines('N IN=STOCK0');
    expect(summary(unitDiagnostics(rate))).toEqual([`${LINE + 1}:${columnIn(rate, LINE + 1, 'STOCK0')}:U_MISMATCH`]);
    const both = edit((lines) => void (lines[8] = 'N INV=RATE (UNITS: week)'));
    expect(unitDiagnostics(both).map((d) => d.code)).toEqual(['U_INITIAL_UNITS', 'U_MISMATCH']);
  });

  it('compares a Computed_Constant with its own declaration', () => {
    const text = edit((lines) => void (lines[5] = 'N STOCK0=RATE (UNITS: items)'));
    expect(summary(unitDiagnostics(text))).toEqual([`6:${columnIn(text, 6, 'RATE')}:U_MISMATCH`]);
  });
});

describe('reporting (criterion 6.6)', () => {
  it('reports one U_MISMATCH per Equation, at the leftmost mismatch', () => {
    for (const [rhs, at] of [
      ['MIN(INV.K,IN.JK)+MAX(RATE,LAGT)', 'MIN'],
      ['MAX(RATE,LAGT)+MIN(INV.K,IN.JK)', 'MAX'],
      ['(INV.K+IN.JK)*(RATE-LAGT)', '+'],
    ] as const) {
      const { text, line } = probe(rhs, 'items');
      expect(summary(unitDiagnostics(text)), rhs).toEqual([`${line}:${columnIn(text, line, at)}:U_MISMATCH`]);
    }
  });

  it('does not report a comparison that involves a sub-expression that already has a mismatch', () => {
    for (const rhs of ['MIN(INV.K+IN.JK,STOCK0)', '(INV.K+IN.JK)*2', 'SMOOTH(INV.K+IN.JK,LAGT)', 'SMOOTH(INV.K,CAP)+IN.JK']) {
      const { text, line } = probe(rhs, 'week');
      const found = unitDiagnostics(text);
      expect(found, rhs).toHaveLength(1);
      expect(found[0]?.line, rhs).toBe(line);
    }
  });

  it('still reports a mismatch next to an undefined Name, but not a comparison with it', () => {
    const next = probe('(INV.K+IN.JK)+MISSING.K', 'items');
    expect(summary(unitDiagnostics(next.text))).toEqual([`${next.line}:${columnIn(next.text, next.line, '+')}:U_MISMATCH`]);
    const beside = probe('MIN(MISSING.K,IN.JK)*(INV.K+LAGT)', 'items');
    expect(summary(unitDiagnostics(beside.text))).toEqual([`${beside.line}:${columnIn(beside.text, beside.line, '+')}:U_MISMATCH`]);
    for (const rhs of ['MISSING.K+INV.K', 'MISSING.K', 'MAX(MISSING.K,INV.K)']) {
      expect(unitDiagnostics(probe(rhs, 'week').text), rhs).toEqual([]);
    }
  });

  it('leaves out the comparison for a misused Name, and derives the arguments of a call with the wrong number of arguments', () => {
    expect(unitDiagnostics(probe('INV.J+IN.JK', 'week').text)).toEqual([]);
    expect(unitDiagnostics(probe('TB+INV.K', 'week').text)).toEqual([]);
    const miscounted = probe('MIN(INV.K+IN.JK)', 'week');
    expect(summary(unitDiagnostics(miscounted.text))).toEqual([`${miscounted.line}:${columnIn(miscounted.text, miscounted.line, '+')}:U_MISMATCH`]);
    expect(unitDiagnostics(probe('MIN(INV.K)', 'week').text)).toEqual([]);
  });

  it('does not check an Equation that references a Name without a Units_Declaration', () => {
    const text = withLines('C NOUNITS=5', 'A TOTAL.K=NOUNITS+INV.K (UNITS: week)', 'A OTHER.K=INV.K+IN.JK (UNITS: items)');
    expect(summary(unitDiagnostics(text))).toEqual([
      `${LINE + 1}:3:U_MISSING`,
      `${LINE + 3}:${columnIn(text, LINE + 3, '+')}:U_MISMATCH`,
    ]);
  });

  it('does not check an Equation that uses the Time_Unit in a model without one', () => {
    const wrong = 'A TIMED.K=DT (UNITS: items)';
    const smoothed = 'A SMOOTHED.K=SMOOTH(INV.K,LAGT) (UNITS: week)';
    const withSpec = (spec: string) =>
      edit((lines) => {
        lines[1] = spec;
        lines.push(wrong, smoothed);
      });
    const texts = {
      'no SPEC Statement': without(['SPEC'], wrong, smoothed),
      'two SPEC Statements': withLines('SPEC DT=1/LENGTH=5/PRTPER=1/PLTPER=1 (UNITS: week)', wrong, smoothed),
      'a SPEC Statement without units': withSpec('SPEC DT=1/LENGTH=10/PRTPER=2/PLTPER=1'),
      'a SPEC Statement with dimensionless units': withSpec('SPEC DT=1/LENGTH=10/PRTPER=2/PLTPER=1 (UNITS: 1)'),
    };
    for (const [name, text] of Object.entries(texts)) {
      expect(unitDiagnostics(text).filter((d) => d.code === 'U_MISMATCH'), name).toEqual([]);
    }
    expect(unitDiagnostics(texts['no SPEC Statement'])).toEqual([]);
  });

  it('checks the Equations that use no time in a model without a Time_Unit', () => {
    const text = without(['SPEC'], 'A PLAIN.K=INV.K+IN.JK (UNITS: items)');
    expect(unitDiagnostics(text).map((d) => d.code)).toEqual(['U_MISMATCH']);
  });
});

describe('the Checker returns the Diagnostics of requirements 4 to 6 together', () => {
  it('orders them by line, then column, then code', () => {
    const text = withLines(
      'A AA.K=BB.K (UNITS: 1)', // 15: a same-step cycle with the next line (requirement 5)
      'A BB.K=AA.K (UNITS: 1)', // 16
      'A UNDEF.K=MISSING.K (UNITS: 1)', // 17: an undefined Name (requirement 4)
      'C NOUNITS=3', // 18: no Units_Declaration (requirement 6)
      'A WRONG.K=INV.K+IN.JK (UNITS: items)', // 19: units that do not balance (requirement 6)
    );
    const result = checkText(text);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(summary(result.diagnostics)).toEqual([
      `${LINE + 1}:3:C_SIMULTANEOUS`,
      `${LINE + 3}:${columnIn(text, LINE + 3, 'MISSING')}:C_UNDEFINED`,
      `${LINE + 4}:3:U_MISSING`,
      `${LINE + 5}:${columnIn(text, LINE + 5, '+')}:U_MISMATCH`,
    ]);
  });

  it('returns no Checked_Model while a unit Diagnostic remains', () => {
    expect(checkText(probe('INV.K+IN.JK', 'items').text).ok).toBe(false);
    expect(checkText(probe('INV.K+STOCK0', 'items').text).ok).toBe(true);
  });
});

describe('unit derivation on large expressions', () => {
  it('derives deeply nested and very long expressions without recursion', () => {
    const nested = probe(`${'('.repeat(3000)}INV.K${')'.repeat(3000)}`, 'items');
    expect(unitDiagnostics(nested.text)).toEqual([]);

    const sum = probe(`${Array.from({ length: 4000 }, () => 'INV.K').join('+')}+IN.JK`, 'items');
    const lastPlus = (sum.text.split('\n')[sum.line - 1] ?? '').lastIndexOf('+') + 1;
    expect(summary(unitDiagnostics(sum.text))).toEqual([`${sum.line}:${lastPlus}:U_MISMATCH`]);
  });
});
