import type { Expr, NameRef, PlotEntry, PlotScale, Pos, ScaleGroup } from '../ast.ts';
import { parseExpression } from './expression.ts';
import { isDigit, isUpperLetter, scanName, scanNumber } from './literal.ts';
import type { BodyKeyword } from './line.ts';

/**
 * Body forms (requirements 2.9 and 2.10). Each Body is read by a scanner that knows, at
 * every position, which characters may come next. The first character with no allowed
 * transition gives the P_BODY_FORM index (requirement 2.12); a Body that ends in a state
 * that is not final gives `body.length`, the column just after the Body.
 */

export type BodyContent =
  | { readonly kind: 'L' | 'R' | 'A' | 'N'; readonly name: string; readonly rhs: Expr }
  | { readonly kind: 'C'; readonly name: string; readonly value: number }
  | { readonly kind: 'T'; readonly name: string; readonly values: readonly number[] }
  | {
      readonly kind: 'SPEC';
      readonly dt: number;
      readonly length: number;
      readonly prtper: number;
      readonly pltper: number;
    }
  | { readonly kind: 'PRINT'; readonly names: readonly NameRef[] }
  | { readonly kind: 'PLOT'; readonly groups: readonly ScaleGroup[] };

export interface BodyParse {
  /** The content when the Body has the form of its Keyword, otherwise null. */
  readonly content: BodyContent | null;
  /**
   * Index in the Body of the first character that cannot follow the characters before
   * it in any Body of this form, or `body.length` when the Body ends before the form is
   * complete. Null when the Body has its form.
   */
  readonly formError: number | null;
  /** The first `NAME(` in a right side whose NAME is not a Built_In, by index in the Body. */
  readonly unknownFunction: { readonly index: number; readonly name: string } | null;
}

/** The form that each Keyword requires, as the message of a P_BODY_FORM Diagnostic states it. */
export const BODY_FORMS: Readonly<Record<BodyKeyword, string>> = {
  L: 'NAME.K=expression',
  R: 'NAME.KL=expression',
  A: 'NAME.K=expression',
  C: 'NAME=number, a numeric literal with an optional sign',
  N: 'NAME=expression',
  T: 'NAME=v1/v2/.../vn, at least two numeric literals with optional signs',
  SPEC: 'DT=v/LENGTH=v/PRTPER=v/PLTPER=v with unsigned numeric literals and the same separator, / or ",", throughout',
  PRINT: 'one or more Names separated by commas',
  PLOT: 'NAME=SYMBOL entries separated by commas, each Scale_Group optionally followed by (LOW,HIGH), the Scale_Groups separated by /',
};

type Scan<T> = { readonly ok: true; readonly value: T; readonly end: number } | { readonly ok: false; readonly at: number };

/** A Signed_Literal: a numeric literal with one optional `+` or `-`, so `-0` stays -0. */
function scanSigned(text: string, start: number): Scan<number> {
  const sign = text.charAt(start);
  const digitsAt = sign === '+' || sign === '-' ? start + 1 : start;
  const scan = scanNumber(text, digitsAt);
  if (!scan.ok) return { ok: false, at: scan.at };
  return { ok: true, value: sign === '-' ? -scan.value : scan.value, end: scan.end };
}

/** Reads `NAME`, then `.K` (L, A), `.KL` (R) or nothing (C, N, T), then `=`. */
function scanHead(keyword: 'L' | 'R' | 'A' | 'C' | 'N' | 'T', body: string): Scan<string> {
  if (!isUpperLetter(body.charAt(0))) return { ok: false, at: 0 };
  const nameEnd = scanName(body, 0);
  let index = nameEnd;
  if (keyword === 'L' || keyword === 'A' || keyword === 'R') {
    if (body.charAt(index) !== '.') return { ok: false, at: index };
    if (body.charAt(index + 1) !== 'K') return { ok: false, at: index + 1 };
    index += 2;
    if (keyword === 'R') {
      if (body.charAt(index) !== 'L') return { ok: false, at: index };
      index += 1;
    }
  }
  if (body.charAt(index) !== '=') return { ok: false, at: index };
  return { ok: true, value: body.slice(0, nameEnd), end: index + 1 };
}

function incomplete(body: string): BodyParse {
  return { content: null, formError: body.length, unknownFunction: null };
}

function formErrorAt(at: number): BodyParse {
  return { content: null, formError: at, unknownFunction: null };
}

function valid(content: BodyContent): BodyParse {
  return { content, formError: null, unknownFunction: null };
}

