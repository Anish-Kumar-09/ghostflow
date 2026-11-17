import { describe, expect, it } from 'vitest';
import { deepEqual } from '../testing/deep-equal.testutil.ts';
import { classifyLine } from './line.ts';
import { parseBody, type BodyContent, type BodyParse } from './body.ts';

interface Run extends BodyParse {
  readonly body: string;
  readonly bodyColumn: number;
  /** The column of the P_BODY_FORM Diagnostic, or null when the Body has its form. */
  readonly column: number | null;
}

/** Parses the Body of a whole Statement line, as `parse` will: classify, then read the Body. */
function run(line: string, lineNumber = 1): Run {
  const classified = classifyLine(line, lineNumber);
  if (classified.kind !== 'statement') throw new Error(`${JSON.stringify(line)} is not a Statement with a Body`);
  const parsed = parseBody(classified.keyword, classified.body, lineNumber, classified.bodyColumn);
  const column = parsed.formError === null ? null : classified.bodyColumn + parsed.formError;
  return { ...parsed, body: classified.body, bodyColumn: classified.bodyColumn, column };
}

function content(line: string): BodyContent {
  const result = run(line);
  if (result.content === null) throw new Error(`${line} has no form: error at column ${result.column}`);
  return result.content;
}

describe('parseBody: Equation forms (requirement 2.9)', () => {
  it('reads an L Equation `NAME.K=expression`', () => {
    const result = content('L INV.K=INV.J+(DT)(IN.JK-OUT.JK)');
    expect(result).toMatchObject({ kind: 'L', name: 'INV', rhs: { kind: 'binary', op: '+' } });
  });

  it('reads an R Equation `NAME.KL=expression`', () => {
    const result = content('R START.KL=MIN(BACKLOG.K/DT,CAPAC.K)');
    expect(result).toMatchObject({ kind: 'R', name: 'START', rhs: { kind: 'call', fn: 'MIN' } });
  });

  it('reads an A Equation `NAME.K=expression`', () => {
    expect(content('A CAPAC.K=DEVS*PRODTY')).toMatchObject({ kind: 'A', name: 'CAPAC', rhs: { op: '*' } });
  });

  it('reads an N Equation `NAME=expression`', () => {
    expect(content('N BACKLOG=40')).toMatchObject({ kind: 'N', name: 'BACKLOG', rhs: { kind: 'num', value: 40 } });
    expect(content('N X=Y*2')).toMatchObject({ kind: 'N', name: 'X', rhs: { kind: 'binary' } });
  });

  it('reads Names with digits', () => {
    expect(content('A A1B2.K=C3')).toMatchObject({ kind: 'A', name: 'A1B2', rhs: { kind: 'ref', name: 'C3' } });
  });

  it('gives the right side Source_Positions on its own line', () => {
    const result = run('N BACKLOG=40', 9);
    expect(result.content).toMatchObject({ rhs: { pos: { line: 9, column: 11 } } });
  });

  it('reads a C Equation with a Signed_Literal', () => {
    expect(content('C DEVS=10')).toEqual({ kind: 'C', name: 'DEVS', value: 10 });
    expect(content('C X=-5')).toEqual({ kind: 'C', name: 'X', value: -5 });
    expect(content('C X=+5')).toEqual({ kind: 'C', name: 'X', value: 5 });
    expect(content('C X=.5E-3')).toEqual({ kind: 'C', name: 'X', value: 0.0005 });
  });

  it('keeps -0 as -0 and +0 as 0 in a C Equation', () => {
    const negative = content('C X=-0');
    const positive = content('C X=+0');
    expect(negative.kind === 'C' && Object.is(negative.value, -0)).toBe(true);
    expect(positive.kind === 'C' && Object.is(positive.value, 0)).toBe(true);
  });

  it('reads a T Equation with at least two Signed_Literals', () => {
    expect(content('T TB=1/2/3')).toEqual({ kind: 'T', name: 'TB', values: [1, 2, 3] });
    const result = content('T TB=-1/+2.5/-0/.5E1');
    expect(result.kind === 'T' && deepEqual(result.values, [-1, 2.5, -0, 5])).toBe(true);
    expect(content('T TB=1/2')).toMatchObject({ values: [1, 2] });
  });
});

