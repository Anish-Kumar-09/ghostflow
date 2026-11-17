import { describe, expect, it } from 'vitest';
import type { Subscript } from '../ast.ts';
import type { Diagnostic } from '../diagnostics.ts';
import { BASE_MODEL, checkText, edit, summary, withLines, without } from '../testing/base-model.testutil.ts';
import { TABLE_1 } from './references.ts';

const LINE = BASE_MODEL.length;

function allDiagnostics(text: string): readonly Diagnostic[] {
  const result = checkText(text);
  return result.ok ? [] : result.diagnostics;
}

/** The 1-based column of the `occurrence`-th `needle` in line `line` of `text`. */
function columnIn(text: string, line: number, needle: string, occurrence = 1): number {
  const lineText = text.split('\n')[line - 1] ?? '';
  let index = -1;
  for (let count = 0; count < occurrence; count += 1) index = lineText.indexOf(needle, index + 1);
  if (index === -1) throw new Error(`${needle} is not in line ${line}: ${lineText}`);
  return index + 1;
}

describe('Table 1 (requirements 4.2 and 4.3)', () => {
  type Kind = 'level' | 'auxiliary' | 'rate' | 'given' | 'computed' | 'table' | 'DT' | 'TIME';
  type Row = 'L' | 'A' | 'R' | 'N of a Level' | 'N of a Rate' | 'N of a Computed_Constant';

  /** The permitted Time_Subscript for each type of Equation and Kind, written out from Table 1; 'X' is not permitted. */
  const PERMITTED: Record<Row, Record<Kind, Subscript | null | 'X'>> = {
    L: { level: 'J', auxiliary: 'X', rate: 'JK', given: 'X', computed: 'X', table: 'X', DT: null, TIME: 'X' },
    A: { level: 'K', auxiliary: 'K', rate: 'JK', given: null, computed: null, table: null, DT: null, TIME: 'K' },
    R: { level: 'K', auxiliary: 'K', rate: 'JK', given: null, computed: null, table: null, DT: null, TIME: 'K' },
    'N of a Level': { level: null, auxiliary: null, rate: null, given: null, computed: null, table: null, DT: null, TIME: 'X' },
    'N of a Rate': { level: null, auxiliary: null, rate: null, given: null, computed: null, table: null, DT: null, TIME: 'X' },
    'N of a Computed_Constant': { level: 'X', auxiliary: 'X', rate: 'X', given: null, computed: null, table: null, DT: null, TIME: 'X' },
  };

  const NAMES: Record<Kind, string> = {
    level: 'INV',
    auxiliary: 'COVER',
    rate: 'IN',
    given: 'RATE',
    computed: 'STOCK0',
    table: 'TB',
    DT: 'DT',
    TIME: 'TIME',
  };
  const SUBSCRIPTS: readonly (Subscript | null)[] = [null, 'J', 'K', 'JK', 'KL'];

  /** A model with one probe reference in an Equation of the given type. Returns the text and the probe position. */
  function probe(row: Row, kind: Kind, subscript: Subscript | null) {
    const name = row === 'L' && kind === 'level' ? 'PROBE' : NAMES[kind];
    const reference = subscript === null ? name : `${name}.${subscript}`;
    const [open, close] = kind === 'table' ? ['TABHL(', ',RATE,0,2,1)'] : ['', ''];
    const units = ' (UNITS: items)';
    let prefix: string;
    let line: number;
    let text: string;
    switch (row) {
      case 'L':
        prefix = `L PROBE.K=PROBE.J+(DT)(IN.JK)+${open}`;
        text = withLines(`${prefix}${reference}${close}${units}`);
        line = LINE + 1;
        break;
      case 'A':
      case 'R':
        prefix = row === 'A' ? `A PROBE.K=${open}` : `R PROBE.KL=${open}`;
        text = withLines(`${prefix}${reference}${close}${units}`);
        line = LINE + 1;
        break;
      case 'N of a Level':
        prefix = `N INV=${open}`;
        text = edit((lines) => void (lines[8] = `${prefix}${reference}${close}${units}`));
        line = 9;
        break;
      case 'N of a Rate':
        prefix = `N IN=${open}`;
        text = withLines(`${prefix}${reference}${close}${units}`);
        line = LINE + 1;
        break;
      case 'N of a Computed_Constant':
        prefix = `N STOCK0=${open}`;
        text = edit((lines) => void (lines[5] = `${prefix}${reference}${close}${units}`));
        line = 6;
        break;
    }
    return { text, line, column: prefix.length + 1 };
  }

  it.each(Object.keys(PERMITTED) as Row[])('gives the Table 1 verdict for every Kind and Time_Subscript in %s', (row) => {
    for (const kind of Object.keys(NAMES) as Kind[]) {
      for (const subscript of SUBSCRIPTS) {
        const { text, line, column } = probe(row, kind, subscript);
        const found = allDiagnostics(text)
          .filter((d) => d.line === line && d.column === column)
          .filter((d) => d.code === 'C_SUBSCRIPT' || d.code === 'C_KIND' || d.code === 'C_UNDEFINED')
          .map((d) => d.code);
        const permitted = PERMITTED[row][kind];
        const expected = permitted === 'X' ? ['C_KIND'] : permitted === subscript ? [] : ['C_SUBSCRIPT'];
        expect(found, `${row}: ${kind} written ${subscript ?? 'without a subscript'}`).toEqual(expected);
      }
    }
  });

  it('is the table that the Checker applies', () => {
    expect(TABLE_1.L).toEqual({ level: 'J', rate: 'JK', dt: null });
    expect(TABLE_1.AR.time).toBe('K');
    expect(TABLE_1.NC.level).toBeUndefined();
  });

  it('permits another Level in an L Equation never, and the defined Level only with .J', () => {
    const text = withLines('L PROBE.K=PROBE.J+(DT)(IN.JK)+INV.J (UNITS: items)');
    const found = allDiagnostics(text).filter((d) => d.code === 'C_KIND');
    expect(found).toHaveLength(1);
    expect(found[0]?.column).toBe(columnIn(text, LINE + 1, 'INV.J'));
    expect(found[0]?.message).toContain("'PROBE'");
  });

  it('permits a Table Name only as the first argument of TABLE or TABHL, written without a Time_Subscript', () => {
    const column = (text: string, needle: string): number => columnIn(text, LINE + 1, needle);
    const direct = withLines('A PROBE.K=TB+1 (UNITS: 1)');
    expect(summary(allDiagnostics(direct).filter((d) => d.code === 'C_KIND'))).toEqual([`${LINE + 1}:${column(direct, 'TB')}:C_KIND`]);
    const second = withLines('A PROBE.K=TABHL(COVER.K,TB,0,2,1) (UNITS: 1)');
    expect(summary(allDiagnostics(second).filter((d) => d.code === 'C_KIND'))).toEqual([`${LINE + 1}:${column(second, 'TB')}:C_KIND`]);
    const subscripted = withLines('A PROBE.K=TABLE(TB.K,COVER.K,0,2,1) (UNITS: 1)');
    expect(summary(allDiagnostics(subscripted).filter((d) => d.code === 'C_SUBSCRIPT'))).toEqual([`${LINE + 1}:${column(subscripted, 'TB.K')}:C_SUBSCRIPT`]);
    const fine = withLines('A PROBE.K=TABLE(TB,COVER.K,0,2,1) (UNITS: 1)');
    expect(allDiagnostics(fine).filter((d) => d.code === 'C_KIND' || d.code === 'C_SUBSCRIPT')).toEqual([]);
  });

  it('states the permitted form, or that the Kind is not permitted', () => {
    const wrong = allDiagnostics(withLines('A PROBE.K=INV.J (UNITS: items)')).find((d) => d.code === 'C_SUBSCRIPT');
    expect(wrong?.message).toContain("'INV.K'");
    expect(wrong?.message).toContain("'INV.J'");
    const none = allDiagnostics(withLines('A PROBE.K=RATE.K (UNITS: items/week)')).find((d) => d.code === 'C_SUBSCRIPT');
    expect(none?.message).toContain("'RATE'");
    expect(none?.message).toContain('without a Time_Subscript');
    const kind = allDiagnostics(withLines('N EXTRA=INV (UNITS: items)')).find((d) => d.code === 'C_KIND');
    expect(kind?.message).toContain('not permitted');
    expect(kind?.message).toContain('Computed_Constant');
  });
});

