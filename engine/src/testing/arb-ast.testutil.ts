import * as fc from 'fast-check';
import {
  BUILT_IN_NAMES,
  type Ast,
  type BuiltInName,
  type Comment,
  type Expr,
  type PlotEntry,
  type Pos,
  type ScaleGroup,
  type Statement,
  type Subscript,
  type UnitExpr,
  type UnitsDeclaration,
} from '../ast.ts';
import { trimBlanks } from '../text.ts';

/**
 * The AST_Generator (requirements glossary): fast-check arbitraries for Well_Formed_ASTs
 * with placeholder positions. The shape rules keep every tree one that the Parser can
 * return for its printed text: the right operand of `+` or `-` is never a `+` or `-`
 * node; neither operand of `*` or `/` is a `+` or `-` node; the right operand of `*` or
 * `/` is never a binary node; a unary operand is never a binary node; an implicit
 * multiplication appears only when the left operand's text ends with `)` and the right
 * operand is a `paren` node. The grammar-shaped rules below (expression, term, factor)
 * give exactly these shapes without filtering.
 */

const PLACE: Pos = { line: 1, column: 1 };
const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const LOWER = 'abcdefghijklmnopqrstuvwxyz';
const DIGITS = '0123456789';

const ARITY: Readonly<Record<BuiltInName, number>> = {
  MIN: 2,
  MAX: 2,
  CLIP: 4,
  SWITCH: 3,
  TABLE: 5,
  TABHL: 5,
  SMOOTH: 2,
  DELAY1: 2,
  DELAY3: 2,
  STEP: 2,
  RAMP: 2,
  PULSE: 3,
  NOISE: 0,
};

/** A Name: an uppercase letter and up to 5 more uppercase letters or digits. */
export const arbName: fc.Arbitrary<string> = fc
  .tuple(fc.constantFrom(...UPPER), fc.array(fc.constantFrom(...UPPER, ...DIGITS), { maxLength: 5 }))
  .map(([first, rest]) => first + rest.join(''));

const SPECIAL_VALUES = [0, 1, 0.5, 42, 100, 0.1, 1e-7, 1e20, 1e21, 5e-324, 123456.789, Number.MAX_VALUE];

/** Finite, non-negative, never -0: expression literals and SPEC values. */
export const arbUnsigned: fc.Arbitrary<number> = fc
  .oneof(
    fc.constantFrom(...SPECIAL_VALUES),
    fc.double({ min: 0, noNaN: true, noDefaultInfinity: true }),
    fc.integer({ min: 0, max: 100000 }),
  )
  .map((value) => (value === 0 ? 0 : value));

/** A Signed_Literal over the whole finite range, negative values and -0 included. */
export const arbSigned: fc.Arbitrary<number> = fc.oneof(
  fc.constantFrom(0, -0, 1, -1, 0.5, -0.5, 1e-7, -1e21, 5e-324, -5e-324, Number.MAX_VALUE, -Number.MAX_VALUE, 100),
  fc.double({ noNaN: true, noDefaultInfinity: true }),
  fc.integer({ min: -100000, max: 100000 }),
);

/** Characters of Comment, note and title texts: spaces, tabs and non-ASCII, but no `(UNITS:`. */
const TEXT_CHARACTERS = [
  'a', 'b', 'c', 'x', 'y', 'z', 'Z', '0', '1', '9', ' ', '\t', '\u00E9', '\u65E5', '\u{1F600}',
  '#', '$', '%', '(', ')', ':', '*', '=', '-', '+', '.', ',', '/', '_', '"', "'",
];

/** Text with no leading or trailing blank, no `\r` and no `\n`, possibly empty. */
export const arbPlainText: fc.Arbitrary<string> = fc
  .array(fc.constantFrom(...TEXT_CHARACTERS), { maxLength: 10 })
  .map((characters) => trimBlanks(characters.join('')));

// ---- expressions ----------------------------------------------------------------------

