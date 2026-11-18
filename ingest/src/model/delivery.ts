import { readFileSync } from 'node:fs';
import { check, parse, run } from '@reality-twin/engine';
import type { CheckedModel, RunError, RunOptions, RunResult } from '@reality-twin/engine';

/** The Delivery_Model file, read once. Only `ingest/` touches files; the engine stays pure. */
const MODEL_URL = new URL('../../../engine/models/delivery.dyn', import.meta.url);

/** `ARRTAB` has one entry for each of the 39 weeks of the Window. */
export const ARRTAB_LENGTH = 39;

/** The five outputs of criterion 3.5. */
export const OUTPUT_NAMES = ['LEADTM', 'REVQ', 'MERGWK', 'GHOST', 'RWSHR'] as const;
export type OutputName = (typeof OUTPUT_NAMES)[number];

export type DeliveryOutputs = Readonly<Record<OutputName, readonly number[]>>;

export type DeliveryOutcome =
  | { readonly ok: true; readonly result: RunResult; readonly outputs: DeliveryOutputs }
  | { readonly ok: false; readonly error: RunError };

export interface DeliveryRunOptions extends RunOptions {
  /** Weekly New_Work for weeks 0 to 38 of the run. Read by the model when `USEARR=1`. Padded to 39 entries. */
  readonly arrivals?: readonly number[];
}

let cachedText: string | undefined;

/** The text of `engine/models/delivery.dyn`. */
export function loadDeliveryText(): string {
  cachedText ??= readFileSync(MODEL_URL, 'utf8');
  return cachedText;
}

/** A number as DYNAMO literal text: plain decimals, at most 6 places, never an exponent. */
function literal(value: number): string {
  if (!Number.isFinite(value) || value < 0) throw new Error(`Expected a finite arrival value of 0 or more, but found ${value}.`);
  const text = value.toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
  return text === '' ? '0' : text;
}

/** The series as it enters the model: padded to 39 entries with its last value (with 0 when it is empty). */
export function padArrivals(series: readonly number[]): number[] {
  if (series.length > ARRTAB_LENGTH) {
    throw new Error(`Expected at most ${ARRTAB_LENGTH} arrival values, but found ${series.length}.`);
  }
  const fill = series.length === 0 ? 0 : (series[series.length - 1] ?? 0);
  const padded = [...series];
  while (padded.length < ARRTAB_LENGTH) padded.push(fill);
  return padded;
}

/**
 * Replaces the body of the `ARRTAB` card and nothing else (criterion 3.4). The Comment of the card stays.
 * The Run_ID hashes the substituted text, so a run with a given series is as reproducible as any other.
 */
export function withArrivals(text: string, series: readonly number[]): string {
  const body = padArrivals(series).map(literal).join('/');
  const lines = text.split('\n');
  const index = lines.findIndex((line) => /^T\s+ARRTAB=/.test(line));
  if (index < 0) throw new Error('Expected the model text to have a T card named ARRTAB.');
  const line = lines[index] ?? '';
  const start = line.indexOf('=') + 1;
  const end = line.indexOf(' ', start);
  lines[index] = `${line.slice(0, start)}${body}${end < 0 ? '' : line.slice(end)}`;
  return lines.join('\n');
}

const checkedByText = new Map<string, CheckedModel>();
const CACHE_LIMIT = 64;

/** Parses and checks the model text. Throws when the text has Diagnostics, because the file is ours. */
function checkedModel(text: string): CheckedModel {
  const known = checkedByText.get(text);
  if (known !== undefined) return known;
  const parsed = parse(text);
  if (!parsed.ok) {
    throw new Error(`delivery.dyn has Diagnostics: ${parsed.diagnostics.map((d) => `${d.line}:${d.column} ${d.code} ${d.message}`).join('; ')}`);
  }
  const checked = check(parsed);
  if (!checked.ok) {
    throw new Error(`delivery.dyn has Diagnostics: ${checked.diagnostics.map((d) => `${d.line}:${d.column} ${d.code} ${d.message}`).join('; ')}`);
  }
  if (checkedByText.size >= CACHE_LIMIT) checkedByText.clear();
  checkedByText.set(text, checked.model);
  return checked.model;
}

/** The named outputs of a Run_Result. Throws when the model lacks one of them. */
export function outputsOf(result: RunResult): DeliveryOutputs {
  const pick = (name: OutputName): readonly number[] => {
    const found = result.variables.find((variable) => variable.name === name);
    if (found === undefined) throw new Error(`Expected the run to have the output ${name}.`);
    return found.values;
  };
  return { LEADTM: pick('LEADTM'), REVQ: pick('REVQ'), MERGWK: pick('MERGWK'), GHOST: pick('GHOST'), RWSHR: pick('RWSHR') };
}

/** Runs the Delivery_Model. With `arrivals`, the `ARRTAB` card is replaced first; pass `USEARR=1` in `overrides` to read it. */
export function runDelivery(options: DeliveryRunOptions = {}): DeliveryOutcome {
  const { arrivals, ...runOptions } = options;
  const base = loadDeliveryText();
  const text = arrivals === undefined ? base : withArrivals(base, arrivals);
  const outcome = run(checkedModel(text), { seed: 0, ...runOptions });
  if (!outcome.ok) return { ok: false, error: outcome.error };
  return { ok: true, result: outcome.result, outputs: outputsOf(outcome.result) };
}