describe('parseBody: columns of Body form errors (requirement 2.12)', () => {
  it('reports the Q of `A Y.Q=1`', () => {
    expect(run('A Y.Q=1').column).toBe(5);
  });

  it('reports the head defects at the first character that cannot follow', () => {
    expect(run('A Y=1').column).toBe(4); // `=` where `.` is required
    expect(run('A .K=1').column).toBe(3); // no Name
    expect(run('A 1X.K=1').column).toBe(3); // a Name starts with a letter
    expect(run('R Y.K=1').column).toBe(6); // `=` where `L` is required
    expect(run('L Y.KL=1').column).toBe(6); // `L` where `=` is required
    expect(run('C X.K=5').column).toBe(4); // `.` where `=` is required
    expect(run('N X.K=5').column).toBe(4);
    expect(run('T TB.K=5/6').column).toBe(5);
  });

  it('reports the column after the Body when the head is cut short', () => {
    expect(run('A Y.K').column).toBe(6);
    expect(run('A Y.K').body).toBe('Y.K');
    expect(run('A Y').column).toBe(4);
    expect(run('R Y.K').column).toBe(6);
  });

  it('reports the right-side examples of the requirement', () => {
    expect(run('A Y.K=2X').column).toBe(8);
    expect(run('A Y.K=1.2.3').column).toBe(10);
    expect(run('A Y.K=MIN(A.K,)').column).toBe(15);
    const open = run('A Y.K=(A.K+B.K');
    expect(open.column).toBe(open.bodyColumn + open.body.length);
    expect(open.column).toBe(15);
    expect(run('A Y.K=').column).toBe(7);
  });

  it('reports the comma of `C X=5,6` and the column after the Body of `T TB=5`', () => {
    expect(run('C X=5,6').column).toBe(6);
    expect(run('T TB=5').column).toBe(7);
  });

  it('reports further C and T defects', () => {
    expect(run('C X=').column).toBe(5);
    expect(run('C X=--5').column).toBe(6);
    expect(run('C X=5/6').column).toBe(6);
    expect(run('T TB=1/').column).toBe(8);
    expect(run('T TB=1//2').column).toBe(8);
    expect(run('T TB=1,2').column).toBe(7);
    expect(run('T TB=').column).toBe(6);
  });

  it('gives no content for a Body without its form and no error for a Body with it', () => {
    expect(run('A Y.Q=1').content).toBeNull();
    expect(run('A Y.K=1').formError).toBeNull();
    expect(run('A Y.K=1').column).toBeNull();
  });

  it('reports an unknown function but keeps scanning, and reports a form error too when there is one', () => {
    const unknown = run('A Y.K=FOO(1)');
    expect(unknown.formError).toBeNull();
    expect(unknown.unknownFunction).toEqual({ index: 4, name: 'FOO' });
    const both = run('A Y.K=FOO(');
    expect(both.unknownFunction).toEqual({ index: 4, name: 'FOO' });
    expect(both.column).toBe(3 + 'Y.K=FOO('.length);
  });
});

describe('parseBody: SPEC (requirement 2.10)', () => {
  it('reads the `/` form', () => {
    expect(content('SPEC DT=0.25/LENGTH=100/PRTPER=5/PLTPER=1')).toEqual({
      kind: 'SPEC',
      dt: 0.25,
      length: 100,
      prtper: 5,
      pltper: 1,
    });
  });

  it('gives the same content for the `,` form', () => {
    const slash = content('SPEC DT=0.25/LENGTH=100/PRTPER=5/PLTPER=1');
    const comma = content('SPEC DT=0.25,LENGTH=100,PRTPER=5,PLTPER=1');
    expect(deepEqual(slash, comma)).toBe(true);
  });

  it('reads literal spellings', () => {
    expect(content('SPEC DT=.5/LENGTH=1E2/PRTPER=0/PLTPER=2.')).toMatchObject({ dt: 0.5, length: 100, prtper: 0, pltper: 2 });
  });

  it('rejects mixed separators at the second kind of separator', () => {
    const mixed = run('SPEC DT=1/LENGTH=2,PRTPER=3,PLTPER=4');
    expect(mixed.content).toBeNull();
    expect(mixed.column).toBe(6 + 'DT=1/LENGTH=2'.length);
    const other = run('SPEC DT=1,LENGTH=2/PRTPER=3,PLTPER=4');
    expect(other.column).toBe(6 + 'DT=1,LENGTH=2'.length);
  });

  it('rejects a misspelled or misplaced setting at the first wrong character', () => {
    expect(run('SPEC DT=1/LENGHT=2/PRTPER=3/PLTPER=4').column).toBe(6 + 'DT=1/LENGH'.length - 1);
    expect(run('SPEC LENGTH=1/DT=2/PRTPER=3/PLTPER=4').column).toBe(6);
    expect(run('SPEC DT=1/LENGTH=2/PLTPER=4/PRTPER=3').column).toBe(6 + 'DT=1/LENGTH=2/PL'.length - 1);
  });

  it('rejects a signed or malformed literal', () => {
    expect(run('SPEC DT=-1/LENGTH=2/PRTPER=3/PLTPER=4').column).toBe(6 + 'DT='.length);
    expect(run('SPEC DT=+1/LENGTH=2/PRTPER=3/PLTPER=4').column).toBe(6 + 'DT='.length);
    expect(run('SPEC DT=1.2.3/LENGTH=2/PRTPER=3/PLTPER=4').column).toBe(6 + 'DT=1.2'.length);
    expect(run('SPEC DT=/LENGTH=2/PRTPER=3/PLTPER=4').column).toBe(6 + 'DT='.length);
  });

  it('reports the column after the Body when a setting is missing and the character after a complete SPEC', () => {
    const short = run('SPEC DT=1/LENGTH=2/PRTPER=3');
    expect(short.column).toBe(short.bodyColumn + short.body.length);
    const long = run('SPEC DT=1/LENGTH=2/PRTPER=3/PLTPER=4/');
    expect(long.column).toBe(6 + 'DT=1/LENGTH=2/PRTPER=3/PLTPER=4'.length);
    expect(run('SPEC DT=1').column).toBe(6 + 'DT=1'.length);
  });
});

