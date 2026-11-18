import { describe, expect, it } from 'vitest';
import { agentHeavySnapshot as pooledSource, at, hand, handSnapshot, HAND_WINDOW_START } from '../testing/hand-records.testutil.ts';
import type { Snapshot } from '../snapshot.ts';
import { ABTIM_MIN, ABTIM_NEUTRAL, endOfTraining, ghostStart, measureConstants, observeOpenState, startOfWindow } from './measure.ts';
import { MIN_AGENT_PRS, pooledMultipliers, resolveMultipliers } from './pooled.ts';
import { holdoutView, trainingView } from './views.ts';

/**
 * A small Snapshot whose every measurement is worked out by hand in the comments below.
 *
 * Lead-in (before the Window): #1 alice open, no review. #2 bob open, reviewed. #3 carol merged before the Window.
 * In the Window: #4 alice human, size 120, 48 h to merge. #5 Copilot, size 400, 168 h. #6 Copilot, size 50, 72 h.
 * #7 bob, size 20, 168 h. #8 dave, size 40, 48 h, fixes #4 (rework). #9 Copilot, size 60, fixes #5 (rework), still open.
 */
function small(): Snapshot {
  return handSnapshot('o/small', [
    hand({ number: 1, author: 'alice', created: at(-1, 0) }),
    hand({ number: 2, author: 'bob', created: at(-1, 2), review: at(-1, 3) }),
    hand({ number: 3, author: 'carol', created: at(-1, 1), merged: at(-1, 5) }),
    hand({ number: 4, author: 'alice', created: at(0, 0), review: at(0, 0, 12), merged: at(0, 2), additions: 100, deletions: 20 }),
    hand({ number: 5, author: 'Copilot', created: at(0, 1), merged: at(1, 1), additions: 300, deletions: 100 }),
    hand({ number: 6, author: 'Copilot', created: at(1, 0), merged: at(1, 3), additions: 40, deletions: 10 }),
    hand({ number: 7, author: 'bob', created: at(1, 1), merged: at(2, 1), additions: 10, deletions: 10 }),
    hand({ number: 8, author: 'dave', created: at(2, 0), merged: at(2, 2), additions: 30, deletions: 10, refs: [4] }),
    hand({ number: 9, author: 'Copilot', created: at(2, 2), additions: 30, deletions: 30, refs: [5] }),
  ]);
}

describe('trainingView', () => {
  it('holds the training weeks only, and hides what happened after the split', () => {
    const snapshot = handSnapshot('o/hide', [
      hand({ number: 1, author: 'alice', created: at(3, 0), review: at(5, 0), merged: at(5, 1) }),
      hand({ number: 2, author: 'bob', created: at(5, 0) }),
      hand({ number: 3, author: 'carol', created: at(1, 0), merged: at(2, 0) }),
    ]);
    const view = trainingView(snapshot, 4);
    expect(view.series).toHaveLength(4);
    expect(view.splitMs).toBe(Date.parse(`${HAND_WINDOW_START}T00:00:00Z`) + 28 * 86_400_000);
    // #1 was created in week 3 and merged in week 5: at the split it is open, unreviewed and unmerged.
    const one = view.records.find((r) => r.number === 1);
    expect(one?.mergedAt).toBeNull();
    expect(one?.closedAt).toBeNull();
    expect(one?.firstReviewAt).toBeNull();
    // #3 happened wholly before the split and is untouched.
    expect(view.records.find((r) => r.number === 3)?.mergedAt).toBe(at(2, 0));
    // #2 was created at the split's later week and is gone.
    expect(view.records.map((r) => r.number)).toEqual([1, 3]);
    // The holdout view has the other weeks.
    expect(holdoutView(snapshot, 4).series).toHaveLength(35);
  });

  it('treats the split moment as the first moment of the holdout: a PR created at it is dropped, an event at it is hidden', () => {
    const snapshot = handSnapshot('o/edge', [
      hand({ number: 1, author: 'alice', created: at(3, 6, 23), review: at(4, 0), merged: at(4, 0) }),
      hand({ number: 2, author: 'bob', created: at(4, 0) }),
      hand({ number: 3, author: 'carol', created: at(3, 6, 23), merged: at(3, 6, 23) }),
    ]);
    const view = trainingView(snapshot, 4);
    // #1 was created 1 hour before the split; its review and merge are exactly at the split and are hidden.
    expect(view.records.map((r) => r.number)).toEqual([1, 3]);
    expect(view.records[0]?.firstReviewAt).toBeNull();
    expect(view.records[0]?.mergedAt).toBeNull();
    // #3 merged within the hour before the split is kept.
    expect(view.records[1]?.mergedAt).toBe(at(3, 6, 23));
  });

  it('rejects a split outside 4 to 39 weeks', () => {
    expect(() => trainingView(small(), 3)).toThrow(/split of 4 to 39/);
    expect(() => trainingView(small(), 40)).toThrow(/split of 4 to 39/);
    expect(() => trainingView(small(), 12.5)).toThrow(/split of 4 to 39/);
  });
});

