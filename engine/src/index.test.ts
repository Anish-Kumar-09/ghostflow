import { describe, expect, it } from 'vitest';
import { ENGINE_SEMANTICS_VERSION, parse } from './index.ts';

describe('engine public API', () => {
  it('exports the Engine_Semantics_Version as a positive integer', () => {
    expect(Number.isInteger(ENGINE_SEMANTICS_VERSION)).toBe(true);
    expect(ENGINE_SEMANTICS_VERSION).toBeGreaterThan(0);
  });

  it('starts at version 1', () => {
    expect(ENGINE_SEMANTICS_VERSION).toBe(1);
  });

  it('exports the Parser', () => {
    expect(typeof parse).toBe('function');
    expect(parse('')).toEqual({ ok: true, ast: { statements: [] }, normalizedText: '' });
  });
});
