import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { check } from './check/check.ts';
import type { CheckedModel } from './check/checked-model.ts';
import { parse } from './parse/parse.ts';
import { run } from './run/run.ts';
import type { RunResult } from './run/types.ts';
import { DT_STABILITY_TOLERANCE, dtStability, worstFirst } from './testing/dt-stability.testutil.ts';

/** The Reference_Model run with its SPEC settings, no overrides and Seed 0 (criteria 12.2, 12.3 and 12.5). */
const TEXT = readFileSync(new URL('../models/workforce-inventory.dyn', import.meta.url), 'utf8');

function referenceModel(): CheckedModel {
  const parsed = parse(TEXT);
  if (!parsed.ok) throw new Error(`the Reference_Model has Diagnostics: ${JSON.stringify(parsed.diagnostics)}`);
  const checked = check(parsed);
  if (!checked.ok) throw new Error(`the Reference_Model has Checker Diagnostics: ${JSON.stringify(checked.diagnostics)}`);
  return checked.model;
}

function succeeded(outcome: ReturnType<typeof run>): RunResult {
  if (!outcome.ok) throw new Error(`expected a Run_Result: ${JSON.stringify(outcome.error)}`);
  return outcome.result;
}

const MODEL = referenceModel();
const REFERENCE = succeeded(run(MODEL, { seed: 0 }));

function values(name: string): readonly number[] {
  const found = REFERENCE.variables.find((variable) => variable.name === name);
  if (found === undefined) throw new Error(`the Reference_Run has no Variable ${name}`);
  return found.values;
}

/** Equivalence_Tolerance (requirements glossary): abs(actual - expected) <= 1e-9 * max(1, abs(expected)). */
function equivalent(actual: number, expected: number): boolean {
  return Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected));
}

/** The step at which an action time is reached by the rule of criterion 9.4: the first k with k × DT >= T - DT / 2. */
function stepReached(time: number, dt: number): number {
  let k = 0;
  while (k * dt < time - dt / 2) k += 1;
  return k;
}

/** The step of the STEP call, from the action time constant of the model and the DT of the run. */
function kT(): number {
  const actionTime = MODEL.constants.find((constant) => constant.name === 'STEPT')?.value;
  if (actionTime === undefined || actionTime === null) throw new Error('the Reference_Model has no constant STEPT');
  return stepReached(actionTime, REFERENCE.settings.dt);
}

describe('the Reference_Model run (criteria 12.2 and 12.3)', () => {
  it('runs with the SPEC settings, no overrides and Seed 0', () => {
    expect(REFERENCE.settings).toEqual(MODEL.spec);
    expect(REFERENCE.overrides).toEqual([]);
    expect(REFERENCE.seed).toBe(0);
  });

  it('starts in the equilibrium of the design table', () => {
    const expected: Readonly<Record<string, number>> = {
      ORD: 100,
      AVORD: 100,
      DINV: 400,
      INV: 400,
      DPROD: 100,
      DWF: 50,
      WF: 50,
      CAP: 100,
      PRESS: 1,
      OVT: 1,
      PSTART: 100,
      PROD: 100,
      SHIP: 100,
      QUIT: 1,
      DHIRE: 1,
      DVAC: 6,
      VAC: 6,
      HIRE: 1,
      VCR: 1,
    };
    for (const [name, value] of Object.entries(expected)) {
      const actual = values(name)[0] ?? Number.NaN;
      expect(equivalent(actual, value), `${name} at step 0 is ${actual}, expected ${value}`).toBe(true);
    }
  });

  it('keeps every Level, Auxiliary and Rate at its step-0 value at every step before the STEP', () => {
    const stepOfStep = kT();
    expect(stepOfStep).toBeGreaterThan(0);
    expect(stepOfStep).toBeLessThan(REFERENCE.time.length);
    for (const variable of REFERENCE.variables) {
      const first = variable.values[0] ?? Number.NaN;
      for (let k = 1; k < stepOfStep; k += 1) {
        const actual = variable.values[k] ?? Number.NaN;
        expect(equivalent(actual, first), `${variable.name} at step ${k} is ${actual}, step 0 is ${first}`).toBe(true);
      }
    }
  });

  it('steps the orders from 100 to 120 at the step that the DT/2 rule gives', () => {
    const stepOfStep = kT();
    const orders = values('ORD');
    expect(orders.slice(0, stepOfStep).every((value) => value === 100)).toBe(true);
    expect(orders.slice(stepOfStep).every((value) => value === 120)).toBe(true);
    expect(REFERENCE.time[stepOfStep]).toBeCloseTo(10, 12);
  });

  it('lets the inventory fall below its initial value after the STEP, and the workforce end above its initial value', () => {
    const stepOfStep = kT();
    const inventory = values('INV');
    const first = inventory[0] ?? Number.NaN;
    const below = inventory.slice(stepOfStep + 1).some((value) => value < first && !equivalent(value, first));
    expect(below, 'INV falls below its initial value after the STEP').toBe(true);
    const workforce = values('WF');
    const start = workforce[0] ?? Number.NaN;
    const end = workforce.at(-1) ?? Number.NaN;
    expect(end > start && !equivalent(end, start), `WF ends at ${end}, starts at ${start}`).toBe(true);
  });

  it('keeps every Level within Negativity_Tolerance at every step', () => {
    for (const name of ['INV', 'WF', 'VAC']) {
      const series = values(name);
      const floor = -1e-9 * Math.max(1, ...series.map(Math.abs));
      expect(series.findIndex((value) => value < floor), `${name} goes below ${floor}`).toBe(-1);
    }
  });

  it('ships exactly the orders at every step, so the INV.K/DT guard never binds', () => {
    const shipments = values('SHIP');
    const orders = values('ORD');
    expect(shipments).toHaveLength(orders.length);
    const different = shipments.findIndex((value, k) => !Object.is(value, orders[k]));
    expect(different, `SHIP differs from ORD at step ${different}`).toBe(-1);
  });
});

describe('the Reference_Model DT stability (criterion 12.5)', () => {
  // Feature: dynamo-interpreter, Property 11: DT stability of the Reference_Model
  it('Property 11: DT stability of the Reference_Model', () => {
    // Validates: Requirements 12.5
    // Run A is the SPEC DT, run B is DT / 2 with all else equal. There is no generated input.
    const runB = succeeded(run(MODEL, { dt: MODEL.spec.dt / 2, seed: 0 }));
    expect(runB.settings).toEqual({ ...MODEL.spec, dt: MODEL.spec.dt / 2 });
    expect(runB.time.length - 1).toBe(2 * (REFERENCE.time.length - 1));

    const stability = dtStability(REFERENCE, runB);
    // Every Level, Auxiliary and Rate is compared.
    expect(stability.map((entry) => entry.name)).toEqual(MODEL.variables.map((variable) => variable.name));

    const worst = worstFirst(stability);
    const above = worst.filter((entry) => !(entry.d <= DT_STABILITY_TOLERANCE));
    const listing = worst
      .slice(0, 5)
      .map((entry) => `${entry.name}=${entry.d.toPrecision(3)}`)
      .join(', ');
    expect(above.map((entry) => entry.name), `D(v) must be at most ${DT_STABILITY_TOLERANCE}; the worst are ${listing}`).toEqual([]);
  });
});