function parseSpec(body: string): BodyParse {
  const labels = ['DT=', 'LENGTH=', 'PRTPER=', 'PLTPER='] as const;
  const values: number[] = [];
  let separator: string | null = null;
  let index = 0;
  for (const [position, label] of labels.entries()) {
    if (position > 0) {
      const character = body.charAt(index);
      if (character !== '/' && character !== ',') return formErrorAt(index);
      if (separator === null) separator = character;
      else if (character !== separator) return formErrorAt(index);
      index += 1;
    }
    for (const expected of label) {
      if (body.charAt(index) !== expected) return formErrorAt(index);
      index += 1;
    }
    const scan = scanNumber(body, index);
    if (!scan.ok) return formErrorAt(scan.at);
    values.push(scan.value);
    index = scan.end;
  }
  if (index !== body.length) return formErrorAt(index);
  const [dt = 0, length = 0, prtper = 0, pltper = 0] = values;
  return valid({ kind: 'SPEC', dt, length, prtper, pltper });
}

function parsePrint(body: string, line: number, bodyColumn: number): BodyParse {
  const names: NameRef[] = [];
  let index = 0;
  for (;;) {
    if (!isUpperLetter(body.charAt(index))) return formErrorAt(index);
    const end = scanName(body, index);
    names.push({ name: body.slice(index, end), pos: { line, column: bodyColumn + index } });
    index = end;
    if (index === body.length) break;
    if (body.charAt(index) !== ',') return formErrorAt(index);
    index += 1;
  }
  return valid({ kind: 'PRINT', names });
}

function parsePlot(body: string, line: number, bodyColumn: number): BodyParse {
  const pos = (index: number): Pos => ({ line, column: bodyColumn + index });
  const groups: ScaleGroup[] = [];
  let index = 0;
  for (;;) {
    const entries: PlotEntry[] = [];
    let scale: PlotScale | null = null;
    for (;;) {
      if (!isUpperLetter(body.charAt(index))) return formErrorAt(index);
      const nameEnd = scanName(body, index);
      const name = body.slice(index, nameEnd);
      const namePos = pos(index);
      index = nameEnd;
      if (body.charAt(index) !== '=') return formErrorAt(index);
      index += 1;
      const symbol = body.charAt(index);
      if (!isUpperLetter(symbol) && !isDigit(symbol) && symbol !== '*') return formErrorAt(index);
      entries.push({ name, pos: namePos, symbol, symbolPos: pos(index) });
      index += 1;
      const next = body.charAt(index);
      if (next === ',') {
        index += 1;
        continue;
      }
      if (next === '(') {
        const scalePos = pos(index);
        index += 1;
        const low = scanSigned(body, index);
        if (!low.ok) return formErrorAt(low.at);
        index = low.end;
        if (body.charAt(index) !== ',') return formErrorAt(index);
        index += 1;
        const high = scanSigned(body, index);
        if (!high.ok) return formErrorAt(high.at);
        index = high.end;
        if (body.charAt(index) !== ')') return formErrorAt(index);
        index += 1;
        scale = { pos: scalePos, low: low.value, high: high.value };
      }
      break;
    }
    groups.push({ entries, scale });
    if (index === body.length) break;
    if (body.charAt(index) !== '/') return formErrorAt(index);
    index += 1;
  }
  return valid({ kind: 'PLOT', groups });
}

/**
 * Parses the Body of one Statement. `line` and `bodyColumn` give the Source_Position of
 * the Body's first character, so a node at index i has column `bodyColumn + i`.
 */
export function parseBody(keyword: BodyKeyword, body: string, line: number, bodyColumn: number): BodyParse {
  switch (keyword) {
    case 'SPEC':
      return parseSpec(body);
    case 'PRINT':
      return parsePrint(body, line, bodyColumn);
    case 'PLOT':
      return parsePlot(body, line, bodyColumn);
    case 'L':
    case 'R':
    case 'A':
    case 'N': {
      const head = scanHead(keyword, body);
      if (!head.ok) return formErrorAt(head.at);
      const parsed = parseExpression(body, head.end, line, bodyColumn);
      if (parsed.expr === null) {
        return { content: null, formError: parsed.formError ?? body.length, unknownFunction: parsed.unknownFunction };
      }
      return {
        content: { kind: keyword, name: head.value, rhs: parsed.expr },
        formError: null,
        unknownFunction: parsed.unknownFunction,
      };
    }
    case 'C': {
      const head = scanHead(keyword, body);
      if (!head.ok) return formErrorAt(head.at);
      const literal = scanSigned(body, head.end);
      if (!literal.ok) return formErrorAt(literal.at);
      if (literal.end !== body.length) return formErrorAt(literal.end);
      return valid({ kind: 'C', name: head.value, value: literal.value });
    }
    case 'T': {
      const head = scanHead(keyword, body);
      if (!head.ok) return formErrorAt(head.at);
      const values: number[] = [];
      let index = head.end;
      for (;;) {
        const literal = scanSigned(body, index);
        if (!literal.ok) return formErrorAt(literal.at);
        values.push(literal.value);
        index = literal.end;
        if (index === body.length) break;
        if (body.charAt(index) !== '/') return formErrorAt(index);
        index += 1;
      }
      if (values.length < 2) return incomplete(body);
      return valid({ kind: 'T', name: head.value, values });
    }
  }
}
