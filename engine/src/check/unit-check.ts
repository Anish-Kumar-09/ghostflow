import type { Ast, Comment } from '../ast.ts';
import type { Diagnostic } from '../diagnostics.ts';
import { walkExpr } from './expr-walk.ts';
import { KIND_LABEL, isExprEquation, type ExprEquation, type SymbolTable } from './symbols.ts';
import { normalizeUnit, unitsEqual, writeUnit, type Unit } from './unit-algebra.ts';
import { deriveUnits, type DeriveEnv, type Mismatch } from './unit-derive.ts';

/**
 * Pass 7 of the Checker: units (requirements 6.1, 6.2 and 6.4 to 6.6). It checks the
 * Units_Declarations, finds the Time_Unit, and derives the units of every right side.
 * Units_Declarations on PRINT and PLOT Statements are ignored.
 */

/** The Built_Ins that take a time argument, and so use the Time_Unit. */
const TIME_FUNCTIONS: ReadonlySet<string> = new Set(['STEP', 'RAMP', 'PULSE', 'SMOOTH', 'DELAY1', 'DELAY3']);

/** Diagnostics of earlier passes that leave the units of a reference unknown. */
const UNKNOWN_UNITS_CODES: ReadonlySet<string> = new Set(['C_UNDEFINED', 'C_KIND', 'C_SUBSCRIPT']);

function isTimeName(name: string): boolean {
  return name === 'DT' || name === 'TIME';
}

/** The normalized units of a Statement's Units_Declaration, or null when it has none. */
function declaredUnits(statement: { readonly comment: Comment }): Unit | null {
  const declaration = statement.comment.units;
  return declaration === null ? null : normalizeUnit(declaration.expr);
}

function positionKey(line: number, column: number): string {
  return `${line}:${column}`;
}

/** SPEC Statements (criterion 6.1). Returns the Time_Unit: the one SPEC Statement's Unit_Name, when it is valid. */
function checkSpecs(ast: Ast, diagnostics: Diagnostic[]): Unit | null {
  const specs = ast.statements.filter((statement) => statement.kind === 'SPEC');
  let timeUnit: Unit | null = null;
  for (const spec of specs) {
    const at = { line: spec.line, column: spec.bodyPos.column };
    const unit = declaredUnits(spec);
    if (unit === null) {
      diagnostics.push({ ...at, code: 'U_MISSING', message: 'Expected a Units_Declaration "(UNITS: unit name)" that names the Time_Unit on the SPEC Statement, but it has none.' });
    } else if (unit.length !== 1 || unit[0]?.exponent !== 1n) {
      diagnostics.push({ ...at, code: 'U_TIME_UNIT', message: `Expected the SPEC Units_Declaration to be a single Unit_Name with exponent 1, such as (UNITS: week), but found units '${writeUnit(unit)}'.` });
    } else if (specs.length === 1) {
      timeUnit = unit;
    }
  }
  return timeUnit;
}

/** A Units_Declaration on every Equation, and on the N Equation of a Level or Rate only the same units as the L or R Equation (criteria 6.1 and 6.2). */
function checkDeclarations(ast: Ast, symbols: SymbolTable, diagnostics: Diagnostic[]): void {
  for (const statement of ast.statements) {
    if (statement.kind === '*' || statement.kind === 'NOTE' || statement.kind === 'SPEC' || statement.kind === 'PRINT' || statement.kind === 'PLOT') continue;
    if (symbols.excluded.has(statement)) continue;
    const info = symbols.byName.get(statement.name);
    const at = { line: statement.line, column: statement.bodyPos.column };

    if (statement.kind === 'N' && info?.initial === statement) {
      const own = declaredUnits(statement);
      const defined = declaredUnits(info.equation);
      if (own !== null && defined !== null && !unitsEqual(own, defined)) {
        diagnostics.push({
          ...at,
          code: 'U_INITIAL_UNITS',
          message: `Expected the N Equation of '${statement.name}' to declare the units '${writeUnit(defined)}' of its ${KIND_LABEL[info.kind]}, but it declares '${writeUnit(own)}'.`,
        });
      }
    } else if (statement.comment.units === null) {
      const label = info === undefined ? 'Equation' : KIND_LABEL[info.kind];
      diagnostics.push({ ...at, code: 'U_MISSING', message: `Expected a Units_Declaration "(UNITS: unit expression)" on the ${label} '${statement.name}', but it has none.` });
    }
  }
}

/** Pass 7. Appends its Diagnostics and returns the Time_Unit as a lower-cased Unit_Name, or null when the model has none. */
export function checkUnits(ast: Ast, symbols: SymbolTable, diagnostics: Diagnostic[]): string | null {
  const unknown = new Set(diagnostics.filter((d) => UNKNOWN_UNITS_CODES.has(d.code)).map((d) => positionKey(d.line, d.column)));
  const timeUnit = checkSpecs(ast, diagnostics);
  checkDeclarations(ast, symbols, diagnostics);

  const declared = new Map<string, Unit | null>();
  const declaredOf = (name: string): Unit | null => {
    if (!declared.has(name)) {
      const info = symbols.byName.get(name);
      declared.set(name, info === undefined ? null : declaredUnits(info.equation));
    }
    return declared.get(name) ?? null;
  };
  const env: DeriveEnv = {
    timeUnit,
    unitOfReference: (reference) => {
      if (isTimeName(reference.name)) return timeUnit;
      return unknown.has(positionKey(reference.pos.line, reference.pos.column)) ? null : declaredOf(reference.name);
    },
    isTable: (name) => symbols.byName.get(name)?.kind === 'table',
  };

  /** An Equation is not checked when it references a Name without declared units, or uses the Time_Unit in a model without one (criterion 6.6). */
  const isUnchecked = (statement: ExprEquation): boolean => {
    let unchecked = false;
    walkExpr(statement.rhs, (node) => {
      if (node.kind === 'call' && TIME_FUNCTIONS.has(node.fn) && timeUnit === null) unchecked = true;
      if (node.kind !== 'ref') return;
      if (isTimeName(node.name)) unchecked ||= timeUnit === null;
      else unchecked ||= symbols.byName.has(node.name) && declaredOf(node.name) === null;
    });
    return unchecked;
  };

  for (const statement of ast.statements) {
    if (!isExprEquation(statement) || symbols.excluded.has(statement) || isUnchecked(statement)) continue;
    const { result, mismatches } = deriveUnits(statement.rhs, env);
    const found: Mismatch[] = [...mismatches];
    const expected = declaredOf(statement.name);
    if (result.kind === 'unit' && expected !== null && !unitsEqual(result.unit, expected)) {
      found.push({
        pos: statement.rhs.pos,
        message: `Expected the right side to have the units '${writeUnit(expected)}' declared for '${statement.name}', but it has units '${writeUnit(result.unit)}'.`,
      });
    }
    const leftmost = found.reduce<Mismatch | undefined>((best, next) => (best === undefined || next.pos.column < best.pos.column ? next : best), undefined);
    if (leftmost !== undefined) {
      diagnostics.push({ line: leftmost.pos.line, column: leftmost.pos.column, code: 'U_MISMATCH', message: leftmost.message });
    }
  }
  return timeUnit?.[0]?.name ?? null;
}
