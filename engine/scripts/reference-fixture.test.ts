import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { check, linePrint, parse, run, type RunResult } from '../src/index.ts';
import { generateReference } from './reference-fixture.ts';

/**
 * The Fixture_Generator tests (requirements 12.6 and 12.10). Every output path is inside a
 * temporary directory: no test writes, changes or deletes anything under `engine/fixtures/`,
 * and none imports `fixture-reference.ts`, whose top-level code writes the real Reference_Run.
 */

const MODEL = fileURLToPath(new URL('../models/workforce-inventory.dyn', import.meta.url));
const SCRIPT = fileURLToPath(new URL('./reference-fixture.ts', import.meta.url));
const TEMPORARY = mkdtempSync(join(tmpdir(), 'rt-fixture-'));

afterAll(() => {
  rmSync(TEMPORARY, { recursive: true, force: true });
});

/** A path inside the temporary directory. */
function inside(...parts: string[]): string {
  return join(TEMPORARY, ...parts);
}

function generate(model: string, output: string): { status: number; out: string; err: string } {
  const out: string[] = [];
  const err: string[] = [];
  const status = generateReference({ model, output }, { out: (text) => out.push(text), err: (text) => err.push(text) });
  return { status, out: out.join(''), err: err.join('') };
}

/** The Run_Result of a model text with its SPEC settings and Seed 0, computed here without the generator. */
function freshRun(text: string): RunResult {
  const parsed = parse(text);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
  const checked = check(parsed);
  if (!checked.ok) throw new Error(JSON.stringify(checked.diagnostics));
  const outcome = run(checked.model, { seed: 0 });
  if (!outcome.ok) throw new Error(JSON.stringify(outcome.error));
  return outcome.result;
}

const TWO_PLOTS = [
  '*TWO PLOTS',
  'SPEC DT=1/LENGTH=4/PRTPER=0/PLTPER=1 (UNITS: week)',
  'C RATE=3 (UNITS: items/week)',
  'L STOCK.K=STOCK.J+(DT)(IN.JK) (UNITS: items)',
  'N STOCK=0 (UNITS: items)',
  'R IN.KL=RATE (UNITS: items/week)',
  'PLOT STOCK=S(0,12)',
  'PLOT IN=I(0,6)',
].join('\n');

