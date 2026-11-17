import { compareCodeUnits } from './text.ts';

/** Parser Diagnostic codes: one code per kind of defect (requirement 3.3). */
export type ParseCode =
  | 'P_LEADING_BLANK'
  | 'P_UNKNOWN_KEYWORD'
  | 'P_MISSING_BODY'
  | 'P_SECOND_TITLE'
  | 'P_BAD_CHARACTER'
  | 'P_UNKNOWN_FUNCTION'
  | 'P_BODY_FORM'
  | 'P_UNITS_FORM'
  | 'P_SECOND_UNITS';

/** Checker Diagnostic codes (requirements 4 to 6). */
export type CheckCode =
  | 'C_DUPLICATE'
  | 'C_INITIAL_NOT_ALLOWED'
  | 'C_INITIAL_DUPLICATE'
  | 'C_UNDEFINED'
  | 'C_RESERVED'
  | 'C_SUBSCRIPT'
  | 'C_KIND'
  | 'C_LEVEL_FORM'
  | 'C_LEVEL_INITIAL'
  | 'C_SPEC_COUNT'
  | 'C_OUTPUT_NAME'
  | 'C_OUTPUT_DUPLICATE'
  | 'C_PLOT_SYMBOL'
  | 'C_PLOT_SCALE'
  | 'C_PLOT_ENTRIES'
  | 'C_ARG_COUNT'
  | 'C_STATEFUL_PLACEMENT'
  | 'C_STATEFUL_INPUT'
  | 'C_NOT_CONSTANT'
  | 'C_INITIAL_CALL'
  | 'C_TABLE_ARGUMENT'
  | 'C_TABLE_RANGE'
  | 'C_TABLE_LENGTH'
  | 'C_SIMULTANEOUS'
  | 'C_INITIAL_CYCLE'
  | 'U_MISSING'
  | 'U_TIME_UNIT'
  | 'U_INITIAL_UNITS'
  | 'U_MISMATCH';

export interface CycleMember {
  readonly name: string;
  readonly line: number;
}

/** An error report with a 1-based line and column, a stable code and a message. */
export interface Diagnostic {
  readonly line: number;
  readonly column: number;
  readonly code: ParseCode | CheckCode;
  readonly message: string;
  /** C_SIMULTANEOUS and C_INITIAL_CYCLE only: the Names of one cycle, in cycle order. */
  readonly cycle?: readonly CycleMember[];
}

/**
 * Diagnostics ordered by line, then column, then code compared by UTF-16 code units
 * (requirement 4.11). The argument is not modified.
 */
export function sortDiagnostics(diagnostics: readonly Diagnostic[]): Diagnostic[] {
  return [...diagnostics].sort(
    (a, b) => a.line - b.line || a.column - b.column || compareCodeUnits(a.code, b.code),
  );
}
