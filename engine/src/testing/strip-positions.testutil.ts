/**
 * Position_Free_AST (requirements glossary): a copy of an AST value with every source
 * position removed. A position field is a key named `line` or `pos`, or a key that ends
 * in `Pos` (`bodyPos`, `opPos`, `symbolPos`); nothing else is removed.
 */
function isPositionKey(key: string): boolean {
  return key === 'line' || key === 'pos' || key.endsWith('Pos');
}

export function stripPositions(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripPositions);
  if (value !== null && typeof value === 'object') {
    const copy: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      if (!isPositionKey(key)) copy[key] = stripPositions(child);
    }
    return copy;
  }
  return value;
}