describe('measureConstants (criterion 4.2) against hand-computed values', () => {
  const measured = measureConstants(trainingView(small(), 26));

  it('ARRATE is the mean New_Work per week: 4 new PRs (#4 to #7) over 26 weeks', () => {
    expect(measured.ARRATE).toBeCloseTo(4 / 26, 12);
  });

  it('AGSHR is the agent share of opened PRs: 3 of 6', () => {
    expect(measured.AGSHR).toBe(0.5);
    expect(measured.agentPrs).toBe(3);
  });

  it('REVIEWERS is the number of distinct authors of merged PRs in the Window: alice, Copilot, bob, dave', () => {
    expect(measured.REVIEWERS).toBe(4);
  });

  it('DEFH is human rework PRs per human PR merged: 1 over 3', () => {
    expect(measured.DEFH).toBeCloseTo(1 / 3, 12);
  });

  it('AGDEF is the agent ratio 1 over 2 divided by DEFH: 1.5', () => {
    expect(measured.AGDEF).toBeCloseTo(1.5, 12);
  });

  it('AGSIZE is the agent median size 60 over the human median size 40: 1.5', () => {
    expect(measured.AGSIZE).toBeCloseTo(1.5, 12);
  });

  it('AGREV is the agent median hours to merge 120 over the human median 48: 2.5', () => {
    expect(measured.AGREV).toBeCloseTo(2.5, 12);
  });

  it('a ratio with no agent PRs on one side is 1', () => {
    const human = handSnapshot('o/human', [
      hand({ number: 1, author: 'alice', created: at(0, 0), merged: at(0, 2), additions: 50 }),
      hand({ number: 2, author: 'bob', created: at(0, 1), merged: at(0, 3), additions: 70 }),
    ]);
    const m = measureConstants(trainingView(human, 26));
    expect([m.AGSIZE, m.AGREV, m.AGDEF, m.AGSHR, m.DEFH]).toEqual([1, 1, 1, 0, 0]);
    expect(m.REVIEWERS).toBe(2);
  });

  it('REVIEWERS is at least 1 when nothing merged', () => {
    const none = handSnapshot('o/none', [hand({ number: 1, author: 'alice', created: at(0, 0) })]);
    expect(measureConstants(trainingView(none, 26)).REVIEWERS).toBe(1);
  });
});

describe('the start state', () => {
  const view = trainingView(small(), 26);

  it('at the start of week 0, open PRs without a first review go to BKLG0 and the others to REV0', () => {
    const start = startOfWindow(view);
    expect(start.BKLG0).toBe(1); // #1
    expect(start.REV0).toBe(1); // #2
    // The rework rate of the first 4 weeks: #8 and #9 opened in week 2, 2 PRs over 4 weeks.
    expect(start.reworkRate).toBeCloseTo(0.5, 12);
  });

  it('observeOpenState counts PRs created before the moment and not yet merged or closed', () => {
    // Just after #4 and #5 are created (week 0, day 1, 12:00) and before #4 is merged (day 2): open are #1, #2, #4, #5.
    const at12 = Date.parse(at(0, 1, 12));
    const state = observeOpenState(view, at12);
    // #1 waiting, #5 waiting, #4 reviewed (review at day 0 12:00), #2 reviewed.
    expect(state).toEqual({ BKLG0: 2, REV0: 2 });
  });

  it('at the end of training, the state is what was known at the split', () => {
    const early = trainingView(small(), 4);
    const end = endOfTraining(early);
    // By the end of week 3: #9 is the only open PR and has no review. #1 and #2 are still open.
    expect(end.BKLG0).toBe(2); // #1 and #9
    expect(end.REV0).toBe(1); // #2
    expect(end.reworkRate).toBeCloseTo(0.5, 12);
  });

  it('GHOST0 is the rework rate times the rework time', () => {
    expect(ghostStart(0.5, 3)).toBe(1.5);
  });
});

