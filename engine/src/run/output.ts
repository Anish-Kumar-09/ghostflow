import type { CheckedModel } from '../check/checked-model.ts';
import type { ResolvedOptions } from './options.ts';
import type { PlotData, PlotGroupData, PrintData } from './types.ts';

/**
 * Print data and plot data of a Run_Result (requirements 10.7 and 10.8). Every TIME and every
 * value is copied from the recorded series of the run, never recomputed.
 */

/** The TIME of every Step and the recorded values of every Variable by Name. */
export interface RecordedRun {
  readonly time: readonly number[];
  readonly series: ReadonlyMap<string, readonly number[]>;
}

function seriesOf(recorded: RecordedRun, name: string): readonly number[] {
  const values = recorded.series.get(name);
  if (values === undefined) throw new Error(`The Checked_Model names '${name}', but the run recorded no series for it.`);
  return values;
}

function at(values: readonly number[], step: number): number {
  const value = values[step];
  if (value === undefined) throw new Error(`The run recorded no value at Step ${step}.`);
  return value;
}

/**
 * The Print_Steps or Plot_Steps of an interval of `interval` steps: Step 0 and every whole
 * multiple of the interval up to `last`. An interval of 0 steps (a period that is positive
 * but rounds to 0 steps) has only Step 0, so the loop always ends.
 */
function periodicSteps(interval: number, last: number): number[] {
  const steps = [0];
  if (interval > 0) {
    for (let k = interval; k <= last; k += interval) steps.push(k);
  }
  return steps;
}

/** The print data: the PRINT Names in PRINT order, and no rows when PRTPER is 0 (requirement 10.7). */
export function printDataOf(model: CheckedModel, options: ResolvedOptions, recorded: RecordedRun): PrintData {
  const columns = model.printNames.map((name) => seriesOf(recorded, name));
  const steps = options.settings.prtper > 0 ? periodicSteps(options.printInterval, options.steps) : [];
  return {
    names: [...model.printNames],
    rows: steps.map((k) => ({ time: at(recorded.time, k), values: columns.map((column) => at(column, k)) })),
  };
}

/** The five scale values of a group, written as requirement 10.8 writes them. */
function scaleValues(low: number, high: number): readonly [number, number, number, number, number] {
  return [low, low + (high - low) / 4, low + 2 * (high - low) / 4, low + 3 * (high - low) / 4, high];
}

export interface Limits {
  readonly low: number;
  readonly high: number;
}

/** The smallest and the largest of the plotted values of one Scale_Group. */
function rangeOf(columns: readonly (readonly number[])[]): { readonly min: number; readonly max: number } {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const column of columns) {
    for (const value of column) {
      if (value < min) min = value;
      if (value > max) max = value;
    }
  }
  return { min, max };
}

/** The candidates of one decade e, in increasing order: d = M × 10^E for (M, E) = (1, e), (2, e), (25, e - 1) and (5, e). */
const CANDIDATES: readonly (readonly [number, number])[] = [
  [1, 0],
  [2, 0],
  [25, -1],
  [5, 0],
];

/**
 * How many decades above the start the search tries. Any d of at least (max - min) / 3
 * succeeds, and that is within three decades of the start. A search that would go further
 * has met arithmetic that the argument does not cover, so it stops and gives the plotted
 * extremes, which makes the loop end for every input.
 */
const LAST_DECADE = 4;

/**
 * The limits for the candidate d = m × 10^exponent, or null when d does not reach `max`.
 * near(n) is the double nearest to n × d: the integer n × m is exact in a BigInt and the
 * conversion of the decimal text `<n × m>e<exponent>` to a Number rounds correctly, so
 * n × d is never rounded before it is converted. n is the largest integer with near(n) at
 * most `min`; it starts at the floor of min / d, which is a few units off at most.
 */
function limitsFor(min: number, max: number, m: number, exponent: number): Limits | null {
  const multiplier = BigInt(m);
  const near = (n: bigint): number => Number(`${n * multiplier}e${exponent}`);
  const guess = Math.floor(min / Number(`${m}e${exponent}`));
  if (!Number.isFinite(guess)) return null; // d is below the smallest positive double, or above the largest
  let n = BigInt(guess);
  while (near(n + 1n) <= min) n += 1n;
  while (near(n) > min) n -= 1n;
  const high = near(n + 4n);
  return high >= max ? { low: near(n), high } : null;
}

/** The search of requirement 10.9 for the extremes `min` and `max` of the plotted values. */
function searchLimits(min: number, max: number): Limits {
  const smallest = (max - min) / 4; // the least d for which 4d covers the range
  if (!(smallest > 0) || !Number.isFinite(smallest)) return { low: min, high: max }; // not finite, or too small to divide
  const first = Math.floor(Math.log10(smallest)) - 1; // a decade below the smallest possible answer
  for (let decade = first; decade <= first + LAST_DECADE; decade += 1) {
    for (const [m, shift] of CANDIDATES) {
      const found = limitsFor(min, max, m, decade + shift);
      if (found !== null) return found;
    }
  }
  return { low: min, high: max };
}

/**
 * The LOW and HIGH of a Scale_Group that gives none (requirement 10.9), for the smallest
 * and the largest plotted value. When they are one value v, the plotted values are taken
 * to be v - R / 2 and v + R / 2 with R = max(1, abs(v)).
 */
export function autoScale(min: number, max: number): Limits {
  if (min !== max) return searchLimits(min, max);
  const spread = Math.max(1, Math.abs(min));
  return searchLimits(min - spread / 2, max + spread / 2);
}

function autoScaleOf(columns: readonly (readonly number[])[]): Limits {
  const { min, max } = rangeOf(columns);
  return autoScale(min, max);
}

/** The plot data: empty when PLTPER is 0, as DYNAMO plotted nothing then (requirement 10.8). */
export function plotDataOf(model: CheckedModel, options: ResolvedOptions, recorded: RecordedRun): PlotData {
  if (!(options.settings.pltper > 0)) return { times: [], plots: [] };
  const steps = periodicSteps(options.plotInterval, options.steps);
  return {
    times: steps.map((k) => at(recorded.time, k)),
    plots: model.plots.map((plot) => ({
      groups: plot.groups.map((group): PlotGroupData => {
        const series = group.entries.map((entry) => {
          const column = seriesOf(recorded, entry.name);
          return { name: entry.name, symbol: entry.symbol, values: steps.map((k) => at(column, k)) };
        });
        const { low, high } = group.scale ?? autoScaleOf(series.map((entry) => entry.values));
        return { low, high, scale: scaleValues(low, high), series };
      }),
    })),
  };
}
