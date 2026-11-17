import * as fc from 'fast-check';
import type { Ast, Expr, ScaleGroup, Statement } from '../ast.ts';
import { arbAst } from './arb-ast.testutil.ts';

/**
 * The Model_Text_Generator (requirements glossary): an AST from the AST_Generator, written
 * by a test-only variant printer. The printer is independent of the Pretty_Printer: it
 * varies line endings, a leading byte-order mark, blank-only lines, the blanks around
 * Keyword, Body and Comment, SPEC separators and the spelling of numeric literals, and
 * every variant is text that the Parser reads as the same AST.
 */

export type LineEnding = '\n' | '\r\n';

export interface BlankLine {
  readonly content: string; // blanks only
  readonly ending: LineEnding;
}

export interface StatementLayout {
  readonly blankLinesBefore: readonly BlankLine[];
  readonly ending: LineEnding;
  readonly keywordGap: string; // one to three blanks between a Keyword and its Body or text
  readonly titleGap: string; // zero to three blanks between `*` and the title text
  readonly commentGap: string; // one to three blanks between a Body and its Comment
  readonly trailing: string; // zero to two blanks at the end of the line
  readonly specSeparator: '/' | ',';
  readonly spelling: number; // 0 to 5, see `literalText`
}

export interface TextLayout {
  readonly bom: boolean;
  readonly finalLineEnding: boolean;
  readonly statements: readonly StatementLayout[];
}

/**
 * The text of a numeric literal that the Parser reads as `value`. `spelling` picks the
 * variant: 0 canonical; 1 without the leading zero (`.5`); 2 with a trailing point
 * (`42.`); 3 and 4 with an exponent (`5E+0`, `5E0`); 5 as 4 but with `E-0` for a zero
 * exponent. A `signed` literal also gets `-` for negative values and -0, and `+` for
 * the others in spellings 4 and 5.
 */
export function literalText(value: number, spelling: number, signed: boolean): string {
  const negative = value < 0 || Object.is(value, -0);
  const magnitude = Math.abs(value);
  const canonical = String(magnitude).replace('e', 'E');
  const exponential = magnitude.toExponential().replace('e', 'E');
  let text: string;
  switch (spelling) {
    case 1:
      text = canonical.startsWith('0.') ? canonical.slice(1) : canonical;
      break;
    case 2:
      text = /^[0-9]+$/.test(canonical) ? `${canonical}.` : canonical;
      break;
    case 3:
      text = exponential;
      break;
    case 4:
      text = exponential.replace('E+', 'E');
      break;
    case 5:
      text = exponential.endsWith('E+0') ? exponential.replace('E+0', 'E-0') : exponential.replace('E+', 'E');
      break;
    default:
      text = canonical;
  }
  const sign = negative ? '-' : signed && spelling >= 4 ? '+' : '';
  return sign + text;
}

function printExpr(expr: Expr, spelling: number): string {
  switch (expr.kind) {
    case 'num':
      return literalText(expr.value, spelling, false);
    case 'ref':
      return expr.name + (expr.subscript === null ? '' : `.${expr.subscript}`);
    case 'call':
      return `${expr.fn}(${expr.args.map((argument) => printExpr(argument, spelling)).join(',')})`;
    case 'unary':
      return `${expr.op}${printExpr(expr.operand, spelling)}`;
    case 'binary':
      return `${printExpr(expr.left, spelling)}${expr.implicit ? '' : expr.op}${printExpr(expr.right, spelling)}`;
    case 'paren':
      return `(${printExpr(expr.inner, spelling)})`;
  }
}

function printGroup(group: ScaleGroup, spelling: number): string {
  const entries = group.entries.map((entry) => `${entry.name}=${entry.symbol}`).join(',');
  if (group.scale === null) return entries;
  const low = literalText(group.scale.low, spelling, true);
  const high = literalText(group.scale.high, spelling, true);
  return `${entries}(${low},${high})`;
}

/** The Body of a Statement that has one, without blanks. */
function printBody(statement: Statement, layout: StatementLayout): string {
  const { spelling } = layout;
  switch (statement.kind) {
    case 'L':
    case 'A':
      return `${statement.name}.K=${printExpr(statement.rhs, spelling)}`;
    case 'R':
      return `${statement.name}.KL=${printExpr(statement.rhs, spelling)}`;
    case 'N':
      return `${statement.name}=${printExpr(statement.rhs, spelling)}`;
    case 'C':
      return `${statement.name}=${literalText(statement.value, spelling, true)}`;
    case 'T':
      return `${statement.name}=${statement.values.map((value) => literalText(value, spelling, true)).join('/')}`;
    case 'SPEC': {
      const separator = layout.specSeparator;
      const value = (x: number): string => literalText(x, spelling, false);
      return `DT=${value(statement.dt)}${separator}LENGTH=${value(statement.length)}${separator}PRTPER=${value(statement.prtper)}${separator}PLTPER=${value(statement.pltper)}`;
    }
    case 'PRINT':
      return statement.names.map((name) => name.name).join(',');
    case 'PLOT':
      return statement.groups.map((group) => printGroup(group, spelling)).join('/');
    case '*':
    case 'NOTE':
      return '';
  }
}

