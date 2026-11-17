import { describe, expect, it } from 'vitest';
import type { Ast, ParseResult, Statement } from '../ast.ts';
import type { Diagnostic } from '../diagnostics.ts';
import { deepEqual } from '../testing/deep-equal.testutil.ts';
import { parse, pickDiagnostic } from './parse.ts';

function ast(text: string): Ast {
  const result = parse(text);
  if (!result.ok) throw new Error(`expected an AST for ${JSON.stringify(text)}: ${JSON.stringify(result.diagnostics)}`);
  return result.ast;
}

function diagnostics(text: string): readonly Diagnostic[] {
  const result: ParseResult = parse(text);
  if (result.ok) throw new Error(`expected Diagnostics for ${JSON.stringify(text)}`);
  return result.diagnostics;
}

/** The only Diagnostic of a text with one malformed Statement. */
function single(text: string): Diagnostic {
  const found = diagnostics(text);
  expect(found, text).toHaveLength(1);
  const [first] = found;
  if (first === undefined) throw new Error('unreachable');
  return first;
}

function statement(text: string, index = 0): Statement {
  const found = ast(text).statements[index];
  if (found === undefined) throw new Error(`no Statement ${index} in ${JSON.stringify(text)}`);
  return found;
}

const MODEL = [
  '*WORKFORCE TEST',
  'NOTE a note',
  'SPEC DT=1/LENGTH=10/PRTPER=2/PLTPER=1 (UNITS: week)',
  'L INV.K=INV.J+(DT)(IN.JK-OUT.JK) (UNITS: items)',
  'N INV=100 (UNITS: items)',
  'R IN.KL=5 (UNITS: items/week)',
  'R OUT.KL=MIN(INV.K/DT,4) (UNITS: items/week)',
  'C GAIN=2 (UNITS: 1)',
  'T TB=0/1/2 (UNITS: 1)',
  'PRINT INV,IN',
  'PLOT INV=I(0,200)/IN=N,OUT=O',
  '',
].join('\n');

describe('parse: a whole model (requirements 3.1, 2.1)', () => {
  it('returns every Statement in source order with its line and the Normalized_Model_Text', () => {
    const result = parse(MODEL);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.normalizedText).toBe(MODEL);
    expect(result.ast.statements.map((s) => `${s.line}:${s.kind}`)).toEqual([
      '1:*',
      '2:NOTE',
      '3:SPEC',
      '4:L',
      '5:N',
      '6:R',
      '7:R',
      '8:C',
      '9:T',
      '10:PRINT',
      '11:PLOT',
    ]);
  });

  it('stores titles, notes, Comments and Units_Declarations as the requirements say', () => {
    expect(statement(MODEL, 0)).toEqual({ kind: '*', line: 1, text: 'WORKFORCE TEST' });
    expect(statement(MODEL, 1)).toEqual({ kind: 'NOTE', line: 2, text: 'a note' });
    expect(statement(MODEL, 2)).toMatchObject({
      kind: 'SPEC',
      dt: 1,
      length: 10,
      prtper: 2,
      pltper: 1,
      bodyPos: { line: 3, column: 6 },
      comment: { text: '(UNITS: week)', units: { text: 'week', raw: '(UNITS: week)', pos: { line: 3, column: 39 } } },
    });
    expect(statement(MODEL, 4)).toMatchObject({
      kind: 'N',
      name: 'INV',
      comment: { text: '(UNITS: items)', units: { text: 'items' } },
    });
    expect(statement(MODEL, 8)).toMatchObject({ kind: 'T', name: 'TB', values: [0, 1, 2] });
    expect(statement(MODEL, 7)).toMatchObject({ kind: 'C', name: 'GAIN', value: 2 });
  });

  it('records the Source_Position of every expression node, PRINT Name and PLOT scale', () => {
    // `L INV.K=INV.J+(DT)(IN.JK-OUT.JK)`: the Body starts in column 3, the right side in column 9.
    expect(statement(MODEL, 3)).toMatchObject({
      kind: 'L',
      line: 4,
      bodyPos: { line: 4, column: 3 },
      rhs: {
        kind: 'binary',
        op: '+',
        pos: { line: 4, column: 9 },
        opPos: { line: 4, column: 14 },
        left: { kind: 'ref', name: 'INV', subscript: 'J', pos: { line: 4, column: 9 } },
        right: {
          kind: 'binary',
          implicit: true,
          pos: { line: 4, column: 15 },
          opPos: { line: 4, column: 19 },
          left: { kind: 'paren', pos: { line: 4, column: 15 } },
          right: { kind: 'paren', pos: { line: 4, column: 19 } },
        },
      },
    });
    expect(statement(MODEL, 9)).toMatchObject({
      kind: 'PRINT',
      names: [
        { name: 'INV', pos: { line: 10, column: 7 } },
        { name: 'IN', pos: { line: 10, column: 11 } },
      ],
    });
    expect(statement(MODEL, 10)).toMatchObject({
      kind: 'PLOT',
      groups: [
        { scale: { pos: { line: 11, column: 11 }, low: 0, high: 200 }, entries: [{ name: 'INV', symbol: 'I' }] },
        { scale: null, entries: [{ name: 'IN', symbol: 'N' }, { name: 'OUT', symbol: 'O' }] },
      ],
    });
  });

  it('trims blanks from Comments, notes and titles and keeps everything else', () => {
    expect(statement('C X=1   a comment   ')).toMatchObject({ comment: { text: 'a comment', units: null } });
    expect(statement('NOTE\t  spaced note \t')).toEqual({ kind: 'NOTE', line: 1, text: 'spaced note' });
    expect(statement('*  spaced title  ')).toEqual({ kind: '*', line: 1, text: 'spaced title' });
    expect(statement('C X=1')).toMatchObject({ comment: { text: '', units: null } });
    expect(statement('NOTE')).toEqual({ kind: 'NOTE', line: 1, text: '' });
    expect(statement('*')).toEqual({ kind: '*', line: 1, text: '' });
  });

  it('gives the same AST for the `,` and the `/` form of SPEC', () => {
    const slash = ast('SPEC DT=0.25/LENGTH=100/PRTPER=5/PLTPER=1');
    const comma = ast('SPEC DT=0.25,LENGTH=100,PRTPER=5,PLTPER=1');
    expect(deepEqual(slash, comma)).toBe(true);
  });

  it('keeps Units_Declarations in PRINT and PLOT Comments in the AST', () => {
    expect(statement('PRINT A (UNITS: items)')).toMatchObject({ comment: { units: { text: 'items' } } });
    expect(statement('PLOT A=B (UNITS: items)')).toMatchObject({ comment: { units: { text: 'items' } } });
  });
});

