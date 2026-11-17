import { describe, expect, it } from 'vitest';
import type { Expr } from '../ast.ts';
import { parseExpression, type ExpressionParse } from './expression.ts';

/** Fully parenthesized text of a small tree: `[x]` is a recorded parenthesis and `~` an implicit multiplication. */
function show(expr: Expr): string {
  switch (expr.kind) {
    case 'num':
      return String(expr.value);
    case 'ref':
      return expr.name + (expr.subscript === null ? '' : `.${expr.subscript}`);
    case 'call':
      return `${expr.fn}(${expr.args.map(show).join(',')})`;
    case 'unary':
      return `(${expr.op}${show(expr.operand)})`;
    case 'binary':
      return `(${show(expr.left)}${expr.implicit ? '~' : expr.op}${show(expr.right)})`;
    case 'paren':
      return `[${show(expr.inner)}]`;
  }
}

function parse(text: string, line = 1, bodyColumn = 1): ExpressionParse {
  return parseExpression(text, 0, line, bodyColumn);
}

function shown(text: string): string {
  const result = parse(text);
  if (result.expr === null) throw new Error(`${text} did not parse: ${JSON.stringify(result)}`);
  return show(result.expr);
}

/** The column of the Diagnostic for `A Y.K=<rhs>`, whose Body `Y.K=<rhs>` starts in column 3. */
function formColumn(rhs: string): number | null {
  const body = `Y.K=${rhs}`;
  const result = parseExpression(body, 4, 1, 3);
  return result.formError === null ? null : 3 + result.formError;
}

describe('parseExpression: operands', () => {
  it('parses literals, references and every Time_Subscript', () => {
    expect(shown('42600.')).toBe('42600');
    expect(shown('.25')).toBe('0.25');
    expect(shown('INV')).toBe('INV');
    expect(shown('INV.J')).toBe('INV.J');
    expect(shown('INV.K')).toBe('INV.K');
    expect(shown('START.JK')).toBe('START.JK');
    expect(shown('START.KL')).toBe('START.KL');
    expect(shown('TIME.K')).toBe('TIME.K');
  });

  it('reads the subscript greedily, so `.JK` is JK and `.KL` is KL', () => {
    expect(parse('X.JKL').formError).toBe(4);
    expect(parse('X.KK').formError).toBe(3);
    expect(parse('X.JJ').formError).toBe(3);
  });

  it('records the Source_Position of every node as its first character', () => {
    const result = parseExpression('Y.K=A.K+B.K*2', 4, 5, 3);
    expect(result.expr).toMatchObject({
      kind: 'binary',
      op: '+',
      pos: { line: 5, column: 7 },
      opPos: { line: 5, column: 10 },
      left: { kind: 'ref', name: 'A', pos: { line: 5, column: 7 } },
      right: {
        kind: 'binary',
        op: '*',
        pos: { line: 5, column: 11 },
        opPos: { line: 5, column: 14 },
        left: { kind: 'ref', name: 'B', pos: { line: 5, column: 11 } },
        right: { kind: 'num', value: 2, pos: { line: 5, column: 15 } },
      },
    });
  });

  it('records the position of a unary sign, a parenthesis and a call', () => {
    const result = parseExpression('Y.K=-(MIN(A.K,2))', 4, 1, 1);
    expect(result.expr).toMatchObject({
      kind: 'unary',
      pos: { column: 5 },
      operand: { kind: 'paren', pos: { column: 6 }, inner: { kind: 'call', fn: 'MIN', pos: { column: 7 } } },
    });
  });
});

