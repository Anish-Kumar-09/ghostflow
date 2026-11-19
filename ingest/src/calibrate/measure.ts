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

/**
 * Shortest `ABTIM` the model gets, in weeks. A median close time below it is raised to it, so the abandon rate
 * `ABSHR / ABTIM` stays near or below 0.6 a week for the shares seen in the demo repositories (0.2 to 0.3), the range where
 * halving DT keeps every output within 1% (tested in `delivery.abandon.test.ts`; the error is 1.2% at 1 a week).
 */
export const ABTIM_MIN = 0.5;
/** `ABTIM` when no PR was closed without merging in the training weeks (the value is unused: `ABSHR` is 0 then). */
export const ABTIM_NEUTRAL = 1;
const WEEK_HOURS = 168;

/** Closures without merge in the training weeks, for all PRs or for one side (agent or human). */
export interface AbandonSide {
  /** PRs closed in the training weeks, merged or not. */
  readonly closed: number;
  /** PRs closed in the training weeks without a merge. */
  readonly closedUnmerged: number;
  /** `closedUnmerged / closed`, or null when no PR closed. */
  readonly share: number | null;
  /** Median weeks from creation to close of the PRs closed unmerged, as measured (before the `ABTIM_MIN` floor); null when none. */
  readonly medianCloseWeeks: number | null;
}

export interface Abandonment {
  readonly all: AbandonSide;
  readonly agent: AbandonSide;
  readonly human: AbandonSide;
}

export interface Measured {
  readonly ARRATE: number;
  readonly AGSHR: number;
  readonly REVIEWERS: number;
  readonly DEFH: number;
  readonly AGSIZE: number;
  readonly AGREV: number;
  readonly AGDEF: number;
  /** Share of the PRs closed in the training weeks that closed without merging. 0 when none closed. */
  readonly ABSHR: number;
  /** Median weeks from creation to close of those PRs, at least ABTIM_MIN; ABTIM_NEUTRAL when there are none. */
  readonly ABTIM: number;
  /** The same measure for all, agent and human PRs (written to the Calibration_File). */
  readonly abandonment: Abandonment;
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

function abandonSide(
  series: TrainingView['series'],
  pick: (week: TrainingView['series'][number]) => number,
  mergedOf: (week: TrainingView['series'][number]) => number,
  closeHours: readonly number[],
): AbandonSide {
  const closedUnmerged = sum(series.map(pick));
  const closed = closedUnmerged + sum(series.map(mergedOf));
  const medianHours = median(closeHours);
  return {
    closed,
    closedUnmerged,
    share: closed === 0 ? null : closedUnmerged / closed,
    medianCloseWeeks: medianHours === null ? null : medianHours / WEEK_HOURS,
  };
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

  // PRs closed without a merge in the training weeks (the view hides closes at or after the split), and how long they took.
  const unmerged = view.records.filter(
    (record) => record.mergedAt === null && record.closedAt !== null && Date.parse(record.closedAt) >= windowStartMs,
  );
  const closeHours = (records: readonly ClassifiedPr[]): number[] =>
    records.map((record) => (Date.parse(record.closedAt ?? record.createdAt) - Date.parse(record.createdAt)) / HOUR_MS);
  const abandonment: Abandonment = {
    all: abandonSide(series, (w) => w.closedUnmerged.all, (w) => w.merged.all, closeHours(unmerged)),
    agent: abandonSide(series, (w) => w.closedUnmerged.agent, (w) => w.merged.agent, closeHours(unmerged.filter((r) => r.isAgent))),
    human: abandonSide(series, (w) => w.closedUnmerged.human, (w) => w.merged.human, closeHours(unmerged.filter((r) => !r.isAgent))),
  };
  const ABTIM =
    abandonment.all.medianCloseWeeks === null ? ABTIM_NEUTRAL : Math.max(abandonment.all.medianCloseWeeks, ABTIM_MIN);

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
    ABSHR: abandonment.all.share ?? 0,
    ABTIM,
    abandonment,
    agentPrs: openedAgent,
  };
}

/**
 * The PRs open at `atMs`: created before it and neither merged nor closed before it. Those with no first review
 * before `atMs` are waiting for review (`BKLG0`); the others are in review (`REV0`). The view already hides
 * everything that happened after the split, so a state at the split is exactly what was known then.
 */
