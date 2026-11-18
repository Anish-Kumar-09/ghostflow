import { describe, expect, it } from 'vitest';
import type { RunResult } from '@reality-twin/engine';
import { DT_STABILITY_TOLERANCE, dtStability } from '../testing/dt-stability.testutil.ts';
import { ARRTAB_LENGTH, runDelivery } from './delivery.ts';

function ok(options: Parameters<typeof runDelivery>[0] = {}): RunResult {
  const outcome = runDelivery(options);
  if (!outcome.ok) throw new Error(`Run_Error ${JSON.stringify(outcome.error)}`);
  return outcome.result;
}

function series(result: RunResult, name: string): readonly number[] {
  const found = result.variables.find((v) => v.name === name);
  if (found === undefined) throw new Error(`no variable ${name}`);
  return found.values;
}

function last(result: RunResult, name: string): number {
  const values = series(result, name);
  return values[values.length - 1] ?? Number.NaN;
}

function constant(result: RunResult, name: string): number {
  const found = result.constants.find((c) => c.name === name);
  if (found === undefined) throw new Error(`no constant ${name}`);
  return found.value;
}

const LEVELS = ['BACKLOG', 'REVIEW', 'MERGED', 'GHOST'] as const;

describe('Delivery_Model equilibrium (3.6)', () => {
  /**
   * Without abandonment (ABSHR 0; the equilibrium with abandonment is in delivery.abandon.test.ts). Human-only PRs, 17 new PRs a week and a defect fraction of 0.15: the flow into review is 17 / (1 - 0.15) = 20 a week.
   * Capacity is 10 reviewers x 2 = 20 a week, review takes 0.5 week (REV0 = 20 x 0.5 = 10), and the delay holds
   * 0.15 x 20 x REWTIM 2 = 6 (GHOST0).
   */
  const BALANCED = { AGSHR: 0, ABSHR: 0, ARRATE: 17, REVRATE: 2, REVIEWERS: 10, BKLG0: 10, REV0: 10, GHOST0: 6, USEARR: 0 };

  it('keeps every Level flat when the start state balances the flows', () => {
    const result = ok({ overrides: BALANCED });
    for (const name of ['BACKLOG', 'REVIEW', 'GHOST'] as const) {
      const values = series(result, name);
      const first = values[0] ?? Number.NaN;
      for (const v of values) expect(Math.abs(v - first), name).toBeLessThan(1e-9);
    }
    // MERGED grows by exactly the merge rate: 20 PRs a week for 38 weeks.
    expect(last(result, 'MERGED')).toBeCloseTo(20 * 38, 6);
  });

  it('keeps every Rate and Auxiliary flat too', () => {
    const result = ok({ overrides: BALANCED });
    for (const variable of result.variables.filter((v) => v.kind !== 'level')) {
      const first = variable.values[0] ?? Number.NaN;
      for (const v of variable.values) expect(Math.abs(v - first), variable.name).toBeLessThan(1e-9);
    }
  });

  it('is not flat when REV0 is wrong, so the checks above have teeth', () => {
    const result = ok({ overrides: { ...BALANCED, REV0: 5 } });
    const values = series(result, 'REVIEW');
    expect(Math.abs((values[0] ?? 0) - (values[values.length - 1] ?? 0))).toBeGreaterThan(1);
  });
});

describe('GHOST and the DELAY3 content (3.6)', () => {
  /** The three stages of DELAY3, recomputed here from the GENG series: E = REWTIM / 3, content r0 x E each at the start, where r0 is the N value of GENG, GHOST0 / REWTIM. */
  function delayContent(result: RunResult): number[] {
    const geng = series(result, 'GENG');
    const dt = result.settings.dt;
    const stage = constant(result, 'REWTIM') / 3;
    const r0 = constant(result, 'GHOST0') / constant(result, 'REWTIM');
    let c1 = r0 * stage;
    let c2 = r0 * stage;
    let c3 = r0 * stage;
    const content = [c1 + c2 + c3];
    for (let k = 1; k < geng.length; k += 1) {
      const into = geng[k - 1] ?? 0;
      const o1 = c1 / stage;
      const o2 = c2 / stage;
      const o3 = c3 / stage;
      c1 += dt * (into - o1);
      c2 += dt * (o1 - o2);
      c3 += dt * (o2 - o3);
      content.push(c1 + c2 + c3);
    }
    return content;
  }

  it('GHOST equals the DELAY3 content at every step with the default constants', () => {
    const result = ok();
    const expected = delayContent(result);
    const ghost = series(result, 'GHOST');
    expected.forEach((value, k) => expect(ghost[k], `step ${k}`).toBeCloseTo(value, 9));
  });

  it('GHOST equals the DELAY3 content with AGSHR=0.4 and a test gate', () => {
    const result = ok({ overrides: { AGSHR: 0.4, TESTGATE: 1 } });
    const expected = delayContent(result);
    const ghost = series(result, 'GHOST');
    expected.forEach((value, k) => expect(ghost[k], `step ${k}`).toBeCloseTo(value, 9));
  });

  it('GHOST equals the DELAY3 content when the start state is out of balance (GHOST0 far from the balanced value)', () => {
    const result = ok({ overrides: { GHOST0: 30, REV0: 2, REVDLY: 0.2, REVIEWERS: 40 } });
    const expected = delayContent(result);
    const ghost = series(result, 'GHOST');
    expected.forEach((value, k) => expect(ghost[k], `step ${k}`).toBeCloseTo(value, 9));
    expect(ghost[0]).toBeCloseTo(30, 9);
  });

  it('the delay starts holding GHOST0, whatever the other start constants are', () => {
    const result = ok({ overrides: { GHOST0: 12 } });
    expect((series(result, 'REWK')[0] ?? 0) * constant(result, 'REWTIM')).toBeCloseTo(12, 9);
  });
});

