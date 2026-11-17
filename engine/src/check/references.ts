import type { Ast, Expr, Subscript } from '../ast.ts';
import type { Diagnostic } from '../diagnostics.ts';
import { walkExpr } from './expr-walk.ts';
import { KIND_LABEL, isExprEquation, type ExprEquation, type SymbolTable } from './symbols.ts';

/**
 * Passes 2 and 3 of the Checker: references (requirements 4.2 and 4.3) and the form of
 * a Level's equation (requirement 4.4). Every reference is checked against Table 1.
 */

type Row = 'L' | 'AR' | 'NLR' | 'NC';
type RefKind = 'level' | 'rate' | 'auxiliary' | 'constant' | 'table' | 'dt' | 'time';
type RefNode = Extract<Expr, { readonly kind: 'ref' }>;

const ROW_LABEL: Readonly<Record<Row, string>> = {
  L: 'an L Equation',
  AR: 'an A or R Equation',
  NLR: 'the N Equation of a Level or Rate',
  NC: 'the N Equation of a Computed_Constant',
};

const KIND_NAME: Readonly<Record<RefKind, string>> = {
  level: 'Level',
  rate: 'Rate',
  auxiliary: 'Auxiliary',
  constant: 'Given_Constant or Computed_Constant',
  table: 'Table',
  dt: 'DT',
  time: 'TIME',
};

/**
 * Table 1 (the subscript table of the DYNAMO manual, restricted to the revived features):
 * for each type of Equation and Kind, the one Time_Subscript that may be written (null: none).
 * A Kind that a row does not list is not permitted in that type of Equation. Two more
 * conditions are applied in `verdict`: an L Equation may reference only its own Level, and
 * a Table Name only as the first argument of TABLE or TABHL.
 */
export const TABLE_1: Readonly<Record<Row, Readonly<Partial<Record<RefKind, Subscript | null>>>>> = {
  L: { level: 'J', rate: 'JK', dt: null },
  AR: { level: 'K', auxiliary: 'K', rate: 'JK', constant: null, table: null, dt: null, time: 'K' },
  NLR: { level: null, auxiliary: null, rate: null, constant: null, table: null, dt: null },
  NC: { constant: null, table: null, dt: null },
};

function written(name: string, subscript: Subscript | null): string {
  return subscript === null ? name : `${name}.${subscript}`;
}

function rowOf(equation: ExprEquation, symbols: SymbolTable): Row {
  if (equation.kind === 'L') return 'L';
  if (equation.kind === 'A' || equation.kind === 'R') return 'AR';
  return symbols.byName.get(equation.name)?.kind === 'computed' ? 'NC' : 'NLR';
}

function kindOfReference(reference: RefNode, symbols: SymbolTable): RefKind | null {
  if (reference.name === 'DT') return 'dt';
  if (reference.name === 'TIME') return 'time';
  const info = symbols.byName.get(reference.name);
  if (info === undefined) return null;
  return info.kind === 'given' || info.kind === 'computed' ? 'constant' : info.kind;
}

/** The Diagnostic for one reference, or null when Table 1 permits it. */
function verdict(
  reference: RefNode,
  kind: RefKind,
  row: Row,
  equation: ExprEquation,
  isTableArgument: boolean,
): Pick<Diagnostic, 'code' | 'message'> | null {
  const allowed = TABLE_1[row][kind];
  const where = ROW_LABEL[row];
  const found = written(reference.name, reference.subscript);

  if (allowed === undefined) {
    return { code: 'C_KIND', message: `A ${KIND_NAME[kind]} is not permitted in ${where}, but found '${found}'.` };
  }
  if (kind === 'table' && !isTableArgument) {
    return {
      code: 'C_KIND',
      message: `A Table Name is permitted only as the first argument of TABLE or TABHL, but found '${found}'.`,
    };
  }
  if (kind === 'level' && row === 'L' && reference.name !== equation.name) {
    return {
      code: 'C_KIND',
      message: `Only the defined Level '${equation.name}' may be referenced in an L Equation, but found the Level '${found}'.`,
    };
  }
  if (reference.subscript !== allowed) {
    const expected = written(reference.name, allowed);
    const how = allowed === null ? ' without a Time_Subscript' : '';
    return { code: 'C_SUBSCRIPT', message: `Expected '${expected}'${how} in ${where}, but found '${found}'.` };
  }
  return null;
}

