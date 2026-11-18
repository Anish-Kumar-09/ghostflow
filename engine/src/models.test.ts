import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Ast, Equation, Expr } from './ast.ts';
import { check } from './check/check.ts';
import type { CheckedModel, ConstantDef } from './check/checked-model.ts';
import { walkExpr } from './check/expr-walk.ts';
import { prettyPrint } from './format/pretty-print.ts';
import { parse } from './parse/parse.ts';

/** The Reference_Model: criteria 12.1 and 12.4 hold for the file as it is written. */
const TEXT = readFileSync(new URL('../models/workforce-inventory.dyn', import.meta.url), 'utf8');

function parsedAst(): Ast {
  const result = parse(TEXT);
  if (!result.ok) throw new Error(`the Reference_Model has Diagnostics: ${JSON.stringify(result.diagnostics)}`);
  return result.ast;
}

function checkedModel(): CheckedModel {
  const parsed = parse(TEXT);
  if (!parsed.ok) throw new Error(`the Reference_Model has Diagnostics: ${JSON.stringify(parsed.diagnostics)}`);
  const checked = check(parsed);
  if (!checked.ok) throw new Error(`the Reference_Model has Checker Diagnostics: ${JSON.stringify(checked.diagnostics)}`);
  return checked.model;
}

type Call = Extract<Expr, { readonly kind: 'call' }>;
type WithRhs = Extract<Equation, { readonly rhs: Expr }>;

/** The L, R, A and N Equations, which have a right side. */
function rhsEquations(ast: Ast): WithRhs[] {
  return ast.statements.flatMap((statement) =>
    statement.kind === 'L' || statement.kind === 'R' || statement.kind === 'A' || statement.kind === 'N' ? [statement] : [],
  );
}

/** Every Built_In call, with the Equation that holds it. */
function callsOf(ast: Ast): { readonly call: Call; readonly equation: WithRhs }[] {
  const found: { call: Call; equation: WithRhs }[] = [];
  for (const equation of rhsEquations(ast)) {
    walkExpr(equation.rhs, (node) => {
      if (node.kind === 'call') found.push({ call: node, equation });
    });
  }
  return found;
}

function argumentOf(call: Call, index: number): Expr {
  const argument = call.args[index];
  if (argument === undefined) throw new Error(`${call.fn} has no argument ${index + 1}`);
  return argument;
}

/** The value of a Constant_Expression: literals and constants combined by sign, +, -, * and /. */
function constantValue(model: CheckedModel, expr: Expr): number {
  switch (expr.kind) {
    case 'num':
      return expr.value;
    case 'ref': {
      const constant = model.constants.find((entry) => entry.name === expr.name);
      if (constant === undefined) throw new Error(`${expr.name} is not a constant`);
      return valueOf(model, constant);
    }
    case 'paren':
      return constantValue(model, expr.inner);
    case 'unary':
      return expr.op === '-' ? -constantValue(model, expr.operand) : constantValue(model, expr.operand);
    case 'binary': {
      const left = constantValue(model, expr.left);
      const right = constantValue(model, expr.right);
      return expr.op === '+' ? left + right : expr.op === '-' ? left - right : expr.op === '*' ? left * right : left / right;
    }
    case 'call':
      throw new Error(`${expr.fn} is not allowed in a Constant_Expression`);
  }
}

function valueOf(model: CheckedModel, constant: ConstantDef): number {
  if (constant.value !== null) return constant.value;
  if (constant.rhs !== null) return constantValue(model, constant.rhs);
  throw new Error(`${constant.name} has no value`);
}

/**
 * The Shortest_Time_Constant (glossary): the smallest of the time arguments of the SMOOTH and DELAY1 calls, one third
 * of the time arguments of the DELAY3 calls, and the values of the constants whose units are the Time_Unit, except the
 * constants of the STEP action times.
 */
function shortestTimeConstant(model: CheckedModel, ast: Ast): number {
  const candidates: number[] = [];
  const actionTimes = new Set<string>();
  for (const { call } of callsOf(ast)) {
    if (call.fn === 'STEP') {
      const time = argumentOf(call, 1);
      if (time.kind === 'ref') actionTimes.add(time.name);
    } else if (call.fn === 'SMOOTH' || call.fn === 'DELAY1') {
      candidates.push(constantValue(model, argumentOf(call, 1)));
    } else if (call.fn === 'DELAY3') {
      candidates.push(constantValue(model, argumentOf(call, 1)) / 3);
    }
  }
  for (const constant of model.constants) {
    if (constant.units.toLowerCase() === model.timeUnit.toLowerCase() && !actionTimes.has(constant.name)) candidates.push(valueOf(model, constant));
  }
  return Math.min(...candidates);
}

/** The Names of the Rates written with `-` in the `L` Equation: a `.JK` reference that is subtracted. */
function subtractedRates(equation: WithRhs): string[] {
  const names: string[] = [];
  walkExpr(equation.rhs, (node, parent) => {
    if (node.kind !== 'ref' || node.subscript !== 'JK') return;
    const subtracted = (parent?.kind === 'binary' && parent.op === '-' && parent.right === node) || (parent?.kind === 'unary' && parent.op === '-');
    if (subtracted) names.push(node.name);
  });
  return names;
}

function equationNamed(ast: Ast, kind: string, name: string): WithRhs {
  const found = rhsEquations(ast).find((equation) => equation.kind === kind && equation.name === name);
  if (found === undefined) throw new Error(`the Reference_Model has no ${kind} Equation of ${name}`);
  return found;
}

