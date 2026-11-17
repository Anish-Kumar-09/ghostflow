import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Expr, Statement } from '../ast.ts';
import { arbAst, endsWithParen } from '../testing/arb-ast.testutil.ts';
import { arbMixedText, arbModelText, canonicalLayout, literalText, printWithLayout } from '../testing/arb-model-text.testutil.ts';
import { deepEqual } from '../testing/deep-equal.testutil.ts';
import { stripPositions } from '../testing/strip-positions.testutil.ts';
import { parse } from './parse.ts';

const CODES = new Set([
  'P_LEADING_BLANK',
  'P_UNKNOWN_KEYWORD',
  'P_MISSING_BODY',
  'P_SECOND_TITLE',
  'P_BAD_CHARACTER',
  'P_UNKNOWN_FUNCTION',
  'P_BODY_FORM',
  'P_UNITS_FORM',
  'P_SECOND_UNITS',
]);

describe('Parser properties', () => {
  // Feature: dynamo-interpreter, Property 1: Parser never throws
  it('Property 1: Parser never throws', () => {
    // Validates: Requirements 3.4
    fc.assert(
      fc.property(arbMixedText, (text) => {
        const result = parse(text);
        if (result.ok) {
          expect(Array.isArray(result.ast.statements)).toBe(true);
          return;
        }
        expect(result.diagnostics.length).toBeGreaterThan(0);
        for (const diagnostic of result.diagnostics) {
          expect(Number.isInteger(diagnostic.line) && diagnostic.line >= 1).toBe(true);
          expect(Number.isInteger(diagnostic.column) && diagnostic.column >= 1).toBe(true);
          expect(CODES.has(diagnostic.code)).toBe(true);
          expect(diagnostic.message.length).toBeGreaterThan(0);
        }
      }),
      { numRuns: 100 },
    );
  });

  it('parses every Model_Text_Generator text without Diagnostics (Property 3 relies on it)', () => {
    fc.assert(
      fc.property(arbModelText, (text) => {
        const result = parse(text);
        if (!result.ok) throw new Error(`Diagnostics for generated text: ${JSON.stringify(result.diagnostics)}`);
        expect(result.ok).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  it('reads the canonical text of every generated AST back as that AST (generator consistency)', () => {
    fc.assert(
      fc.property(arbAst, (ast) => {
        const result = parse(printWithLayout(ast, canonicalLayout(ast)));
        if (!result.ok) throw new Error(`Diagnostics for generated AST: ${JSON.stringify(result.diagnostics)}`);
        expect(deepEqual(stripPositions(result.ast), stripPositions(ast))).toBe(true);
      }),
      { numRuns: 100 },
    );
  });
});

/** Features of the generated ASTs, counted over a fixed sample. */
function features(): Record<string, number> {
  const counts: Record<string, number> = {};
  const note = (name: string): void => {
    counts[name] = (counts[name] ?? 0) + 1;
  };
  const visit = (expr: Expr, depth: number): void => {
    note(`expr:${expr.kind}`);
    if (depth >= 3) note('depth3');
    switch (expr.kind) {
      case 'unary':
        visit(expr.operand, depth + 1);
        break;
      case 'binary':
        if (expr.implicit) note('implicit');
        if (!expr.implicit && endsWithParen(expr.left)) note('explicit-after-paren');
        visit(expr.left, depth + 1);
        visit(expr.right, depth + 1);
        break;
      case 'paren':
        visit(expr.inner, depth + 1);
        break;
      case 'call':
        note(`call:${expr.fn}`);
        for (const argument of expr.args) visit(argument, depth + 1);
        break;
      default:
        break;
    }
  };
  for (const ast of fc.sample(arbAst, { numRuns: 300, seed: 7 })) {
    for (const statement of ast.statements) {
      note(`statement:${statement.kind}`);
      const own: Statement = statement;
      if ('rhs' in own) visit(own.rhs, 0);
      if ('comment' in own && own.comment.units !== null) note('units');
      if (own.kind === 'C' && Object.is(own.value, -0)) note('C:-0');
      if (own.kind === 'C' && own.value < 0) note('C:negative');
    }
  }
  return counts;
}

describe('generator coverage', () => {
  it('produces every Keyword, every expression kind, every Built_In and the hard cases', () => {
    const counts = features();
    const required = [
      ...['*', 'NOTE', 'L', 'R', 'A', 'C', 'N', 'T', 'SPEC', 'PRINT', 'PLOT'].map((kind) => `statement:${kind}`),
      ...['num', 'ref', 'call', 'unary', 'binary', 'paren'].map((kind) => `expr:${kind}`),
      ...['MIN', 'MAX', 'CLIP', 'SWITCH', 'TABLE', 'TABHL', 'SMOOTH', 'DELAY1', 'DELAY3', 'STEP', 'RAMP', 'PULSE', 'NOISE'].map(
        (fn) => `call:${fn}`,
      ),
      'implicit',
      'explicit-after-paren',
      'depth3',
      'units',
      'C:-0',
      'C:negative',
    ];
    for (const name of required) expect(counts[name] ?? 0, name).toBeGreaterThan(0);
  });

  it('spells literals in every variant that reads back as the same double', () => {
    const values = [0, 0.5, 42, 100, 0.1, 1e-7, 1e20, 1e21, 5e-324, 123456.789, Number.MAX_VALUE];
    for (const value of values) {
      for (let spelling = 0; spelling <= 5; spelling += 1) {
        const text = literalText(value, spelling, false);
        expect(Number(text), `${spelling}: ${text}`).toBe(value);
        expect(text, text).toMatch(/^[0-9.E+-]+$/);
      }
    }
    expect(literalText(0.5, 1, false)).toBe('.5');
    expect(literalText(42, 2, false)).toBe('42.');
    expect(literalText(5, 3, false)).toBe('5E+0');
    expect(literalText(5, 4, false)).toBe('5E0');
    expect(literalText(5, 5, false)).toBe('5E-0');
    expect(literalText(-0, 0, true)).toBe('-0');
    expect(literalText(0, 4, true)).toBe('+0E0');
    expect(literalText(-1.5, 3, true)).toBe('-1.5E+0');
  });
});
