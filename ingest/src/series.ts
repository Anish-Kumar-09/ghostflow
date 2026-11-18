import type { ClassifiedPr } from './classify.ts';
import { median, WEEK_MS, WEEKS, weekStartMs } from './weeks.ts';

/** A count split by the agent flag. `all` always equals `agent + human`. */
export interface CountSplit {
  readonly all: number;
  readonly agent: number;
  readonly human: number;
}

/** A median split by the agent flag. A median of no PRs is null. */
export interface MedianSplit {
  readonly all: number | null;
  readonly agent: number | null;
  readonly human: number | null;
}

export interface WeekEntry {
  readonly week: number;
  /** PRs created this week. */
  readonly opened: CountSplit;
  /** Opened PRs that are not Rework_PRs. */
  readonly newWork: CountSplit;
  /** PRs merged this week. */
  readonly merged: CountSplit;
  /** PRs closed this week without being merged (closedAt in the week, mergedAt null). A merged PR is not counted. */
  readonly closedUnmerged: CountSplit;
  /** PRs created by the end of the week and neither merged nor closed by then. A PR still open at sOf counts in every week from its creation. */
  readonly openAtEnd: CountSplit;
  /** Opened PRs that are Rework_PRs. */
  readonly reworkOpened: CountSplit;
  /** Hours from creation to first review, for opened PRs with a review. */
  readonly medianFirstReviewHours: MedianSplit;
  /** Hours from creation to merge, for PRs merged this week. */
  readonly medianMergeHours: MedianSplit;
  /** Hours from creation to close, for PRs closed this week without a merge. */
  readonly medianCloseHours: MedianSplit;
  /** Additions plus deletions, for opened PRs. */
  readonly medianSize: MedianSplit;
  /** Agent share of opened PRs, or null when none were opened. */
  readonly agentShare: number | null;
}

const HOUR_MS = 3_600_000;

/** Builds the weekly series of a Window from classified records (requirements 2.3 and 2.5). */
export function buildSeries(records: readonly ClassifiedPr[], windowStart: string): WeekEntry[] {
  const series: WeekEntry[] = [];
  for (let week = 0; week < WEEKS; week++) {
    const start = weekStartMs(windowStart, week);
    const end = start + WEEK_MS;
    const inWeek = (timestamp: string | null): boolean =>
      timestamp !== null && Date.parse(timestamp) >= start && Date.parse(timestamp) < end;

    const opened = records.filter((record) => inWeek(record.createdAt));
    const merged = records.filter((record) => inWeek(record.mergedAt));
    const closedUnmerged = records.filter((record) => record.mergedAt === null && inWeek(record.closedAt));
    const openAtEnd = records.filter(
      (record) =>
        Date.parse(record.createdAt) < end &&
        !(record.mergedAt !== null && Date.parse(record.mergedAt) < end) &&
        !(record.closedAt !== null && Date.parse(record.closedAt) < end),
    );
    const reviewed = opened.filter((record) => record.firstReviewAt !== null);
    const openedAgent = opened.filter((record) => record.isAgent).length;

    series.push({
      week,
      opened: countSplit(opened),
      newWork: countSplit(opened.filter((record) => record.reworkOf === null)),
      merged: countSplit(merged),
      closedUnmerged: countSplit(closedUnmerged),
      openAtEnd: countSplit(openAtEnd),
      reworkOpened: countSplit(opened.filter((record) => record.reworkOf !== null)),
      medianFirstReviewHours: medianSplit(reviewed, (record) => hoursBetween(record.createdAt, record.firstReviewAt)),
      medianMergeHours: medianSplit(merged, (record) => hoursBetween(record.createdAt, record.mergedAt)),
      medianCloseHours: medianSplit(closedUnmerged, (record) => hoursBetween(record.createdAt, record.closedAt)),
      medianSize: medianSplit(opened, (record) => record.additions + record.deletions),
      agentShare: opened.length === 0 ? null : openedAgent / opened.length,
    });
  }
  return series;
}

function countSplit(records: readonly ClassifiedPr[]): CountSplit {
  const agent = records.filter((record) => record.isAgent).length;
  return { all: records.length, agent, human: records.length - agent };
}

function medianSplit(records: readonly ClassifiedPr[], value: (record: ClassifiedPr) => number): MedianSplit {
  const agent = records.filter((record) => record.isAgent).map(value);
  const human = records.filter((record) => !record.isAgent).map(value);
  return { all: median(records.map(value)), agent: median(agent), human: median(human) };
}

function hoursBetween(from: string, to: string | null): number {
  return to === null ? Number.NaN : (Date.parse(to) - Date.parse(from)) / HOUR_MS;
}
