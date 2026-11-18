import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Ast, Expr } from '../ast.ts';
import { parse } from '../parse/parse.ts';
import { arbModel, arbSeed, arbSettings } from '../testing/arb-model.testutil.ts';
import { modelOf } from '../testing/base-model.testutil.ts';
import { run } from './run.ts';
import type { RunResult } from './types.ts';

/** One Rate term of an `L` Equation, with its sign. */
interface Term {
  readonly rate: string;
  readonly sign: 1 | -1;
}

/**
 * The signed Rate terms of the `L` Equation `X.K=X.J+(DT)(S)` or `X.K=X.J+DT*(S)`, where S is
 * a left-grouped chain of + and - over Rate references and the first term may have a unary sign.
 * A Rate written twice gives two terms.
 */
function termsOf(rhs: Expr): Term[] {
  const product = rhs.kind === 'binary' ? rhs.right : null;
  if (product?.kind !== 'binary' || product.right.kind !== 'paren') throw new Error('an L Equation not of form 1L');
  const terms: Term[] = [];
  let node: Expr = product.right.inner;
  while (node.kind === 'binary') {
    if (node.right.kind !== 'ref') throw new Error('a term that is not a Rate reference');
    terms.unshift({ rate: node.right.name, sign: node.op === '-' ? -1 : 1 });
    node = node.left;
  }
  const first = node.kind === 'unary' ? node.operand : node;
  if (first.kind !== 'ref') throw new Error('a first term that is not a Rate reference');
  terms.unshift({ rate: first.name, sign: node.kind === 'unary' && node.op === '-' ? -1 : 1 });
  return terms;
}

function levelsOf(ast: Ast): { readonly name: string; readonly terms: Term[] }[] {
  return ast.statements.flatMap((statement) => (statement.kind === 'L' ? [{ name: statement.name, terms: termsOf(statement.rhs) }] : []));
}

function seriesOf(result: RunResult, name: string): readonly number[] {
  return result.variables.find((variable) => variable.name === name)?.values ?? [];
}

/**
 * Checks Conservation_Tolerance (requirement 8.7): at every step k, L(k) is within 1e-9 of
 * L(0) + sum over i < k of DT × (inflows(i) - outflows(i)), relative to L(0) and the sum of
 * DT × the absolute values of the Rate terms. The sums come from the recorded Rates.
 */
function expectConserved(result: RunResult, ast: Ast): void {
  const { dt } = result.settings;
  for (const { name, terms } of levelsOf(ast)) {
    const level = seriesOf(result, name);
    let expected = level[0] ?? Number.NaN;
    let magnitude = Math.abs(expected);
    for (let k = 1; k < level.length; k += 1) {
      let inflows = 0;
      let outflows = 0;
      let absolute = 0;
      for (const { rate, sign } of terms) {
        const value = seriesOf(result, rate)[k - 1] ?? Number.NaN;
        if (sign === 1) inflows += value;
        else outflows += value;
        absolute += Math.abs(value);
      }
      expected += dt * (inflows - outflows);
      magnitude += dt * absolute;
      const actual = level[k] ?? Number.NaN;
      expect(Math.abs(actual - expected), `${name} at step ${k}`).toBeLessThanOrEqual(1e-9 * magnitude);
    }
  }
}

describe('Run properties', () => {
  // Feature: dynamo-interpreter, Property 8: Conservation
  it('Property 8: Conservation', () => {
    // Validates: Requirements 8.7
    fc.assert(
      fc.property(arbModel(), arbSettings, arbSeed, (generated, settings, seed) => {
        const parsed = parse(generated.text);
        if (!parsed.ok) throw new Error(`the generated model has Diagnostics: ${JSON.stringify(parsed.diagnostics)}`);
        const outcome = run(modelOf(generated.text), { ...settings, seed });
        if (!outcome.ok) return; // only runs that return a Run_Result are in the property
        expectConserved(outcome.result, parsed.ast);
      }),
      { numRuns: 100 },
    );
  });

  it('counts a Rate that is written twice twice, and a Level that is over-drained still conserves', () => {
    const text = [
      'SPEC DT=1/LENGTH=5/PRTPER=0/PLTPER=0 (UNITS: week)',
      'R OUT.KL=3 (UNITS: items/week)',
      'R IN.KL=0.5 (UNITS: items/week)',
      'L X.K=X.J+(DT)(IN.JK-OUT.JK-OUT.JK) (UNITS: items)',
      'N X=4 (UNITS: items)',
    ].join('\n');
    const outcome = run(modelOf(text));
    if (!outcome.ok) throw new Error(JSON.stringify(outcome.error));
    expect(seriesOf(outcome.result, 'X')).toEqual([4, -1.5, -7, -12.5, -18, -23.5]); // each step adds 0.5 - 3 - 3 = -5.5
    const parsed = parse(text);
    if (!parsed.ok) throw new Error('parse');
    expectConserved(outcome.result, parsed.ast);
  });
});
