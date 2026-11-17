import type { Ast, NameRef, PlotEntry, Statement } from '../ast.ts';
import type { Diagnostic } from '../diagnostics.ts';
import { KIND_LABEL, type SymbolTable } from './symbols.ts';

/**
 * Pass 4 of the Checker: the SPEC Statement, PRINT and PLOT (requirements 4.5 and 4.6).
 */

/** The DYNAMO limit of NAME=SYMBOL entries in one PLOT Statement. */
const MAX_PLOT_ENTRIES = 10;

function isVariable(name: string, symbols: SymbolTable): boolean {
  const kind = symbols.byName.get(name)?.kind;
  return kind === 'level' || kind === 'rate' || kind === 'auxiliary';
}

function whatIs(name: string, symbols: SymbolTable): string {
  const info = symbols.byName.get(name);
  return info === undefined ? 'not defined by any Equation' : `a ${KIND_LABEL[info.kind]}`;
}

function checkSpecCount(ast: Ast, diagnostics: Diagnostic[]): void {
  const specs = ast.statements.filter((statement): statement is Extract<Statement, { readonly kind: 'SPEC' }> => statement.kind === 'SPEC');
  if (specs.length === 0) {
    diagnostics.push({
      line: 1,
      column: 1,
      code: 'C_SPEC_COUNT',
      message: 'Expected exactly one SPEC Statement, but the Model_Text has none.',
    });
    return;
  }
  const [first, ...later] = specs;
  for (const spec of later) {
    diagnostics.push({
      line: spec.line,
      column: spec.bodyPos.column,
      code: 'C_SPEC_COUNT',
      message: `Expected exactly one SPEC Statement, but this is another one (the first is on line ${first?.line ?? 1}).`,
    });
  }
}

/** A name in PRINT or PLOT must be a Variable and may be named once. `seen` maps a Name to its first line. */
function checkOutputName(
  reference: NameRef | PlotEntry,
  line: number,
  where: string,
  seen: Map<string, number>,
  symbols: SymbolTable,
  diagnostics: Diagnostic[],
): void {
  if (!isVariable(reference.name, symbols)) {
    diagnostics.push({
      line,
      column: reference.pos.column,
      code: 'C_OUTPUT_NAME',
      message: `Expected the Name of a Variable (a Level, Rate or Auxiliary) in ${where}, but '${reference.name}' is ${whatIs(reference.name, symbols)}.`,
    });
    return;
  }
  const first = seen.get(reference.name);
  if (first === undefined) {
    seen.set(reference.name, line);
    return;
  }
  diagnostics.push({
    line,
    column: reference.pos.column,
    code: 'C_OUTPUT_DUPLICATE',
    message: `Expected each Variable at most once in ${where}, but '${reference.name}' is already named on line ${first}.`,
  });
}

export function checkOutputs(ast: Ast, symbols: SymbolTable, diagnostics: Diagnostic[]): void {
  checkSpecCount(ast, diagnostics);

  const printed = new Map<string, number>();
  for (const statement of ast.statements) {
    if (statement.kind === 'PRINT') {
      for (const reference of statement.names) {
        checkOutputName(reference, statement.line, 'the PRINT Statements', printed, symbols, diagnostics);
      }
    }
    if (statement.kind !== 'PLOT') continue;

    const plotted = new Map<string, number>();
    const symbolsUsed = new Set<string>();
    const total = statement.groups.reduce((sum, group) => sum + group.entries.length, 0);
    let count = 0;
    for (const group of statement.groups) {
      for (const entry of group.entries) {
        count += 1;
        checkOutputName(entry, statement.line, 'one PLOT Statement', plotted, symbols, diagnostics);
        if (symbolsUsed.has(entry.symbol)) {
          diagnostics.push({
            line: statement.line,
            column: entry.symbolPos.column,
            code: 'C_PLOT_SYMBOL',
            message: `Expected each plot symbol at most once in one PLOT Statement, but '${entry.symbol}' is used more than once.`,
          });
        }
        symbolsUsed.add(entry.symbol);
        if (count === MAX_PLOT_ENTRIES + 1) {
          diagnostics.push({
            line: statement.line,
            column: entry.pos.column,
            code: 'C_PLOT_ENTRIES',
            message: `Expected at most ${MAX_PLOT_ENTRIES} NAME=SYMBOL entries in one PLOT Statement, but it has ${total}.`,
          });
        }
      }
      if (group.scale !== null && group.scale.low >= group.scale.high) {
        diagnostics.push({
          line: statement.line,
          column: group.scale.pos.column,
          code: 'C_PLOT_SCALE',
          message: `Expected LOW less than HIGH in a scale, but found (${group.scale.low},${group.scale.high}).`,
        });
      }
    }
  }
}