describe('the Reference_Model file (engine/models/workforce-inventory.dyn)', () => {
  it('is written with `\\n` line endings, a final `\\n`, no byte-order mark and no `\\r`', () => {
    expect(TEXT.includes('\r')).toBe(false);
    expect(TEXT.startsWith('\uFEFF')).toBe(false);
    expect(TEXT.endsWith('\n')).toBe(true);
    expect(TEXT.endsWith('\n\n')).toBe(false);
  });

  it('parses and checks without Diagnostics', () => {
    const parsed = parse(TEXT);
    expect(parsed.ok).toBe(true);
    const model = checkedModel();
    expect(model.kind).toBe('CheckedModel');
    expect(model.title).toBe('WORKFORCE AND INVENTORY');
  });

  it('equals the Pretty_Printer text of its own AST', () => {
    expect(prettyPrint(parsedAst())).toBe(TEXT);
  });

  it('has at most 50 Equations, and at least one PRINT and one PLOT Statement (criterion 12.1)', () => {
    const ast = parsedAst();
    const equations = ast.statements.filter((statement) => ['L', 'R', 'A', 'C', 'N', 'T'].includes(statement.kind));
    expect(equations.length).toBeLessThanOrEqual(50);
    expect(equations).toHaveLength(35);
    expect(ast.statements.filter((statement) => statement.kind === 'PRINT').length).toBeGreaterThanOrEqual(1);
    expect(ast.statements.filter((statement) => statement.kind === 'PLOT').length).toBeGreaterThanOrEqual(1);
  });

  it('has a NOTE that names J. W. Forrester, Industrial Dynamics, MIT Press and 1961', () => {
    const notes = parsedAst().statements.flatMap((statement) => (statement.kind === 'NOTE' ? [statement.text] : []));
    expect(notes.some((note) => ['J. W. Forrester', 'Industrial Dynamics', 'MIT Press', '1961'].every((part) => note.includes(part)))).toBe(true);
  });

  it('has the Levels INV, WF and VAC', () => {
    const levels = parsedAst().statements.flatMap((statement) => (statement.kind === 'L' ? [statement.name] : []));
    expect(levels).toEqual(['INV', 'WF', 'VAC']);
  });

  it('calls SMOOTH, DELAY3 and TABHL, and never NOISE', () => {
    const calls = callsOf(parsedAst()).map(({ call }) => call.fn);
    for (const fn of ['SMOOTH', 'DELAY3', 'TABHL']) expect(calls, fn).toContain(fn);
    expect(calls).not.toContain('NOISE');
  });

  it('has exactly one STEP call, in the Equation of ORD, with a constant height above 0 and an action time from 0.1 to 0.5 of LENGTH', () => {
    const ast = parsedAst();
    const model = checkedModel();
    const steps = callsOf(ast).filter(({ call }) => call.fn === 'STEP');
    expect(steps).toHaveLength(1);
    const [step] = steps;
    expect(step?.equation.name).toBe('ORD');
    if (step === undefined) throw new Error('no STEP');
    expect(constantValue(model, argumentOf(step.call, 0))).toBeGreaterThan(0);
    const time = constantValue(model, argumentOf(step.call, 1));
    expect(time).toBeGreaterThanOrEqual(0.1 * model.spec.length);
    expect(time).toBeLessThanOrEqual(0.5 * model.spec.length);
  });

  it('has SHIP as the only Rate written with `-` in the L Equation of INV, and `INV.K/DT` as one argument of the MIN call of SHIP', () => {
    const ast = parsedAst();
    expect(subtractedRates(equationNamed(ast, 'L', 'INV'))).toEqual(['SHIP']);
    const ship = equationNamed(ast, 'R', 'SHIP').rhs;
    expect(ship.kind === 'call' && ship.fn === 'MIN' && ship.args.length === 2).toBe(true);
    if (ship.kind !== 'call') throw new Error('SHIP is not a call');
    const guards = ship.args.filter(
      (argument) =>
        argument.kind === 'binary' &&
        argument.op === '/' &&
        argument.left.kind === 'ref' &&
        argument.left.name === 'INV' &&
        argument.left.subscript === 'K' &&
        argument.right.kind === 'ref' &&
        argument.right.name === 'DT' &&
        argument.right.subscript === null,
    );
    expect(guards).toHaveLength(1);
  });

  it('has a SPEC DT of at most a tenth of the Shortest_Time_Constant that divides the STEP time into whole steps, and at most 50 000 steps (criterion 12.4)', () => {
    const ast = parsedAst();
    const model = checkedModel();
    const { dt, length } = model.spec;
    const shortest = shortestTimeConstant(model, ast);
    expect(shortest).toBe(2); // MDEL / 3; TAO is 4, and the other time constants are longer
    expect(dt).toBeLessThanOrEqual(shortest / 10);
    const step = callsOf(ast).find(({ call }) => call.fn === 'STEP');
    if (step === undefined) throw new Error('no STEP');
    const ratio = constantValue(model, argumentOf(step.call, 1)) / dt;
    const whole = Math.round(ratio);
    expect(Math.abs(ratio - whole)).toBeLessThanOrEqual(1e-9 * Math.max(1, whole));
    expect(whole).toBe(160);
    expect(length / dt).toBeLessThanOrEqual(50_000);
    expect((length / dt) * 2).toBeLessThanOrEqual(100_000); // run B of criterion 12.5 halves DT
    expect(model.spec).toEqual({ dt: 0.0625, length: 100, prtper: 5, pltper: 2 });
  });
});
