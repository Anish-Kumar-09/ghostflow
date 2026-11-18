import { describe, expect, it } from 'vitest';
import { classify, findRework, isAgentPr } from './classify.ts';
import { DEFAULT_CONFIG } from './config.ts';
import { sha256Hex } from './hash.ts';
import type { PrRecord } from './types.ts';

function pr(overrides: Partial<PrRecord> & { number: number }): PrRecord {
  return {
    createdAt: '2026-11-30T00:00:00Z',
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

describe('isAgentPr', () => {
  it('is true for an agent account', () => {
    expect(isAgentPr(pr({ number: 1, authorLogin: 'Copilot' }), DEFAULT_CONFIG)).toBe(true);
  });

  it('is true for a footer match', () => {
    expect(isAgentPr(pr({ number: 1, footerMatch: true }), DEFAULT_CONFIG)).toBe(true);
  });

  it('is false for neither', () => {
    expect(isAgentPr(pr({ number: 1 }), DEFAULT_CONFIG)).toBe(false);
  });
});

describe('findRework', () => {
  const merged = (number: number, mergedAt: string, extra: Partial<PrRecord> = {}): PrRecord =>
    pr({ number, mergedAt, closedAt: mergedAt, ...extra });

  it('links a rework 29 days after the original merge', () => {
    const original = merged(10, '2026-11-01T00:00:00Z');
    const rework = pr({ number: 11, createdAt: '2026-11-30T00:00:00Z', refs: [10] });
    expect(findRework([original, rework]).get(11)).toBe(10);
  });

  it('does not link a rework 31 days after the original merge', () => {
    const original = merged(10, '2026-11-01T00:00:00Z');
    const rework = pr({ number: 11, createdAt: '2026-12-02T00:00:00Z', refs: [10] });
    expect(findRework([original, rework]).has(11)).toBe(false);
  });

  it('links a Revert "..." PR to the merged PR with that title', () => {
    const original = merged(10, '2026-11-01T00:00:00Z', { titleHash: sha256Hex('Add retry') });
    const revert = pr({
      number: 12,
      createdAt: '2026-11-03T00:00:00Z',
      revertsTitleHash: sha256Hex('Add retry'),
    });
    expect(findRework([original, revert]).get(12)).toBe(10);
  });

  it('does not treat fixes #N as rework when #N is not a merged PR in the records', () => {
    const open = pr({ number: 10, closedAt: null, mergedAt: null });
    const fix = pr({ number: 11, createdAt: '2026-11-03T00:00:00Z', refs: [10, 99] });
    expect(findRework([open, fix]).has(11)).toBe(false);
  });

  it('gives the same answer for any input order', () => {
    const original = merged(10, '2026-11-01T00:00:00Z');
    const fix = pr({ number: 11, createdAt: '2026-11-03T00:00:00Z', refs: [10] });
    expect([...findRework([fix, original])]).toEqual([...findRework([original, fix])]);
  });
});

describe('classify', () => {
  it('sorts by number and sets both flags', () => {
    const records = [
      pr({ number: 2, authorLogin: 'Copilot' }),
      pr({ number: 1, mergedAt: '2026-11-01T00:00:00Z', titleHash: sha256Hex('x') }),
    ];
    const classified = classify(records, DEFAULT_CONFIG);
    expect(classified.map((r) => r.number)).toEqual([1, 2]);
    expect(classified[1]?.isAgent).toBe(true);
    expect(classified[0]?.reworkOf).toBeNull();
  });
});
