import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compareCodeUnits } from './text.ts';

/**
 * Source check (requirements 1.1 and 1.2). It reads every library source file of the
 * Engine and fails, naming the file and the line, on a module specifier that is not a
 * relative path to a library file ending in `.ts`, and on the banned words. The check
 * is textual, so library files must not contain these patterns even in comments.
 */

const srcDir = dirname(fileURLToPath(import.meta.url));

interface Violation {
  readonly file: string;
  readonly index: number;
  readonly line: number;
  readonly message: string;
}

/** Library files: `.ts` files that are neither tests nor Test_Suite helpers. */
function listLibraryFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...listLibraryFiles(path));
    } else if (
      entry.name.endsWith('.ts') &&
      !entry.name.endsWith('.test.ts') &&
      !entry.name.endsWith('.testutil.ts')
    ) {
      found.push(path);
    }
  }
  return found.sort(compareCodeUnits);
}

/** A quoted specifier after `from`, after `import` (as in `import 'x'`), or inside `import(`. */
const SPECIFIER_PATTERNS: readonly RegExp[] = [
  /\bfrom\s*(['"])([^'"\r\n]*)\1/g,
  /\bimport\s*(['"])([^'"\r\n]*)\1/g,
  /\bimport\s*\(\s*(['"])([^'"\r\n]*)\1/g,
];

function lineOf(text: string, index: number): number {
  return text.slice(0, index).split('\n').length;
}

function findViolations(file: string, text: string, libraryFiles: ReadonlySet<string>): Violation[] {
  const violations: Violation[] = [];
  const add = (index: number | undefined, message: string): void => {
    violations.push({ file, index: index ?? 0, line: lineOf(text, index ?? 0), message });
  };

  for (const pattern of SPECIFIER_PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      const specifier = match[2] ?? '';
      if (!specifier.startsWith('./') && !specifier.startsWith('../')) {
        add(match.index, `module specifier '${specifier}' is not a relative path`);
      } else if (!specifier.endsWith('.ts')) {
        add(match.index, `relative specifier '${specifier}' must end in .ts`);
      } else if (!libraryFiles.has(resolve(dirname(file), specifier))) {
        add(match.index, `relative specifier '${specifier}' does not resolve to a library file of engine/src`);
      }
    }
  }
  for (const match of text.matchAll(/\bDate\b/g)) add(match.index, 'the word Date is not allowed');
  for (const match of text.matchAll(/Math\.random/g)) add(match.index, 'the text Math.random is not allowed');

  return violations.sort((a, b) => a.index - b.index || compareCodeUnits(a.message, b.message));
}

function describeViolation(violation: Violation): string {
  const name = relative(srcDir, violation.file).replaceAll('\\', '/');
  return `${name}:${violation.line}: ${violation.message}`;
}

describe('library source check on the real files', () => {
  const files = listLibraryFiles(srcDir);
  const fileSet: ReadonlySet<string> = new Set(files);

  it('finds the library files and no test files', () => {
    const names = files.map((file) => relative(srcDir, file).replaceAll('\\', '/'));
    expect(names).toContain('index.ts');
    expect(names).toContain('text.ts');
    expect(names).toContain('version.ts');
    expect(names.filter((name) => name.endsWith('.test.ts') || name.endsWith('.testutil.ts'))).toEqual([]);
  });

  it('every library file imports only library files by relative .ts paths and avoids the banned words', () => {
    const violations = files.flatMap((file) => findViolations(file, readFileSync(file, 'utf8'), fileSet));
    expect(violations.map(describeViolation)).toEqual([]);
  });
});

describe('library source check on synthetic files', () => {
  const library: ReadonlySet<string> = new Set([
    join(srcDir, 'a.ts'),
    join(srcDir, 'b.ts'),
    join(srcDir, 'sub', 'd.ts'),
  ]);
  const check = (text: string, file = join(srcDir, 'x.ts')): string[] =>
    findViolations(file, text, library).map(describeViolation);

  it('accepts relative .ts specifiers that resolve to library files', () => {
    const text = [
      "import { a } from './a.ts';",
      'import type { B } from "./b.ts";',
      "export { c } from './sub/d.ts';",
      "export * from './a.ts';",
    ].join('\n');
    expect(check(text)).toEqual([]);
    expect(check('import type { B } from "../b.ts";', join(srcDir, 'sub', 'e.ts'))).toEqual([]);
  });

  it('flags a bare package and a Node built-in, naming the file and the line', () => {
    const text = ["import { a } from './a.ts';", "import fs from 'node:fs';", "import _ from 'lodash';"].join('\n');
    expect(check(text)).toEqual([
      "x.ts:2: module specifier 'node:fs' is not a relative path",
      "x.ts:3: module specifier 'lodash' is not a relative path",
    ]);
  });

  it('flags a side-effect import, a dynamic import and a double-quoted export', () => {
    expect(check("import 'side-effect';")).toEqual(["x.ts:1: module specifier 'side-effect' is not a relative path"]);
    expect(check("const m = await import('lazy');")).toEqual(["x.ts:1: module specifier 'lazy' is not a relative path"]);
    expect(check('export * from "pkg";')).toEqual(["x.ts:1: module specifier 'pkg' is not a relative path"]);
  });

  it('flags a specifier on the line after a multi-line import', () => {
    const text = ['import {', '  a,', '  b,', "} from 'pkg';"].join('\n');
    expect(check(text)).toEqual(["x.ts:4: module specifier 'pkg' is not a relative path"]);
  });

  it('flags a relative specifier that does not end in .ts', () => {
    expect(check("import { a } from './a.js';")).toEqual(["x.ts:1: relative specifier './a.js' must end in .ts"]);
    expect(check("import { a } from './a';")).toEqual(["x.ts:1: relative specifier './a' must end in .ts"]);
  });

  it('flags a relative specifier that is not a library file', () => {
    const outside = "relative specifier '../../outside.ts' does not resolve to a library file of engine/src";
    expect(check("import { z } from './missing.ts';")).toEqual([
      "x.ts:1: relative specifier './missing.ts' does not resolve to a library file of engine/src",
    ]);
    expect(check("import { z } from '../../outside.ts';")).toEqual([`x.ts:1: ${outside}`]);
    expect(check("import { t } from './a.test.ts';")).toEqual([
      "x.ts:1: relative specifier './a.test.ts' does not resolve to a library file of engine/src",
    ]);
  });

  it('flags the word Date and the text Math.random, with the line', () => {
    const text = ['const ok = 1;', 'const now = new Date();', 'const r = Math.random();'].join('\n');
    expect(check(text)).toEqual(['x.ts:2: the word Date is not allowed', 'x.ts:3: the text Math.random is not allowed']);
  });

  it('flags the banned words inside a comment, because the check is textual', () => {
    expect(check('// never call Date or Math.random here')).toEqual([
      'x.ts:1: the word Date is not allowed',
      'x.ts:1: the text Math.random is not allowed',
    ]);
  });

  it('does not flag words that merely contain Date or calls like Array.from', () => {
    const text = ['const Updated = 1;', 'const isDated = 2;', "const letters = Array.from('abc');"].join('\n');
    expect(check(text)).toEqual([]);
  });
});
