import type { RunResult } from '@reality-twin/engine';
import { fixed1 } from '../format.ts';
import { readAt, readWeekMean } from '../twin/read-run.ts';

export interface FigureProps {
  readonly label: string;
  readonly result: RunResult;
  readonly variable: string;
  readonly week: number;
  readonly unit: string;
  /** `at` reads the value at the start of the week (a stock); `mean` averages the week's steps (a flow). Default `at`. */
  readonly basis?: 'at' | 'mean';
}

/** What a reader sees on hover or focus, and what a screen reader hears: the whole trace of one number. */
export function traceOf(result: RunResult, variable: string, week: number, basis: 'at' | 'mean'): string {
  const where = basis === 'mean' ? `mean over week ${week}` : `at the start of week ${week}`;
  return `Run ${result.runId} · ${variable} · ${where}`;
}

/**
 * One model number: its label, the engine value, and its unit. Its source is quiet: the value can be focused, and its
 * tooltip and its text for a screen reader give the full Run_ID, the variable and the week. The panel that holds the
 * figures shows the run once.
 */
export function Figure({ label, result, variable, week, unit, basis = 'at' }: FigureProps) {
  const value = basis === 'mean' ? readWeekMean(result, variable, week) : readAt(result, variable, week);
  const trace = traceOf(result, variable, week, basis);
  return (
    <div className="figure" data-variable={variable} data-run-id={result.runId} data-week={week} data-basis={basis}>
      <span className="figure-label">{label}</span>
      <span className="figure-value" tabIndex={0} title={trace}>
        {fixed1(value)}
        <span className="unit"> {unit}</span>
        <span className="visually-hidden"> ({trace})</span>
      </span>
    </div>
  );
}
