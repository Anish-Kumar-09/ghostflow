import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cacheKey, readCached, writeCached } from './cache.ts';

describe('cache', () => {
  it('keys a request by the SHA-256 of its body', () => {
    expect(cacheKey('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('round-trips a stored response and returns undefined for a missing key', () => {
    const dir = mkdtempSync(join(tmpdir(), 'twin-cache-'));
    expect(readCached(dir, 'missing')).toBeUndefined();
    writeCached(dir, 'key', { data: { n: 1 } });
    expect(readCached(dir, 'key')).toEqual({ data: { n: 1 } });
  });
});
