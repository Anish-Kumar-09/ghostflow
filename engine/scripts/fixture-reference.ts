import { fileURLToPath } from 'node:url';
import { generateReference } from './reference-fixture.ts';

/**
 * The command-line entry of the Fixture_Generator: `npm run fixture:reference -w engine`, which
 * runs `node scripts/fixture-reference.ts` in `engine/`. The paths come from this file's URL, so
 * the working directory does not matter. No test imports this file, because loading it writes
 * the real Reference_Run; a human runs it (task 13).
 */
process.exitCode = generateReference(
  {
    model: fileURLToPath(new URL('../models/workforce-inventory.dyn', import.meta.url)),
    output: fileURLToPath(new URL('../fixtures/workforce-inventory.run.json', import.meta.url)),
  },
  {
    out: (text) => {
      process.stdout.write(text);
    },
    err: (text) => {
      process.stderr.write(text);
    },
  },
);