describe('undefined Names (requirement 4.2)', () => {
  it('reports a reference to a Name that no Equation defines, at the reference', () => {
    const text = withLines('A PROBE.K=FOO.K (UNITS: 1)');
    expect(summary(allDiagnostics(text))).toEqual([`${LINE + 1}:11:C_UNDEFINED`]);
    expect(allDiagnostics(text)[0]?.message).toContain("'FOO'");
  });

  it('finds undefined Names nested in calls, parentheses and implicit multiplications, with their own columns', () => {
    const nested = withLines('A PROBE.K=MIN(COVER.K,UNDEF) (UNITS: 1)');
    expect(summary(allDiagnostics(nested))).toEqual([`${LINE + 1}:${columnIn(nested, LINE + 1, 'UNDEF')}:C_UNDEFINED`]);
    const implicit = withLines('A PROBE.K=(COVER.K)(FOO) (UNITS: 1)');
    expect(summary(allDiagnostics(implicit))).toEqual([`${LINE + 1}:${columnIn(implicit, LINE + 1, 'FOO')}:C_UNDEFINED`]);
    expect(columnIn(implicit, LINE + 1, 'FOO')).toBe(21);
    const several = withLines('A PROBE.K=ONE*(TWO+THREE) (UNITS: 1)');
    expect(allDiagnostics(several).map((d) => d.column)).toEqual([11, 16, 20]);
  });

  it('reports LENGTH and the Built_In names written without a call as undefined, and accepts DT and TIME', () => {
    expect(summary(allDiagnostics(withLines('A PROBE.K=LENGTH (UNITS: week)')))).toEqual([`${LINE + 1}:11:C_UNDEFINED`]);
    expect(summary(allDiagnostics(withLines('A PROBE.K=MIN+1 (UNITS: 1)')))).toEqual([`${LINE + 1}:11:C_UNDEFINED`]);
    expect(allDiagnostics(withLines('A PROBE.K=DT+TIME.K (UNITS: week)'))).toEqual([]);
  });

  it('checks the right side of an N Equation of a Computed_Constant and of a Level', () => {
    expect(summary(allDiagnostics(withLines('N EXTRA=MISSING (UNITS: week)')))).toEqual([`${LINE + 1}:9:C_UNDEFINED`]);
    const level = edit((lines) => void (lines[8] = 'N INV=MISSING (UNITS: items)'));
    expect(summary(allDiagnostics(level))).toEqual(['9:7:C_UNDEFINED']);
  });

  it('leaves out of every check an Equation that criterion 4.1 reports', () => {
    expect(summary(allDiagnostics(withLines('R IN.KL=UNDEFINED+INV.J (UNITS: items/week)')))).toEqual([`${LINE + 1}:3:C_DUPLICATE`]);
    expect(summary(allDiagnostics(withLines('N COVER=UNDEFINED (UNITS: 1)')))).toEqual([`${LINE + 1}:3:C_INITIAL_NOT_ALLOWED`]);
    expect(summary(allDiagnostics(withLines('N INV=UNDEFINED (UNITS: items)')))).toEqual([`${LINE + 1}:3:C_INITIAL_DUPLICATE`]);
    expect(summary(allDiagnostics(withLines('L INV.K=UNDEFINED (UNITS: items)')))).toEqual([`${LINE + 1}:3:C_DUPLICATE`]);
  });
});

