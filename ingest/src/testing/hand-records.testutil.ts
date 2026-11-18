import { DEFAULT_CONFIG } from '../config.ts';
import { addDays } from '../dates.ts';
import { sha256Hex } from '../hash.ts';
import { buildSnapshot, type Snapshot } from '../snapshot.ts';
import type { PrRecord } from '../types.ts';

/** The Window of every hand-built Snapshot: `asOf` 2026-10-01 gives the Monday 2025-12-29 as week 0. */
export const HAND_AS_OF = '2026-10-01';
export const HAND_WINDOW_START = '2025-12-29';

const HOUR = 3_600_000;

/** An ISO time (UTC, whole seconds): `week` weeks (negative allowed) and `day` days after the Window start, plus `hour`. */
export function at(week: number, day = 0, hour = 0): string {
  const ms = Date.parse(`${addDays(HAND_WINDOW_START, week * 7 + day)}T00:00:00Z`) + hour * HOUR;
  return new Date(ms).toISOString().replace('.000Z', 'Z');
}

export interface HandPr {
  readonly number: number;
  readonly author: string;
  readonly created: string;
  readonly merged?: string | null;
  readonly closed?: string | null;
  readonly review?: string | null;
  readonly additions?: number;
  readonly deletions?: number;
  readonly refs?: readonly number[];
}

/** A PR record with the fields a hand-built test cares about; the rest are neutral. */
export function hand(pr: HandPr): PrRecord {
  const merged = pr.merged ?? null;
  return {
    number: pr.number,
    createdAt: pr.created,
    mergedAt: merged,
    closedAt: pr.closed ?? merged,
    firstReviewAt: pr.review ?? null,
    additions: pr.additions ?? 10,
    deletions: pr.deletions ?? 0,
    changedFiles: 1,
    authorLogin: pr.author,
    authorType: pr.author === 'Copilot' ? 'Bot' : 'User',
    labels: [],
    footerMatch: false,
    refs: [...(pr.refs ?? [])],
    titleHash: sha256Hex(`title-${pr.number}`),
    revertsTitleHash: null,
  };
}

/** Builds a Snapshot of the hand-built Window from records. */
export function handSnapshot(repo: string, records: readonly PrRecord[]): Snapshot {
  return buildSnapshot({ repo, asOf: HAND_AS_OF, config: DEFAULT_CONFIG, records });
}

/**
 * A Snapshot with 24 agent PRs: 20 agent PRs (size 300, 96 h to merge) and 20 human PRs (size 100, 48 h), then 2 human
 * and 4 agent rework PRs a week later, all merged. Measured by hand: AGSIZE 3, AGREV 2, AGDEF (4/24)/(2/22) = 11/6.
 */
export function agentHeavySnapshot(repo: string): Snapshot {
  const records: PrRecord[] = [];
  let n = 1;
  for (let i = 0; i < 20; i += 1) {
    records.push(hand({ number: n++, author: 'Copilot', created: at(0, 0), merged: at(0, 4), additions: 300 }));
  }
  for (let i = 0; i < 20; i += 1) {
    records.push(hand({ number: n++, author: 'alice', created: at(0, 0), merged: at(0, 2), additions: 100 }));
  }
  // The agent PRs are #1 to #20 and the human PRs #21 to #40; rework PRs created a week later fix one of them.
  for (let i = 0; i < 2; i += 1) {
    records.push(hand({ number: n++, author: 'alice', created: at(1, 0), merged: at(1, 2), additions: 100, refs: [21 + i] }));
  }
  for (let i = 0; i < 4; i += 1) {
    records.push(hand({ number: n++, author: 'Copilot', created: at(1, 0), merged: at(1, 4), additions: 300, refs: [1 + i] }));
  }
  return handSnapshot(repo, records);
}
