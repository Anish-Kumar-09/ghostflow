import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { check, parse, run } from '@reality-twin/engine';

const MODEL = fileURLToPath(new URL('../../engine/models/workforce-inventory.dyn', import.meta.url));

describe('engine toolchain from ingest', () => {
  it('imports run from @reality-twin/engine and runs workforce-inventory.dyn', () => {
    const parsed = parse(readFileSync(MODEL, 'utf8'));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const checked = check(parsed);
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    const outcome = run(checked.model, { seed: 0 });
    expect(outcome.ok).toBe(true);
  });
});
