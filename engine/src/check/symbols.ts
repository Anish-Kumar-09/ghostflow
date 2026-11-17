import { BUILT_IN_NAMES, type Ast, type Equation, type Expr, type Statement } from '../ast.ts';
import type { Diagnostic } from '../diagnostics.ts';

/**
 * Pass 1 of the Checker: definitions (requirements 4.1 and 4.2). It maps every defined
 * Name to its Kind and defining Equation, reports duplicate and disallowed definitions,
 * and records the Equations that take part in no later pass.
 */

export type SymbolKind = 'level' | 'rate' | 'auxiliary' | 'given' | 'table' | 'computed';

export type ExprEquation = Extract<Equation, { readonly rhs: Expr }>;

/** An L, R, A or N Equation: the Equations that have a right side. */
export function isExprEquation(statement: Statement): statement is ExprEquation {
  return 'rhs' in statement;
}

export interface SymbolInfo {
  readonly name: string;
  readonly kind: SymbolKind;
  /** The defining L, R, A, C or T Equation, or the N Equation of a Computed_Constant. */
  readonly equation: Equation;
  /** The N Equation that gives a Level or Rate its initial value, when it has a valid one. */
  readonly initial: ExprEquation | null;
}

export interface SymbolTable {
  /** Defined Names in the order of their first definition. */
  readonly byName: ReadonlyMap<string, SymbolInfo>;
  /** Equations reported by criterion 4.1: they take part in no other check. */
  readonly excluded: ReadonlySet<Equation>;
}

/** DT, TIME, the other SPEC settings and the Built_Ins: Names that no Equation may define (requirement 4.2). */
export const RESERVED_NAMES: ReadonlySet<string> = new Set(['DT', 'TIME', 'LENGTH', 'PRTPER', 'PLTPER', ...BUILT_IN_NAMES]);

const KIND_OF_KEYWORD = { L: 'level', R: 'rate', A: 'auxiliary', C: 'given', T: 'table' } as const;

/** How a Kind is named in messages. */
export const KIND_LABEL: Readonly<Record<SymbolKind, string>> = {
  level: 'Level',
  rate: 'Rate',
  auxiliary: 'Auxiliary',
  given: 'Given_Constant',
  table: 'Table',
  computed: 'Computed_Constant',
};

interface MutableInfo {
  readonly name: string;
  readonly kind: SymbolKind;
  readonly equation: Equation;
  initial: ExprEquation | null;
}

function isDelayRate(equation: Equation): boolean {
  if (equation.kind !== 'R') return false;
  const { rhs } = equation;
  return rhs.kind === 'call' && (rhs.fn === 'DELAY1' || rhs.fn === 'DELAY3');
}

/** Reads the definitions of an AST, appending the Diagnostics of criteria 4.1 and 4.2 to `diagnostics`. */
export function collectSymbols(ast: Ast, diagnostics: Diagnostic[]): SymbolTable {
  const byName = new Map<string, MutableInfo>();
  const excluded = new Set<Equation>();

  const report = (equation: Equation, code: Diagnostic['code'], message: string): void => {
    diagnostics.push({ line: equation.line, column: equation.bodyPos.column, code, message });
  };
  const reportReserved = (equation: Equation): void => {
    if (!RESERVED_NAMES.has(equation.name)) return;
    report(
      equation,
      'C_RESERVED',
      `Expected a Name that is not reserved, but '${equation.name}' is a Reserved_Name (DT, TIME, LENGTH, PRTPER, PLTPER or a Built_In).`,
    );
  };

  for (const statement of ast.statements) {
    if (statement.kind === 'L' || statement.kind === 'R' || statement.kind === 'A' || statement.kind === 'C' || statement.kind === 'T') {
      reportReserved(statement);
      const previous = byName.get(statement.name);
      if (previous !== undefined) {
        report(
          statement,
          'C_DUPLICATE',
          `Expected one defining Equation (L, R, A, C or T) for '${statement.name}', but it is already defined on line ${previous.equation.line}.`,
        );
        excluded.add(statement);
        continue;
      }
      byName.set(statement.name, {
        name: statement.name,
        kind: KIND_OF_KEYWORD[statement.kind],
        equation: statement,
        initial: null,
      });
    }
  }

  const initialLines = new Map<string, number>();
  for (const statement of ast.statements) {
    if (statement.kind !== 'N') continue;
    reportReserved(statement);

    const earlier = initialLines.get(statement.name);
    if (earlier !== undefined) {
      report(
        statement,
        'C_INITIAL_DUPLICATE',
        `Expected at most one N Equation for '${statement.name}', but it already has one on line ${earlier}.`,
      );
      excluded.add(statement);
      continue;
    }
    initialLines.set(statement.name, statement.line);

    const defined = byName.get(statement.name);
    if (defined === undefined) {
      byName.set(statement.name, { name: statement.name, kind: 'computed', equation: statement, initial: null });
    } else if (defined.kind === 'level' || (defined.kind === 'rate' && !isDelayRate(defined.equation))) {
      defined.initial = statement;
    } else {
      const what = isDelayRate(defined.equation) ? 'a Rate defined by DELAY1 or DELAY3' : `a ${KIND_LABEL[defined.kind]}`;
      report(
        statement,
        'C_INITIAL_NOT_ALLOWED',
        `Expected an N Equation only for a Level, a Rate not defined by DELAY1 or DELAY3, or a Computed_Constant, but '${statement.name}' is ${what}.`,
      );
      excluded.add(statement);
    }
  }

  return { byName, excluded };
}
