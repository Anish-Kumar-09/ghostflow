import { readFileSync } from 'node:fs';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { check, parse, run } from '@reality-twin/engine';
import type { RunResult } from '@reality-twin/engine';
import { DT_STABILITY_TOLERANCE, dtStability } from '../testing/dt-stability.testutil.ts';
import { runDelivery } from './delivery.ts';

/** The Delivery_Model as it was at commit cbfac4e (backtest v1), without the abandon outflow. */
const V1_TEXT = readFileSync(new URL('../testing/delivery-v1.dyn.txt', import.meta.url), 'utf8');

function ok(options: Parameters<typeof runDelivery>[0] = {}): RunResult {
  const outcome = runDelivery(options);
  if (!outcome.ok) throw new Error(`Run_Error ${JSON.stringify(outcome.error)}`);
  return outcome.result;
}

function runV1(overrides: Record<string, number>): RunResult {
  const parsed = parse(V1_TEXT);
  if (!parsed.ok) throw new Error('v1 parse');
  const checked = check(parsed);
  if (!checked.ok) throw new Error('v1 check');
  const outcome = run(checked.model, { seed: 0, overrides });
  if (!outcome.ok) throw new Error(`v1 run ${JSON.stringify(outcome.error)}`);
  return outcome.result;
}

function series(result: RunResult, name: string): readonly number[] {
  const found = result.variables.find((v) => v.name === name);
  if (found === undefined) throw new Error(`no variable ${name}`);
  return found.values;
}

const last = (result: RunResult, name: string): number => series(result, name).at(-1) ?? Number.NaN;

describe('abandon outflow: ABSHR = 0 is the v1 model (simulation contract 3, requirement 2.6)', () => {
  const arbConstants = fc.record({
    AGSHR: fc.double({ min: 0, max: 1, noNaN: true }),
    ARRATE: fc.double({ min: 0, max: 60, noNaN: true }),
    REVIEWERS: fc.integer({ min: 1, max: 40 }),
    REVRATE: fc.double({ min: 0.2, max: 3, noNaN: true }),
    REVDLY: fc.double({ min: 0.1, max: 2, noNaN: true }),
    BKLG0: fc.integer({ min: 0, max: 80 }),
    REV0: fc.integer({ min: 0, max: 80 }),
    GHOST0: fc.integer({ min: 0, max: 40 }),
    TESTGATE: fc.constantFrom(0, 1),
    USEARR: fc.constantFrom(0, 1),
    PRCAP: fc.double({ min: 0.2, max: 1, noNaN: true }),
  });

  it('gives every variable of the v1 model the same values for any other constants and any ABTIM', () => {
    fc.assert(
      fc.property(arbConstants, fc.double({ min: 0.05, max: 10, noNaN: true }), (constants, ABTIM) => {
        const v1 = runV1(constants);
        const v2 = ok({ overrides: { ...constants, ABSHR: 0, ABTIM } });
        for (const variable of v1.variables) {
          expect(series(v2, variable.name), variable.name).toEqual(variable.values);
        }
        expect(series(v2, 'ABANDON').every((value) => value === 0)).toBe(true);
      }),
      { numRuns: 25 },
    );
  }, 60_000);

  it('gives the v1 values with the default constants and ABSHR=0', () => {
    const v1 = runV1({});
    const v2 = ok({ overrides: { ABSHR: 0 } });
    for (const variable of v1.variables) expect(series(v2, variable.name), variable.name).toEqual(variable.values);
  });
});

