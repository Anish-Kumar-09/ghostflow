import type { RunResult } from '@reality-twin/engine';
import { fixed1 } from '../format.ts';
import { readAt, readWeekMean } from '../twin/read-run.ts';
import { DEFAULT_WEEKS, PIPELINE_LAST_WEEK } from '../twin/run-scenario.ts';

export interface SparklineProps {
  readonly baseline: RunResult;
  readonly scenario: RunResult;
  readonly variable: string;
  /** A rate is the mean of each week (weeks 0 to 12); a Level or an auxiliary is read at each whole week (weeks 0 to 13). */
  readonly rate?: boolean;
  /** Draw the scenario line in the ghost colour. */
  readonly ghost?: boolean;
  readonly unit?: string;
}

const WIDTH = 70;
const HEIGHT = 18;

/** The series of one run over the weeks, as the engine computed it. */
export function weeklySeries(run: RunResult, variable: string, rate: boolean): number[] {
  const last = rate ? PIPELINE_LAST_WEEK : DEFAULT_WEEKS;
  return Array.from({ length: last + 1 }, (_, week) => (rate ? readWeekMean(run, variable, week) : readAt(run, variable, week)));
}

/**
 * A line of both runs over the weeks, the baseline dashed and the scenario solid, on one scale. The picture has a text
 * alternative that holds the first and the last value of each run.
 */
export function Sparkline({ baseline, scenario, variable, rate = false, ghost = false, unit = '' }: SparklineProps) {
  const base = weeklySeries(baseline, variable, rate);
  const scen = weeklySeries(scenario, variable, rate);
  const all = [...base, ...scen];
  const min = Math.min(...all);
  const max = Math.max(...all);
  const span = max - min || 1;
  const x = (index: number, length: number) => ((index / (length - 1)) * (WIDTH - 2) + 1).toFixed(1);
  const y = (value: number) => (HEIGHT - 2 - ((value - min) / span) * (HEIGHT - 4) + 1).toFixed(1);
  const path = (values: readonly number[]) => values.map((value, index) => `${index === 0 ? 'M' : 'L'}${x(index, values.length)} ${y(value)}`).join('');
  const last = rate ? PIPELINE_LAST_WEEK : DEFAULT_WEEKS;
  const first = (values: readonly number[]) => fixed1(values[0] ?? Number.NaN);
  const end = (values: readonly number[]) => fixed1(values[values.length - 1] ?? Number.NaN);
  const text = `${variable}${unit === '' ? '' : ` in ${unit}`}, weeks 0 to ${last}: baseline ${first(base)} to ${end(base)}, scenario ${first(scen)} to ${end(scen)}`;
  return (
    <svg className="sparkline" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width={WIDTH} height={HEIGHT} role="img" aria-label={text}>
      <path d={path(base)} className="spark-base" />
      <path d={path(scen)} className={ghost ? 'spark-scen ghosty' : 'spark-scen'} />
    </svg>
  );
}
