import { describe, expect, it } from 'vitest';
import type { Ast } from '../ast.ts';
import { parse } from '../parse/parse.ts';
import { deepEqual } from '../testing/deep-equal.testutil.ts';
import { numberText } from './number-text.ts';
import { prettyPrint } from './pretty-print.ts';

function astOf(text: string): Ast {
  const result = parse(text);
  if (!result.ok) throw new Error(`${JSON.stringify(text)} did not parse: ${JSON.stringify(result.diagnostics)}`);
  return result.ast;
}

function print(text: string): string {
  return prettyPrint(astOf(text));
}

const LOOSE = [
  '*  WORKFORCE   TEST  ',
  'NOTE   a note  ',
  'SPEC DT=1,LENGTH=10,PRTPER=2,PLTPER=1   (UNITS: week)',
  'L INV.K=INV.J+(DT)(IN.JK-OUT.JK)    (UNITS: items)',
  'N INV=100',
  'R IN.KL=5',
  'R OUT.KL=MIN(INV.K/DT,4)',
  'A X.K=-A.K*B.K',
  'C GAIN=2',
  'T TB=0/1/2',
  'PRINT INV,IN',
  'PLOT INV=I(0,200)/IN=N,OUT=O',
].join('\r\n');

const CARDS = [
  '*WORKFORCE   TEST',
  'NOTE a note',
  'SPEC  DT=1/LENGTH=10/PRTPER=2/PLTPER=1 (UNITS: week)',
  'L     INV.K=INV.J+(DT)(IN.JK-OUT.JK) (UNITS: items)',
  'N     INV=100',
  'R     IN.KL=5',
  'R     OUT.KL=MIN(INV.K/DT,4)',
  'A     X.K=-A.K*B.K',
  'C     GAIN=2',
  'T     TB=0/1/2',
  'PRINT INV,IN',
  'PLOT  INV=I(0,200)/IN=N,OUT=O',
  '',
].join('\n');

describe('prettyPrint: layout (requirement 3.5)', () => {
  it('writes one Statement per line in card layout, Keyword in column 1, Body from column 7', () => {
    expect(print(LOOSE)).toBe(CARDS);
  });

  it('starts the Body in column 7 for every Keyword that has one', () => {
    for (const line of CARDS.split('\n')) {
      if (line === '' || line.startsWith('*') || line.startsWith('NOTE')) continue;
      expect(line.slice(0, 6).trimEnd(), line).toMatch(/^(L|R|A|C|N|T|SPEC|PRINT|PLOT)$/);
      expect(line.charAt(6), line).not.toBe(' ');
      expect(line.charAt(6), line).not.toBe('');
    }
  });

  it('writes one space and the Comment when the Comment is not empty, and nothing after an empty one', () => {
    expect(print('C X=1')).toBe('C     X=1\n');
    expect(print('C X=1      ')).toBe('C     X=1\n');
    expect(print('C X=1    a   comment  ')).toBe('C     X=1 a   comment\n');
    expect(print('PRINT A  note')).toBe('PRINT A note\n');
  });

  it('keeps a Units_Declaration and the text around it character for character', () => {
    expect(print('A Y.K=1 note before (UNITS: a/b^2) note after')).toBe('A     Y.K=1 note before (UNITS: a/b^2) note after\n');
    expect(print('C X=1  (UNITS:  prs / week ^ -1 )')).toBe('C     X=1 (UNITS:  prs / week ^ -1 )\n');
  });

  it('writes `*` and the title text, and `NOTE` alone for an empty note', () => {
    expect(print('*TITLE')).toBe('*TITLE\n');
    expect(print('*   ')).toBe('*\n');
    expect(print('NOTE   ')).toBe('NOTE\n');
    expect(print('NOTE\ttext here ')).toBe('NOTE text here\n');
  });

  it('writes SPEC with `/` separators whichever form the source used', () => {
    const slash = print('SPEC DT=.5/LENGTH=2/PRTPER=0/PLTPER=1');
    const comma = print('SPEC DT=.5,LENGTH=2,PRTPER=0,PLTPER=1');
    expect(slash).toBe('SPEC  DT=0.5/LENGTH=2/PRTPER=0/PLTPER=1\n');
    expect(comma).toBe(slash);
  });

  it('ends every line with \\n and writes nothing for an AST without Statements', () => {
    expect(print('')).toBe('');
    expect(print('\n  \n')).toBe('');
    const text = print(LOOSE);
    expect(text.endsWith('\n')).toBe(true);
    expect(text).not.toContain('\r');
    expect(text.split('\n')).toHaveLength(13);
  });

  it('writes \\r only where a Comment, note or title text held one', () => {
    const text = print('C X=1 note\r\r\nNOTE n\r\r\n*t\r\r\nC Y=2');
    expect(text).toBe('C     X=1 note\r\nNOTE n\r\n*t\r\nC     Y=2\n');
    expect(text.match(/\r/g)).toHaveLength(3);
  });
});