describe('parseBody: PRINT (requirement 2.10)', () => {
  it('reads a comma-separated list of Names with their positions', () => {
    expect(content('PRINT INV,WF,SHIP')).toEqual({
      kind: 'PRINT',
      names: [
        { name: 'INV', pos: { line: 1, column: 7 } },
        { name: 'WF', pos: { line: 1, column: 11 } },
        { name: 'SHIP', pos: { line: 1, column: 14 } },
      ],
    });
    expect(content('PRINT A')).toMatchObject({ names: [{ name: 'A' }] });
  });

  it('rejects an empty item, a trailing comma and a subscripted Name', () => {
    expect(run('PRINT A,').column).toBe(9);
    expect(run('PRINT A,,B').column).toBe(9);
    expect(run('PRINT ,A').column).toBe(7);
    expect(run('PRINT 1A').column).toBe(7);
    expect(run('PRINT INV.K').column).toBe(10);
    expect(run('PRINT A/B').column).toBe(8);
  });
});

describe('parseBody: PLOT (requirement 2.10)', () => {
  it('reads entries with the positions of the Name and the symbol', () => {
    expect(content('PLOT INV=I,WF=W')).toEqual({
      kind: 'PLOT',
      groups: [
        {
          entries: [
            { name: 'INV', pos: { line: 1, column: 6 }, symbol: 'I', symbolPos: { line: 1, column: 10 } },
            { name: 'WF', pos: { line: 1, column: 12 }, symbol: 'W', symbolPos: { line: 1, column: 15 } },
          ],
          scale: null,
        },
      ],
    });
  });

  it('reads several Scale_Groups, each with or without a scale, and a symbol followed by `(LOW,HIGH)`', () => {
    const result = content('PLOT INV=I(0,100)/WF=W,SHIP=S(-5,+5)/BACK=B');
    expect(result).toMatchObject({
      kind: 'PLOT',
      groups: [
        { entries: [{ name: 'INV', symbol: 'I' }], scale: { pos: { line: 1, column: 11 }, low: 0, high: 100 } },
        {
          entries: [
            { name: 'WF', symbol: 'W' },
            { name: 'SHIP', symbol: 'S' },
          ],
          scale: { pos: { line: 1, column: 30 }, low: -5, high: 5 },
        },
        { entries: [{ name: 'BACK', symbol: 'B' }], scale: null },
      ],
    });
  });

  it('keeps -0 and exponent spellings in a scale, and reads digits and `*` as symbols', () => {
    const result = content('PLOT A=1,B=*,C=Z(-0,.5E1)');
    expect(result).toMatchObject({
      groups: [{ entries: [{ symbol: '1' }, { symbol: '*' }, { symbol: 'Z' }], scale: { low: -0, high: 5 } }],
    });
    if (result.kind === 'PLOT') expect(Object.is(result.groups[0]?.scale?.low, -0)).toBe(true);
  });

  it('rejects a Body that stops early, at the column after the Body', () => {
    for (const line of ['PLOT INV', 'PLOT INV=', 'PLOT INV=I,', 'PLOT INV=I/', 'PLOT INV=I(', 'PLOT INV=I(0,1', 'PLOT INV=I(0,']) {
      const result = run(line);
      expect(result.column, line).toBe(result.bodyColumn + result.body.length);
    }
  });

  it('rejects the first character that cannot follow', () => {
    expect(run('PLOT INV=IX').column).toBe(6 + 'INV=I'.length);
    expect(run('PLOT INV=,').column).toBe(6 + 'INV='.length);
    expect(run('PLOT INV=I(0)').column).toBe(6 + 'INV=I(0'.length);
    expect(run('PLOT INV=I(,1)').column).toBe(6 + 'INV=I('.length);
    expect(run('PLOT INV=I(0,1),WF=W').column).toBe(6 + 'INV=I(0,1)'.length);
    expect(run('PLOT INV=I(0,1)X').column).toBe(6 + 'INV=I(0,1)'.length);
    expect(run('PLOT INV=I(1E,2)').column).toBe(6 + 'INV=I(1E'.length);
    expect(run('PLOT 1=I').column).toBe(6);
    expect(run('PLOT INV.K=I').column).toBe(6 + 'INV'.length);
  });
});
