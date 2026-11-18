import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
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

  it('treats a file that does not parse as a miss, so a cut-short write cannot stand in for a page', () => {
    const dir = mkdtempSync(join(tmpdir(), 'twin-cache-'));
    writeFileSync(join(dir, 'cut.json'), '{"data": {"repository": {"pullReq', 'utf8');
    expect(readCached(dir, 'cut')).toBeUndefined();
  });

  it('leaves no temporary file behind after a write', () => {
    const dir = mkdtempSync(join(tmpdir(), 'twin-cache-'));
    writeCached(dir, 'key', { a: 1 });
    writeCached(dir, 'key', { a: 2 });
    expect(readdirSync(dir)).toEqual(['key.json']);
    expect(readCached(dir, 'key')).toEqual({ a: 2 });
  });
});