describe('parse: line endings and the byte-order mark (requirement 2.1)', () => {
  it('reads a leading byte-order mark and mixed line endings, with or without a final one', () => {
    const text = '\uFEFF*T\r\nNOTE n\nC X=1\r\nC Y=2';
    const result = parse(text);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.normalizedText).toBe('*T\nNOTE n\nC X=1\nC Y=2');
    expect(result.ast.statements.map((s) => `${s.line}:${s.kind}`)).toEqual(['1:*', '2:NOTE', '3:C', '4:C']);
    expect(deepEqual(ast('C X=1\r\n'), ast('C X=1\n'))).toBe(true);
    expect(deepEqual(ast('C X=1\n'), ast('C X=1'))).toBe(true);
  });

  it('gives the same Diagnostics with and without a byte-order mark, counting columns from the first character', () => {
    expect(diagnostics('\uFEFFFOO X')).toEqual(diagnostics('FOO X'));
    expect(single('\uFEFF C X=1')).toMatchObject({ line: 1, column: 2, code: 'P_LEADING_BLANK' });
  });

  it('counts blank and empty lines in line numbers and creates no Statement for them', () => {
    const text = '\n  \n\t\nC X=1\n\nFOO X';
    expect(statement('\n  \n\t\nC X=1', 0)).toMatchObject({ kind: 'C', line: 4 });
    expect(diagnostics(text)).toMatchObject([{ line: 6, column: 1, code: 'P_UNKNOWN_KEYWORD' }]);
  });

  it('gives an empty AST for a text without Statements', () => {
    for (const text of ['', '\n\n', '   \n\t\n', '\uFEFF', '\r\n\r\n']) {
      expect(parse(text)).toEqual({ ok: true, ast: { statements: [] }, normalizedText: text === '\uFEFF' ? '' : text.replaceAll('\r\n', '\n') });
    }
  });

  it('keeps the first \\r of \\r\\r\\n in the line, where a Body reports it', () => {
    expect(diagnostics('C X=1\r\r\nC Y=2')).toMatchObject([{ line: 1, column: 6, code: 'P_BAD_CHARACTER' }]);
    expect(ast('C X=1 note\r\r\nC Y=2').statements[0]).toMatchObject({ comment: { text: 'note\r' } });
  });
});

