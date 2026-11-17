import type { UnitExpr, UnitsDeclaration } from '../ast.ts';
import { isBlank, trimBlanks } from '../text.ts';

/**
 * Units_Declarations in Comments (requirements 2.11 and 2.12).
 *
 * A Units_Declaration is `(UNITS:` followed by a unit expression and `)`. The unit
 * grammar is scanned iteratively, with an explicit stack for parentheses, so nesting
 * depth cannot exhaust the call stack. Blanks may appear between any two tokens, but
 * not inside a Unit_Name, a number, or between an exponent's sign and its digits.
 */

const OPENING = '(UNITS:';

export interface UnitsDefect {
  readonly code: 'P_UNITS_FORM' | 'P_SECOND_UNITS';
  /** Column of the `(` of the occurrence that the defect concerns. */
  readonly column: number;
  /** The Comment text from that `(` up to and including the next `)`, or to the end of the line. */
  readonly quoted: string;
  readonly message: string;
}

export interface UnitsParse {
  /** The first Units_Declaration, when it is well formed. */
  readonly units: UnitsDeclaration | null;
  /** At most one defect per Comment: a malformed first occurrence, otherwise a second occurrence. */
  readonly defect: UnitsDefect | null;
}

type ExpressionScan = { readonly ok: true; readonly expr: UnitExpr; readonly end: number } | { readonly ok: false };

interface Level {
  acc: UnitExpr | null;
  op: '*' | '/' | null;
}

function isLetter(character: string): boolean {
  return (character >= 'A' && character <= 'Z') || (character >= 'a' && character <= 'z');
}

function isNameCharacter(character: string): boolean {
  return isLetter(character) || (character >= '0' && character <= '9') || character === '_';
}

function isDigitCharacter(character: string): boolean {
  return character >= '0' && character <= '9';
}

function skipBlanks(text: string, from: number): number {
  let index = from;
  while (index < text.length && isBlank(text.charAt(index))) index += 1;
  return index;
}

/** Reads `^`, an optional sign and one or two digits at `index`. Returns the exponent and the end. */
function scanExponent(text: string, caret: number): { ok: true; exponent: number; end: number } | { ok: false } {
  let index = skipBlanks(text, caret + 1);
  let sign = 1;
  const signCharacter = text.charAt(index);
  if (signCharacter === '+' || signCharacter === '-') {
    if (signCharacter === '-') sign = -1;
    index += 1;
  }
  if (!isDigitCharacter(text.charAt(index))) return { ok: false };
  let magnitude = text.charCodeAt(index) - 48;
  index += 1;
  if (isDigitCharacter(text.charAt(index))) {
    magnitude = magnitude * 10 + (text.charCodeAt(index) - 48);
    index += 1;
  }
  if (isDigitCharacter(text.charAt(index))) return { ok: false }; // at most two digits
  return { ok: true, exponent: magnitude === 0 ? 0 : sign * magnitude, end: index };
}

/**
 * Scans a unit expression that starts at `start` (after `UNITS:`) up to the `)` that
 * closes the declaration. `end` is the index of that `)`.
 */
function scanUnitExpression(text: string, start: number): ExpressionScan {
  const stack: Level[] = [];
  let level: Level = { acc: null, op: null };
  let expectFactor = true;
  let index = skipBlanks(text, start);

  /** Joins a finished factor to the left-to-right chain of the current level. */
  const addFactor = (factor: UnitExpr): void => {
    if (level.acc === null || level.op === null) level.acc = factor;
    else level.acc = { kind: 'product', op: level.op, left: level.acc, right: factor };
    level.op = null;
  };

  /** Reads an optional `^exponent` after a factor. Returns false on a malformed exponent. */
  const withExponent = (build: (exponent: number | null) => UnitExpr): boolean => {
    const caret = skipBlanks(text, index);
    if (text.charAt(caret) !== '^') {
      addFactor(build(null));
      return true;
    }
    const scan = scanExponent(text, caret);
    if (!scan.ok) return false;
    addFactor(build(scan.exponent));
    index = scan.end;
    return true;
  };

  for (;;) {
    index = skipBlanks(text, index);
    if (index >= text.length) return { ok: false };
    const character = text.charAt(index);

    if (expectFactor) {
      if (isLetter(character)) {
        let end = index + 1;
        while (isNameCharacter(text.charAt(end))) end += 1;
        const word = text.slice(index, end);
        index = end;
        const isDimensionless = word.toLowerCase() === 'dimensionless';
        const ok = withExponent((exponent) =>
          isDimensionless ? { kind: 'dimensionless', exponent } : { kind: 'name', name: word, exponent },
        );
        if (!ok) return { ok: false };
        expectFactor = false;
      } else if (character === '1') {
        index += 1;
        if (!withExponent((exponent) => ({ kind: 'one', exponent }))) return { ok: false };
        expectFactor = false;
      } else if (character === '(') {
        stack.push(level);
        level = { acc: null, op: null };
        index += 1;
      } else {
        return { ok: false };
      }
      continue;
    }

    if (character === '*' || character === '/') {
      level.op = character;
      index += 1;
      expectFactor = true;
    } else if (character === ')') {
      const finished = level.acc;
      if (finished === null) return { ok: false };
      const parent = stack.pop();
      if (parent === undefined) return { ok: true, expr: finished, end: index };
      level = parent;
      index += 1;
      if (!withExponent((exponent) => ({ kind: 'group', inner: finished, exponent }))) return { ok: false };
    } else {
      return { ok: false };
    }
  }
}

/** The comment text from `index` up to and including the next `)`, or to the end of the text. */
function quotedFrom(rest: string, index: number): string {
  const close = rest.indexOf(')', index);
  return close === -1 ? rest.slice(index) : rest.slice(index, close + 1);
}

/**
 * Finds the Units_Declaration in the raw text after a Body (`rest`, whose first character
 * is in column `restColumn` of `line`). A malformed first `(UNITS:` occurrence gives
 * P_UNITS_FORM at its `(`; otherwise a second occurrence gives P_SECOND_UNITS at its `(`.
 */
export function parseUnits(rest: string, line: number, restColumn: number): UnitsParse {
  const first = rest.indexOf(OPENING);
  if (first === -1) return { units: null, defect: null };

  const scan = scanUnitExpression(rest, first + OPENING.length);
  if (!scan.ok) {
    const quoted = quotedFrom(rest, first);
    return {
      units: null,
      defect: {
        code: 'P_UNITS_FORM',
        column: restColumn + first,
        quoted,
        message: `Expected a Units_Declaration "(UNITS: unit expression)", where the unit expression joins Unit_Names, 1 and dimensionless with * and /, optionally with ^exponent and parentheses, but found '${quoted}'.`,
      },
    };
  }

  const units: UnitsDeclaration = {
    pos: { line, column: restColumn + first },
    raw: rest.slice(first, scan.end + 1),
    text: trimBlanks(rest.slice(first + OPENING.length, scan.end)),
    expr: scan.expr,
  };

  const second = rest.indexOf(OPENING, scan.end + 1);
  if (second === -1) return { units, defect: null };

  const quoted = quotedFrom(rest, second);
  return {
    units,
    defect: {
      code: 'P_SECOND_UNITS',
      column: restColumn + second,
      quoted,
      message: `Expected at most one Units_Declaration in a Comment, but found a second one: '${quoted}'.`,
    },
  };
}