function printLine(statement: Statement, layout: StatementLayout): string {
  switch (statement.kind) {
    case '*':
      return `*${statement.text.length > 0 ? layout.titleGap : ''}${statement.text}${layout.trailing}`;
    case 'NOTE':
      return statement.text.length > 0
        ? `NOTE${layout.keywordGap}${statement.text}${layout.trailing}`
        : `NOTE${layout.trailing}`;
    default: {
      const comment = statement.comment.text;
      const tail = comment.length > 0 ? `${layout.commentGap}${comment}` : '';
      return `${statement.kind}${layout.keywordGap}${printBody(statement, layout)}${tail}${layout.trailing}`;
    }
  }
}

/** Writes the AST with the given layout. `layout.statements` has one entry per Statement. */
export function printWithLayout(ast: Ast, layout: TextLayout): string {
  let text = layout.bom ? '\uFEFF' : '';
  ast.statements.forEach((statement, index) => {
    const own = layout.statements[index];
    if (own === undefined) throw new RangeError(`no layout for Statement ${index}`);
    for (const blank of own.blankLinesBefore) text += blank.content + blank.ending;
    text += printLine(statement, own);
    if (index < ast.statements.length - 1 || layout.finalLineEnding) text += own.ending;
  });
  return text;
}

/** One blank between parts, `\n` line endings, canonical literals, `/` separators, nothing else. */
export function canonicalLayout(ast: Ast): TextLayout {
  return {
    bom: false,
    finalLineEnding: true,
    statements: ast.statements.map(() => ({
      blankLinesBefore: [],
      ending: '\n' as const,
      keywordGap: ' ',
      titleGap: '',
      commentGap: ' ',
      trailing: '',
      specSeparator: '/' as const,
      spelling: 0,
    })),
  };
}

const endingArb = fc.constantFrom<LineEnding>('\n', '\r\n');
const blanksArb = (minLength: number, maxLength: number): fc.Arbitrary<string> =>
  fc.array(fc.constantFrom(' ', '\t'), { minLength, maxLength }).map((blanks) => blanks.join(''));

const statementLayoutArb: fc.Arbitrary<StatementLayout> = fc.record({
  blankLinesBefore: fc.array(fc.record({ content: blanksArb(0, 3), ending: endingArb }), { maxLength: 2 }),
  ending: endingArb,
  keywordGap: blanksArb(1, 3),
  titleGap: blanksArb(0, 3),
  commentGap: blanksArb(1, 3),
  trailing: blanksArb(0, 2),
  specSeparator: fc.constantFrom<'/' | ','>('/', ','),
  spelling: fc.integer({ min: 0, max: 5 }),
});

/** Model_Texts with layout and spelling variants that the Parser accepts without Diagnostics. */
export const arbModelText: fc.Arbitrary<string> = arbAst.chain((ast) =>
  fc
    .tuple(
      fc.array(statementLayoutArb, { minLength: ast.statements.length, maxLength: ast.statements.length }),
      fc.boolean(),
      fc.boolean(),
    )
    .map(([statements, bom, finalLineEnding]) => printWithLayout(ast, { bom, finalLineEnding, statements })),
);

// ---- the character mixer of Property 1 ------------------------------------------------

const PIECES: readonly string[] = [
  'L ', 'R ', 'A ', 'C ', 'N ', 'T ', 'SPEC ', 'PRINT ', 'PLOT ', 'NOTE ', '*', 'NOTE',
  ' ', '\t', '  ', '(UNITS:', ' (UNITS: ', '(UNITS: a/b)', '\r', '\n', '\r\n', ')(', '.JK', '.KL', '.K', '.J',
  'MIN(', 'DELAY3(', 'NOISE()', ')', '(', ',', '/', '=', '+', '-', '*', 'E+', 'E-', '1E400', 'DT', 'TIME.K',
];

const pieceArb: fc.Arbitrary<string> = fc.oneof(
  { weight: 4, arbitrary: fc.constantFrom(...PIECES) },
  { weight: 2, arbitrary: fc.array(fc.constantFrom(...'ABCXYZ0129+-*/().,='), { maxLength: 6 }).map((chars) => chars.join('')) },
  { weight: 1, arbitrary: fc.integer({ min: 0xd800, max: 0xdfff }).map((code) => String.fromCharCode(code)) },
  { weight: 1, arbitrary: fc.string({ unit: 'binary', maxLength: 6 }) },
);

/**
 * Lines of a Model_Text_Generator text joined with random pieces (Keywords, Body
 * alphabet characters, blanks, `(UNITS:`, `\r`, line endings, `)(`, `.JK`, `MIN(`, lone
 * surrogates and arbitrary code units), cut to at most 2 000 code units.
 */
export const arbMixedText: fc.Arbitrary<string> = arbModelText.chain((text) => {
  const lines = text.split('\n');
  const lineArb = fc.constantFrom(...lines).map((line) => `${line}\n`);
  return fc
    .array(fc.oneof({ weight: 3, arbitrary: lineArb }, { weight: 3, arbitrary: pieceArb }), { maxLength: 60 })
    .map((parts) => parts.join('').slice(0, 2000));
});
