import type { Comment, Equation, ParsedModel, Statement } from '../ast.ts';
import { sortDiagnostics, type Diagnostic } from '../diagnostics.ts';
import { trimBlanks } from '../text.ts';
import type {
  CheckedModel,
  CheckResult,
  ConstantDef,
  PlotDef,
  RunSettings,
  TableDef,
  VariableDef,
} from './checked-model.ts';
import { checkBuiltIns } from './builtins.ts';
import { checkOrder, type EvaluationOrder } from './order.ts';
import { checkOutputs } from './outputs.ts';
import { checkLevels, checkReferences } from './references.ts';
import { collectSymbols, type SymbolTable } from './symbols.ts';
import { checkUnits } from './unit-check.ts';

function unitsOf(statement: Equation): string {
  return statement.comment.units?.text ?? '';
}

/** The Comment without its Units_Declaration, blank-trimmed (requirement 7.6). */
function descriptionOf(comment: Comment): string {
  if (comment.units === null) return comment.text;
  const start = comment.text.indexOf(comment.units.raw);
  if (start === -1) return comment.text;
  return trimBlanks(comment.text.slice(0, start) + comment.text.slice(start + comment.units.raw.length));
}

function statefulOf(statement: Statement): VariableDef['stateful'] {
  if ((statement.kind !== 'A' && statement.kind !== 'R') || statement.rhs.kind !== 'call') return null;
  const { fn } = statement.rhs;
  return fn === 'SMOOTH' || fn === 'DELAY1' || fn === 'DELAY3' ? fn : null;
}

/** Builds the Checked_Model of a model for which no pass reported a Diagnostic. */
function assemble(parsed: ParsedModel, symbols: SymbolTable, order: EvaluationOrder, timeUnit: string): CheckedModel {
  const constants: ConstantDef[] = [];
  const tables: TableDef[] = [];
  const variables: VariableDef[] = [];
  const printNames: string[] = [];
  const plots: PlotDef[] = [];
  let title = '';
  let sawTitle = false;
  let spec: RunSettings | null = null;

  for (const statement of parsed.ast.statements) {
    switch (statement.kind) {
      case '*':
        if (!sawTitle) title = statement.text;
        sawTitle = true;
        break;
      case 'SPEC':
        spec ??= { dt: statement.dt, length: statement.length, prtper: statement.prtper, pltper: statement.pltper };
        break;
      case 'PRINT':
        for (const reference of statement.names) printNames.push(reference.name);
        break;
      case 'PLOT':
        plots.push({
          groups: statement.groups.map((group) => ({
            entries: group.entries.map((entry) => ({ name: entry.name, symbol: entry.symbol })),
            scale: group.scale === null ? null : { low: group.scale.low, high: group.scale.high },
          })),
        });
        break;
      case 'C':
        constants.push({
          name: statement.name,
          kind: 'given',
          line: statement.line,
          units: unitsOf(statement),
          description: descriptionOf(statement.comment),
          value: statement.value,
          rhs: null,
        });
        break;
      case 'N':
        if (symbols.byName.get(statement.name)?.kind === 'computed') {
          constants.push({
            name: statement.name,
            kind: 'computed',
            line: statement.line,
            units: unitsOf(statement),
            description: descriptionOf(statement.comment),
            value: null,
            rhs: statement.rhs,
          });
        }
        break;
      case 'T':
        tables.push({ name: statement.name, line: statement.line, units: unitsOf(statement), values: statement.values });
        break;
      case 'L':
      case 'R':
      case 'A': {
        const initial = symbols.byName.get(statement.name)?.initial ?? null;
        variables.push({
          name: statement.name,
          kind: statement.kind === 'L' ? 'level' : statement.kind === 'R' ? 'rate' : 'auxiliary',
          line: statement.line,
          units: unitsOf(statement),
          rhs: statement.rhs,
          initial: initial === null ? null : { line: initial.line, rhs: initial.rhs },
          stateful: statefulOf(statement),
        });
        break;
      }
      case 'NOTE':
        break;
    }
  }

  return {
    kind: 'CheckedModel',
    normalizedText: parsed.normalizedText,
    ast: parsed.ast,
    title,
    timeUnit,
    // A model without a SPEC Statement is reported by pass 4, so the fallback is never returned.
    spec: spec ?? { dt: 0, length: 0, prtper: 0, pltper: 0 },
    constants,
    tables,
    variables,
    auxiliaryOrder: order.auxiliaryOrder,
    initializationOrder: order.initializationOrder,
    printNames,
    plots,
  };
}

/**
 * Checks a parsed model. It runs every pass, collects every Diagnostic, sorts them by
 * line, then column, then code compared by code units (requirement 4.11), and returns
 * a Checked_Model only when there is none. It never throws and never modifies `parsed`.
 */
export function check(parsed: ParsedModel): CheckResult {
  const diagnostics: Diagnostic[] = [];
  const symbols = collectSymbols(parsed.ast, diagnostics);
  checkReferences(parsed.ast, symbols, diagnostics);
  checkLevels(parsed.ast, symbols, diagnostics);
  checkOutputs(parsed.ast, symbols, diagnostics);
  checkBuiltIns(parsed.ast, symbols, diagnostics);
  const order = checkOrder(parsed.ast, symbols, diagnostics);
  const timeUnit = checkUnits(parsed.ast, symbols, diagnostics);

  if (diagnostics.length > 0) return { ok: false, diagnostics: sortDiagnostics(diagnostics) };
  // Without Diagnostics there is exactly one SPEC Statement (pass 4) with a valid Time_Unit (pass 7), so `timeUnit` is never null.
  return { ok: true, model: assemble(parsed, symbols, order, timeUnit ?? '') };
}
