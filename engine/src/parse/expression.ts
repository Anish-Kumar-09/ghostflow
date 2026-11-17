import { isBuiltInName, type Expr, type Pos, type Subscript } from '../ast.ts';
import { isDigit, isUpperLetter, scanName, scanNumber } from './literal.ts';

/**
 * Iterative expression parser (requirements 2.7 and 2.8).
 *
 * An operator-precedence parser with two states, operand-expected and
 * operator-expected, an operator stack and a stack of open frames (parentheses and
 * calls). It never recurses, so nesting depth cannot exhaust the call stack.
 *
 * Precedence: binary `+` and `-` are 1, binary `*` and `/` are 2 and unary signs are 3;
 * equal precedences group from the left. A `)` immediately followed by `(` is a
 * multiplication of precedence 2 that is marked as implicit and whose operator
 * position is the `(`.
 */

export interface ExpressionParse {
  /** The expression, or null when the text is not a complete expression. */
  readonly expr: Expr | null;
  /**
   * Index in the text of the first character that cannot continue an expression, or the
   * length of the text when it ends before the expression is complete. Null when the
   * expression is complete.
   */
  readonly formError: number | null;
  /** The first `NAME(` whose NAME is not a Built_In, found before the scan stopped. */
  readonly unknownFunction: { readonly index: number; readonly name: string } | null;
}

type Operator =
  | { readonly unary: true; readonly op: '+' | '-'; readonly index: number }
  | {
      readonly unary: false;
      readonly op: '+' | '-' | '*' | '/';
      readonly prec: 1 | 2;
      readonly index: number;
      readonly implicit: boolean;
    };

interface Frame {
  readonly kind: 'paren' | 'call';
  readonly index: number; // the `(` of a parenthesis, the first character of a call's Name
  readonly name: string; // calls only
  readonly opBase: number; // operators below this index belong to enclosing frames
  readonly args: Expr[]; // calls only: the finished arguments
}

const UNARY_PRECEDENCE = 3;

/**
 * Parses `text` from `start` to its end as one expression. `line` and `bodyColumn` give
 * the Source_Position of `text[0]`, so a node at index i has column `bodyColumn + i`.
 */