describe('pooled multipliers (criterion 4.3)', () => {
  it('a pool source with 20 or more agent PRs has the multipliers worked out by hand', () => {
    const source = pooledSource('o/big');
    const m = measureConstants(trainingView(source, 26));
    expect(m.agentPrs).toBe(24);
    expect(m.AGSIZE).toBeCloseTo(3, 12);
    expect(m.AGREV).toBeCloseTo(2, 12);
    expect(m.AGDEF).toBeCloseTo((4 / 24) / (2 / 22), 12); // agent 4 rework in 24 merges, human 2 in 22
  });

  it('fewer than 20 agent PRs takes all three multipliers from the pool and flags them', () => {
    const own = measureConstants(trainingView(small(), 26));
    const resolved = resolveMultipliers(own, [pooledSource('o/big')], 26);
    expect(resolved.pooled).toEqual(['AGSIZE', 'AGREV', 'AGDEF']);
    expect(resolved.pooledFrom).toBe(1);
    expect(resolved.values.AGSIZE).toBeCloseTo(3, 12);
    expect(resolved.values.AGREV).toBeCloseTo(2, 12);
    expect(resolved.values.AGDEF).toBeCloseTo(11 / 6, 12);
  });

  it('with no qualifying Snapshot the multipliers are 1, flagged, with 0 Snapshots behind them', () => {
    const own = measureConstants(trainingView(small(), 26));
    for (const pool of [[], [small()]]) {
      const resolved = resolveMultipliers(own, pool, 26);
      expect(resolved.values).toEqual({ AGSIZE: 1, AGREV: 1, AGDEF: 1 });
      expect(resolved.pooled).toEqual(['AGSIZE', 'AGREV', 'AGDEF']);
      expect(resolved.pooledFrom).toBe(0);
    }
  });

  it('20 or more agent PRs in the training window keeps the own values and flags nothing', () => {
    const big = pooledSource('o/big');
    const own = measureConstants(trainingView(big, 26));
    expect(own.agentPrs).toBeGreaterThanOrEqual(MIN_AGENT_PRS);
    const resolved = resolveMultipliers(own, [small()], 26);
    expect(resolved.pooled).toEqual([]);
    expect(resolved.values.AGSIZE).toBeCloseTo(own.AGSIZE, 12);
  });

  it('the pooled mean does not depend on the order of the pool', () => {
    const a = pooledSource('o/a');
    const b = pooledSource('o/b');
    expect(pooledMultipliers([a, b], 26)).toEqual(pooledMultipliers([b, a], 26));
  });

  it('a pool Snapshot is read through its training view: agent PRs after the split do not qualify it', () => {
    // All 24 agent PRs are opened in weeks 0 and 1, so a split of 4 weeks keeps them; a pool at split 4 is not empty.
    expect(pooledMultipliers([pooledSource('o/big')], 4).from).toBe(1);
  });
});

