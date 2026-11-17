import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Ast } from '../ast.ts';
import { parse } from '../parse/parse.ts';
import { compareCodeUnits } from '../text.ts';
import { arbAst } from '../testing/arb-ast.testutil.ts';
import { arbModelText } from '../testing/arb-model-text.testutil.ts';
import { deepEqual } from '../testing/deep-equal.testutil.ts';
import { stripPositions } from '../testing/strip-positions.testutil.ts';
import { prettyPrint } from './pretty-print.ts';

const modelsDirectory = fileURLToPath(new URL('../../models/', import.meta.url));

/** Parses `text`, failing with the Diagnostics when it has any. */
function parsed(text: string, what: string): Ast {
  const result = parse(text);
  if (!result.ok) throw new Error(`${what} has Diagnostics: ${JSON.stringify(result.diagnostics)}`);
  return result.ast;
}

describe('Pretty_Printer round trip', () => {
  // Feature: dynamo-interpreter, Property 2: Parser round trip
  it('Property 2: Parser round trip', () => {
    // Validates: Requirements 3.7
    fc.assert(
      fc.property(arbAst, (ast) => {
        const reparsed = parsed(prettyPrint(ast), 'the printed AST');
        expect(deepEqual(stripPositions(reparsed), stripPositions(ast))).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: dynamo-interpreter, Property 3: Printer idempotence
  it('Property 3: Printer idempotence', () => {
    // Validates: Requirements 3.8
    fc.assert(
      fc.property(arbModelText, (text) => {
        const printed = prettyPrint(parsed(text, 'the generated text'));
        const printedAgain = prettyPrint(parsed(printed, 'the printed text'));
        expect(printedAgain).toBe(printed);
      }),
      { numRuns: 100 },
    );
  });

  it('reads every .dyn file in engine/models as an AST that prints back to an equal AST (requirement 3.7)', () => {
    const files = existsSync(modelsDirectory)
      ? readdirSync(modelsDirectory).filter((name) => name.endsWith('.dyn')).sort(compareCodeUnits)
      : [];
    for (const name of files) {
      const text = readFileSync(join(modelsDirectory, name), 'utf8');
      const ast = parsed(text, name);
      const reparsed = parsed(prettyPrint(ast), `the printed ${name}`);
      expect(deepEqual(stripPositions(reparsed), stripPositions(ast)), name).toBe(true);
    }
  });
});
