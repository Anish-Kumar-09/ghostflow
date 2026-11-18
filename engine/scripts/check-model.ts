import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { check, linePrint, parse, run } from '../src/index.ts';

/**
 * Model checker for people and agents: `npm run model:check -w engine -- <file.dyn> [NAME=value ...] [--plot]`.
 * Parses, checks and runs a DYNAMO model with its SPEC settings and Seed 0, then prints either the
 * Diagnostics or a short summary (Run_ID, and the first, last, lowest and highest value of every
 * Level). With --plot it also prints the line-printer plots. It reads one file and writes nothing.
 */
const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--') && !a.includes('='));
const wantPlot = args.includes('--plot');
const overrides: Record<string, number> = {};
for (const a of args.filter((x) => x.includes('='))) {
  const [name, value] = a.split('=');
  overrides[name ?? ''] = Number(value);
}

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

if (file === undefined) fail('Usage: npm run model:check -w engine -- <file.dyn> [NAME=value ...] [--plot]');

let text: string;
try {
  text = readFileSync(resolve(process.env.INIT_CWD ?? process.cwd(), file), 'utf8');
} catch {
  fail(`Cannot read ${file}`);
}

const parsed = parse(text);
if (!parsed.ok) {
  fail(parsed.diagnostics.map((d) => `${file}:${d.line}:${d.column} ${d.code} ${d.message}`).join('\n'));
}
const checked = check(parsed);
if (!checked.ok) {
  fail(checked.diagnostics.map((d) => `${file}:${d.line}:${d.column} ${d.code} ${d.message}`).join('\n'));
}
const outcome = run(checked.model, { seed: 0, overrides });
if (!outcome.ok) fail(`Run_Error ${JSON.stringify(outcome.error)}`);

const { result } = outcome;
const lines = [`OK ${result.title} · run ${result.runId.slice(0, 12)} · ${result.time.length} steps`];
for (const v of result.variables.filter((x) => x.kind === 'level')) {
  const vals = v.values;
  lines.push(
    `  ${v.name.padEnd(8)} start ${fmt(vals[0])}  end ${fmt(vals[vals.length - 1])}  min ${fmt(Math.min(...vals))}  max ${fmt(Math.max(...vals))}  (${v.units})`,
  );
}
process.stdout.write(`${lines.join('\n')}\n`);
if (wantPlot) {
  result.plot.plots.forEach((_, i) => process.stdout.write(linePrint(result, i)));
}

function fmt(x: number | undefined): string {
  return x === undefined ? '-' : String(Math.round(x * 100) / 100);
}
