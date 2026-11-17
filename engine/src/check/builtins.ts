import type { Ast, BuiltInName, Expr } from '../ast.ts';
import type { Diagnostic } from '../diagnostics.ts';
import { walkExpr } from './expr-walk.ts';
import { isExprEquation, type ExprEquation, type SymbolTable } from './symbols.ts';

/**
 * Pass 5 of the Checker: how the Built_Ins are used (requirements 4.7 to 4.10). The
 * rules that look at a call's arguments apply only to a call with the right number of
 * arguments, so a call with the wrong number is reported once, for its count.
 */

type CallNode = Extract<Expr, { readonly kind: 'call' }>;

/** The number of arguments of each Built_In. */
export const ARGUMENT_COUNTS: Readonly<Record<BuiltInName, number>> = {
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

/** The arguments (counting from 0) that must be Constant_Expressions, with how a message names them. */
const CONSTANT_ARGUMENTS: Readonly<Partial<Record<BuiltInName, readonly (readonly [number, string])[]>>> = {
  SMOOTH: [[1, 'the time argument']],
  DELAY1: [[1, 'the time argument']],
  DELAY3: [[1, 'the time argument']],
  STEP: [[1, 'the time argument']],
  RAMP: [[0, 'the slope'], [1, 'the time argument']],
  PULSE: [[1, 'the first time'], [2, 'the interval']],
};

const TABLE_ARGUMENT_NAMES = ['first', 'second', 'LOW', 'HIGH', 'INC'] as const;

/** Terms of a Constant_Expression: numeric literals, Given_Constants, Computed_Constants and DT, with + - * / and parentheses. */
function isConstantExpression(argument: Expr, symbols: SymbolTable): boolean {
  let constant = true;
  walkExpr(argument, (node) => {
    if (node.kind === 'call') constant = false;
    if (node.kind !== 'ref' || node.name === 'DT') return;
    if (node.name === 'TIME') constant = false;
    // A Name that no Equation defines is left to C_UNDEFINED.
    const info = symbols.byName.get(node.name);
    if (info !== undefined && info.kind !== 'given' && info.kind !== 'computed') constant = false;
  });
  return constant;
}

/** A numeric literal with one optional sign: its value, or null when the argument is anything else. */
function signedLiteral(argument: Expr): number | null {
  if (argument.kind === 'num') return argument.value;
  if (argument.kind === 'unary' && argument.operand.kind === 'num') {
    return argument.op === '-' ? -argument.operand.value : argument.operand.value;
  }
  return null;
}

/** The `input` rule of requirement 4.8: a single reference to the kind of Name that the Built_In reads. */
function isPermittedInput(argument: Expr, fn: 'SMOOTH' | 'DELAY1' | 'DELAY3', symbols: SymbolTable): boolean {
  if (argument.kind !== 'ref' || argument.name === 'DT' || argument.name === 'TIME') return false;
  const kind = symbols.byName.get(argument.name)?.kind; // undefined: left to C_UNDEFINED
  if (argument.subscript === 'JK') return kind === undefined || kind === 'rate';
  return fn === 'SMOOTH' && argument.subscript === 'K' && (kind === undefined || kind === 'level' || kind === 'auxiliary');
}

function checkTable(call: CallNode, symbols: SymbolTable, report: Reporter): void {
  const [tableArgument, , ...range] = call.args;
  const tableInfo =
    tableArgument?.kind === 'ref' && tableArgument.subscript === null ? symbols.byName.get(tableArgument.name) : undefined;
  const table = tableInfo?.kind === 'table' && tableInfo.equation.kind === 'T' ? tableInfo.equation : null;
  let wellFormed = true;

  if (tableArgument !== undefined && table === null) {
    report(tableArgument, 'C_TABLE_ARGUMENT', `Expected the first argument of ${call.fn} to be the Name of a Table, written without a Time_Subscript, parentheses or sign.`);
    wellFormed = false;
  }
  const limits: number[] = [];
  for (const [offset, argument] of range.entries()) {
    const value = signedLiteral(argument);
    if (value === null) {
      const label = TABLE_ARGUMENT_NAMES[offset + 2];
      report(argument, 'C_TABLE_ARGUMENT', `Expected the ${label} argument of ${call.fn} to be a numeric literal with an optional sign.`);
      wellFormed = false;
    } else {
      limits.push(value);
    }
  }
  const [low, high, increment] = limits;
  if (!wellFormed || low === undefined || high === undefined || increment === undefined) return;

  const ratio = (high - low) / increment;
  const steps = Math.round(ratio);
  const wholeMultiple = Number.isFinite(ratio) && Math.abs(ratio - steps) <= 1e-9 * Math.max(1, steps);
  if (!(increment > 0) || !(high > low) || !wholeMultiple) {
    report(call, 'C_TABLE_RANGE', `Expected INC greater than 0, HIGH greater than LOW, and HIGH - LOW a whole multiple of INC, but found LOW ${low}, HIGH ${high} and INC ${increment}.`);
    return;
  }
  if (table !== null && table.values.length !== steps + 1) {
    report(call, 'C_TABLE_LENGTH', `Expected ${steps + 1} entries in the Table '${table.name}' for LOW ${low}, HIGH ${high} and INC ${increment}, but it has ${table.values.length}.`);
  }
}

type Reporter = (at: Expr, code: Diagnostic['code'], message: string) => void;

function checkCall(call: CallNode, parent: Expr | null, equation: ExprEquation, symbols: SymbolTable, report: Reporter): void {
  const expected = ARGUMENT_COUNTS[call.fn];
  if (call.args.length !== expected) {
    report(call, 'C_ARG_COUNT', `Expected ${expected} argument${expected === 1 ? '' : 's'} for ${call.fn}, but found ${call.args.length}.`);
  }

  const wholeRightSideOf = call.fn === 'SMOOTH' ? 'A' : 'R';
  if (call.fn === 'SMOOTH' || call.fn === 'DELAY1' || call.fn === 'DELAY3') {
    if (parent !== null || equation.kind !== wholeRightSideOf) {
      report(call, 'C_STATEFUL_PLACEMENT', `Expected ${call.fn} to be the entire right side of an ${wholeRightSideOf} Equation, not enclosed in parentheses or preceded by a sign.`);
    }
  }
  if (equation.kind === 'N' && (call.fn === 'STEP' || call.fn === 'RAMP' || call.fn === 'PULSE' || call.fn === 'NOISE')) {
    report(call, 'C_INITIAL_CALL', `Expected no call of ${call.fn} in an N Equation.`);
  }
  if (call.args.length !== expected) return;

  const first = call.args[0];
  if (first !== undefined && (call.fn === 'SMOOTH' || call.fn === 'DELAY1' || call.fn === 'DELAY3') && !isPermittedInput(first, call.fn, symbols)) {
    const permitted =
      call.fn === 'SMOOTH' ? 'a Level or Auxiliary with .K or to a Rate with .JK' : 'a Rate with .JK';
    report(first, 'C_STATEFUL_INPUT', `Expected the first argument of ${call.fn} to be a single reference to ${permitted}, not enclosed in parentheses or preceded by a sign.`);
  }
  for (const [index, what] of CONSTANT_ARGUMENTS[call.fn] ?? []) {
    const argument = call.args[index];
    if (argument !== undefined && !isConstantExpression(argument, symbols)) {
      report(argument, 'C_NOT_CONSTANT', `Expected a Constant_Expression (numeric literals, Given_Constants, Computed_Constants and DT with + - * / and parentheses) as ${what} of ${call.fn}.`);
    }
  }
  if (call.fn === 'TABLE' || call.fn === 'TABHL') checkTable(call, symbols, report);
}

export function checkBuiltIns(ast: Ast, symbols: SymbolTable, diagnostics: Diagnostic[]): void {
  const report: Reporter = (at, code, message) => {
    diagnostics.push({ line: at.pos.line, column: at.pos.column, code, message });
  };
  for (const statement of ast.statements) {
    if (!isExprEquation(statement) || symbols.excluded.has(statement)) continue;
    walkExpr(statement.rhs, (node, parent) => {
      if (node.kind === 'call') checkCall(node, parent, statement, symbols, report);
    });
  }
}