describe('prettyPrint: expressions (requirement 3.6)', () => {
  it('writes the parentheses and implicit multiplications that the AST records', () => {
    for (const rhs of ['(A)(B)', '(A)(B)(C)', 'X/(A)(B)', 'MIN(A,B)(C)', '-(A)(B)', '((A))', '(A)*(B)', '(DT)(IN.JK-OUT.JK)']) {
      expect(print(`A Y.K=${rhs}`), rhs).toBe(`A     Y.K=${rhs}\n`);
    }
  });

  it('adds no parentheses: precedence and left grouping reproduce the tree', () => {
    for (const rhs of ['-A*B', 'A*-B', 'A-B-C', 'A+B*C', 'A/B/C', '--A', 'A--B', 'A+-B', '+A', '-A+B-C*D/E', 'A-(B-C)', '(A+B)*C']) {
      expect(print(`A Y.K=${rhs}`), rhs).toBe(`A     Y.K=${rhs}\n`);
    }
  });

  it('writes calls with any number of arguments, nested, with commas and no blanks', () => {
    for (const rhs of ['NOISE()', 'MIN()', 'MIN(A)', 'TABHL(TB,X.K,0,100,20)', 'MAX(0,MIN(A.K,B.K))+STEP(1,2)', 'DELAY3(OUT.JK,6)']) {
      expect(print(`A Y.K=${rhs}`), rhs).toBe(`A     Y.K=${rhs}\n`);
    }
  });

  it('writes every Time_Subscript', () => {
    expect(print('R Z.KL=A.J+B.K+C.JK+D.KL+E')).toBe('R     Z.KL=A.J+B.K+C.JK+D.KL+E\n');
  });

  it('writes expression literals without a leading or trailing point or an exponent that is not needed', () => {
    expect(print('A Y.K=.5+42.+5E0+12E6+1.5E-3+2E+1')).toBe('A     Y.K=0.5+42+5+12000000+0.0015+20\n');
  });

  it('does not modify the AST it prints', () => {
    const ast = astOf(LOOSE);
    const copy = structuredClone(ast);
    prettyPrint(ast);
    expect(deepEqual(ast, copy)).toBe(true);
  });
});

describe('numberText (requirement 3.6)', () => {
  it('writes the shortest text that converts back to the same double, with E for the exponent', () => {
    expect(numberText(0, false)).toBe('0');
    expect(numberText(0.1, false)).toBe('0.1');
    expect(numberText(42600, false)).toBe('42600');
    expect(numberText(0.000001, false)).toBe('0.000001');
    expect(numberText(1e-7, false)).toBe('1E-7');
    expect(numberText(1e21, false)).toBe('1E+21');
    expect(numberText(123456789012345680000, false)).toBe('123456789012345680000');
    expect(numberText(5e-324, false)).toBe('5E-324');
    expect(numberText(Number.MAX_VALUE, false)).toBe('1.7976931348623157E+308');
  });

  it('writes Infinity as 1E400', () => {
    expect(numberText(Infinity, false)).toBe('1E400');
    expect(numberText(Infinity, true)).toBe('1E400');
    expect(numberText(-Infinity, true)).toBe('-1E400');
  });

  it('gives a signed literal a leading minus for negative values and -0 only', () => {
    expect(numberText(-1.5, true)).toBe('-1.5');
    expect(numberText(-0, true)).toBe('-0');
    expect(numberText(0, true)).toBe('0');
    expect(numberText(2, true)).toBe('2');
    expect(numberText(-0, false)).toBe('0');
  });

  it('is read back as the same double under Object.is by the Parser', () => {
    const spellings = ['-0', '0', '1E21', '5E-324', '1.7976931348623157E308', '1E400', '-1E400', '.1', '42.', '12E6', '1.5E-3', '-5E-324', '+7', '1E-7'];
    for (const spelling of spellings) {
      const first = astOf(`C X=${spelling}`).statements[0];
      if (first?.kind !== 'C') throw new Error('expected a C Equation');
      const second = astOf(print(`C X=${spelling}`)).statements[0];
      if (second?.kind !== 'C') throw new Error('expected a C Equation');
      expect(Object.is(second.value, first.value), spelling).toBe(true);
    }
  });
});

describe('prettyPrint: signed literals and scales', () => {
  it('writes C and T values and PLOT limits as Signed_Literals', () => {
    expect(print('C X=-0')).toBe('C     X=-0\n');
    expect(print('C X=+5')).toBe('C     X=5\n');
    expect(print('T TB=-1/+2.5/-0/.5E1')).toBe('T     TB=-1/2.5/-0/5\n');
    expect(print('PLOT A=A(-0,+1E3)/B=1,C=*(-5E-1,5)')).toBe('PLOT  A=A(-0,1000)/B=1,C=*(-0.5,5)\n');
  });

  it('reads a printed PLOT back as the same limits, -0 included', () => {
    const printed = print('PLOT A=A(-0,0)');
    const scale = astOf(printed).statements[0];
    if (scale?.kind !== 'PLOT') throw new Error('expected a PLOT');
    expect(Object.is(scale.groups[0]?.scale?.low, -0)).toBe(true);
    expect(Object.is(scale.groups[0]?.scale?.high, 0)).toBe(true);
  });
});

describe('prettyPrint: depth', () => {
  it('prints an expression nested 50 000 deep without a stack overflow', () => {
    const body = `${'('.repeat(50000)}1${')'.repeat(50000)}`;
    expect(print(`A Y.K=${body}`)).toBe(`A     Y.K=${body}\n`);
  });

  it('prints 50 000 unary signs, a sum of 20 000 terms and calls nested 5 000 deep', () => {
    const unary = `${'-'.repeat(50000)}A`;
    expect(print(`A Y.K=${unary}`)).toBe(`A     Y.K=${unary}\n`);
    const sum = Array.from({ length: 20000 }, () => '1').join('+');
    expect(print(`A Y.K=${sum}`)).toBe(`A     Y.K=${sum}\n`);
    const calls = `${'MIN('.repeat(5000)}1${')'.repeat(5000)}`;
    expect(print(`A Y.K=${calls}`)).toBe(`A     Y.K=${calls}\n`);
  });
});
