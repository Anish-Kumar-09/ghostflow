import * as fc from 'fast-check';
import { sha256Hex } from '../hash.ts';
import type { PrRecord } from '../types.ts';

const JAN_1_2026 = Date.UTC(2026, 0, 1);
const DAY = 86_400_000;
const LOGINS = ['alice', 'bob', 'carol', 'Copilot', 'devin-ai-integration[bot]'];

/** An ISO timestamp (UTC, whole seconds) from a millisecond offset in 2026. */
function iso(ms: number): string {
  return new Date(Math.floor(ms / 1000) * 1000).toISOString().replace('.000Z', 'Z');
}

/**
 * A generator of plausible PR records for 2026. Numbers are unique within one generated array
 * (use `arbRecords`); times are ordered created, first review, merged, closed.
 */
export function arbPrRecord(number: number): fc.Arbitrary<PrRecord> {
  return fc
    .record({
      createdOffset: fc.integer({ min: 0, max: 360 * DAY }),
      reviewDelay: fc.option(fc.integer({ min: 0, max: 10 * DAY }), { nil: null }),
      mergeDelay: fc.option(fc.integer({ min: 0, max: 40 * DAY }), { nil: null }),
      closeDelay: fc.option(fc.integer({ min: 0, max: 40 * DAY }), { nil: null }),
      login: fc.constantFrom(...LOGINS),
      footerMatch: fc.boolean(),
      additions: fc.integer({ min: 0, max: 500 }),
      deletions: fc.integer({ min: 0, max: 500 }),
      changedFiles: fc.integer({ min: 1, max: 30 }),
      refs: fc.uniqueArray(fc.integer({ min: 1, max: 60 }), { maxLength: 2 }),
      titleNumber: fc.integer({ min: 0, max: 20 }),
      revertOf: fc.option(fc.integer({ min: 0, max: 20 }), { nil: null }),
    })
    .map((p): PrRecord => {
      const created = JAN_1_2026 + p.createdOffset;
      const merged = p.mergeDelay === null ? null : created + p.mergeDelay;
      const closed = merged ?? (p.closeDelay === null ? null : created + p.closeDelay);
      return {
        number,
        createdAt: iso(created),
        mergedAt: merged === null ? null : iso(merged),
        closedAt: closed === null ? null : iso(closed),
        firstReviewAt: p.reviewDelay === null ? null : iso(created + p.reviewDelay),
        additions: p.additions,
        deletions: p.deletions,
        changedFiles: p.changedFiles,
        authorLogin: p.login,
        authorType: p.login.endsWith('[bot]') || p.login === 'Copilot' ? 'Bot' : 'User',
        labels: [],
        footerMatch: p.footerMatch,
        refs: [...p.refs].sort((a, b) => a - b),
        titleHash: sha256Hex(`title-${p.titleNumber}`),
        revertsTitleHash: p.revertOf === null ? null : sha256Hex(`title-${p.revertOf}`),
      };
    });
}

/** Arrays of 0 to `maxLength` records with unique numbers 1..n. */
export function arbRecords(maxLength = 30): fc.Arbitrary<PrRecord[]> {
  return fc.integer({ min: 0, max: maxLength }).chain((n) =>
    fc.tuple(...Array.from({ length: n }, (_, index) => arbPrRecord(index + 1))),
  );
}