describe('parseExpression: grouping (requirement 2.7)', () => {
  it('binds unary signs tighter than * and /', () => {
    expect(shown('-A*B')).toBe('((-A)*B)');
    expect(shown('A*-B')).toBe('(A*(-B))');
    expect(shown('+A/B')).toBe('((+A)/B)');
    expect(shown('--A')).toBe('(-(-A))');
    expect(shown('A--B')).toBe('(A-(-B))');
  });

  it('binds * and / tighter than binary + and -', () => {
    expect(shown('A+B*C')).toBe('(A+(B*C))');
    expect(shown('A*B+C')).toBe('((A*B)+C)');
    expect(shown('A-B/C-D')).toBe('((A-(B/C))-D)');
  });

  it('groups operators of equal precedence from the left', () => {
    expect(shown('A-B-C')).toBe('((A-B)-C)');
    expect(shown('A/B/C')).toBe('((A/B)/C)');
    expect(shown('A/B*C')).toBe('((A/B)*C)');
    expect(shown('A-B+C')).toBe('((A-B)+C)');
  });

  it('records every pair of parentheses as written', () => {
    expect(shown('(A)')).toBe('[A]');
    expect(shown('((A))')).toBe('[[A]]');
    expect(shown('(A+B)*C')).toBe('([(A+B)]*C)');
    expect(shown('-(A)')).toBe('(-[A])');
  });

  it('treats `)(` as a multiplication that is marked implicit', () => {
    expect(shown('(DT)(PROD.JK-SHIP.JK)')).toBe('([DT]~[(PROD.JK-SHIP.JK)])');
    expect(shown('(A)(B)(C)')).toBe('(([A]~[B])~[C])');
    expect(shown('X/(A)(B)')).toBe('((X/[A])~[B])');
    expect(shown('MIN(A,B)(C)')).toBe('(MIN(A,B)~[C])');
    expect(shown('-(A)(B)')).toBe('((-[A])~[B])');
    expect(shown('X+(A)(B)')).toBe('(X+([A]~[B]))');
  });

  it('gives an implicit multiplication the position of its second factor as opPos', () => {
    const result = parseExpression('INV.J+(DT)(IN.JK-OUT.JK)', 0, 3, 7);
    expect(result.expr).toMatchObject({
      kind: 'binary',
      op: '+',
      right: {
        kind: 'binary',
        op: '*',
        implicit: true,
        pos: { line: 3, column: 13 },
        opPos: { line: 3, column: 17 },
        left: { kind: 'paren', pos: { line: 3, column: 13 } },
        right: { kind: 'paren', pos: { line: 3, column: 17 } },
      },
    });
  });

  it('marks an explicit * between parentheses as not implicit', () => {
    const result = parse('(A)*(B)');
    expect(result.expr).toMatchObject({ kind: 'binary', implicit: false });
  });

  it('does not accept `(` after anything but `)`', () => {
    expect(parse('2(3)').formError).toBe(1);
    expect(parse('X.K(A)').formError).toBe(3);
  });
});

describe('parseExpression: calls', () => {
  it('parses calls with any number of arguments, leaving counts to the Checker', () => {
    expect(shown('NOISE()')).toBe('NOISE()');
    expect(shown('MIN()')).toBe('MIN()');
    expect(shown('MIN(A.K)')).toBe('MIN(A.K)');
    expect(shown('MIN(A.K,B.K)')).toBe('MIN(A.K,B.K)');
    expect(shown('TABHL(TB,X.K,0,100,20)')).toBe('TABHL(TB,X.K,0,100,20)');
    expect(shown('NOISE(X)')).toBe('NOISE(X)');
  });

  it('parses nested calls and full expressions as arguments', () => {
    expect(shown('MIN(INV.K/DT,CAPAC.K*2)')).toBe('MIN((INV.K/DT),(CAPAC.K*2))');
    expect(shown('MAX(0,MIN(A,B))+1')).toBe('(MAX(0,MIN(A,B))+1)');
    expect(shown('STEP(10,-5)')).toBe('STEP(10,(-5))');
    expect(shown('CLIP(A,B,C,D)')).toBe('CLIP(A,B,C,D)');
  });

  it('keeps a Built_In name that is not followed by `(` as a plain reference', () => {
    expect(shown('MIN+1')).toBe('(MIN+1)');
  });

  it('reports a Name followed by `(` that is not a Built_In, at its first character, and keeps parsing', () => {
    const result = parse('1+FOO(2)+BAR(3)');
    expect(result.unknownFunction).toEqual({ index: 2, name: 'FOO' });
    expect(result.formError).toBeNull();
    expect(result.expr).not.toBeNull();
  });

  it('finds an unknown function inside the arguments of a Built_In', () => {
    expect(parse('MIN(FOO(1),2)').unknownFunction).toEqual({ index: 4, name: 'FOO' });
  });

  it('reports an unknown function and a form error together when both occur', () => {
    const result = parse('FOO(');
    expect(result.unknownFunction).toEqual({ index: 0, name: 'FOO' });
    expect(result.formError).toBe(4);
    expect(result.expr).toBeNull();
  });

  it('does not report a Built_In or a plain reference as an unknown function', () => {
    expect(parse('MIN(1,2)+DT*X.K').unknownFunction).toBeNull();
  });

  it('treats an unknown function with a one-letter name as one too', () => {
    expect(parse('F(X)').unknownFunction).toEqual({ index: 0, name: 'F' });
  });
});

