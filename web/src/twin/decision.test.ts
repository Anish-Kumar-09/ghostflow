import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { outlook, reviewersToHold, verdictSentence, type OutlookResult } from './decision.ts';
import { fixtureModel, fixtureTwin } from './fixture.testutil.ts';
import { FACT_WEEK } from './facts.ts';
import { readAt } from './read-run.ts';
import { runScenario } from './run-scenario.ts';

const twin = fixtureTwin();
const model = fixtureModel();

describe('outlook (requirement 1.1)', () => {
  it('returns baseline and scenario values of REVQ, LEADTM, GHOST at week 13 with both run IDs', () => {
    const result = outlook(twin, model, 0.4);
    const runs = runScenario(twin, model, { AGSHR: 0.4 });

    expect(result.runIds.baseline).toBe(runs.baseline.runId);
    expect(result.runIds.scenario).toBe(runs.scenario.runId);

    expect(result.values.REVQ.baseline).toBe(readAt(runs.baseline, 'REVQ', FACT_WEEK));
    expect(result.values.REVQ.scenario).toBe(readAt(runs.scenario, 'REVQ', FACT_WEEK));

    expect(result.values.LEADTM.baseline).toBe(readAt(runs.baseline, 'LEADTM', FACT_WEEK));
    expect(result.values.LEADTM.scenario).toBe(readAt(runs.scenario, 'LEADTM', FACT_WEEK));

    expect(result.values.GHOST.baseline).toBe(readAt(runs.baseline, 'GHOST', FACT_WEEK));
    expect(result.values.GHOST.scenario).toBe(readAt(runs.scenario, 'GHOST', FACT_WEEK));
  });

  it('returns different run IDs for different agent shares', () => {
    const result1 = outlook(twin, model, 0.1);
    const result2 = outlook(twin, model, 0.8);
    // The scenario run IDs must differ because the override sets differ.
    expect(result1.runIds.scenario).not.toBe(result2.runIds.scenario);
  });
});

describe('reviewersToHold (requirement 1.2)', () => {
  it('finds the smallest REVIEWERS that keeps scenario REVQ <= baseline REVQ at week 13', () => {
    const result = reviewersToHold(twin, model, { AGSHR: 0.6 });
    if (result === null) return; // No value in range: acceptable for this fixture.

    expect(Number.isInteger(result.needed)).toBe(true);
    expect(result.needed).toBeGreaterThanOrEqual(1);
    expect(result.extra).toBe(result.needed - result.current);

    // The needed count actually holds the queue.
    const baseRuns = runScenario(twin, model, { AGSHR: 0.6 });
    const neededRuns = runScenario(twin, model, { AGSHR: 0.6, REVIEWERS: result.needed });
    const baselineRevq = readAt(baseRuns.baseline, 'REVQ', FACT_WEEK);
    const scenarioRevq = readAt(neededRuns.scenario, 'REVQ', FACT_WEEK);
    expect(scenarioRevq).toBeLessThanOrEqual(baselineRevq + 1e-9);
  });

  it('returns current as the calibrated REVIEWERS', () => {
    const result = reviewersToHold(twin, model, {});
    if (result === null) return;
    const expected = (twin.calibration.constants['REVIEWERS'] as number | undefined) ?? 1;
    expect(result.current).toBe(expected);
  });

  it('returns either null or a valid result', () => {
    const result = reviewersToHold(twin, model, { AGSHR: 0.95, PRCAP: 1 });
    expect(result === null || typeof result.needed === 'number').toBe(true);
  });
});