describe('parse: one Diagnostic per Malformed_Statement (requirement 3.2)', () => {
  it('reports exactly one Diagnostic for each of many malformed Statements, in line order, and no AST', () => {
    const text = [
      'A Y.K=FOO(1)+2X (UNITS: ((', // 1: unknown function, form error and units defect
      ' C X=1', // 2: leading blank
      'C X=5,6 (UNITS: a) (UNITS: b)', // 3: form error and a second Units_Declaration
      'T TB=5', // 4: Body ends early
      'FOO bar', // 5: not a Keyword
      'SPEC', // 6: no Body
      'PLOT A=B#C (UNITS: ((', // 7: bad character and units defect
      '*T1', // 8: the first title
      '*T2', // 9: a second title
    ].join('\n');
    const result = parse(text);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect('ast' in result).toBe(false);
    expect(result.diagnostics.map((d) => `${d.line}:${d.column}:${d.code}`)).toEqual([
      '1:7:P_UNKNOWN_FUNCTION',
      '2:2:P_LEADING_BLANK',
      '3:6:P_BODY_FORM',
      '4:7:P_BODY_FORM',
      '5:1:P_UNKNOWN_KEYWORD',
      '6:1:P_MISSING_BODY',
      '7:9:P_BAD_CHARACTER',
      '9:1:P_SECOND_TITLE',
    ]);
  });

  it('gives a Body without its form the Diagnostic before a later unknown function or units defect', () => {
    expect(single('A Y.K=2X+FOO(1) (UNITS: ((')).toMatchObject({ column: 8, code: 'P_BODY_FORM' });
    expect(single('A Y.K=1+ (UNITS: ((')).toMatchObject({ column: 9, code: 'P_BODY_FORM' });
  });

  it('gives the unknown function the Diagnostic when it comes before the form error', () => {
    expect(single('A Y.K=FOO(1)+2X')).toMatchObject({ column: 7, code: 'P_UNKNOWN_FUNCTION' });
    expect(single('A Y.K=FOO(')).toMatchObject({ column: 7, code: 'P_UNKNOWN_FUNCTION' });
  });

  it('gives a character outside the Body alphabet the Diagnostic over every other defect of the Statement', () => {
    expect(single('A Y.K=FOO(1)+2X# (UNITS: ((')).toMatchObject({ column: 16, code: 'P_BAD_CHARACTER' });
    expect(single('C X=5,6$ (UNITS: a) (UNITS: b)')).toMatchObject({ column: 8, code: 'P_BAD_CHARACTER' });
  });

  it('reports a units defect only when the Body is fine', () => {
    expect(single('C X=1 (UNITS: ((')).toMatchObject({ column: 7, code: 'P_UNITS_FORM' });
    expect(single('C X=1 (UNITS: a) (UNITS: b)')).toMatchObject({ column: 18, code: 'P_SECOND_UNITS' });
  });

  it('does not return an AST when an unknown function is the only defect', () => {
    const result = parse('A Y.K=FOO(1)');
    expect(result.ok).toBe(false);
    expect(single('A Y.K=FOO(1)').code).toBe('P_UNKNOWN_FUNCTION');
  });

  it('reports a second title Statement and keeps the first', () => {
    expect(single('*A\n*B')).toMatchObject({ line: 2, column: 1, code: 'P_SECOND_TITLE' });
    expect(ast('*A\nNOTE n').statements[0]).toEqual({ kind: '*', line: 1, text: 'A' });
    expect(diagnostics('*A\n*B\n*C').map((d) => d.line)).toEqual([2, 3]);
  });

  it('does not count a title with a leading blank as the first title', () => {
    expect(diagnostics(' *A\n*B')).toMatchObject([{ line: 1, code: 'P_LEADING_BLANK' }]);
  });
});

describe('pickDiagnostic (requirement 3.2)', () => {
  const at = (column: number, code: Diagnostic['code']): Diagnostic => ({ line: 1, column, code, message: code });

  it('takes the lowest column', () => {
    expect(pickDiagnostic([at(9, 'P_BODY_FORM'), at(4, 'P_UNKNOWN_FUNCTION'), at(20, 'P_UNITS_FORM')]).column).toBe(4);
  });

  it('puts a Body without its form before an unknown function at equal columns, in either order', () => {
    expect(pickDiagnostic([at(5, 'P_UNKNOWN_FUNCTION'), at(5, 'P_BODY_FORM')]).code).toBe('P_BODY_FORM');
    expect(pickDiagnostic([at(5, 'P_BODY_FORM'), at(5, 'P_UNKNOWN_FUNCTION')]).code).toBe('P_BODY_FORM');
  });

  it('keeps the first of equal candidates and rejects an empty list', () => {
    expect(pickDiagnostic([at(5, 'P_UNITS_FORM'), at(5, 'P_SECOND_UNITS')]).code).toBe('P_UNITS_FORM');
    expect(() => pickDiagnostic([])).toThrow(RangeError);
  });
});