export function parseExpression(text: string, start: number, line: number, bodyColumn: number): ExpressionParse {
  const pos = (index: number): Pos => ({ line, column: bodyColumn + index });
  const values: Expr[] = [];
  const ops: Operator[] = [];
  const frames: Frame[] = [];
  let unknownFunction: { index: number; name: string } | null = null;
  let expectOperand = true;
  let afterClose = false; // the previous token was a `)`
  let justOpenedCall = false; // the previous token was the `(` of a call
  let index = start;

  const fail = (at: number): ExpressionParse => ({ expr: null, formError: at, unknownFunction });
  const frameBase = (): number => frames.at(-1)?.opBase ?? 0;

  const reduceOne = (): void => {
    const operator = ops.pop();
    if (operator === undefined) return;
    if (operator.unary) {
      const operand = values.pop();
      if (operand === undefined) return;
      values.push({ kind: 'unary', pos: pos(operator.index), op: operator.op, operand });
      return;
    }
    const right = values.pop();
    const left = values.pop();
    if (left === undefined || right === undefined) return;
    values.push({
      kind: 'binary',
      pos: left.pos,
      opPos: pos(operator.index),
      op: operator.op,
      implicit: operator.implicit,
      left,
      right,
    });
  };

  /** Reduces the operators of the innermost frame whose precedence is at least `minimum`. */
  const reduce = (minimum: number): void => {
    const base = frameBase();
    for (;;) {
      const top = ops.at(-1);
      if (ops.length <= base || top === undefined) return;
      if ((top.unary ? UNARY_PRECEDENCE : top.prec) < minimum) return;
      reduceOne();
    }
  };

  while (index < text.length) {
    const character = text.charAt(index);

    if (expectOperand) {
      if (isDigit(character) || character === '.') {
        const scan = scanNumber(text, index);
        if (!scan.ok) return fail(scan.at);
        values.push({ kind: 'num', pos: pos(index), value: scan.value });
        index = scan.end;
        expectOperand = false;
        afterClose = false;
        justOpenedCall = false;
      } else if (isUpperLetter(character)) {
        const nameEnd = scanName(text, index);
        const name = text.slice(index, nameEnd);
        justOpenedCall = false;
        afterClose = false;
        if (text.charAt(nameEnd) === '(') {
          if (unknownFunction === null && !isBuiltInName(name)) unknownFunction = { index, name };
          frames.push({ kind: 'call', index, name, opBase: ops.length, args: [] });
          index = nameEnd + 1;
          justOpenedCall = true;
        } else {
          let subscript: Subscript | null = null;
          let end = nameEnd;
          if (text.charAt(end) === '.') {
            const letter = text.charAt(end + 1);
            let found: Subscript;
            if (letter === 'J') {
              found = text.charAt(end + 2) === 'K' ? 'JK' : 'J';
            } else if (letter === 'K') {
              found = text.charAt(end + 2) === 'L' ? 'KL' : 'K';
            } else {
              return fail(end + 1);
            }
            subscript = found;
            end += 1 + found.length;
          }
          values.push({ kind: 'ref', pos: pos(index), name, subscript });
          index = end;
          expectOperand = false;
        }
      } else if (character === '(') {
        frames.push({ kind: 'paren', index, name: '', opBase: ops.length, args: [] });
        index += 1;
        justOpenedCall = false;
        afterClose = false;
      } else if (character === '+' || character === '-') {
        ops.push({ unary: true, op: character, index });
        index += 1;
        justOpenedCall = false;
        afterClose = false;
      } else if (character === ')' && justOpenedCall) {
        const frame = frames.pop();
        if (frame === undefined) return fail(index);
        values.push(callNode(frame, pos));
        index += 1;
        expectOperand = false;
        afterClose = true;
        justOpenedCall = false;
      } else {
        return fail(index);
      }
      continue;
    }

    if (character === '+' || character === '-') {
      reduce(1);
      ops.push({ unary: false, op: character, prec: 1, index, implicit: false });
      index += 1;
      expectOperand = true;
      afterClose = false;
    } else if (character === '*' || character === '/') {
      reduce(2);
      ops.push({ unary: false, op: character, prec: 2, index, implicit: false });
      index += 1;
      expectOperand = true;
      afterClose = false;
    } else if (character === '(' && afterClose) {
      reduce(2);
      ops.push({ unary: false, op: '*', prec: 2, index, implicit: true });
      expectOperand = true;
      afterClose = false;
    } else if (character === ')') {
      const frame = frames.at(-1);
      if (frame === undefined) return fail(index);
      reduce(1);
      const last = values.pop();
      if (last === undefined) return fail(index);
      frames.pop();
      if (frame.kind === 'paren') {
        values.push({ kind: 'paren', pos: pos(frame.index), inner: last });
      } else {
        frame.args.push(last);
        values.push(callNode(frame, pos));
      }
      index += 1;
      afterClose = true;
    } else if (character === ',') {
      const frame = frames.at(-1);
      if (frame === undefined || frame.kind !== 'call') return fail(index);
      reduce(1);
      const argument = values.pop();
      if (argument === undefined) return fail(index);
      frame.args.push(argument);
      index += 1;
      expectOperand = true;
      afterClose = false;
    } else {
      return fail(index);
    }
  }

  if (expectOperand || frames.length > 0) return fail(text.length);
  reduce(1);
  const expr = values.pop();
  if (expr === undefined || values.length > 0) return fail(text.length);
  return { expr, formError: null, unknownFunction };
}

/**
 * The node for a closed call frame. For a call whose Name is not a Built_In the Parser
 * has already recorded P_UNKNOWN_FUNCTION and no AST is returned, so a reference to the
 * Name stands in for the call.
 */
function callNode(frame: Frame, pos: (index: number) => Pos): Expr {
  if (isBuiltInName(frame.name)) {
    return { kind: 'call', pos: pos(frame.index), fn: frame.name, args: frame.args };
  }
  return { kind: 'ref', pos: pos(frame.index), name: frame.name, subscript: null };
}
