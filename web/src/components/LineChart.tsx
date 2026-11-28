import { useId, useState } from 'react';
import type { RunResult } from '@reality-twin/engine';
import { fixed1 } from '../format.ts';
import { readAt } from '../twin/read-run.ts';
import { RunTag } from './SourceTag.tsx';

export interface LineChartProps {
  readonly title: string;
  readonly variable: string;
  readonly unit: string;
  readonly baseline: RunResult;
  readonly scenario: RunResult;
  readonly weeks: number;
  /** The drawing space; the picture scales to the width of its box. Default 420 by 250. */
  readonly size?: { readonly width: number; readonly height: number };
  /**
   * Draws weeks 1 to weeks and not week 0, with a note and a button that brings week 0 back. For an output whose value at the
   * first step is the start state settling and not a week of the process (merges per week, see the note).
   */
  readonly hideWeekZero?: boolean;
}

const DEFAULT_SIZE = { width: 420, height: 250 };
const MARGIN = { left: 46, right: 14, top: 14, bottom: 36 };
const X_TICKS = [0, 4, 8, 13];

/** A round upper limit for an axis: 1, 2, 2.5, 5 or 10 times a power of ten that is not below `max`. */
export function niceMax(max: number): number {
  if (!(max > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(max));
  for (const step of [1, 2, 4, 6, 8, 10]) if (step * power >= max) return step * power;
  return 10 * power;
}

/** The values at whole weeks from to weeks; the array index is the week minus from. */
function series(result: RunResult, variable: string, from: number, weeks: number): number[] {
  return Array.from({ length: weeks - from + 1 }, (_, index) => readAt(result, variable, from + index));
}

/**
 * One output over weeks 0 to `weeks` for the Baseline (dashed, light) and the Scenario (solid, accent), drawn as plain SVG
 * from the values the engine returned at whole weeks. A table of the plotted values follows for a screen reader. The two
 * series differ by line style and marker as well as colour.
 */
export function LineChart({ title, variable, unit, baseline, scenario, weeks, size = DEFAULT_SIZE, hideWeekZero = false }: LineChartProps) {
  const WIDTH = size.width;
  const HEIGHT = size.height;
  const id = useId();
  const [showZero, setShowZero] = useState(false);
  const canHide = hideWeekZero && weeks > 1;
  const first = canHide && !showZero ? 1 : 0;
  const base = series(baseline, variable, first, weeks);
  const scen = series(scenario, variable, first, weeks);
  const top = niceMax(Math.max(...base, ...scen));
  const plotW = WIDTH - MARGIN.left - MARGIN.right;
  const plotH = HEIGHT - MARGIN.top - MARGIN.bottom;
  const x = (week: number) => MARGIN.left + ((week - first) / (weeks - first)) * plotW;
  const y = (value: number) => MARGIN.top + plotH - (value / top) * plotH;
  const path = (values: readonly number[]) => values.map((value, index) => `${index === 0 ? 'M' : 'L'}${x(first + index).toFixed(1)},${y(value).toFixed(1)}`).join(' ');
  const xTicks = (first === 0 ? X_TICKS : [first, ...X_TICKS.filter((week) => week > first)]).filter((week) => week <= weeks);
  const yTicks = [0, 1, 2, 3, 4].map((index) => (top * index) / 4);
  const tickText = (value: number) => (top >= 10 ? String(Math.round(value)) : top >= 2 ? fixed1(value) : value.toFixed(2));

  return (
    <figure className="chart">
      <figcaption>
        <h3>{title}</h3>
        <p className="small muted">
          {unit}, by week {first} to {weeks}
        </p>
      </figcaption>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-labelledby={`${id}-t ${id}-d`} className="chart-svg">
        <title id={`${id}-t`}>{title}</title>
        <desc id={`${id}-d`}>
          Line chart of {title.toLowerCase()} in {unit} for weeks {first} to {weeks}. Baseline dashed, scenario solid. The values are in the table below the chart.
        </desc>
        {yTicks.map((value) => (
          <g key={value}>
            <line x1={MARGIN.left} x2={WIDTH - MARGIN.right} y1={y(value)} y2={y(value)} className="grid" />
            <text x={MARGIN.left - 8} y={y(value) + 4} textAnchor="end" className="axis-text">
              {tickText(value)}
            </text>
          </g>
        ))}
        {xTicks.map((week) => (
          <text key={week} x={x(week)} y={HEIGHT - 12} textAnchor="middle" className="axis-text">
            {week}
          </text>
        ))}
        <text x={MARGIN.left + plotW / 2} y={HEIGHT - 0.5} textAnchor="middle" className="axis-text">
          week
        </text>
        <path d={path(base)} className="series baseline" />
        <path d={path(scen)} className="series scenario" />
        {base.map((value, index) => (
          <circle key={`b${index}`} cx={x(first + index)} cy={y(value)} r={3} className="dot baseline" />
        ))}
        {scen.map((value, index) => (
          <circle key={`s${index}`} cx={x(first + index)} cy={y(value)} r={3} className="dot scenario" />
        ))}
      </svg>
      {canHide ? (
        <p className="small muted week-zero-note">
          {showZero
            ? 'Week 0 is drawn. It is the first step from the start state, not a week of merging. '
            : `Week 0 is left out: it is the model's first step from the start state, not a week of merging (baseline ${fixed1(readAt(baseline, variable, 0))} at week 0, ${fixed1(readAt(baseline, variable, 1))} at week 1). `}
          <button type="button" className="link-button" aria-pressed={showZero} onClick={() => setShowZero((shown) => !shown)}>
            {showZero ? 'Hide week 0' : 'Show week 0'}
          </button>
        </p>
      ) : null}
      <ul className="legend">
        <li>
          <svg width="34" height="10" aria-hidden="true">
            <line x1="1" x2="33" y1="5" y2="5" className="series baseline" />
          </svg>
          Baseline <RunTag runId={baseline.runId} />
        </li>
        <li>
          <svg width="34" height="10" aria-hidden="true">
            <line x1="1" x2="33" y1="5" y2="5" className="series scenario" />
          </svg>
          Scenario <RunTag runId={scenario.runId} />
        </li>
      </ul>
      <details className="chart-table">
        <summary>Table of the plotted values</summary>
        <div className="table-scroll" tabIndex={0} role="region" aria-label={`Plotted values of ${title}`}>
          <table className="table">
            <caption className="visually-hidden">
              {title} ({unit}) by week, from the baseline and the scenario runs
            </caption>
            <thead>
              <tr>
                <th scope="col">Week</th>
                <th scope="col">Baseline</th>
                <th scope="col">Scenario</th>
              </tr>
            </thead>
            <tbody>
              {base.map((value, index) => (
                <tr key={first + index}>
                  <th scope="row">{first + index}</th>
                  <td>{fixed1(value)}</td>
                  <td>{fixed1(scen[index] ?? Number.NaN)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
