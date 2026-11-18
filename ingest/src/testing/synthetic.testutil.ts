import type { ClassifiedPr } from '../classify.ts';
import { runDelivery } from '../model/delivery.ts';
import type { CountSplit, MedianSplit, WeekEntry } from '../series.ts';
import type { Snapshot } from '../snapshot.ts';
import { WEEKS } from '../weeks.ts';
import { HAND_AS_OF, HAND_WINDOW_START, at } from './hand-records.testutil.ts';

/** The constants that made a synthetic Snapshot. The calibration must recover the three it fits. */
export interface SyntheticTruth {
  readonly REVRATE: number;
  readonly REVDLY: number;
  readonly REWTIM: number;
  readonly REVIEWERS: number;
  readonly DEFH: number;
  /** New_Work per week, weeks 0 to 38. */
  readonly arrivals: readonly number[];
}

const human = (n: number): CountSplit => ({ all: n, agent: 0, human: n });
export { human as humanCount };

/** A copy of the Snapshot with each week's entry changed by `patch` (return an empty object to keep a week). */
export function withWeeks(snapshot: Snapshot, patch: (entry: WeekEntry) => Partial<WeekEntry>): Snapshot {
  return { ...snapshot, series: snapshot.series.map((entry) => ({ ...entry, ...patch(entry) })) };
}
const noMedian: MedianSplit = { all: null, agent: null, human: null };

function record(number: number, author: string, created: string, extra: Partial<ClassifiedPr>): ClassifiedPr {
  return {
    number,
    createdAt: created,
    mergedAt: null,
    closedAt: null,
    firstReviewAt: null,
    additions: 10,
    deletions: 0,
    changedFiles: 1,
    authorLogin: author,
    authorType: 'User',
    labels: [],
    footerMatch: false,
    refs: [],
    titleHash: `t${number}`,
    revertsTitleHash: null,
    isAgent: false,
    reworkOf: null,
    ...extra,
  };
}

/**
 * A Snapshot whose weekly series come from a run of `delivery.dyn` with known constants (human PRs only). The run
 * starts in balance (full backlog, review and rework delay at their steady values), takes `arrivals` as New_Work, and
 * its weekly merges, open WIP and rework arrivals become the series. The records hold only what the measurements read:
 * the open PRs at the start of the Window, and `REVIEWERS` distinct authors of merged PRs. The series is not rebuilt
 * from the records, so this Snapshot is for calibration tests, not for the series builder.
 */