describe('abandon outflow behavior', () => {
  /**
   * Human-only PRs, REVIEWERS 10 x REVRATE 2 = 20 PRs a week into review, review time 0.5 week, abandon rate
   * h = ABSHR/ABTIM = 0.2 a week from each Level. Review holds R = 20 / (1/0.5 + h), merges R / 0.5, and abandons h R;
   * rework is DEFH x merges. The backlog holds B = 10, so abandons h B and the new work is what balances the backlog.
   */
  const h = 0.2;
  const review = 20 / (1 / 0.5 + h);
  const merges = review / 0.5;
  const rework = 0.15 * merges;
  const backlog = 10;
  const BALANCED = {
    AGSHR: 0,
    REVIEWERS: 10,
    REVRATE: 2,
    REVDLY: 0.5,
    DEFH: 0.15,
    REWTIM: 2,
    ABSHR: 0.2,
    ABTIM: 1,
    BKLG0: backlog,
    REV0: review,
    GHOST0: rework * 2,
    ARRATE: 20 + h * backlog - rework,
    USEARR: 0,
  };

  it('keeps every Level, Rate and Auxiliary flat when the start state balances the flows (with abandonment)', () => {
    const result = ok({ overrides: BALANCED });
    for (const variable of result.variables.filter((v) => v.name !== 'MERGED')) {
      const first = variable.values[0] ?? Number.NaN;
      for (const v of variable.values) expect(Math.abs(v - first), variable.name).toBeLessThan(1e-9);
    }
    expect(last(result, 'ABANDON')).toBeCloseTo(h * backlog + h * review, 9);
    expect(last(result, 'MERGED')).toBeCloseTo(merges * 38, 6);
  });

  it('is not flat when REV0 is wrong, so the equilibrium check has teeth', () => {
    const result = ok({ overrides: { ...BALANCED, REV0: review / 2 } });
    const values = series(result, 'REVIEW');
    expect(Math.abs((values[0] ?? 0) - (values.at(-1) ?? 0))).toBeGreaterThan(1);
  });

  it('conserves PRs: BACKLOG and REVIEW change only through their rates, and abandoned PRs leave through ABANDON', () => {
    const result = ok({ overrides: { AGSHR: 0.3, ABSHR: 0.3, ABTIM: 0.4, ARRATE: 30 } });
    const dt = result.settings.dt;
    const backlogSeries = series(result, 'BACKLOG');
    const reviewSeries = series(result, 'REVIEW');
    const [openH, openA, rewk, start, merge, abB, abR, abandon] = ['OPENH', 'OPENA', 'REWK', 'START', 'MERGE', 'ABANDB', 'ABANDR', 'ABANDON'].map(
      (name) => series(result, name),
    );
    for (let k = 0; k < backlogSeries.length - 1; k += 1) {
      const at = (values: readonly number[] | undefined): number => values?.[k] ?? Number.NaN;
      const nextBacklog = (backlogSeries[k] ?? 0) + dt * (at(openH) + at(openA) + at(rewk) - at(start) - at(abB));
      const nextReview = (reviewSeries[k] ?? 0) + dt * (at(start) - at(merge) - at(abR));
      expect(backlogSeries[k + 1] ?? Number.NaN).toBeCloseTo(nextBacklog, 9);
      expect(reviewSeries[k + 1] ?? Number.NaN).toBeCloseTo(nextReview, 9);
      expect(at(abandon)).toBeCloseTo(at(abB) + at(abR), 12);
    }
  });

  it('a larger ABSHR ends with fewer open PRs, because more PRs leave by abandonment instead of waiting', () => {
    const none = ok({ overrides: { ABSHR: 0 } });
    const some = ok({ overrides: { ABSHR: 0.3 } });
    const open = (r: RunResult): number => last(r, 'BACKLOG') + last(r, 'REVIEW');
    expect(open(some)).toBeLessThan(open(none));
    expect(last(some, 'ABANDON')).toBeGreaterThan(0);
  });

  it('a shorter ABTIM abandons faster, because the abandon rate is ABSHR / ABTIM', () => {
    const slow = ok({ overrides: { ABSHR: 0.3, ABTIM: 2 } });
    const fast = ok({ overrides: { ABSHR: 0.3, ABTIM: 0.5 } });
    expect(last(fast, 'BACKLOG') + last(fast, 'REVIEW')).toBeLessThan(last(slow, 'BACKLOG') + last(slow, 'REVIEW'));
  });

  const extremes: Record<string, Record<string, number>> = {
    'ABSHR=1 and an ABTIM of 0.05': { ABSHR: 1, ABTIM: 0.05 },
    'ABSHR=1, ABTIM=0.05 and few reviewers': { ABSHR: 1, ABTIM: 0.05, REVIEWERS: 1 },
    'ABSHR=0.5, ABTIM=0.1, AGSHR=1 and an empty start': { ABSHR: 0.5, ABTIM: 0.1, AGSHR: 1, BKLG0: 0, REV0: 0, GHOST0: 0 },
  };
  for (const [label, overrides] of Object.entries(extremes)) {
    it(`keeps every count Level at or above 0 with ${label}`, () => {
      const result = ok({ overrides });
      for (const name of ['BACKLOG', 'REVIEW', 'MERGED', 'GHOST']) {
        expect(Math.min(...series(result, name)), name).toBeGreaterThanOrEqual(-1e-9);
      }
    });
  }

  for (const [label, overrides] of Object.entries({
    'the default constants (ABSHR=0.2)': {},
    'ABSHR=0.3, ABTIM=0.5 (the shortest ABTIM the calibration uses; a hazard of 0.6 a week) with capacity binding': { ABSHR: 0.3, ABTIM: 0.5, ARRATE: 30 },
    'ABSHR=0.3, ABTIM=0.6 and AGSHR=0.4 with capacity binding': { ABSHR: 0.3, ABTIM: 0.6, AGSHR: 0.4, ARRATE: 30 },
  } as Record<string, Record<string, number>>)) {
    it(`halving DT changes no variable by more than 1% of its range with ${label}`, () => {
      const dt = ok().settings.dt;
      const a = ok({ dt, overrides });
      const b = ok({ dt: dt / 2, overrides });
      const worst = dtStability(a, b).sort((x, y) => y.d - x.d)[0];
      expect(worst?.d ?? 0, worst?.name).toBeLessThanOrEqual(DT_STABILITY_TOLERANCE);
    });
  }

  it('never abandons a negative number of PRs: a negative ABSHR or ABTIM behaves like ABSHR = 0', () => {
    const none = ok({ overrides: { ABSHR: 0 } });
    for (const overrides of [{ ABSHR: -0.5 }, { ABSHR: 0.3, ABTIM: -1 }] as Record<string, number>[]) {
      const result = ok({ overrides });
      expect(Math.min(...series(result, 'ABANDON'))).toBe(0);
      expect(series(result, 'BACKLOG')).toEqual(series(none, 'BACKLOG'));
    }
  });

  it('has exactly 30 L, R, A and N equations, the engine limit', () => {
    const parsed = parse(readFileSync(new URL('../../../engine/models/delivery.dyn', import.meta.url), 'utf8'));
    if (!parsed.ok) throw new Error('parse');
    const count = parsed.ast.statements.filter((s) => ['L', 'R', 'A', 'N'].includes(s.kind)).length;
    expect(count).toBe(30);
  });
});
