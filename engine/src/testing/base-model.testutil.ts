import { check } from '../check/check.ts';
import type { CheckedModel } from '../check/checked-model.ts';
import type { Diagnostic } from '../diagnostics.ts';
import { parse } from '../parse/parse.ts';

/**
 * A model that is valid in every respect that the Checker tests: one SPEC Statement with a
 * single Unit_Name, a Units_Declaration on every Equation, balanced units, an N Equation
 * for the Level, and no cycle. Each Checker test adds or replaces lines of this model, so
 * that the only Diagnostic it expects is the one for the defect under test.
 *
 * Lines (the numbers are used by the tests): 1 title, 2 SPEC, 3 to 5 Given_Constants,
 * 6 a Computed_Constant, 7 a Table, 8 the Level, 9 its N Equation, 10 and 11 the Rates,
 * 12 an Auxiliary, 13 PRINT, 14 PLOT.
 */
export const BASE_MODEL: readonly string[] = [
  '*CHECKER BASE MODEL',
  'SPEC DT=1/LENGTH=10/PRTPER=2/PLTPER=1 (UNITS: week)',
  'C RATE=5 (UNITS: items/week)',
  'C CAP=4 (UNITS: items/week)',
  'C LAGT=6 (UNITS: week)',
  'N STOCK0=100 (UNITS: items)',
  'T TB=0/1/2 (UNITS: 1)',
  'L INV.K=INV.J+(DT)(IN.JK-OUT.JK) (UNITS: items)',
  'N INV=STOCK0 (UNITS: items)',
  'R IN.KL=RATE (UNITS: items/week)',
  'R OUT.KL=MIN(INV.K/DT,CAP) (UNITS: items/week)',
  'A COVER.K=INV.K/STOCK0 (UNITS: 1)',
  'PRINT INV,IN,OUT',
  'PLOT INV=I,IN=N,OUT=O',
];

/** The base model with extra lines added at the end. */
export function withLines(...extra: string[]): string {
  return [...BASE_MODEL, ...extra].join('\n');
}

/** The base model with the lines that start with any of the prefixes removed, then extra lines added. */
export function without(prefixes: readonly string[], ...extra: string[]): string {
  const kept = BASE_MODEL.filter((line) => !prefixes.some((prefix) => line.startsWith(prefix)));
  return [...kept, ...extra].join('\n');
}

/** The base model after `change` has edited a copy of its lines (line n is `lines[n - 1]`). */
export function edit(change: (lines: string[]) => void): string {
  const lines = [...BASE_MODEL];
  change(lines);
  return lines.join('\n');
}

/** Parses and checks a text, failing when the Parser reports a Diagnostic. */
export function checkText(text: string) {
  const parsed = parse(text);
  if (!parsed.ok) throw new Error(`the text has parse Diagnostics: ${JSON.stringify(parsed.diagnostics)}`);
  return check(parsed);
}

/** The Checker Diagnostics of a text, failing when it has none. */
export function diagnosticsOf(text: string): readonly Diagnostic[] {
  const result = checkText(text);
  if (result.ok) throw new Error('expected Diagnostics');
  return result.diagnostics;
}

/** The Checked_Model of a text, failing with the Diagnostics when it has any. */
export function modelOf(text: string): CheckedModel {
  const result = checkText(text);
  if (!result.ok) throw new Error(`expected a Checked_Model: ${JSON.stringify(result.diagnostics)}`);
  return result.model;
}

/** `line:column:code` of each Diagnostic, for compact comparisons. */
export function summary(diagnostics: readonly Diagnostic[]): string[] {
  return diagnostics.map((d) => `${d.line}:${d.column}:${d.code}`);
}
