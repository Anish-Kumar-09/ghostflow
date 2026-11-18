import { describe, expect, it } from 'vitest';
import { classify } from './classify.ts';
import { DEFAULT_CONFIG } from './config.ts';
import { sha256Hex } from './hash.ts';
import { buildSeries } from './series.ts';
import type { PrRecord } from './types.ts';

const WINDOW_START = '2026-02-16';

function pr(overrides: Partial<PrRecord> & { number: number }): PrRecord {
  return {
    createdAt: '2026-02-17T00:00:00Z',
    mergedAt: null,
    closedAt: null,
    firstReviewAt: null,
    additions: 1,
    deletions: 1,
    changedFiles: 1,
    authorLogin: 'alice',
    authorType: 'User',
    labels: [],
    footerMatch: false,
    refs: [],
    titleHash: sha256Hex(`title ${overrides.number}`),
    revertsTitleHash: null,
    ...overrides,
  };
}

// Week 0 holds three PRs created: agent A (merged, reviewed), human H (open), human R (revert of A).
const RECORDS: PrRecord[] = [
  pr({
    number: 1,
    authorLogin: 'Copilot',
    createdAt: '2026-02-17T10:00:00Z',
    firstReviewAt: '2026-02-17T16:00:00Z',
    mergedAt: '2026-02-18T10:00:00Z',
    closedAt: '2026-02-18T10:00:00Z',
    additions: 10,
    deletions: 5,
    titleHash: sha256Hex('add retry'),
  }),
  pr({ number: 2, createdAt: '2026-02-17T00:00:00Z', additions: 4, deletions: 4 }),
  pr({
    number: 3,
    authorLogin: 'bob',
    createdAt: '2026-02-18T12:00:00Z',
    revertsTitleHash: sha256Hex('add retry'),
  }),
];

describe('buildSeries', () => {
  const series = buildSeries(classify(RECORDS, DEFAULT_CONFIG), WINDOW_START);

  it('has one entry per week, 0 to 38', () => {
    expect(series).toHaveLength(39);
    expect(series.map((entry) => entry.week)).toEqual(Array.from({ length: 39 }, (_, index) => index));
  });

  it('splits opened, new work, rework and merged by the agent flag in week 0', () => {
    const week0 = series[0];
    expect(week0?.opened).toEqual({ all: 3, agent: 1, human: 2 });
    expect(week0?.reworkOpened).toEqual({ all: 1, agent: 0, human: 1 });
    expect(week0?.newWork).toEqual({ all: 2, agent: 1, human: 1 });
    expect(week0?.merged).toEqual({ all: 1, agent: 1, human: 0 });
  });

  it('counts open PRs at the end of the week', () => {
    expect(series[0]?.openAtEnd).toEqual({ all: 2, agent: 0, human: 2 });
  });

  it('takes medians of hours and size, null when no PR qualifies', () => {
    const week0 = series[0];
    expect(week0?.medianFirstReviewHours).toEqual({ all: 6, agent: 6, human: null });
    expect(week0?.medianMergeHours).toEqual({ all: 24, agent: 24, human: null });
    expect(week0?.medianSize).toEqual({ all: 8, agent: 15, human: 5 });
    expect(week0?.agentShare).toBeCloseTo(1 / 3);
    expect(series[10]?.medianSize).toEqual({ all: null, agent: null, human: null });
    expect(series[10]?.agentShare).toBeNull();
  });

  it('keeps agent plus human equal to all in every field of every week', () => {
    for (const entry of series) {
      for (const field of [entry.opened, entry.newWork, entry.merged, entry.openAtEnd, entry.reworkOpened]) {
        expect(field.agent + field.human).toBe(field.all);
      }
    }
  });
});
