import { describe, expect, it } from 'vitest';
import { compare } from '@reality-twin/ingest';
import { renderTemplate, validateExplanation } from '@reality-twin/api/shared/explanation';
import { buildFacts, FACT_WEEK } from './facts.ts';
import { fixtureModel, fixtureTwin } from './fixture.testutil.ts';
import { gateEffect } from '../workspace/ResultTiles.tsx';
import { readAt } from './read-run.ts';
import { runScenario } from './run-scenario.ts';

const twin = fixtureTwin();
const model = fixtureModel();
// TESTGATE=1 changes outputs on the recorded fixture (it has no agent PRs, so AGSHR alone moves nothing).
const runs = runScenario(twin, model, { AGSHR: 0.4, TESTGATE: 1 });
const comparison = compare(runs.baseline, runs.scenario);
const gate = gateEffect(twin, model, runs, comparison, { AGSHR: 0.4, TESTGATE: 1 });
const facts = buildFacts(runs.baseline, runs.scenario, comparison, gate);

describe('buildFacts (criterion 5.2)', () => {
  it('has the baseline, scenario and change of each of the five outputs, with ids F1, F2, ...', () => {
    expect(facts.map((fact) => fact.id)).toEqual(facts.map((_, index) => `F${index + 1}`));
    const outputs = ['LEADTM', 'REVQ', 'MERGWK', 'GHOST', 'RWSHR'];
    for (const variable of outputs) {
      expect(facts.filter((fact) => fact.variable === variable && !fact.role.startsWith('gate')).map((fact) => fact.role)).toEqual(['baseline', 'scenario', 'delta']);
    }
  });

  it('takes each run value from the run and each change from compare', () => {
    for (const fact of facts.filter((entry) => !entry.role.startsWith('gate'))) {
      expect(fact.week).toBe(FACT_WEEK);
      if (fact.role === 'baseline') {
        expect(fact.value).toBe(readAt(runs.baseline, fact.variable, FACT_WEEK));
        expect(fact.runId).toBe(runs.baseline.runId);
      } else if (fact.role === 'scenario') {
        expect(fact.value).toBe(readAt(runs.scenario, fact.variable, FACT_WEEK));
        expect(fact.runId).toBe(runs.scenario.runId);
      } else {
        const row = comparison.deltas.find((delta) => delta.week === FACT_WEEK && delta.variable === fact.variable);
        expect(fact.value).toBe(row?.delta);
        expect(fact.runId).toBe(`${runs.baseline.runId}..${runs.scenario.runId}`);
      }
    }
  });

  it('adds the change in ghost work with the gate off and on, each from its run', () => {
    expect(gate).not.toBeNull();
    const off = facts.find((fact) => fact.role === 'gate-off');
    const on = facts.find((fact) => fact.role === 'gate-on');
    expect(off).toMatchObject({ variable: 'GHOST', value: gate?.off.delta, runId: `${runs.baseline.runId}..${gate?.off.runId}` });
    expect(on).toMatchObject({ variable: 'GHOST', value: gate?.on.delta, runId: `${runs.baseline.runId}..${runs.scenario.runId}` });
    expect(buildFacts(runs.baseline, runs.scenario, comparison).some((fact) => fact.role.startsWith('gate'))).toBe(false);
  });

  it('holds no backtest error', () => {
    expect(facts.some((fact) => fact.role === 'calibration')).toBe(false);
  });

  it('fits in a request body of 4 KB with its horizon (criterion 6.3)', () => {
    const body = JSON.stringify({ facts, horizon: FACT_WEEK });
    expect(new TextEncoder().encode(body).byteLength).toBeLessThan(4096);
  });

  it('shows one decimal for weeks, PRs and PRs/week and a whole percent for the rework share', () => {
    for (const fact of facts.filter((entry) => !entry.role.startsWith('gate'))) {
      const shown = fact.variable === 'RWSHR' ? Math.abs(fact.value * 100) : Math.abs(fact.value);
      if (fact.variable === 'RWSHR') {
        expect(fact.display).toBe(`${(fact.role === 'delta' ? shown : fact.value * 100).toFixed(0).replace(/^-0$/, '0')}%`);
      } else if (fact.role === 'delta') {
        expect(fact.display).toMatch(/^\d+\.\d$/);
        expect(Number(fact.display)).toBeCloseTo(shown, 1);
      } else {
        expect(fact.display).toMatch(/^-?\d+\.\d$/);
        expect(Number(fact.display)).toBeCloseTo(fact.value, 1);
      }
    }
    expect(facts.find((fact) => fact.variable === 'LEADTM')?.unit).toBe('weeks');
    expect(facts.find((fact) => fact.variable === 'MERGWK')?.unit).toBe('PRs/week');
  });

});

describe('the template of real facts (criterion 5.2)', () => {
  it('passes the validator', () => {
    const text = renderTemplate(facts);
    expect(validateExplanation(text, facts, FACT_WEEK)).toEqual({ ok: true });
  });

  it('shows the same numbers as the facts and none that is not a fact', () => {
    const text = renderTemplate(facts);
    const numbers = [...text.replace(/\{F\d+\}/g, '').matchAll(/-?\d+(?:\.\d+)*%?/g)].map((match) => match[0]);
    const displays = new Set(facts.map((fact) => fact.display));
    for (const number of numbers) expect(displays.has(number) || number === String(FACT_WEEK)).toBe(true);
  });
});
