import type { ClassifiedPr } from '../classify.ts';
import type { WeekEntry } from '../series.ts';
import type { Snapshot } from '../snapshot.ts';
import { WEEKS, weekStartMs } from '../weeks.ts';

/** Shortest training window the calibration accepts: the start-state and baseline averages look back 4 weeks. */
export const MIN_SPLIT = 4;

/**
 * What the calibration may know at the split: the weeks and records of the Training_Window and nothing later.
 * Every function in `calibrate/` that fits or measures takes this and never the Snapshot (requirement 4.5).
 */
export interface TrainingView {
  readonly repo: string;
  readonly windowStart: string;
  /** Number of training weeks; weeks 0 to `split - 1` are in the view. */
  readonly split: number;
  /** Start of week `split`, in milliseconds. Nothing at or after this time is visible. */
  readonly splitMs: number;
  readonly series: readonly WeekEntry[];
  /** Records created before the split, as they were known at the split (later events are hidden). */
  readonly records: readonly ClassifiedPr[];
}

/** The weeks the training view does not hold. Only the backtest reads them, after the constants are fixed. */
export interface HoldoutView {
  readonly series: readonly WeekEntry[];
}

function checkSplit(split: number): void {
  if (!Number.isInteger(split) || split < MIN_SPLIT || split > WEEKS) {
    throw new Error(`Expected a split of ${MIN_SPLIT} to ${WEEKS} weeks, but found ${split}.`);
  }
}

/**
 * The view at the split. A record created before the split keeps its merge, close and first-review times only when
 * they fall before the split: the calibration sees the pull request as it was at that moment. Records created at or
 * after the split are dropped. A split of 39 weeks is the whole Window, used only for the forecast inputs.
 */
export function trainingView(snapshot: Snapshot, split: number): TrainingView {
  checkSplit(split);
  const splitMs = weekStartMs(snapshot.windowStart, split);
  const known = (timestamp: string | null): string | null =>
    timestamp !== null && Date.parse(timestamp) < splitMs ? timestamp : null;
  const records = snapshot.records
    .filter((record) => Date.parse(record.createdAt) < splitMs)
    .map((record) => ({
      ...record,
      mergedAt: known(record.mergedAt),
      closedAt: known(record.closedAt),
      firstReviewAt: known(record.firstReviewAt),
    }));
  return {
    repo: snapshot.repo,
    windowStart: snapshot.windowStart,
    split,
    splitMs,
    series: snapshot.series.slice(0, split),
    records,
  };
}

/** The weeks from `split` to the end of the Window. Called once, by the backtest, after the constants are fixed. */
export function holdoutView(snapshot: Snapshot, split: number): HoldoutView {
  checkSplit(split);
  return { series: snapshot.series.slice(split) };
}