const numArb: fc.Arbitrary<Expr> = arbUnsigned.map((value): Expr => ({ kind: 'num', pos: PLACE, value }));
const subscriptArb = fc.constantFrom<Subscript | null>(null, 'J', 'K', 'JK', 'KL');
const refArb: fc.Arbitrary<Expr> = fc
  .tuple(arbName, subscriptArb)
  .map(([name, subscript]): Expr => ({ kind: 'ref', pos: PLACE, name, subscript }));
const signArb = fc.constantFrom<'+' | '-'>('+', '-');

/** True when the printed text of the expression ends with `)`. */
export function endsWithParen(expr: Expr): boolean {
  switch (expr.kind) {
    case 'paren':
    case 'call':
      return true;
    case 'unary':
      return endsWithParen(expr.operand);
    case 'binary':
      return endsWithParen(expr.right);
    case 'num':
    case 'ref':
      return false;
  }
}

function unaryNode(op: '+' | '-', operand: Expr): Expr {
  return { kind: 'unary', pos: PLACE, op, operand };
}

function binaryNode(op: '+' | '-' | '*' | '/', implicit: boolean, left: Expr, right: Expr): Expr {
  return { kind: 'binary', pos: PLACE, opPos: PLACE, op, implicit, left, right };
}

function primaryArb(depth: number): fc.Arbitrary<Expr> {
  const leaf = fc.oneof(numArb, refArb);
  if (depth <= 0) return leaf;
  const inner = exprArb(depth - 1);
  const argument = exprArb(Math.min(depth - 1, 1));
  const paren = inner.map((expr): Expr => ({ kind: 'paren', pos: PLACE, inner: expr }));
  const call = fc.constantFrom(...BUILT_IN_NAMES).chain((fn) =>
    fc
      .array(argument, { minLength: ARITY[fn], maxLength: ARITY[fn] })
      .map((args): Expr => ({ kind: 'call', pos: PLACE, fn, args })),
  );
  return fc.oneof(
    { weight: 6, arbitrary: leaf },
    { weight: 2, arbitrary: paren },
    { weight: 2, arbitrary: call },
  );
}

function factorArb(depth: number): fc.Arbitrary<Expr> {
  const primary = primaryArb(depth);
  const unary = fc.tuple(signArb, primary).map(([op, operand]) => unaryNode(op, operand));
  const doubleUnary = fc.tuple(signArb, unary).map(([op, operand]) => unaryNode(op, operand));
  return fc.oneof(
    { weight: 8, arbitrary: primary },
    { weight: 2, arbitrary: unary },
    { weight: 1, arbitrary: doubleUnary },
  );
}

/** A chain of factors joined by `*`, `/` or an implicit multiplication, grouped from the left. */
function termArb(depth: number): fc.Arbitrary<Expr> {
  const factor = factorArb(depth);
  const step = fc.tuple(fc.constantFrom<'*' | '/' | 'implicit'>('*', '/', 'implicit'), factor);
  return fc.tuple(factor, fc.array(step, { maxLength: 2 })).map(([first, rest]) => {
    let acc = first;
    for (const [op, right] of rest) {
      if (op === 'implicit' && endsWithParen(acc)) {
        const paren: Expr = right.kind === 'paren' ? right : { kind: 'paren', pos: PLACE, inner: right };
        acc = binaryNode('*', true, acc, paren);
      } else {
        acc = binaryNode(op === '/' ? '/' : '*', false, acc, right);
      }
    }
    return acc;
  });
}

/** A chain of terms joined by `+` or `-`, grouped from the left. */
function exprArb(depth: number): fc.Arbitrary<Expr> {
  const term = termArb(depth);
  const step = fc.tuple(signArb, term);
  return fc.tuple(term, fc.array(step, { maxLength: 2 })).map(([first, rest]) => {
    let acc = first;
    for (const [op, right] of rest) acc = binaryNode(op, false, acc, right);
    return acc;
  });
}

/** Expressions of nesting depth 0 to 3, so that depth 3 is reached regularly. */
const arbExpr: fc.Arbitrary<Expr> = fc.oneof(
  { weight: 2, arbitrary: exprArb(0) },
  { weight: 3, arbitrary: exprArb(1) },
  { weight: 3, arbitrary: exprArb(2) },
  { weight: 3, arbitrary: exprArb(3) },
);

