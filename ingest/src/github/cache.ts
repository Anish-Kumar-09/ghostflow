import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The cache file name for a request: the SHA-256 of its exact body (requirement 1.2). */
export function cacheKey(requestBody: string): string {
  return createHash('sha256').update(requestBody, 'utf8').digest('hex');
}

/** The cached JSON for a key, or `undefined` when none is stored. */
export function readCached(dir: string, key: string): unknown {
  const file = join(dir, `${key}.json`);
  if (!existsSync(file)) return undefined;
  return JSON.parse(readFileSync(file, 'utf8')) as unknown;
}

/** Stores a response. Files end with `\n`. */
export function writeCached(dir: string, key: string, value: unknown): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${key}.json`), `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}
