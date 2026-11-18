import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256Hex } from '../hash.ts';

/** The cache file name for a request: the SHA-256 of its exact body (requirement 1.2). */
export function cacheKey(requestBody: string): string {
  return sha256Hex(requestBody);
}

/** The cached JSON for a key, or `undefined` when none is stored or the file does not parse (a cut-short write). */
export function readCached(dir: string, key: string): unknown {
  const file = join(dir, `${key}.json`);
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as unknown;
  } catch {
    return undefined;
  }
}

/** Stores a response. Files end with `\n`. The file is written whole under a temporary name, then renamed. */
export function writeCached(dir: string, key: string, value: unknown): void {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${key}.json`);
  const temporary = `${file}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  renameSync(temporary, file);
}
