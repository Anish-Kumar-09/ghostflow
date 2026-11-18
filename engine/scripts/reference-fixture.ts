import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { check, linePrint, parse, run } from '../src/index.ts';

/**
 * The Fixture_Generator (requirement 12.6): runs the Reference_Model with its SPEC settings, no
 * overrides and Seed 0, prints the Line_Printer text of every PLOT Statement and the Run_ID, and
 * writes the Run_Result as the Reference_Run. A human runs it through `fixture-reference.ts`
 * (`npm run fixture:reference -w engine`); the tests call `generateReference` with a path in a
 * temporary directory. Every computation comes before the write, so a failure leaves no file.
 */

export interface ReferencePaths {
  /** The Reference_Model file to read. */
  readonly model: string;
  /** The Reference_Run file to write. */
  readonly output: string;
}

export interface ReferenceIo {
  /** Receives the plots and the Run_ID. */
  readonly out: (text: string) => void;
  /** Receives the reason when nothing is written. */
  readonly err: (text: string) => void;
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Writes the Reference_Run for the model of `paths`. Returns 0 when the file is written, or 1 with the reason on `io.err` and no file. */
export function generateReference(paths: ReferencePaths, io: ReferenceIo): number {
  let text: string;
  try {
    text = readFileSync(paths.model, 'utf8');
  } catch (error) {
    io.err(`Cannot read the Reference_Model ${paths.model}: ${reasonOf(error)}\n`);
    return 1;
  }

  const parsed = parse(text);
  if (!parsed.ok) {
    io.err(`The Reference_Model ${paths.model} has Parser Diagnostics:\n${parsed.diagnostics.map((d) => `${d.line}:${d.column} ${d.code} ${d.message}`).join('\n')}\n`);
    return 1;
  }
  const checked = check(parsed);
  if (!checked.ok) {
    io.err(`The Reference_Model ${paths.model} has Checker Diagnostics:\n${checked.diagnostics.map((d) => `${d.line}:${d.column} ${d.code} ${d.message}`).join('\n')}\n`);
    return 1;
  }
  const outcome = run(checked.model, { seed: 0 });
  if (!outcome.ok) {
    io.err(`The run of the Reference_Model ${paths.model} returned the Run_Error ${JSON.stringify(outcome.error)}\n`);
    return 1;
  }

  const { result } = outcome;
  const plots = result.plot.plots.map((_, index) => linePrint(result, index));
  const content = `${JSON.stringify(result, null, 2)}\n`;
  try {
    mkdirSync(dirname(paths.output), { recursive: true });
    writeFileSync(paths.output, content, 'utf8');
  } catch (error) {
    io.err(`Cannot write the Reference_Run ${paths.output}: ${reasonOf(error)}\n`);
    return 1;
  }

  for (const plot of plots) io.out(plot);
  io.out(`Run_ID ${result.runId}\n`);
  io.out(`Wrote ${paths.output}\n`);
  return 0;
}
