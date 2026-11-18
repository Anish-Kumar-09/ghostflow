import { describe, expect, it } from 'vitest';
import { check, listGivenConstants, parse } from '@reality-twin/engine';
import type { Equation } from '@reality-twin/engine';
import { ARRTAB_LENGTH, OUTPUT_NAMES, loadDeliveryText, padArrivals, runDelivery, withArrivals } from './delivery.ts';

const TEXT = loadDeliveryText();

function parsedEquations(text: string): Equation[] {
  const parsed = parse(text);
  if (!parsed.ok) throw new Error(`Diagnostics: ${JSON.stringify(parsed.diagnostics)}`);
  return parsed.ast.statements.filter((s): s is Equation => ['L', 'R', 'A', 'C', 'N', 'T'].includes(s.kind));
}

describe('the Delivery_Model file (engine/models/delivery.dyn)', () => {
  it('is written with `\\n` line endings, a final `\\n` and no byte-order mark', () => {
    expect(TEXT.includes('\r')).toBe(false);
    expect(TEXT.startsWith('\uFEFF')).toBe(false);
    expect(TEXT.endsWith('\n')).toBe(true);
  });

  it('checks without Diagnostics (3.1)', () => {
    const parsed = parse(TEXT);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const checked = check(parsed);
    expect(checked.ok ? [] : checked.diagnostics).toEqual([]);
    expect(checked.ok).toBe(true);
  });

  it('uses weeks, with a DT of at most 0.25 (3.1)', () => {
    const parsed = parse(TEXT);
    if (!parsed.ok) throw new Error('parse');
    const checked = check(parsed);
    if (!checked.ok) throw new Error('check');
    expect(checked.model.timeUnit.toLowerCase()).toBe('week');
    expect(checked.model.spec.dt).toBeLessThanOrEqual(0.25);
    expect(checked.model.spec.length).toBe(ARRTAB_LENGTH - 1);
  });

  it('has at most 30 L, R, A and N equations (3.1)', () => {
    const count = parsedEquations(TEXT).filter((e) => ['L', 'R', 'A', 'N'].includes(e.kind)).length;
    expect(count).toBeLessThanOrEqual(30);
  });

  it('carries a (UNITS: ...) declaration on every equation and table (3.1)', () => {
    const missing = parsedEquations(TEXT).filter((e) => e.comment.units === null).map((e) => `${e.kind} ${e.name}`);
    expect(missing).toEqual([]);
  });

  it('has the Levels BACKLOG, REVIEW, MERGED and GHOST (3.2)', () => {
    const levels = parsedEquations(TEXT).filter((e) => e.kind === 'L').map((e) => e.name);
    expect(levels).toEqual(['BACKLOG', 'REVIEW', 'MERGED', 'GHOST']);
  });

  it('gives every Given_Constant a description, and lists the Scenario_Constants and the agent multipliers (3.3)', () => {
    const parsed = parse(TEXT);
    if (!parsed.ok) throw new Error('parse');
    const checked = check(parsed);
    if (!checked.ok) throw new Error('check');
    const listing = listGivenConstants(checked.model);
    for (const entry of listing) expect(entry.description, entry.name).not.toBe('');
    const names = listing.map((e) => e.name);
    for (const name of ['AGSHR', 'REVIEWERS', 'PRCAP', 'TESTGATE', 'AGSIZE', 'AGREV', 'AGDEF', 'ARRATE', 'USEARR', 'BKLG0', 'REV0', 'GHOST0', 'ABSHR', 'ABTIM']) {
      expect(names, name).toContain(name);
    }
  });

  it('expresses the start state only as constants read by N cards (3.4)', () => {
    const n = parsedEquations(TEXT).filter((e) => e.kind === 'N' && e.name !== 'MERGED');
    expect(n.map((e) => e.name).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))).toEqual(['BACKLOG', 'GENG', 'GHOST', 'REVIEW']);
  });

  it('plots the five outputs (3.5)', () => {
    const parsed = parse(TEXT);
    if (!parsed.ok) throw new Error('parse');
    const plots = parsed.ast.statements.filter((s) => s.kind === 'PLOT');
    expect(plots.length).toBeGreaterThanOrEqual(1);
    const outcome = runDelivery();
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const plotted = outcome.result.plot.plots.flatMap((p) => p.groups.flatMap((g) => g.series.map((s) => s.name)));
    for (const name of OUTPUT_NAMES) expect(plotted, name).toContain(name);
  });

  it('exposes the five outputs as variables of every run (3.5)', () => {
    const outcome = runDelivery();
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    for (const name of OUTPUT_NAMES) {
      expect(outcome.result.variables.some((v) => v.name === name), name).toBe(true);
      expect(outcome.outputs[name].length).toBe(outcome.result.time.length);
    }
  });
});

