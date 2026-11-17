import { describe, expect, it } from 'vitest';
import { sortDiagnostics, type Diagnostic } from './diagnostics.ts';

function at(line: number, column: number, code: Diagnostic['code']): Diagnostic {
  return { line, column, code, message: `${code} at ${line}:${column}` };
}

describe('sortDiagnostics (requirement 4.11)', () => {
  it('orders by line, then column, then code compared by code units', () => {
    const sorted = sortDiagnostics([
      at(3, 1, 'C_UNDEFINED'),
      at(1, 9, 'C_KIND'),
      at(1, 2, 'U_MISMATCH'),
      at(1, 2, 'C_SUBSCRIPT'),
      at(1, 2, 'C_KIND'),
    ]);
    expect(sorted.map((d) => `${d.line}:${d.column}:${d.code}`)).toEqual([
      '1:2:C_KIND',
      '1:2:C_SUBSCRIPT',
      '1:2:U_MISMATCH',
      '1:9:C_KIND',
      '3:1:C_UNDEFINED',
    ]);
  });

  it('compares columns as numbers, not as text', () => {
    const sorted = sortDiagnostics([at(1, 10, 'C_KIND'), at(1, 9, 'C_KIND'), at(10, 1, 'C_KIND'), at(2, 1, 'C_KIND')]);
    expect(sorted.map((d) => `${d.line}:${d.column}`)).toEqual(['1:9', '1:10', '2:1', '10:1']);
  });

  it('does not modify its argument and returns a new array', () => {
    const input = [at(2, 1, 'C_KIND'), at(1, 1, 'C_KIND')];
    const copy = structuredClone(input);
    const sorted = sortDiagnostics(input);
    expect(input).toEqual(copy);
    expect(sorted).not.toBe(input);
  });

  it('returns an empty array for no Diagnostics', () => {
    expect(sortDiagnostics([])).toEqual([]);
  });
});
