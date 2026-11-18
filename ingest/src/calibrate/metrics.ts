import type { RunResult } from '@reality-twin/engine';

/** A mean absolute percentage error, with how many weeks it used. A week whose actual value is 0 is left out (criterion 4.4). */
export interface Mape {
  /** Null when every actual value was 0, so no week could be used. */
  readonly mape: number | null;
  readonly weeksUsed: number;
  readonly weeksSkipped: number;
}

export function mape(actual: readonly number[], predicted: readonly number[]): Mape {
  if (actual.length !== predicted.length) {
    throw new Error(`Expected the same number of actual and predicted weeks, but found ${actual.length} and ${predicted.length}.`);
  }
  let total = 0;
  let used = 0;
  actual.forEach((value, week) => {
    if (value === 0) return;
    total += Math.abs(value - (predicted[week] ?? Number.NaN)) / Math.abs(value);
    used += 1;
  });
  return { mape: used === 0 ? null : total / used, weeksUsed: used, weeksSkipped: actual.length - used };
}

/** The weekly values of a model run that the data can be compared with. */
export interface WeeklyOutputs {
  /** PRs merged in each week: the growth of the `MERGED` Level from the start to the end of the week. */
  readonly merges: readonly number[];
  /** Open PRs at the end of each week: `BACKLOG + REVIEW` at that moment. */
  readonly wip: readonly number[];
}

function level(result: RunResult, name: string): readonly number[] {
  const found = result.variables.find((variable) => variable.name === name);
  if (found === undefined) throw new Error(`Expected the run to have the variable ${name}.`);
  return found.values;
}

/** Reads `weeks` weekly values from a run of at least `weeks` weeks. Week w ends at TIME w + 1. */
export function weeklyOutputs(result: RunResult, weeks: number): WeeklyOutputs {
  const { dt } = result.settings;
  const merged = level(result, 'MERGED');
  const backlog = level(result, 'BACKLOG');
  const review = level(result, 'REVIEW');
  const step = (time: number): number => Math.round(time / dt);
  const merges: number[] = [];
  const wip: number[] = [];
  for (let week = 0; week < weeks; week += 1) {
    const from = merged[step(week)];
    const to = merged[step(week + 1)];
    const b = backlog[step(week + 1)];
    const r = review[step(week + 1)];
    if (from === undefined || to === undefined || b === undefined || r === undefined) {
      throw new Error(`Expected a run of at least ${weeks} weeks, but week ${week} is missing.`);
    }
    merges.push(to - from);
    wip.push(b + r);
  }
  return { merges, wip };
}

/** The error of one forecast against one set of actual weeks. */
export interface ErrorReport {
  readonly mergesMape: number | null;
  readonly wipMape: number | null;
  readonly mergesWeeksUsed: number;
  readonly wipWeeksUsed: number;
  readonly weeks: number;
}

export function errorReport(
  actual: { readonly merges: readonly number[]; readonly wip: readonly number[] },
  predicted: WeeklyOutputs,
): ErrorReport {
  const merges = mape(actual.merges, predicted.merges);
  const wip = mape(actual.wip, predicted.wip);
  return {
    mergesMape: merges.mape,
    wipMape: wip.mape,
    mergesWeeksUsed: merges.weeksUsed,
    wipWeeksUsed: wip.weeksUsed,
    weeks: actual.merges.length,
  };
}

/** The fit loss: the mean of the two MAPEs. A MAPE that no week could give counts as 0 (nothing to fit on). */
export function fitLoss(report: Pick<ErrorReport, 'mergesMape' | 'wipMape'>): number {
  return 0.5 * (report.mergesMape ?? 0) + 0.5 * (report.wipMape ?? 0);
}
