import type { ClassifiedPr } from '../classify.ts';
import { median, weekStartMs } from '../weeks.ts';
import type { TrainingView } from './views.ts';

const HOUR_MS = 3_600_000;

/** Weeks the rework rate is averaged over for the start state of the rework delay. */
export const REWORK_RATE_WEEKS = 4;

/** Physical-sense bounds on measured ratios (a ratio of medians can be 0 or huge on a quiet repository). */
export const RATIO_MIN = 0.1;
export const RATIO_MAX = 10;
/** Rework PRs per merged PR must stay below 1, or every merge makes more than one rework PR and the pipeline cannot settle. */
export const DEFH_MAX = 0.9;

export interface Measured {
  readonly ARRATE: number;
  readonly AGSHR: number;
  readonly REVIEWERS: number;
  readonly DEFH: number;
  readonly AGSIZE: number;
  readonly AGREV: number;
  readonly AGDEF: number;
  /** Agent PRs opened in the training weeks. Fewer than 20 sends the three agent multipliers to the pool. */
  readonly agentPrs: number;
}

/** PRs open at one moment, split into those without and with a first review. */
export interface OpenState {
  readonly BKLG0: number;
  readonly REV0: number;
}

function sum(values: readonly number[]): number {
  let total = 0;
  for (const value of values) total += value;
  return total;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high);
}

function ratioOfMedians(agent: readonly number[], human: readonly number[]): number {
  const top = median(agent);
  const bottom = median(human);
  if (top === null || bottom === null || bottom <= 0) return 1;
  return clamp(top / bottom, RATIO_MIN, RATIO_MAX);
}

function hoursToMerge(record: ClassifiedPr): number {
  return (Date.parse(record.mergedAt ?? record.createdAt) - Date.parse(record.createdAt)) / HOUR_MS;
}

/**
 * The constants that are measured, not fitted, from the training weeks (criterion 4.2). `AGSIZE` and `AGREV` are
 * ratios of agent to human medians (size, and hours to merge); `AGDEF` is the agent rework-per-merge ratio divided by `DEFH`.
 * A ratio with no data on one side is 1.
 */
export function measureConstants(view: TrainingView): Measured {
  const windowStartMs = weekStartMs(view.windowStart, 0);
  const series = view.series;
  const weeks = series.length;

  const openedAll = sum(series.map((w) => w.opened.all));
  const openedAgent = sum(series.map((w) => w.opened.agent));
  const mergedHuman = sum(series.map((w) => w.merged.human));
  const mergedAgent = sum(series.map((w) => w.merged.agent));
  const reworkHuman = sum(series.map((w) => w.reworkOpened.human));
  const reworkAgent = sum(series.map((w) => w.reworkOpened.agent));

  const DEFH = mergedHuman === 0 ? 0 : clamp(reworkHuman / mergedHuman, 0, DEFH_MAX);
  const agentRatio = mergedAgent === 0 ? null : reworkAgent / mergedAgent;
  const AGDEF = agentRatio === null || DEFH === 0 ? 1 : clamp(agentRatio / DEFH, 0, RATIO_MAX);

  const inWindow = view.records.filter((record) => Date.parse(record.createdAt) >= windowStartMs);
  const size = (record: ClassifiedPr): number => record.additions + record.deletions;
  const mergedInWindow = view.records.filter(
    (record) => record.mergedAt !== null && Date.parse(record.mergedAt) >= windowStartMs,
  );

  return {
    ARRATE: weeks === 0 ? 0 : sum(series.map((w) => w.newWork.all)) / weeks,
    AGSHR: openedAll === 0 ? 0 : openedAgent / openedAll,
    REVIEWERS: Math.max(1, new Set(mergedInWindow.map((record) => record.authorLogin)).size),
    DEFH,
    AGSIZE: ratioOfMedians(inWindow.filter((r) => r.isAgent).map(size), inWindow.filter((r) => !r.isAgent).map(size)),
    AGREV: ratioOfMedians(
      mergedInWindow.filter((r) => r.isAgent).map(hoursToMerge),
      mergedInWindow.filter((r) => !r.isAgent).map(hoursToMerge),
    ),
    AGDEF,
    agentPrs: openedAgent,
  };
}

/**
 * The PRs open at `atMs`: created before it and neither merged nor closed before it. Those with no first review
 * before `atMs` are waiting for review (`BKLG0`); the others are in review (`REV0`). The view already hides
 * everything that happened after the split, so a state at the split is exactly what was known then.
 */
export function observeOpenState(view: TrainingView, atMs: number): OpenState {
  let waiting = 0;
  let inReview = 0;
  for (const record of view.records) {
    if (Date.parse(record.createdAt) >= atMs) continue;
    if (record.mergedAt !== null && Date.parse(record.mergedAt) < atMs) continue;
    if (record.closedAt !== null && Date.parse(record.closedAt) < atMs) continue;
    if (record.firstReviewAt !== null && Date.parse(record.firstReviewAt) < atMs) inReview += 1;
    else waiting += 1;
  }
  return { BKLG0: waiting, REV0: inReview };
}

/** Rework PRs opened per week, averaged over the 4 weeks from `fromWeek` (clipped to the view). */
export function reworkRate(view: TrainingView, fromWeek: number): number {
  const weeks = view.series.slice(Math.max(0, fromWeek), Math.max(0, fromWeek) + REWORK_RATE_WEEKS);
  return weeks.length === 0 ? 0 : sum(weeks.map((w) => w.reworkOpened.all)) / weeks.length;
}

/** The state at the start of week 0: open PRs, and the rework rate of the first 4 weeks. */
export function startOfWindow(view: TrainingView): OpenState & { readonly reworkRate: number } {
  return { ...observeOpenState(view, weekStartMs(view.windowStart, 0)), reworkRate: reworkRate(view, 0) };
}

/** The state at the split: open PRs, and the rework rate of the last 4 training weeks. */
export function endOfTraining(view: TrainingView): OpenState & { readonly reworkRate: number } {
  return { ...observeOpenState(view, view.splitMs), reworkRate: reworkRate(view, view.split - REWORK_RATE_WEEKS) };
}

/** `GHOST0` for a rework rate and a rework delay: the delay holds the rate times the time a rework PR takes. */
export function ghostStart(rate: number, REWTIM: number): number {
  return rate * REWTIM;
}