// ---- Units_Declarations ---------------------------------------------------------------

interface PrintedUnit {
  readonly expr: UnitExpr;
  readonly text: string;
}

const gapArb = fc.constantFrom('', ' ', '\t', '  ');

const unitNameArb: fc.Arbitrary<string> = fc
  .tuple(
    fc.constantFrom(...UPPER, ...LOWER),
    fc.array(fc.constantFrom(...UPPER, ...LOWER, ...DIGITS, '_'), { maxLength: 6 }),
  )
  .map(([first, rest]) => first + rest.join(''))
  .filter((name) => name.toLowerCase() !== 'dimensionless');

/** An optional `^exponent`: its value and its text, with blanks where the grammar allows them. */
const exponentArb: fc.Arbitrary<{ readonly value: number | null; readonly text: string }> = fc
  .tuple(fc.option(fc.integer({ min: -99, max: 99 }), { nil: null }), gapArb, gapArb, fc.boolean())
  .map(([value, before, after, plus]) => ({
    value,
    text: value === null ? '' : `${before}^${after}${value < 0 ? '-' : plus ? '+' : ''}${Math.abs(value)}`,
  }));

function unitFactorArb(depth: number): fc.Arbitrary<PrintedUnit> {
  const simple: fc.Arbitrary<PrintedUnit> = fc
    .tuple(
      fc.oneof(
        unitNameArb.map((name) => ({ kind: 'name' as const, name, word: name })),
        fc.constant({ kind: 'one' as const, name: '', word: '1' }),
        fc
          .constantFrom('dimensionless', 'Dimensionless', 'DIMENSIONLESS', 'dImEnSiOnLeSs')
          .map((word) => ({ kind: 'dimensionless' as const, name: '', word })),
      ),
      exponentArb,
    )
    .map(([base, exponent]): PrintedUnit => {
      const text = base.word + exponent.text;
      if (base.kind === 'name') return { expr: { kind: 'name', name: base.name, exponent: exponent.value }, text };
      if (base.kind === 'one') return { expr: { kind: 'one', exponent: exponent.value }, text };
      return { expr: { kind: 'dimensionless', exponent: exponent.value }, text };
    });
  if (depth <= 0) return simple;
  const group = fc
    .tuple(unitExprArb(depth - 1), gapArb, gapArb, exponentArb)
    .map(([inner, open, close, exponent]): PrintedUnit => ({
      expr: { kind: 'group', inner: inner.expr, exponent: exponent.value },
      text: `(${open}${inner.text}${close})${exponent.text}`,
    }));
  return fc.oneof({ weight: 4, arbitrary: simple }, { weight: 1, arbitrary: group });
}

/** Factors joined by `*` or `/`, grouped from the left, so a product's right operand is a factor. */
function unitExprArb(depth: number): fc.Arbitrary<PrintedUnit> {
  const factor = unitFactorArb(depth);
  const step = fc.tuple(fc.constantFrom<'*' | '/'>('*', '/'), gapArb, gapArb, factor);
  return fc.tuple(factor, fc.array(step, { maxLength: 2 })).map(([first, rest]) => {
    let acc = first;
    for (const [op, before, after, right] of rest) {
      acc = {
        expr: { kind: 'product', op, left: acc.expr, right: right.expr },
        text: `${acc.text}${before}${op}${after}${right.text}`,
      };
    }
    return acc;
  });
}

const unitsDeclarationArb: fc.Arbitrary<UnitsDeclaration> = fc
  .tuple(unitExprArb(2), gapArb, gapArb)
  .map(([unit, open, close]) => ({
    pos: PLACE,
    raw: `(UNITS:${open}${unit.text}${close})`,
    text: unit.text,
    expr: unit.expr,
  }));

// ---- Statements -----------------------------------------------------------------------

/** Empty, plain text, or plain text around exactly one well-formed Units_Declaration. */
const commentArb: fc.Arbitrary<Comment> = fc.oneof(
  { weight: 3, arbitrary: fc.constant<Comment>({ text: '', units: null }) },
  { weight: 3, arbitrary: arbPlainText.map((text): Comment => ({ text, units: null })) },
  {
    weight: 4,
    arbitrary: fc.tuple(arbPlainText, unitsDeclarationArb, arbPlainText).map(([before, units, after]): Comment => {
      const text = [before, units.raw, after].filter((part) => part.length > 0).join(' ');
      return { text, units };
    }),
  },
);