/** Texts with exactly one malformed Statement, grouped by the defect that they report. */
const samples: Record<string, string[]> = {
  P_LEADING_BLANK: [' C X=1', '   NOTE x', '\t*T'],
  P_UNKNOWN_KEYWORD: ['FOO X=1', 'bar', 'l X.K=1'],
  P_MISSING_BODY: ['C', 'PLOT', 'SPEC   '],
  P_SECOND_TITLE: ['*A\n*B', 'NOTE n\n*A\n*B'],
  P_BAD_CHARACTER: ['C x=1', 'A Y.K=1$', 'PRINT A\u00E9'],
  P_UNKNOWN_FUNCTION: ['A Y.K=FOO(1)', 'N X=BAR()', 'R Y.KL=MIN(1,2)+Q(3)'],
  P_BODY_FORM: ['A Y.Q=1', 'C X=5,6', 'PRINT A,', 'SPEC DT=1', 'T TB=5', 'PLOT A', 'A Y.K=2X', 'N X=(1'],
  P_UNITS_FORM: ['C X=1 (UNITS: )', 'A Y.K=1 (UNITS: a/)', 'PRINT A (UNITS: a'],
  P_SECOND_UNITS: ['C X=1 (UNITS: a) (UNITS: b)', 'C X=1 (UNITS: a) (UNITS: b/)'],
};

describe('parse: error codes (requirement 3.3)', () => {
  it('gives every Diagnostic of one defect the same code', () => {
    for (const [code, texts] of Object.entries(samples)) {
      for (const text of texts) expect(single(text).code, text).toBe(code);
    }
  });

  it('gives different defects different codes', () => {
    const codes = Object.values(samples).map((texts) => single(texts[0] ?? '').code);
    expect(new Set(codes).size).toBe(9);
  });
});

describe('parse: messages state what was expected and quote the text (requirement 3.3)', () => {
  it('quotes the Leading_Word of an unknown Keyword and the Keyword of a missing Body', () => {
    expect(single('FOO X=1').message).toContain("'FOO'");
    expect(single('PLOT').message).toContain("'PLOT'");
    expect(single('PLOT').message).toMatch(/Expected a Body/);
  });

  it('quotes the Name of an unknown function', () => {
    expect(single('A Y.K=FOO(1)').message).toContain("'FOO'");
    expect(single('A Y.K=FOO(1)').message).toMatch(/Built_In/);
  });

  it('quotes the character of a Body defect and states the required form', () => {
    const bad = single('A Y.K=1#');
    expect(bad.message).toContain("'#'");
    const form = single('A Y.Q=1');
    expect(form.message).toContain("'Q'");
    expect(form.message).toContain('NAME.K=expression');
    expect(single('C X=5,6').message).toContain("','");
    expect(single('C X=5,6').message).toContain('NAME=number');
  });

  it('quotes no character when the Body ends before its form is complete', () => {
    for (const text of ['T TB=5', 'PRINT A,', 'A Y.K=1+', 'SPEC DT=1', 'PLOT A']) {
      const { message } = single(text);
      expect(message, text).not.toContain("found '");
      expect(message, text).toMatch(/ends before the form is complete/);
    }
    expect(single('T TB=5').message).toContain('NAME=v1/v2/.../vn');
  });

  it('quotes a character outside the Basic Multilingual Plane whole', () => {
    expect(single('A Y.K=\u{1F600}').message).toContain("'\u{1F600}'");
    expect(single('C X=1,\u{1F600}').column).toBe(7);
  });

  it('quotes the Comment text from the reported `(` up to and including the next `)`', () => {
    expect(single('C X=1 (UNITS: a//b) tail').message).toContain("'(UNITS: a//b)'");
    expect(single('C X=1 (UNITS: a) (UNITS: b) tail').message).toContain("'(UNITS: b)'");
    expect(single('C X=1 (UNITS: a').message).toContain("'(UNITS: a'");
  });

  it('quotes no text for a leading blank or a second title', () => {
    expect(single(' C X=1').message).not.toContain("'");
    expect(single('*A\n*B').message).not.toContain("'");
  });

  it('states in every message what the Parser expected', () => {
    for (const texts of Object.values(samples)) {
      for (const text of texts) expect(single(text).message, text).toMatch(/Expected/);
    }
  });
});

describe('parse: never throws', () => {
  it('returns a result for lone surrogates, control characters and very long lines', () => {
    const inputs = [
      '\uD800',
      'C X=\uDC00',
      '\u0000',
      'NOTE \uD83D',
      '\f\v',
      `A Y.K=${'('.repeat(100000)}`,
      `A Y.K=${'-'.repeat(100000)}1`,
      `PRINT ${'A,'.repeat(50000)}A`,
      `*${'x'.repeat(200000)}`,
      'C X=1 '.repeat(10000),
      '\r\r\r\n\r',
    ];
    for (const input of inputs) expect(() => parse(input)).not.toThrow();
  });
});