describe('parseExpression: columns of form errors (requirement 2.12)', () => {
  it('reports the X of `A Y.K=2X`', () => {
    expect(formColumn('2X')).toBe(8);
  });

  it('reports the second point of `A Y.K=1.2.3`', () => {
    expect(formColumn('1.2.3')).toBe(10);
  });

  it('reports the `)` of `A Y.K=MIN(A.K,)`', () => {
    expect(formColumn('MIN(A.K,)')).toBe(15);
  });

  it('reports the column after the Body of `A Y.K=(A.K+B.K`', () => {
    expect(formColumn('(A.K+B.K')).toBe(3 + 'Y.K=(A.K+B.K'.length);
  });

  it('reports the end of the Body when it stops before an operand', () => {
    const body = 'Y.K=A.K+';
    expect(parseExpression(body, 4, 1, 3).formError).toBe(body.length);
    expect(parseExpression('Y.K=', 4, 1, 3).formError).toBe(4);
    expect(parse('').formError).toBe(0);
    expect(parse('+').formError).toBe(1);
    expect(parse('-A*').formError).toBe(3);
  });

  it('reports a subscript that stops early or goes wrong', () => {
    expect(parse('X.').formError).toBe(2);
    expect(parse('X.Q').formError).toBe(2);
    expect(parse('X.5').formError).toBe(2);
    expect(parse('A.K+X.').formError).toBe(6);
  });

  it('reports a literal that is cut off or malformed', () => {
    expect(parse('1E').formError).toBe(2);
    expect(parse('1E+').formError).toBe(3);
    expect(parse('1E+X').formError).toBe(3);
    expect(parse('.').formError).toBe(1);
    expect(parse('.X').formError).toBe(1);
    expect(parse('1..2').formError).toBe(2);
  });

  it('reports misplaced separators and brackets at the character itself', () => {
    expect(parse(')').formError).toBe(0);
    expect(parse('X)').formError).toBe(1);
    expect(parse(',').formError).toBe(0);
    expect(parse('X,Y').formError).toBe(1);
    expect(parse('(X,Y)').formError).toBe(2);
    expect(parse('MIN(,A)').formError).toBe(4);
    expect(parse('()').formError).toBe(1);
    expect(parse('(A)B').formError).toBe(3);
    expect(parse('(A)2').formError).toBe(3);
    expect(parse('A=B').formError).toBe(1);
    expect(parse('A*/B').formError).toBe(2);
  });

  it('reports an open call or parenthesis at the end of the Body', () => {
    expect(parse('MIN(A,B').formError).toBe(7);
    expect(parse('X(').formError).toBe(2);
    expect(parse('((A)').formError).toBe(4);
  });

  it('returns no expression and no error position for a complete expression', () => {
    const result = parse('A.K+1');
    expect(result.formError).toBeNull();
    expect(result.expr).not.toBeNull();
  });

  it('starts at the given index and counts columns from the Body column', () => {
    const result = parseExpression('Y.K=2X', 4, 9, 20);
    expect(result.formError).toBe(5);
  });
});

describe('parseExpression: depth and length do not exhaust the call stack (requirement 3.4)', () => {
  it('parses 1 000 nested parentheses, a Body of about 2 000 characters', () => {
    const text = `${'('.repeat(1000)}1${')'.repeat(1000)}`;
    const result = parse(text);
    expect(result.formError).toBeNull();
    let depth = 0;
    let node: Expr | undefined = result.expr ?? undefined;
    while (node !== undefined && node.kind === 'paren') {
      depth += 1;
      node = node.inner;
    }
    expect(depth).toBe(1000);
    expect(node).toMatchObject({ kind: 'num', value: 1 });
  });

  it('parses 50 000 nested parentheses and 50 000 unary signs', () => {
    expect(parse(`${'('.repeat(50000)}1${')'.repeat(50000)}`).formError).toBeNull();
    expect(parse(`${'-'.repeat(50000)}A`).formError).toBeNull();
  });

  it('parses a call nested 5 000 deep', () => {
    const text = `${'MIN('.repeat(5000)}1${')'.repeat(5000)}`;
    expect(parse(text).formError).toBeNull();
  });

  it('parses a sum of 20 000 terms into a left-deep tree', () => {
    const text = Array.from({ length: 20000 }, () => '1').join('+');
    const result = parse(text);
    expect(result.formError).toBeNull();
    let terms = 0;
    let node: Expr | undefined = result.expr ?? undefined;
    while (node !== undefined && node.kind === 'binary') {
      terms += 1;
      node = node.left;
    }
    expect(terms).toBe(19999);
  });

  it('reports an unmatched deep nesting without throwing', () => {
    expect(parse('('.repeat(50000)).formError).toBe(50000);
    expect(parse(')'.repeat(50000)).formError).toBe(0);
  });
});