describe('ABSHR and ABTIM: PRs closed without merging (backtest-v2 2.4)', () => {
  /**
   * Split 4. In the training weeks, closed without merge: human #1 (72 h), #2 (168 h), #3 (336 h) and agent #4 (24 h).
   * Merged: human #5, #6, #8, #9 and agent #7. So 9 PRs closed; 4 of them unmerged.
   * ABSHR = 4/9 (human 3/7, agent 1/2). Medians: all (72 + 168) / 2 = 120 h, human 168 h, agent 24 h.
   * Not counted: #10 (closed unmerged in week 5, after the split), #11 (created after the split), #12 (still open).
   */
  function abandonSnapshot(): Snapshot {
    return handSnapshot('o/abandon', [
      hand({ number: 1, author: 'alice', created: at(0, 0), closed: at(0, 3) }),
      hand({ number: 2, author: 'alice', created: at(0, 1), closed: at(1, 1) }),
      hand({ number: 3, author: 'bob', created: at(1, 0), closed: at(3, 0) }),
      hand({ number: 4, author: 'Copilot', created: at(1, 0), closed: at(1, 1) }),
      hand({ number: 5, author: 'alice', created: at(1, 0), merged: at(1, 2) }),
      hand({ number: 6, author: 'bob', created: at(1, 1), merged: at(2, 0) }),
      hand({ number: 7, author: 'Copilot', created: at(2, 0), merged: at(2, 1) }),
      hand({ number: 8, author: 'carol', created: at(2, 1), merged: at(3, 1) }),
      hand({ number: 9, author: 'carol', created: at(3, 0), merged: at(3, 2) }),
      hand({ number: 10, author: 'dave', created: at(2, 0), closed: at(5, 0) }),
      hand({ number: 11, author: 'dave', created: at(5, 0), closed: at(5, 1) }),
      hand({ number: 12, author: 'dave', created: at(0, 0) }),
    ]);
  }

  it('measures the share of closed PRs that closed unmerged and the median weeks to close, split agent and human', () => {
    const measured = measureConstants(trainingView(abandonSnapshot(), 4));
    expect(measured.ABSHR).toBeCloseTo(4 / 9, 12);
    expect(measured.ABTIM).toBeCloseTo(120 / 168, 12);
    const { all, agent, human } = measured.abandonment;
    expect([all.closed, all.closedUnmerged]).toEqual([9, 4]);
    expect([agent.closed, agent.closedUnmerged, agent.share]).toEqual([2, 1, 0.5]);
    expect([human.closed, human.closedUnmerged]).toEqual([7, 3]);
    expect(human.share).toBeCloseTo(3 / 7, 12);
    expect(all.medianCloseWeeks).toBeCloseTo(120 / 168, 12);
    expect(human.medianCloseWeeks).toBeCloseTo(1, 12);
    expect(agent.medianCloseWeeks).toBeCloseTo(24 / 168, 12);
  });

  it('reads the training weeks only: what happens after the split changes neither constant', () => {
    const base = abandonSnapshot();
    const changed = handSnapshot('o/abandon', [
      ...base.records
        .filter((r) => r.number !== 10 && r.number !== 11)
        .map((r) => hand({ number: r.number, author: r.authorLogin, created: r.createdAt, merged: r.mergedAt, closed: r.closedAt })),
      hand({ number: 10, author: 'dave', created: at(2, 0), closed: at(4, 0) }),
      hand({ number: 11, author: 'dave', created: at(6, 0), closed: at(6, 1) }),
      hand({ number: 13, author: 'dave', created: at(7, 0), closed: at(9, 0) }),
    ]);
    const a = measureConstants(trainingView(base, 4));
    const b = measureConstants(trainingView(changed, 4));
    expect([b.ABSHR, b.ABTIM, b.abandonment]).toEqual([a.ABSHR, a.ABTIM, a.abandonment]);
  });

  it('raises a median close time below ABTIM_MIN to ABTIM_MIN and reports the measured value', () => {
    const snapshot = handSnapshot('o/fast', [
      hand({ number: 1, author: 'alice', created: at(0, 0), closed: at(0, 1) }),
      hand({ number: 2, author: 'alice', created: at(0, 0), merged: at(0, 2) }),
    ]);
    const measured = measureConstants(trainingView(snapshot, 4));
    expect(measured.ABSHR).toBe(0.5);
    expect(measured.ABTIM).toBe(ABTIM_MIN);
    expect(measured.abandonment.all.medianCloseWeeks).toBeCloseTo(1 / 7, 12);
  });

  it('is 0 and the neutral time when nothing closed without merging', () => {
    const snapshot = handSnapshot('o/none', [hand({ number: 1, author: 'alice', created: at(0, 0), merged: at(0, 2) })]);
    const measured = measureConstants(trainingView(snapshot, 4));
    expect([measured.ABSHR, measured.ABTIM]).toEqual([0, ABTIM_NEUTRAL]);
    expect(measured.abandonment.all.medianCloseWeeks).toBeNull();
    const empty = measureConstants(trainingView(handSnapshot('o/empty', []), 4));
    expect([empty.ABSHR, empty.ABTIM, empty.abandonment.all.share]).toEqual([0, ABTIM_NEUTRAL, null]);
  });
});