describe('generateReference (requirement 12.6)', () => {
  it('writes the Run_Result of the Reference_Model as JSON text and returns 0, creating the missing directories', () => {
    const output = inside('missing', 'parents', 'workforce-inventory.run.json');
    const { status, err } = generate(MODEL, output);
    expect(status, err).toBe(0);
    expect(err).toBe('');
    const expected = `${JSON.stringify(freshRun(readFileSync(MODEL, 'utf8')), null, 2)}\n`;
    expect(readFileSync(output, 'utf8')).toBe(expected);
  });

  it('writes no byte-order mark and no `\\r`, and ends with `\\n`', () => {
    const output = inside('format.run.json');
    expect(generate(MODEL, output).status).toBe(0);
    const bytes = readFileSync(output);
    expect([...bytes.subarray(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf]);
    expect(bytes.includes(0x0d)).toBe(false);
    expect(bytes.at(-1)).toBe(0x0a);
    expect(bytes.at(-2)).not.toBe(0x0a);
    expect(bytes.subarray(0, 1).toString('utf8')).toBe('{');
  });

  it('gives byte-identical files for two writes, and replaces a file that exists', () => {
    const first = inside('twice-1.run.json');
    const second = inside('twice-2.run.json');
    writeFileSync(second, 'not the Reference_Run\n', 'utf8');
    expect(generate(MODEL, first).status).toBe(0);
    expect(generate(MODEL, second).status).toBe(0);
    expect(Buffer.compare(readFileSync(first), readFileSync(second))).toBe(0);
    expect(generate(MODEL, second).status).toBe(0);
    expect(Buffer.compare(readFileSync(first), readFileSync(second))).toBe(0);
  });

  it('prints the Line_Printer text of the PLOT Statement and the Run_ID', () => {
    const { status, out } = generate(MODEL, inside('printed.run.json'));
    expect(status).toBe(0);
    const result = freshRun(readFileSync(MODEL, 'utf8'));
    expect(result.plot.plots).toHaveLength(1);
    expect(out).toContain(linePrint(result, 0));
    expect(out).toContain(`Run_ID ${result.runId}\n`);
  });

  it('prints the plot of every PLOT Statement, in order', () => {
    const model = inside('two-plots.dyn');
    const fileText = `${TWO_PLOTS}\n`; // the Model_Hash covers the final `\n`, so the file and the fresh run use one text
    writeFileSync(model, fileText, 'utf8');
    const { status, out } = generate(model, inside('two-plots.run.json'));
    expect(status).toBe(0);
    const result = freshRun(fileText);
    const [first, second] = [linePrint(result, 0), linePrint(result, 1)];
    expect(first).not.toBe(second);
    expect(out).toContain(first);
    expect(out).toContain(second);
    expect(out.indexOf(first)).toBeLessThan(out.indexOf(second));
    expect(out).toContain(`Run_ID ${result.runId}`);
  });
});

describe('generateReference when it cannot write the Reference_Run (requirement 12.6)', () => {
  it('returns a non-zero status, names the file and writes nothing when the model file does not exist', () => {
    const model = inside('absent.dyn');
    const output = inside('absent.run.json');
    const { status, out, err } = generate(model, output);
    expect(status).not.toBe(0);
    expect(err).toContain(model);
    expect(err).toContain('ENOENT');
    expect(out).toBe('');
    expect(existsSync(output)).toBe(false);
  });

  it('returns a non-zero status, lists every Parser Diagnostic and writes nothing for a model that does not parse', () => {
    const text = 'SPEC DT=1/LENGTH=4/PRTPER=0/PLTPER=0 (UNITS: week)\nX NONSENSE\nL ??\n';
    const model = inside('does-not-parse.dyn');
    writeFileSync(model, text, 'utf8');
    const output = inside('does-not-parse.run.json');
    const parsed = parse(text);
    if (parsed.ok) throw new Error('the premise: the text has Parser Diagnostics');
    const { status, out, err } = generate(model, output);
    expect(status).not.toBe(0);
    expect(parsed.diagnostics.length).toBeGreaterThanOrEqual(2);
    for (const d of parsed.diagnostics) expect(err).toContain(`${d.line}:${d.column} ${d.code} ${d.message}`);
    expect(out).toBe('');
    expect(existsSync(output)).toBe(false);
  });

  it('returns a non-zero status, lists every Checker Diagnostic and writes nothing for a model with a Diagnostic', () => {
    const text = 'A X.K=Y.K (UNITS: items)\n'; // no SPEC Statement, and Y is not defined
    const model = inside('diagnostic.dyn');
    writeFileSync(model, text, 'utf8');
    const output = inside('diagnostic.run.json');
    const parsed = parse(text);
    if (!parsed.ok) throw new Error('the premise: the text parses');
    const checked = check(parsed);
    if (checked.ok) throw new Error('the premise: the text has Checker Diagnostics');
    const { status, out, err } = generate(model, output);
    expect(status).not.toBe(0);
    expect(checked.diagnostics.length).toBeGreaterThanOrEqual(2);
    for (const d of checked.diagnostics) expect(err).toContain(`${d.line}:${d.column} ${d.code} ${d.message}`);
    expect(out).toBe('');
    expect(existsSync(output)).toBe(false);
  });

  it('returns a non-zero status, prints the Run_Error and writes nothing for a model whose run returns a Run_Error', () => {
    const model = inside('run-error.dyn');
    writeFileSync(model, 'SPEC DT=1/LENGTH=2/PRTPER=0/PLTPER=0 (UNITS: week)\nC X=1E400 (UNITS: items)\n', 'utf8');
    const output = inside('run-error.run.json');
    const { status, out, err } = generate(model, output);
    expect(status).not.toBe(0);
    expect(err).toContain('R_NON_FINITE');
    expect(err).toContain('"name":"X"');
    expect(out).toBe('');
    expect(existsSync(output)).toBe(false);
  });

  it('returns a non-zero status and the reason when the output directory cannot be made', () => {
    const blocker = inside('a-file');
    writeFileSync(blocker, 'a file where a directory is needed\n', 'utf8');
    const { status, out, err } = generate(MODEL, join(blocker, 'inner', 'run.json'));
    expect(status).not.toBe(0);
    expect(err).toContain('Cannot write the Reference_Run');
    expect(out).toBe('');
  });
});

describe('the Fixture_Generator under plain Node', () => {
  it('writes the same file when Node strips the types of the whole import chain', () => {
    const output = inside('plain-node.run.json');
    const driver = inside('driver.mjs');
    writeFileSync(
      driver,
      [
        `import { generateReference } from ${JSON.stringify(pathToFileURL(SCRIPT).href)};`,
        `const status = generateReference({ model: ${JSON.stringify(MODEL)}, output: ${JSON.stringify(output)} }, { out: () => {}, err: (text) => process.stderr.write(text) });`,
        'process.exitCode = status;',
        '',
      ].join('\n'),
      'utf8',
    );
    const child = spawnSync(process.execPath, [driver], { encoding: 'utf8', timeout: 60_000 });
    expect(child.status, child.stderr).toBe(0);
    const inProcess = inside('in-process.run.json');
    expect(generate(MODEL, inProcess).status).toBe(0);
    expect(Buffer.compare(readFileSync(output), readFileSync(inProcess))).toBe(0);
  }, 90_000);
});