describe('Level form 1L (requirement 4.4)', () => {
  const level = (rhs: string): string =>
    edit((lines) => {
      lines[7] = `L INV.K=${rhs} (UNITS: items)`;
      lines.push('L LV2.K=LV2.J+(DT)(IN.JK) (UNITS: items)', 'N LV2=0 (UNITS: items)');
    });
  const formDiagnostics = (rhs: string): readonly Diagnostic[] =>
    allDiagnostics(level(rhs)).filter((d) => d.code === 'C_LEVEL_FORM');

  it('accepts both forms, a leading sign, one term or several, and a Rate used twice', () => {
    for (const rhs of [
      'INV.J+(DT)(IN.JK-OUT.JK)',
      'INV.J+DT*(IN.JK-OUT.JK)',
      'INV.J+(DT)(IN.JK)',
      'INV.J+DT*(OUT.JK)',
      'INV.J+(DT)(-IN.JK+OUT.JK)',
      'INV.J+(DT)(+IN.JK)',
      'INV.J+DT*(-OUT.JK-IN.JK+OUT.JK)',
      'INV.J+(DT)(IN.JK+IN.JK)',
    ]) {
      expect(formDiagnostics(rhs), rhs).toEqual([]);
    }
  });

  it('rejects another Level, missing or misplaced parentheses, and a term that is not a Rate reference', () => {
    const bad = [
      'LV2.J+(DT)(IN.JK)', // another Level
      'INV.K+(DT)(IN.JK)', // a Level with the wrong subscript
      'INV.J+DT*IN.JK', // no parentheses around S
      'INV.J+(DT)*(IN.JK)', // DT in parentheses and an explicit `*`
      'INV.J+(IN.JK)(DT)', // factors swapped
      'INV.J+(DT)(COVER.JK)', // an Auxiliary
      'INV.J+(DT)(LV2.JK)', // a Level
      'INV.J+(DT)(RATE.JK)', // a Given_Constant
      'INV.J+(DT)(IN.K)', // a Rate with the wrong subscript
      'INV.J+(DT)(IN)', // a Rate without a subscript
      'INV.J+(DT)(IN.JK--OUT.JK)', // a sign on a later term
      'INV.J+(DT)(--IN.JK)', // two signs on the first term
      'INV.J+(DT)((IN.JK))', // parentheses inside S
      'INV.J+(DT)(-(IN.JK))',
      'INV.J+(DT)(2*IN.JK)',
      'INV.J+(DT)(IN.JK*2)',
      'INV.J+(DT)(DT.JK)',
      '(DT)(IN.JK)+INV.J', // terms swapped
      'INV.J-(DT)(IN.JK)', // minus instead of plus
      'INV.J+(DT)(IN.JK)+0', // a further term
      '(INV.J)+(DT)(IN.JK)', // parentheses around the Level
      'INV.J+2*(IN.JK)',
      'INV.J',
      '5',
      'MIN(INV.J,IN.JK)',
    ];
    for (const rhs of bad) {
      expect(summary(formDiagnostics(rhs)), rhs).toEqual([`8:9:C_LEVEL_FORM`]);
    }
  });

  it('reports at the right side and states the required form', () => {
    const found = formDiagnostics('INV.J+DT*IN.JK');
    expect(found[0]?.line).toBe(8);
    expect(found[0]?.column).toBe(columnIn(level('INV.J+DT*IN.JK'), 8, 'INV.J+DT*IN.JK'));
    expect(found[0]?.message).toContain('INV.J+(DT)(S)');
    expect(found[0]?.message).toContain('INV.J+DT*(S)');
    expect(found[0]?.message).toContain('form 1L');
  });

  it('leaves a Name that no Equation defines to C_UNDEFINED', () => {
    const text = level('INV.J+(DT)(IN.JK+MISSING.JK)');
    expect(allDiagnostics(text).filter((d) => d.code === 'C_LEVEL_FORM')).toEqual([]);
    expect(allDiagnostics(text).filter((d) => d.code === 'C_UNDEFINED')).toHaveLength(1);
  });

  it('reports a Level without an N Equation at its L Equation', () => {
    const found = allDiagnostics(without(['N INV=']));
    expect(summary(found)).toEqual(['8:3:C_LEVEL_INITIAL']);
    expect(found[0]?.message).toContain("'INV'");
  });

  it('does not check a duplicate L Equation, which criterion 4.1 reports', () => {
    expect(summary(allDiagnostics(withLines('L INV.K=5 (UNITS: items)')))).toEqual([`${LINE + 1}:3:C_DUPLICATE`]);
  });
});
