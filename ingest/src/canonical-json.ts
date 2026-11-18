/**
 * Canonical JSON for files that must hash the same everywhere: object keys in code-unit order at every
 * depth, two-space indent, `\n` line endings, and a final newline. Non-finite numbers are refused,
 * because JSON would write them as `null`.
 */
export function canonicalJson(value: unknown): string {
  return `${JSON.stringify(sortKeys(value), null, 2)}\n`;
}

function sortKeys(value: unknown): unknown {
  if (typeof value === 'number' && !Number.isFinite(value)) {
    throw new Error(`Cannot serialize the non-finite number ${value}.`);
  }
  if (Array.isArray(value)) return value.map(sortKeys);
  if (typeof value !== 'object' || value === null) return value;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort(codeUnitOrder)) {
    sorted[key] = sortKeys((value as Record<string, unknown>)[key]);
  }
  return sorted;
}

/** Explicit code-unit comparator, so the sort never depends on the locale. */
export function codeUnitOrder(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