const equationArb: fc.Arbitrary<Statement> = fc.oneof(
  fc
    .tuple(fc.constantFrom<'L' | 'R' | 'A' | 'N'>('L', 'R', 'A', 'N'), arbName, arbExpr, commentArb)
    .map(([kind, name, rhs, comment]): Statement => ({ kind, line: 1, bodyPos: PLACE, name, comment, rhs })),
  fc
    .tuple(arbName, arbSigned, commentArb)
    .map(([name, value, comment]): Statement => ({ kind: 'C', line: 1, bodyPos: PLACE, name, comment, value })),
  fc
    .tuple(arbName, fc.array(arbSigned, { minLength: 2, maxLength: 5 }), commentArb)
    .map(([name, values, comment]): Statement => ({ kind: 'T', line: 1, bodyPos: PLACE, name, comment, values })),
);

const specArb: fc.Arbitrary<Statement> = fc
  .tuple(arbUnsigned, arbUnsigned, arbUnsigned, arbUnsigned, commentArb)
  .map(([dt, length, prtper, pltper, comment]): Statement => ({
    kind: 'SPEC',
    line: 1,
    bodyPos: PLACE,
    dt,
    length,
    prtper,
    pltper,
    comment,
  }));

const printArb: fc.Arbitrary<Statement> = fc
  .tuple(fc.array(arbName, { minLength: 1, maxLength: 4 }), commentArb)
  .map(([names, comment]): Statement => ({
    kind: 'PRINT',
    line: 1,
    bodyPos: PLACE,
    names: names.map((name) => ({ name, pos: PLACE })),
    comment,
  }));

const symbolArb = fc.constantFrom(...UPPER, ...DIGITS, '*');
const entryArb: fc.Arbitrary<PlotEntry> = fc
  .tuple(arbName, symbolArb)
  .map(([name, symbol]) => ({ name, pos: PLACE, symbol, symbolPos: PLACE }));
const groupArb: fc.Arbitrary<ScaleGroup> = fc
  .tuple(
    fc.array(entryArb, { minLength: 1, maxLength: 3 }),
    fc.option(fc.tuple(arbSigned, arbSigned), { nil: null }),
  )
  .map(([entries, limits]) => ({
    entries,
    scale: limits === null ? null : { pos: PLACE, low: limits[0], high: limits[1] },
  }));
const plotArb: fc.Arbitrary<Statement> = fc
  .tuple(fc.array(groupArb, { minLength: 1, maxLength: 3 }), commentArb)
  .map(([groups, comment]): Statement => ({ kind: 'PLOT', line: 1, bodyPos: PLACE, groups, comment }));

const noteArb: fc.Arbitrary<Statement> = arbPlainText.map((text): Statement => ({ kind: 'NOTE', line: 1, text }));
const titleArb: fc.Arbitrary<Statement> = arbPlainText.map((text): Statement => ({ kind: '*', line: 1, text }));

const bodyStatementArb: fc.Arbitrary<Statement> = fc.oneof(
  { weight: 6, arbitrary: equationArb },
  { weight: 1, arbitrary: specArb },
  { weight: 1, arbitrary: printArb },
  { weight: 1, arbitrary: plotArb },
  { weight: 2, arbitrary: noteArb },
);

/** 0 to 24 Statements of every Keyword in any order, at most one title; lines count from 1. */
export const arbAst: fc.Arbitrary<Ast> = fc
  .tuple(
    fc.array(bodyStatementArb, { maxLength: 24 }),
    fc.option(fc.tuple(titleArb, fc.nat()), { nil: null }),
  )
  .map(([body, title]): Ast => {
    const statements: Statement[] = [...body];
    if (title !== null) statements.splice(title[1] % (statements.length + 1), 0, title[0]);
    return { statements: statements.map((statement, index) => ({ ...statement, line: index + 1 })) };
  });
