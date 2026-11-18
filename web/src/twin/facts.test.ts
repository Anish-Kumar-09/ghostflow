import { describe, expect, it } from 'vitest';
import { compare } from '@reality-twin/ingest';
import { renderTemplate, validateExplanation, CALIBRATION_VARIABLES } from '@reality-twin/api/shared/explanation';
import { buildFacts, FACT_WEEK } from './facts.ts';
import { fixtureModel, fixtureTwin } from './fixture.testutil.ts';
import { readAt } from './read-run.ts';
import { runScenario } from './run-scenario.ts';

const twin = fixtureTwin();
const model = fixtureModel();
// TESTGATE=1 changes outputs on the recorded fixture (it has no agent PRs, so AGSHR alone moves nothing).
const runs = runScenario(twin, model, { AGSHR: 0.4, TESTGATE: 1 });
const comparison = compare(runs.baseline, runs.scenario);
const facts = buildFacts(runs.baseline, runs.scenario, twin.calibration, comparison);

describe('buildFacts (criterion 5.2)', () => {
  it('has the baseline, scenario and change of each of the five outputs, with ids F1, F2, ...', () => {
    expect(facts.map((fact) => fact.id)).toEqual(facts.map((_, index) => `F${index + 1}`));
    const outputs = ['LEADTM', 'REVQ', 'MERGWK', 'GHOST', 'RWSHR'];
    for (const variable of outputs) {
      expect(facts.filter((fact) => fact.variable === variable).map((fact) => fact.role)).toEqual(['baseline', 'scenario', 'delta']);
    }
  });

  it('takes each run value from the run and each change from compare', () => {
    for (const fact of facts.filter((entry) => entry.role !== 'calibration')) {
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

  it('takes the errors from the Calibration_File and cites the holdout run', () => {
    const { holdoutError, baselineError, runIds } = twin.calibration;
    const byName = (name: string) => facts.find((fact) => fact.variable === name);
    expect(byName(CALIBRATION_VARIABLES.holdoutMerges)?.value).toBe(holdoutError.mergesMape);
    expect(byName(CALIBRATION_VARIABLES.naiveMerges)?.value).toBe(baselineError.mergesMape);
    expect(byName(CALIBRATION_VARIABLES.holdoutWip)?.value).toBe(holdoutError.wipMape);
    expect(byName(CALIBRATION_VARIABLES.naiveWip)?.value).toBe(baselineError.wipMape);
    for (const fact of facts.filter((entry) => entry.role === 'calibration')) {
      expect(fact.runId).toBe(runIds.holdout);
      expect(fact.week).toBeNull();
    }
  });

  it('fits in a request body of 4 KB with its horizon and verdict (criterion 6.3)', () => {
    const body = JSON.stringify({ facts, horizon: FACT_WEEK, verdict: twin.calibration.verdict });
    expect(new TextEncoder().encode(body).byteLength).toBeLessThan(4096);
  });

  it('shows one decimal for weeks, PRs and PRs/week and a whole percent for the rework share', () => {
    for (const fact of facts.filter((entry) => entry.role !== 'calibration')) {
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

  it('shows an error as a percent with one decimal', () => {
    const fact = facts.find((entry) => entry.variable === CALIBRATION_VARIABLES.holdoutMerges);
    expect(fact?.display).toBe(`${((twin.calibration.holdoutError.mergesMape ?? 0) * 100).toFixed(1)}%`);
  });

  it('leaves out the fact of an error that is null', () => {
    const calibration = {
      ...twin.calibration,
      holdoutError: { ...twin.calibration.holdoutError, wipMape: null },
      baselineError: { ...twin.calibration.baselineError, wipMape: null },
    };
    const partial = buildFacts(runs.baseline, runs.scenario, calibration, comparison);
    expect(partial.some((fact) => fact.variable === CALIBRATION_VARIABLES.holdoutWip)).toBe(false);
    expect(partial.some((fact) => fact.variable === CALIBRATION_VARIABLES.naiveWip)).toBe(false);
    const text = renderTemplate(partial, { verdict: calibration.verdict });
    expect(text).toContain('its open PRs error is not measurable');
    expect(validateExplanation(text, partial, FACT_WEEK)).toEqual({ ok: true });
  });
});

describe('the template of real facts (criteria 5.2, 5.6)', () => {
  it('passes the validator', () => {
    const text = renderTemplate(facts, { verdict: twin.calibration.verdict });
    expect(validateExplanation(text, facts, FACT_WEEK)).toEqual({ ok: true });
  });

  it('ends on the verdict and the holdout error, and states a does-not verdict as such', () => {
    const text = renderTemplate(facts, { verdict: 'does-not' });
    const closing = text.slice(text.lastIndexOf('On the holdout weeks'));
    const holdout = facts.find((fact) => fact.variable === CALIBRATION_VARIABLES.holdoutMerges);
    expect(closing).toContain(`${holdout?.display ?? 'missing'} {${holdout?.id ?? 'missing'}}`);
    expect(closing).toContain('the twin did not beat a naive forecast');
    expect(text.endsWith('not as a forecast.')).toBe(true);
  });

  it('shows the same numbers as the facts and none that is not a fact', () => {
    const text = renderTemplate(facts, { verdict: 'does-not' });
    const numbers = [...text.replace(/\{F\d+\}/g, '').matchAll(/-?\d+(?:\.\d+)*%?/g)].map((match) => match[0]);
    const displays = new Set(facts.map((fact) => fact.display));
    for (const number of numbers) expect(displays.has(number) || number === String(FACT_WEEK)).toBe(true);
  });
});