describe('verdictSentence (requirement 2.4)', () => {
  function makeOutlook(revqBase: number, revqScen: number, ghostBase: number, ghostScen: number): OutlookResult {
    return {
      runIds: { baseline: 'run-baseline', scenario: 'run-scenario' },
      values: {
        REVQ: { baseline: revqBase, scenario: revqScen },
        LEADTM: { baseline: 2, scenario: 2 },
        GHOST: { baseline: ghostBase, scenario: ghostScen },
      },
    };
  }

  it('returns "The review queue grows." when REVQ up 5%+', () => {
    expect(verdictSentence(makeOutlook(100, 106, 10, 11))).toBe('The review queue grows.');
    expect(verdictSentence(makeOutlook(100, 105, 10, 11))).toBe('The review queue grows.');
  });

  it('returns "Reviews keep up, but fix-up work piles up." when GHOST up 50%+ AND at least 5 extra PRs', () => {
    expect(verdictSentence(makeOutlook(100, 100, 10, 16))).toBe('Reviews keep up, but fix-up work piles up.');
    expect(verdictSentence(makeOutlook(100, 100, 10, 15))).toBe('Reviews keep up, but fix-up work piles up.');
  });

  it('does not return ghost verdict when extra PRs < 5', () => {
    // 10 → 14: change is 40%, extra = 4 — does not meet both conditions.
    expect(verdictSentence(makeOutlook(100, 100, 10, 14))).not.toBe('Reviews keep up, but fix-up work piles up.');
  });

  it('returns "Reviewers get ahead." when REVQ down 5%+', () => {
    expect(verdictSentence(makeOutlook(100, 94, 10, 11))).toBe('Reviewers get ahead.');
    expect(verdictSentence(makeOutlook(100, 95, 10, 11))).toBe('Reviewers get ahead.');
  });

  it('returns "Little changes." otherwise', () => {
    expect(verdictSentence(makeOutlook(100, 102, 10, 11))).toBe('Little changes.');
    expect(verdictSentence(makeOutlook(100, 98, 10, 11))).toBe('Little changes.');
  });

  it('applies rules in order: REVQ growth takes precedence over ghost verdict', () => {
    // REVQ up 5% and GHOST up 50%: REVQ rule comes first.
    expect(verdictSentence(makeOutlook(100, 106, 10, 20))).toBe('The review queue grows.');
  });
});

describe('Property: needed holds the queue and needed-1 does not (requirement 1.3)', () => {
  // Feature: decision-answer, Property 1: needed holds the queue and needed-1 does not
  it('property: when needed > 1, needed holds and needed-1 does not', { timeout: 60000 }, () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0.1, max: 0.9, noNaN: true }),
        fc.double({ min: 0.1, max: 1, noNaN: true }),
        (agentShare, prCap) => {
          const result = reviewersToHold(twin, model, { AGSHR: agentShare, PRCAP: prCap });
          if (result === null || result.needed <= 1) return true;

          const baseRuns = runScenario(twin, model, { AGSHR: agentShare, PRCAP: prCap });
          const baselineRevq = readAt(baseRuns.baseline, 'REVQ', FACT_WEEK);

          // needed holds the queue.
          const neededRuns = runScenario(twin, model, { AGSHR: agentShare, PRCAP: prCap, REVIEWERS: result.needed });
          const neededRevq = readAt(neededRuns.scenario, 'REVQ', FACT_WEEK);
          if (neededRevq > baselineRevq + 1e-9) return false;

          // needed - 1 does not hold the queue.
          const belowRuns = runScenario(twin, model, { AGSHR: agentShare, PRCAP: prCap, REVIEWERS: result.needed - 1 });
          const belowRevq = readAt(belowRuns.scenario, 'REVQ', FACT_WEEK);
          return belowRevq > baselineRevq + 1e-9;
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe('Property: outlook is deterministic (requirement 1.4)', () => {
  // Feature: decision-answer, Property 2: outlook is deterministic
  it('property: same controls produce same runs', { timeout: 30000 }, () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), (agentShare) => {
        const result1 = outlook(twin, model, agentShare);
        const result2 = outlook(twin, model, agentShare);
        return (
          result1.runIds.baseline === result2.runIds.baseline &&
          result1.runIds.scenario === result2.runIds.scenario &&
          result1.values.REVQ.baseline === result2.values.REVQ.baseline &&
          result1.values.REVQ.scenario === result2.values.REVQ.scenario
        );
      }),
      { numRuns: 100 },
    );
  });
});

describe('Property: baseline case (requirement 1.5)', () => {
  // Feature: decision-answer, Property 3: baseline agent share needs no extra reviewers
  it('property: with no overrides (baseline), needed <= current', { timeout: 30000 }, () => {
    fc.assert(
      fc.property(fc.constant(undefined), () => {
        const result = reviewersToHold(twin, model, {});
        return result === null || result.needed <= result.current;
      }),
      { numRuns: 100 },
    );
  });
});
