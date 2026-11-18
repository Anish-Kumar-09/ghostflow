import { useId } from 'react';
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
}

const WIDTH = 420;
const HEIGHT = 250;
const MARGIN = { left: 46, right: 14, top: 14, bottom: 36 };
const X_TICKS = [0, 4, 8, 13];

/** A round upper limit for an axis: 1, 2, 2.5, 5 or 10 times a power of ten that is not below `max`. */
export function niceMax(max: number): number {
  if (!(max > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(max));
  for (const step of [1, 2, 4, 6, 8, 10]) if (step * power >= max) return step * power;
  return 10 * power;
}

function series(result: RunResult, variable: string, weeks: number): number[] {
  return Array.from({ length: weeks + 1 }, (_, week) => readAt(result, variable, week));
}

/**
 * One output over weeks 0 to `weeks` for the Baseline (dashed, light) and the Scenario (solid, accent), drawn as plain SVG
 * from the values the engine returned at whole weeks. A table of the plotted values follows for a screen reader. The two
 * series differ by line style and marker as well as colour.
 */
export function LineChart({ title, variable, unit, baseline, scenario, weeks }: LineChartProps) {
  const id = useId();
  const base = series(baseline, variable, weeks);
  const scen = series(scenario, variable, weeks);
  const top = niceMax(Math.max(...base, ...scen));
  const plotW = WIDTH - MARGIN.left - MARGIN.right;
  const plotH = HEIGHT - MARGIN.top - MARGIN.bottom;
  const x = (week: number) => MARGIN.left + (week / weeks) * plotW;
  const y = (value: number) => MARGIN.top + plotH - (value / top) * plotH;
  const path = (values: readonly number[]) => values.map((value, week) => `${week === 0 ? 'M' : 'L'}${x(week).toFixed(1)},${y(value).toFixed(1)}`).join(' ');
  const yTicks = [0, 1, 2, 3, 4].map((index) => (top * index) / 4);
  const tickText = (value: number) => (top >= 10 ? String(Math.round(value)) : top >= 2 ? fixed1(value) : value.toFixed(2));

  return (
    <figure className="chart">
      <figcaption>
        <h3>{title}</h3>
        <p className="small muted">{unit}, by week 0 to {weeks}</p>
      </figcaption>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-labelledby={`${id}-t ${id}-d`} className="chart-svg">
        <title id={`${id}-t`}>{title}</title>
        <desc id={`${id}-d`}>
          Line chart of {title.toLowerCase()} in {unit} for weeks 0 to {weeks}. Baseline dashed, scenario solid. The values are in the table below the chart.
        </desc>
        {yTicks.map((value) => (
          <g key={value}>
            <line x1={MARGIN.left} x2={WIDTH - MARGIN.right} y1={y(value)} y2={y(value)} className="grid" />
            <text x={MARGIN.left - 8} y={y(value) + 4} textAnchor="end" className="axis-text">
              {tickText(value)}
            </text>
          </g>
        ))}
        {X_TICKS.filter((week) => week <= weeks).map((week) => (
          <text key={week} x={x(week)} y={HEIGHT - 12} textAnchor="middle" className="axis-text">
            {week}
          </text>
        ))}
        <text x={MARGIN.left + plotW / 2} y={HEIGHT - 0.5} textAnchor="middle" className="axis-text">
          week
        </text>
        <path d={path(base)} className="series baseline" />
        <path d={path(scen)} className="series scenario" />
        {base.map((value, week) => (
          <circle key={`b${week}`} cx={x(week)} cy={y(value)} r={3} className="dot baseline" />
        ))}
        {scen.map((value, week) => (
          <circle key={`s${week}`} cx={x(week)} cy={y(value)} r={3} className="dot scenario" />
        ))}
      </svg>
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
              {base.map((value, week) => (
                <tr key={week}>
                  <th scope="row">{week}</th>
                  <td>{fixed1(value)}</td>
                  <td>{fixed1(scen[week] ?? Number.NaN)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