describe('Delivery_Model counts never go negative (3.6)', () => {
  const SPIKY = Array.from({ length: ARRTAB_LENGTH }, (_, i) => (i % 7 === 3 ? 0 : i % 5 === 0 ? 45 : 12));
  const cases: Record<string, Parameters<typeof runDelivery>[0]> = {
    'default constants': {},
    'AGSHR=0.4': { overrides: { AGSHR: 0.4 } },
    'AGSHR=1': { overrides: { AGSHR: 1 } },
    'spiky arrivals with zero weeks and AGSHR=0.4': { arrivals: SPIKY, overrides: { AGSHR: 0.4, USEARR: 1 } },
    'an empty start state': { overrides: { BKLG0: 0, REV0: 0, GHOST0: 0 } },
    'no arrivals at all': { overrides: { ARRATE: 0 } },
    'many reviewers and a short review': { overrides: { REVIEWERS: 50, REVDLY: 0.1 } },
  };
  for (const [label, options] of Object.entries(cases)) {
    it(`keeps every count Level at or above 0 with ${label}`, () => {
      const result = ok(options);
      for (const name of LEVELS) {
        expect(Math.min(...series(result, name)), name).toBeGreaterThanOrEqual(-1e-9);
      }
    });
  }
});

describe('Delivery_Model DT stability (3.6, tolerance 1% of range)', () => {
  it('the check can fail: a DT four times coarser than the model DT breaks the 1% tolerance', () => {
    const a = ok({ dt: 0.1 });
    const b = ok({ dt: 0.05 });
    const worst = dtStability(a, b).sort((x, y) => y.d - x.d)[0];
    expect(worst?.d ?? 0).toBeGreaterThan(DT_STABILITY_TOLERANCE);
  });

  const cases: Record<string, Record<string, number>> = {
    'the default constants': {},
    'AGSHR=0.4': { AGSHR: 0.4 },
  };
  for (const [label, overrides] of Object.entries(cases)) {
    it(`halving DT changes no variable by more than 1% of its range with ${label}`, () => {
      const dt = ok().settings.dt;
      const a = ok({ dt, overrides });
      const b = ok({ dt: dt / 2, overrides });
      const worst = dtStability(a, b).sort((x, y) => y.d - x.d)[0];
      expect(worst?.d ?? 0, worst?.name).toBeLessThanOrEqual(DT_STABILITY_TOLERANCE);
    });
  }
});

describe('Delivery_Model shocks (3.7), each direction with its cause', () => {
  const base = ok();

  it('TESTGATE=1 ends with less GHOST, because the gate removes 40% of the defects before merge so fewer rework PRs are made', () => {
    const gated = ok({ overrides: { TESTGATE: 1 } });
    expect(last(gated, 'GHOST')).toBeLessThan(last(base, 'GHOST'));
  });

  it('TESTGATE=1 ends with a longer review time, because the gate adds TGDLY weeks to every review', () => {
    const gated = ok({ overrides: { TESTGATE: 1 } });
    expect(last(gated, 'REVTIM')).toBeGreaterThan(last(base, 'REVTIM'));
    expect(last(gated, 'REVTIM') - last(base, 'REVTIM')).toBeCloseTo(constant(gated, 'TGDLY'), 9);
  });

  it('REVIEWERS raised by 1 ends with a smaller REVQ, because capacity rises by one reviewer so PRs leave the backlog sooner', () => {
    const more = ok({ overrides: { REVIEWERS: constant(base, 'REVIEWERS') + 1 } });
    expect(last(more, 'REVQ')).toBeLessThan(last(base, 'REVQ'));
  });

  it('AGSHR=0.4 ends with a longer review time, because agent PRs take AGREV times as long to review', () => {
    const agents = ok({ overrides: { AGSHR: 0.4 } });
    expect(last(agents, 'REVTIM')).toBeGreaterThan(last(base, 'REVTIM'));
  });

  it('AGSHR=0.4 ends with more GHOST, because agent PRs carry AGDEF times the defects', () => {
    const agents = ok({ overrides: { AGSHR: 0.4 } });
    expect(last(agents, 'GHOST')).toBeGreaterThan(last(base, 'GHOST'));
  });

  it('AGSHR=0.4 ends with a larger REVQ, because bigger agent PRs use more reviewer time and capacity falls', () => {
    const agents = ok({ overrides: { AGSHR: 0.4 } });
    expect(last(agents, 'REVQ')).toBeGreaterThan(last(base, 'REVQ'));
  });

  it('PRCAP=0.5 ends with a smaller REVQ, because smaller agent PRs take less reviewer time', () => {
    const capped = ok({ overrides: { AGSHR: 0.4, PRCAP: 0.5 } });
    const uncapped = ok({ overrides: { AGSHR: 0.4 } });
    expect(last(capped, 'REVQ')).toBeLessThan(last(uncapped, 'REVQ'));
  });

  it('the ghost share of arrivals RWSHR stays between 0 and 1', () => {
    const result = ok({ overrides: { AGSHR: 0.4 } });
    const values = series(result, 'RWSHR');
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThanOrEqual(1);
  });
});
