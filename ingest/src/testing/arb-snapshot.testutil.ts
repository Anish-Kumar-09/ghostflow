import * as fc from 'fast-check';
import { sha256Hex } from '../hash.ts';
import type { Snapshot } from '../snapshot.ts';
import type { PrRecord } from '../types.ts';
import { at, handSnapshot } from './hand-records.testutil.ts';

const HOUR = 3_600_000;
const AUTHORS = ['alice', 'bob', 'carol', 'dave', 'Copilot', 'devin-ai-integration[bot]'];

/** First week that is generated, relative to the Window: 4 lead-in weeks before week 0. */
const FIRST_WEEK = -4;
const LAST_WEEK = 38;

interface Draft {
  readonly day: number;
  readonly hour: number;
  readonly author: string;
  readonly reviewHours: number | null;
  readonly mergeHours: number | null;
  readonly closeHours: number | null;
  readonly additions: number;
  readonly deletions: number;
  /** The PR this one fixes is the one created this many PRs earlier, or none. */
  readonly back: number | null;
}

const arbDraft: fc.Arbitrary<Draft> = fc.record({
  day: fc.integer({ min: 0, max: 6 }),
  hour: fc.integer({ min: 0, max: 23 }),
  author: fc.constantFrom(...AUTHORS),
  reviewHours: fc.option(fc.integer({ min: 0, max: 120 }), { nil: null }),
  mergeHours: fc.option(fc.integer({ min: 1, max: 24 * 21 }), { nil: null }),
  closeHours: fc.option(fc.integer({ min: 1, max: 24 * 21 }), { nil: null }),
  additions: fc.integer({ min: 0, max: 400 }),
  deletions: fc.integer({ min: 0, max: 400 }),
  back: fc.option(fc.integer({ min: 1, max: 30 }), { nil: null }),
});

function iso(ms: number): string {
  return new Date(ms).toISOString().replace('.000Z', 'Z');
}

/** Turns the drafts of every week into records numbered in creation order. */
function toRecords(weeks: readonly (readonly Draft[])[]): PrRecord[] {
  const records: PrRecord[] = [];
  weeks.forEach((drafts, index) => {
    const week = FIRST_WEEK + index;
    for (const draft of drafts) {
      const number = records.length + 1;
      const created = Date.parse(at(week, draft.day, draft.hour));
      const merged = draft.mergeHours === null ? null : created + draft.mergeHours * HOUR;
      const closed = merged ?? (draft.closeHours === null ? null : created + draft.closeHours * HOUR);
      const ref = draft.back === null ? null : number - draft.back;
      records.push({
        number,
        createdAt: iso(created),
        mergedAt: merged === null ? null : iso(merged),
        closedAt: closed === null ? null : iso(closed),
        firstReviewAt: draft.reviewHours === null ? null : iso(created + draft.reviewHours * HOUR),
        additions: draft.additions,
        deletions: draft.deletions,
        changedFiles: 1,
        authorLogin: draft.author,
        authorType: draft.author.endsWith('[bot]') || draft.author === 'Copilot' ? 'Bot' : 'User',
        labels: [],
        footerMatch: false,
        refs: ref !== null && ref >= 1 ? [ref] : [],
        titleHash: sha256Hex(`title-${number}`),
        revertsTitleHash: null,
      });
    }
  });
  return records;
}

/**
 * Small Snapshots for the calibration properties: 4 lead-in weeks and the 39 weeks of the Window, each with 0 to
 * `perWeek` PRs, agent and human authors, rework links to PRs created up to 30 PRs earlier, and PRs left open.
 */
export function arbSnapshot(perWeek = 12): fc.Arbitrary<Snapshot> {
  const weeks = Array.from({ length: LAST_WEEK - FIRST_WEEK + 1 }, () => fc.array(arbDraft, { minLength: 0, maxLength: perWeek }));
  return fc.tuple(...weeks).map((drafts) => handSnapshot('o/generated', toRecords(drafts)));
}
