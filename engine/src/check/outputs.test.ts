import { describe, expect, it } from 'vitest';
import type { Diagnostic } from '../diagnostics.ts';
import { BASE_MODEL, checkText, edit, summary, withLines, without } from '../testing/base-model.testutil.ts';
import { check } from './check.ts';
import { parse } from '../parse/parse.ts';

const LINE = BASE_MODEL.length;
const PRINT_LINE = 13;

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

/** Auxiliaries V1 to Vn, so that a PLOT can name many distinct Variables. */
function variables(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `A V${index + 1}.K=COVER.K (UNITS: 1)`);
}

describe('SPEC Statements (requirement 4.5)', () => {
  it('reports a Model_Text without a SPEC Statement once, at line 1, column 1', () => {
    const found = allDiagnostics(without(['SPEC']));
    expect(summary(found)).toEqual(['1:1:C_SPEC_COUNT']);
    expect(found[0]?.message).toContain('none');
  });

  it('reports an empty Model_Text the same way', () => {
    const result = check({ ast: { statements: [] }, normalizedText: '' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(summary(result.diagnostics)).toEqual(['1:1:C_SPEC_COUNT']);
    const parsed = parse('');
    if (!parsed.ok) throw new Error('parse');
    expect(check(parsed).ok).toBe(false);
  });

  it('reports each SPEC Statement after the first, at its Body', () => {
    const second = withLines('SPEC DT=1/LENGTH=5/PRTPER=1/PLTPER=1 (UNITS: week)');
    const found = allDiagnostics(second);
    expect(summary(found)).toEqual([`${LINE + 1}:6:C_SPEC_COUNT`]);
    expect(found[0]?.message).toContain('line 2');

    const third = withLines('SPEC DT=1/LENGTH=5/PRTPER=1/PLTPER=1 (UNITS: week)', 'SPEC  DT=2/LENGTH=5/PRTPER=1/PLTPER=1 (UNITS: week)');
    expect(summary(allDiagnostics(third))).toEqual([`${LINE + 1}:6:C_SPEC_COUNT`, `${LINE + 2}:7:C_SPEC_COUNT`]);
  });

  it('accepts exactly one SPEC Statement wherever it stands', () => {
    const last = [...BASE_MODEL.filter((line) => !line.startsWith('SPEC')), BASE_MODEL[1] ?? ''].join('\n');
    expect(allDiagnostics(last)).toEqual([]);
  });
});

describe('PRINT Statements (requirement 4.6)', () => {
  it('reports a Name that is not a Variable, at the Name', () => {
    const text = edit((lines) => void (lines[PRINT_LINE - 1] = 'PRINT INV,FOO,RATE,STOCK0,TB'));
    const found = allDiagnostics(text);
    expect(summary(found)).toEqual(
      ['FOO', 'RATE', 'STOCK0', 'TB'].map((name) => `${PRINT_LINE}:${columnIn(text, PRINT_LINE, name)}:C_OUTPUT_NAME`),
    );
    expect(found.map((d) => d.message.match(/' is (.*)\.$/)?.[1])).toEqual([
      'not defined by any Equation',
      'a Given_Constant',
      'a Computed_Constant',
      'a Table',
    ]);
  });

  it('reports a Variable named a second time across the PRINT Statements and within one', () => {
    const across = withLines('PRINT COVER,INV');
    expect(summary(allDiagnostics(across))).toEqual([`${LINE + 1}:${columnIn(across, LINE + 1, 'INV')}:C_OUTPUT_DUPLICATE`]);
    const within = edit((lines) => void (lines[PRINT_LINE - 1] = 'PRINT IN,IN,IN'));
    // `PRINT IN,IN,IN`: the Names start in columns 7, 10 and 13.
    expect(summary(allDiagnostics(within))).toEqual([`${PRINT_LINE}:10:C_OUTPUT_DUPLICATE`, `${PRINT_LINE}:13:C_OUTPUT_DUPLICATE`]);
    expect(allDiagnostics(within)[0]?.message).toContain('line 13');
  });

  it('does not count a Name that is not a Variable as a duplicate', () => {
    const text = edit((lines) => void (lines[PRINT_LINE - 1] = 'PRINT FOO,FOO'));
    expect(allDiagnostics(text).map((d) => d.code)).toEqual(['C_OUTPUT_NAME', 'C_OUTPUT_NAME']);
  });

  it('accepts every Variable once across several PRINT Statements', () => {
    expect(allDiagnostics(withLines('PRINT COVER'))).toEqual([]);
  });
});

describe('PLOT Statements (requirement 4.6)', () => {
  const plot = (...entries: string[]): string => withLines(`PLOT ${entries.join('')}`);

  it('reports a Name that is not a Variable, at the Name', () => {
    const text = plot('FOO=F,RATE=R');
    expect(summary(allDiagnostics(text))).toEqual([
      `${LINE + 1}:6:C_OUTPUT_NAME`,
      `${LINE + 1}:${columnIn(text, LINE + 1, 'RATE')}:C_OUTPUT_NAME`,
    ]);
  });

  it('reports a Variable named twice in one PLOT, but not in different PLOT Statements', () => {
    const twice = plot('INV=I,INV=J');
    expect(summary(allDiagnostics(twice))).toEqual([`${LINE + 1}:${columnIn(twice, LINE + 1, 'INV', 2)}:C_OUTPUT_DUPLICATE`]);
    expect(allDiagnostics(plot('INV=I'))).toEqual([]);
    const groups = plot('INV=I/INV=J');
    expect(summary(allDiagnostics(groups))).toEqual([`${LINE + 1}:${columnIn(groups, LINE + 1, 'INV', 2)}:C_OUTPUT_DUPLICATE`]);
  });

  it('reports a plot symbol that an earlier entry of the same PLOT uses, at the symbol', () => {
    // `PLOT INV=I,IN=I,OUT=I`: the symbols are in columns 10, 15 and 21.
    const text = plot('INV=I,IN=I,OUT=I');
    expect(summary(allDiagnostics(text))).toEqual([`${LINE + 1}:15:C_PLOT_SYMBOL`, `${LINE + 1}:21:C_PLOT_SYMBOL`]);
    const groups = plot('INV=I/IN=I');
    expect(allDiagnostics(groups).map((d) => d.code)).toEqual(['C_PLOT_SYMBOL']);
    expect(allDiagnostics(plot('INV=I,IN=N(0,1)')).filter((d) => d.code === 'C_PLOT_SYMBOL')).toEqual([]);
  });

  it('reports a scale whose LOW is not less than its HIGH, at the scale', () => {
    for (const scale of ['(5,5)', '(10,0)', '(-0,0)', '(0,0)']) {
      const text = plot(`INV=I${scale}`);
      expect(summary(allDiagnostics(text)), scale).toEqual([`${LINE + 1}:${columnIn(text, LINE + 1, '(', 1)}:C_PLOT_SCALE`]);
    }
    const second = plot('INV=I(0,1)/IN=N(3,2)');
    expect(summary(allDiagnostics(second))).toEqual([`${LINE + 1}:${columnIn(second, LINE + 1, '(', 2)}:C_PLOT_SCALE`]);
    for (const scale of ['(0,1)', '(-5,-1)', '(-1,-0)', '(0,1E21)']) {
      expect(allDiagnostics(plot(`INV=I${scale}`)), scale).toEqual([]);
    }
  });

  it('accepts ten entries, and reports the eleventh once, stating the count and the limit', () => {
    const eleven = Array.from({ length: 11 }, (_, index) => `V${index + 1}=${String.fromCharCode(65 + index)}`);
    const ten = [...BASE_MODEL, ...variables(10), `PLOT ${eleven.slice(0, 10).join(',')}`].join('\n');
    expect(allDiagnostics(ten)).toEqual([]);

    const text = [...BASE_MODEL, ...variables(12), `PLOT ${eleven.join(',')}`].join('\n');
    const line = BASE_MODEL.length + 12 + 1;
    const found = allDiagnostics(text);
    expect(summary(found)).toEqual([`${line}:${columnIn(text, line, 'V11')}:C_PLOT_ENTRIES`]);
    expect(found[0]?.message).toContain('10');
    expect(found[0]?.message).toContain('11');
  });

  it('counts entries across Scale_Groups and reports once, at the eleventh, for any larger count', () => {
    const entries = (from: number, to: number): string =>
      Array.from({ length: to - from + 1 }, (_, index) => `V${from + index}=${String.fromCharCode(64 + from + index)}`).join(',');
    const text = [...BASE_MODEL, ...variables(12), `PLOT ${entries(1, 6)}(0,1)/${entries(7, 12)}`].join('\n');
    const line = BASE_MODEL.length + 12 + 1;
    const found = allDiagnostics(text);
    expect(summary(found)).toEqual([`${line}:${columnIn(text, line, 'V11')}:C_PLOT_ENTRIES`]);
    expect(found[0]?.message).toContain('12');
  });
});

describe('Diagnostics of passes 2 to 4 together (requirement 4.11)', () => {
  it('returns every Diagnostic in one call, sorted by line, then column', () => {
    const text = edit((lines) => {
      lines[1] = 'SPEC DT=1/LENGTH=10/PRTPER=2/PLTPER=1 (UNITS: week)';
      lines[8] = 'N INV=MISSING (UNITS: items)';
      lines[12] = 'PRINT FOO';
      lines.push('A PROBE.K=INV.J (UNITS: items)', 'SPEC DT=1/LENGTH=5/PRTPER=1/PLTPER=1 (UNITS: week)');
    });
    expect(summary(allDiagnostics(text))).toEqual([
      '9:7:C_UNDEFINED',
      '13:7:C_OUTPUT_NAME',
      `${LINE + 1}:${columnIn(text, LINE + 1, 'INV.J')}:C_SUBSCRIPT`,
      `${LINE + 2}:6:C_SPEC_COUNT`,
    ]);
  });
});