export function observeOpenState(view: TrainingView, atMs: number): OpenState {
  return splitOpenState(view, atMs, Number.POSITIVE_INFINITY).fresh;
}

/** Share of merged PRs that merge within the stale cutoff: the cutoff is this percentile of the time to merge. */
export const STALE_PERCENTILE = 0.95;

/**
 * Open PRs older than the stale cutoff at the moment the start state is taken. They stay in the Calibration_File as a
 * count, so the twin says what it left out, but they are not counted in `BKLG0` or `REV0`.
 */
export interface StaleOpenPrs {
  /** The percentile of the time to merge that sets the cutoff. */
  readonly percentile: number;
  /** The cutoff in weeks: that percentile of the weeks from creation to merge of the PRs merged in the training weeks. */
  readonly cutoffWeeks: number;
  /** PRs open at the start state's moment, all ages. */
  readonly openPrs: number;
  /** Open PRs older than the cutoff, with and without a first review. */
  readonly stale: number;
  readonly staleWaiting: number;
  readonly staleInReview: number;
}

/**
 * The cutoff of a stale open PR, in weeks: the 95th percentile (nearest rank) of the weeks from creation to merge of the
 * PRs merged in the view. It reads the training view only, so it never sees a merge from the holdout weeks. Null when no
 * PR merged in the view. A PR created in training and merged only after the split counts as unmerged in the view, so the cutoff is
 * measured on the PRs that merged inside training and can be a little low; that errs on the side of not reading the holdout.
 */
export function staleCutoffWeeks(view: TrainingView): number | null {
  const weeks = view.records
    .filter((record) => record.mergedAt !== null)
    .map((record) => (Date.parse(record.mergedAt ?? record.createdAt) - Date.parse(record.createdAt)) / (WEEK_HOURS * HOUR_MS))
    .sort((a, b) => a - b);
  if (weeks.length === 0) return null;
  const rank = Math.max(1, Math.ceil(STALE_PERCENTILE * weeks.length));
  return weeks[rank - 1] ?? null;
}

/**
 * The open PRs at `atMs`, split into the start state (PRs no older than `maxAgeWeeks`) and the stale ones. A PR as old as
 * the cutoff counts as fresh; only a PR strictly older is stale. With an infinite cutoff nothing is stale.
 */
export function splitOpenState(
  view: TrainingView,
  atMs: number,
  maxAgeWeeks: number,
): { readonly fresh: OpenState; readonly staleWaiting: number; readonly staleInReview: number } {
  const maxAgeMs = maxAgeWeeks * WEEK_HOURS * HOUR_MS;
  let waiting = 0;
  let inReview = 0;
  let staleWaiting = 0;
  let staleInReview = 0;
  for (const record of view.records) {
    if (Date.parse(record.createdAt) >= atMs) continue;
    if (record.mergedAt !== null && Date.parse(record.mergedAt) < atMs) continue;
    if (record.closedAt !== null && Date.parse(record.closedAt) < atMs) continue;
    const reviewed = record.firstReviewAt !== null && Date.parse(record.firstReviewAt) < atMs;
    if (atMs - Date.parse(record.createdAt) > maxAgeMs) {
      if (reviewed) staleInReview += 1;
      else staleWaiting += 1;
    } else if (reviewed) inReview += 1;
    else waiting += 1;
  }
  return { fresh: { BKLG0: waiting, REV0: inReview }, staleWaiting, staleInReview };
}

/**
 * The twin's start state at `atMs`: the open PRs no older than the stale cutoff, and what was left out. The cutoff comes
 * from the training view; when no PR merged there, nothing is called stale.
 */
export function startStateWithoutStale(
  view: TrainingView,
  cutoffWeeks: number | null,
  atMs: number,
): { readonly state: OpenState; readonly stale: StaleOpenPrs | null } {
  if (cutoffWeeks === null) return { state: observeOpenState(view, atMs), stale: null };
  const split = splitOpenState(view, atMs, cutoffWeeks);
  const stale = split.staleWaiting + split.staleInReview;
  return {
    state: split.fresh,
    stale: {
      percentile: STALE_PERCENTILE,
      cutoffWeeks,
      openPrs: split.fresh.BKLG0 + split.fresh.REV0 + stale,
      stale,
      staleWaiting: split.staleWaiting,
      staleInReview: split.staleInReview,
    },
  };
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
