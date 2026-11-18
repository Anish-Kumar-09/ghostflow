import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Ast, Equation, Expr } from '../ast.ts';
import { parse } from '../parse/parse.ts';
import { arbModel } from '../testing/arb-model.testutil.ts';
import { checkText } from '../testing/base-model.testutil.ts';
import { walkExpr } from './expr-walk.ts';
import { TABLE_1 } from './references.ts';
import { normalizeUnit, writeUnit } from './unit-algebra.ts';

type Row = 'L' | 'AR' | 'NLR' | 'NC';
type ExprEquation = Extract<Equation, { readonly rhs: Expr }>;

interface Mutation {
  readonly line: number;
  readonly column: number;
  /** The length of the reference that is replaced. */
  readonly length: number;
  readonly replacement: string;
  readonly description: string;
}

interface Definitions {
  readonly units: Map<string, string>;
  readonly levels: string[];
  readonly rates: string[];
  readonly auxiliaries: string[];
  readonly constants: string[];
  /** The Computed_Constants, whose N Equations take the Table 1 row `NC`. */
  readonly computed: Set<string>;
}

const TIME_UNIT_KEY = '(Time_Unit)';

function writtenUnits(equation: { readonly comment: Equation['comment'] }): string {
  const declaration = equation.comment.units;
  if (declaration === null) throw new Error('a generated Equation has no Units_Declaration');
  return writeUnit(normalizeUnit(declaration.expr));
}

/** The Names of the model by Kind, and the written normalized units of each. */
function definitionsOf(ast: Ast): Definitions {
  const found: Definitions = { units: new Map(), levels: [], rates: [], auxiliaries: [], constants: [], computed: new Set() };
  for (const statement of ast.statements) {
    if (statement.kind === 'SPEC') found.units.set(TIME_UNIT_KEY, writtenUnits(statement));
    if (statement.kind === 'L') found.levels.push(statement.name);
    if (statement.kind === 'R') found.rates.push(statement.name);
    if (statement.kind === 'A') found.auxiliaries.push(statement.name);
    if (statement.kind === 'C') found.constants.push(statement.name);
    if (statement.kind === 'L' || statement.kind === 'R' || statement.kind === 'A' || statement.kind === 'C') {
      found.units.set(statement.name, writtenUnits(statement));
    }
  }
  for (const statement of ast.statements) {
    if (statement.kind !== 'N' || found.units.has(statement.name)) continue;
    found.constants.push(statement.name);
    found.computed.add(statement.name);
    found.units.set(statement.name, writtenUnits(statement));
  }
  return found;
}

function rowOf(statement: ExprEquation, definitions: Definitions): Row {
  if (statement.kind === 'L') return 'L';
  if (statement.kind === 'A' || statement.kind === 'R') return 'AR';
  return definitions.computed.has(statement.name) ? 'NC' : 'NLR';
}

function writtenReference(reference: Extract<Expr, { readonly kind: 'ref' }>): string {
  return reference.subscript === null ? reference.name : `${reference.name}.${reference.subscript}`;
}

/**
 * Every replacement of one reference of an L, R, A or N Equation by a reference to a different
 * Name that Table 1 permits in that Equation and whose declared units differ (criterion 6.7).
 * A Table is never a candidate: it is permitted only as an argument of TABLE and TABHL.
 */
function mutationsOf(ast: Ast): Mutation[] {
  const definitions = definitionsOf(ast);
  const unitsOf = (name: string): string | undefined =>
    definitions.units.get(name === 'DT' || name === 'TIME' ? TIME_UNIT_KEY : name);
  const mutations: Mutation[] = [];

  for (const statement of ast.statements) {
    if (!('rhs' in statement)) continue;
    const row = rowOf(statement, definitions);
    const allowed = TABLE_1[row];
    const candidates: { readonly name: string; readonly text: string }[] = [];
    const add = (names: readonly string[], subscript: string | null | undefined): void => {
      if (subscript === undefined) return; // Table 1 does not permit this Kind in this type of Equation
      for (const name of names) candidates.push({ name, text: subscript === null ? name : `${name}.${subscript}` });
    };
    add(row === 'L' ? [statement.name] : definitions.levels, allowed.level);
    add(definitions.rates, allowed.rate);
    add(definitions.auxiliaries, allowed.auxiliary);
    add(definitions.constants, allowed.constant);
    add(['DT'], allowed.dt);
    add(['TIME'], allowed.time);

    walkExpr(statement.rhs, (node) => {
      if (node.kind !== 'ref') return;
      const text = writtenReference(node);
      for (const candidate of candidates) {
        if (candidate.name === node.name || unitsOf(candidate.name) === unitsOf(node.name)) continue;
        mutations.push({
          line: node.pos.line,
          column: node.pos.column,
          length: text.length,
          replacement: candidate.text,
          description: `line ${node.pos.line}: ${text} -> ${candidate.text}`,
        });
      }
    });
  }
  return mutations;
}

function applyMutation(text: string, mutation: Mutation): string {
  const lines = text.split('\n');
  const line = lines[mutation.line - 1] ?? '';
  const start = mutation.column - 1;
  lines[mutation.line - 1] = line.slice(0, start) + mutation.replacement + line.slice(start + mutation.length);
  return lines.join('\n');
}

/** The model generator's `restricted` option promises right sides of references, + - * /, MIN and MAX only. */
function isRestricted(ast: Ast): boolean {
  let restricted = true;
  for (const statement of ast.statements) {
    if (!('rhs' in statement)) continue;
    walkExpr(statement.rhs, (node) => {
      if (node.kind === 'num' || (node.kind === 'call' && node.fn !== 'MIN' && node.fn !== 'MAX')) restricted = false;
    });
  }
  return restricted;
}

describe('Unit properties', () => {
  // Feature: dynamo-interpreter, Property 6: Unit mutation is rejected
  it('Property 6: Unit mutation is rejected', () => {
    // Validates: Requirements 6.7
    fc.assert(
      fc.property(arbModel({ restricted: true }), fc.array(fc.nat(), { minLength: 8, maxLength: 8 }), (generated, picks) => {
        const parsed = parse(generated.text);
        if (!parsed.ok) throw new Error(`the generated model has Diagnostics: ${JSON.stringify(parsed.diagnostics)}`);
        const original = checkText(generated.text);
        expect(original.ok, original.ok ? '' : JSON.stringify(original.diagnostics)).toBe(true);
        expect(isRestricted(parsed.ast)).toBe(true);

        const mutations = mutationsOf(parsed.ast);
        expect(mutations.length).toBeGreaterThan(0);
        for (const pick of picks) {
          const mutation = mutations[pick % mutations.length];
          if (mutation === undefined) continue;
          const result = checkText(applyMutation(generated.text, mutation));
          expect(result.ok, mutation.description).toBe(false);
          if (result.ok) continue;
          const mismatchLines = result.diagnostics.filter((d) => d.code === 'U_MISMATCH').map((d) => d.line);
          expect(mismatchLines, mutation.description).toContain(mutation.line);
        }
      }),
      { numRuns: 100 },
    );
  });
});