/** Pass 2: every reference of every Equation that takes part in the checks. */
export function checkReferences(ast: Ast, symbols: SymbolTable, diagnostics: Diagnostic[]): void {
  for (const statement of ast.statements) {
    if (!isExprEquation(statement) || symbols.excluded.has(statement)) continue;
    const row = rowOf(statement, symbols);
    const tableArguments = new Set<Expr>();

    walkExpr(statement.rhs, (node) => {
      if (node.kind === 'call' && (node.fn === 'TABLE' || node.fn === 'TABHL')) {
        const first = node.args[0];
        if (first !== undefined && first.kind === 'ref') tableArguments.add(first);
      }
      if (node.kind !== 'ref') return;

      const kind = kindOfReference(node, symbols);
      if (kind === null) {
        diagnostics.push({
          line: node.pos.line,
          column: node.pos.column,
          code: 'C_UNDEFINED',
          message: `Expected a Name that an Equation defines, but '${node.name}' is not defined.`,
        });
        return;
      }
      const problem = verdict(node, kind, row, statement, tableArguments.has(node));
      if (problem !== null) {
        diagnostics.push({ line: node.pos.line, column: node.pos.column, code: problem.code, message: problem.message });
      }
    });
  }
}

/** A Rate reference with `.JK`. A Name that no Equation defines is left to C_UNDEFINED. */
function isRateReference(expression: Expr, symbols: SymbolTable): boolean {
  if (expression.kind !== 'ref' || expression.subscript !== 'JK') return false;
  if (expression.name === 'DT' || expression.name === 'TIME') return false;
  const info = symbols.byName.get(expression.name);
  return info === undefined || info.kind === 'rate';
}

/** A sum of one or more Rate references; only the first may carry one unary sign. */
function isRateSum(expression: Expr, symbols: SymbolTable): boolean {
  let node = expression;
  while (node.kind === 'binary' && !node.implicit && (node.op === '+' || node.op === '-')) {
    if (!isRateReference(node.right, symbols)) return false;
    node = node.left;
  }
  if (node.kind === 'unary') node = node.operand;
  return isRateReference(node, symbols);
}

/** DYNAMO equation form 1L: `NAME.J+(DT)(S)` or `NAME.J+DT*(S)`, with parentheses exactly as shown. */
function isForm1L(rhs: Expr, name: string, symbols: SymbolTable): boolean {
  if (rhs.kind !== 'binary' || rhs.op !== '+' || rhs.implicit) return false;
  const level = rhs.left;
  if (level.kind !== 'ref' || level.name !== name || level.subscript !== 'J') return false;

  const product = rhs.right;
  if (product.kind !== 'binary' || product.op !== '*' || product.right.kind !== 'paren') return false;
  const step = product.left;
  if (product.implicit) {
    if (step.kind !== 'paren' || step.inner.kind !== 'ref' || step.inner.name !== 'DT' || step.inner.subscript !== null) {
      return false;
    }
  } else if (step.kind !== 'ref' || step.name !== 'DT' || step.subscript !== null) {
    return false;
  }
  return isRateSum(product.right.inner, symbols);
}

/** Pass 3: the form of every L Equation and an N Equation for every Level. */
export function checkLevels(ast: Ast, symbols: SymbolTable, diagnostics: Diagnostic[]): void {
  for (const statement of ast.statements) {
    if (statement.kind !== 'L' || symbols.excluded.has(statement)) continue;
    if (!isForm1L(statement.rhs, statement.name, symbols)) {
      diagnostics.push({
        line: statement.rhs.pos.line,
        column: statement.rhs.pos.column,
        code: 'C_LEVEL_FORM',
        message: `Expected the right side of the Level '${statement.name}' in the form ${statement.name}.J+(DT)(S) or ${statement.name}.J+DT*(S), where S is a sum of Rate references with .JK (DYNAMO equation form 1L).`,
      });
    }
    if (symbols.byName.get(statement.name)?.initial === null) {
      diagnostics.push({
        line: statement.line,
        column: statement.bodyPos.column,
        code: 'C_LEVEL_INITIAL',
        message: `Expected an N Equation for the ${KIND_LABEL.level} '${statement.name}', but it has none.`,
      });
    }
  }
}