export function syntheticSnapshot(truth: SyntheticTruth, repo = 'o/synthetic'): Snapshot {
  const BKLG0 = 5;
  const REV0 = Math.round(Math.min(truth.REVIEWERS * truth.REVRATE, truth.arrivals[0] ?? 0) * truth.REVDLY);
  const generate = (GHOST0: number) =>
    runDelivery({
      arrivals: truth.arrivals,
      length: WEEKS,
      prtper: 0,
      pltper: 0,
      overrides: {
        AGSHR: 0,
        ABSHR: 0,
        REVIEWERS: truth.REVIEWERS,
        REVRATE: truth.REVRATE,
        REVDLY: truth.REVDLY,
        REWTIM: truth.REWTIM,
        DEFH: truth.DEFH,
        BKLG0,
        REV0,
        GHOST0,
        USEARR: 1,
      },
    });
  // The calibration measures DEFH as rework PRs over merged PRs of the 26 training weeks, and GHOST0 as the rework rate
  // of the first 4 weeks times REWTIM. A lagged rework flow makes the first a little too small, so the weekly rework
  // series is scaled until the measured ratio is exactly DEFH, and GHOST0 is iterated until it equals the one the scaled
  // series gives. Then the data carry no bias that the search could mistake for a different REWTIM.
  const TRAIN_WEEKS = 26;
  const measureFrom = (run: ReturnType<typeof generate>): { scale: number; rate: number } => {
    if (!run.ok) throw new Error(`synthetic run failed: ${JSON.stringify(run.error)}`);
    const runDt = run.result.settings.dt;
    const per = Math.round(1 / runDt);
    const flow = run.result.variables.find((v) => v.name === 'REWK')?.values ?? [];
    const mergedLevel = run.result.variables.find((v) => v.name === 'MERGED')?.values ?? [];
    const weekly = (week: number): number => {
      let total = 0;
      for (let k = week * per; k < (week + 1) * per; k += 1) total += (flow[k] ?? 0) * runDt;
      return total;
    };
    let rework = 0;
    for (let w = 0; w < TRAIN_WEEKS; w += 1) rework += weekly(w);
    const merges = (mergedLevel[TRAIN_WEEKS * per] ?? 0) - (mergedLevel[0] ?? 0);
    const factor = rework === 0 ? 1 : (truth.DEFH * merges) / rework;
    const firstFour = (weekly(0) + weekly(1) + weekly(2) + weekly(3)) / 4;
    return { scale: factor, rate: factor * firstFour };
  };
  let GHOST0 = 0;
  let scale = 1;
  for (let i = 0; i < 60; i += 1) {
    const measured = measureFrom(generate(GHOST0));
    scale = measured.scale;
    GHOST0 = measured.rate * truth.REWTIM;
  }
  const outcome = generate(GHOST0);
  if (!outcome.ok) throw new Error(`synthetic run failed: ${JSON.stringify(outcome.error)}`);
  const { result } = outcome;
  const dt = result.settings.dt;
  const values = (name: string): readonly number[] => result.variables.find((v) => v.name === name)?.values ?? [];
  const merged = values('MERGED');
  const backlog = values('BACKLOG');
  const review = values('REVIEW');
  const rework = values('REWK');
  const stepsPerWeek = Math.round(1 / dt);

  const series: WeekEntry[] = [];
  for (let week = 0; week < WEEKS; week += 1) {
    const from = week * stepsPerWeek;
    const to = (week + 1) * stepsPerWeek;
    let reworkArrivals = 0;
    for (let k = from; k < to; k += 1) reworkArrivals += (rework[k] ?? 0) * dt;
    const newWork = truth.arrivals[week] ?? 0;
    series.push({
      week,
      opened: human(newWork + reworkArrivals * scale),
      newWork: human(newWork),
      merged: human((merged[to] ?? 0) - (merged[from] ?? 0)),
      closedUnmerged: human(0),
      openAtEnd: human((backlog[to] ?? 0) + (review[to] ?? 0)),
      reworkOpened: human(reworkArrivals * scale),
      medianFirstReviewHours: noMedian,
      medianMergeHours: noMedian,
      medianCloseHours: noMedian,
      medianSize: noMedian,
      agentShare: 0,
    });
  }

  const records: ClassifiedPr[] = [];
  let number = 1;
  for (let i = 0; i < BKLG0; i += 1) records.push(record(number++, `lead${i}`, at(-1, 0), {}));
  for (let i = 0; i < REV0; i += 1) records.push(record(number++, `lead${i}`, at(-1, 0), { firstReviewAt: at(-1, 1) }));
  for (let i = 0; i < truth.REVIEWERS; i += 1) {
    records.push(record(number++, `dev${i}`, at(0, 0), { mergedAt: at(0, 1), closedAt: at(0, 1) }));
  }
  records.sort((a, b) => a.number - b.number);

  return {
    repo,
    asOf: HAND_AS_OF,
    windowStart: HAND_WINDOW_START,
    weeks: WEEKS,
    agentAccounts: [],
    agentFooters: [],
    agentPrCount: 0,
    agentPrCountIsLowerBound: true,
    records,
    series,
  };
}

/** Square-wave arrivals with a small ripple: 6 to 8 PRs a week with a burst of 24 every sixth week, against a review capacity near 14: the queue builds in a burst week and drains in the next, and the rework that follows each burst comes back a rework time later. From week 24 on the value stays flat, so the 26-week training table padded with its last value is the same as the full table. */
export function burstyArrivals(): number[] {
  return Array.from({ length: WEEKS }, (_, w) => {
    const v = Math.min(w, 24);
    return 6 + (v % 6 === 2 ? 18 : 0) + (v % 3);
  });
}