describe('withArrivals (3.4)', () => {
  it('differs from the file only in the ARRTAB card', () => {
    const series = Array.from({ length: ARRTAB_LENGTH }, (_, i) => 10 + i * 0.5);
    const replaced = withArrivals(TEXT, series);
    const before = TEXT.split('\n');
    const after = replaced.split('\n');
    expect(after.length).toBe(before.length);
    const changed = before.flatMap((line, i) => (line === after[i] ? [] : [i]));
    expect(changed).toHaveLength(1);
    expect(before[changed[0] ?? 0]).toMatch(/^T\s+ARRTAB=/);
    expect(after[changed[0] ?? 0]).toMatch(/^T\s+ARRTAB=10\/10\.5\/11\//);
    expect(replaced.includes('\r')).toBe(false);
  });

  it('keeps the Comment of the card, and the text still checks with 39 entries', () => {
    const replaced = withArrivals(TEXT, [3, 4, 5]);
    const card = parsedEquations(replaced).find((e) => e.kind === 'T');
    expect(card?.kind === 'T' ? card.values.length : 0).toBe(ARRTAB_LENGTH);
    expect(card?.comment.units?.text).toBe('prs/week');
  });

  it('pads a short series with its last value, and an empty series with 0', () => {
    expect(padArrivals([2, 7])).toEqual([2, 7, ...Array.from({ length: 37 }, () => 7)]);
    expect(padArrivals([])).toEqual(Array.from({ length: ARRTAB_LENGTH }, () => 0));
  });

  it('rejects a series longer than 39 entries or with a negative or non-finite value', () => {
    expect(() => padArrivals(Array.from({ length: 40 }, () => 1))).toThrow(/at most 39/);
    expect(() => withArrivals(TEXT, [-1])).toThrow(/0 or more/);
    expect(() => withArrivals(TEXT, [Number.NaN])).toThrow(/0 or more/);
  });

  it('feeds the series to the model when USEARR is 1 and ignores it when USEARR is 0', () => {
    const arrivals = Array.from({ length: ARRTAB_LENGTH }, (_, i) => (i === 5 ? 40 : 10));
    const used = runDelivery({ arrivals, overrides: { USEARR: 1 } });
    const unused = runDelivery({ arrivals, overrides: { USEARR: 0 } });
    const plain = runDelivery({ overrides: { USEARR: 0 } });
    if (!used.ok || !unused.ok || !plain.ok) throw new Error('run failed');
    const arrive = (r: typeof used.result) => r.variables.find((v) => v.name === 'ARRIVE')?.values ?? [];
    expect(Math.max(...arrive(used.result))).toBeCloseTo(40, 9);
    expect(new Set(arrive(unused.result))).toEqual(new Set([16]));
    expect(unused.outputs.MERGWK).toEqual(plain.outputs.MERGWK);
  });

  it('gives a different Run_ID for a different series and the same Run_ID for the same one', () => {
    const a = runDelivery({ arrivals: [10, 11, 12], overrides: { USEARR: 1 } });
    const b = runDelivery({ arrivals: [10, 11, 12], overrides: { USEARR: 1 } });
    const c = runDelivery({ arrivals: [10, 11, 13], overrides: { USEARR: 1 } });
    if (!a.ok || !b.ok || !c.ok) throw new Error('run failed');
    expect(a.result.runId).toBe(b.result.runId);
    expect(a.result.runId).not.toBe(c.result.runId);
  });
});
