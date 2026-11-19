import type { CheckedModel } from '@reality-twin/engine';
import type { Comparison } from '@reality-twin/ingest/src/scenarios/compare.ts';
import type { TwinRepo } from '../data/types.ts';
import { ghostLanes as defaultLanes, type GhostLane } from '../twin/ghost-lanes.ts';
import type { ScenarioRuns } from '../twin/run-scenario.ts';
import { DeltaTable } from './DeltaTable.tsx';
import { GhostLoop } from './GhostLoop.tsx';
import { LineChart } from './LineChart.tsx';
import { LinePrinter } from './LinePrinter.tsx';
import { VerdictBadge } from './VerdictBadge.tsx';

export interface ResultsPanelProps {
  readonly twin: TwinRepo;
  readonly model: CheckedModel;
  readonly runs: ScenarioRuns;
  readonly comparison: Comparison;
  readonly overrides: Readonly<Record<string, number>>;
  /** The engine's error for the current controls, shown above the last good results. */
  readonly error: string | null;
  readonly weeks: number;
  /** The runs drawn as ghost lanes. By default the Baseline and, when it differs, the Scenario. */
  readonly ghostLanes?: readonly GhostLane[];
}

const CHARTS = [
  { variable: 'LEADTM', title: 'Lead time', unit: 'weeks' },
  { variable: 'REVQ', title: 'Review queue', unit: 'PRs waiting for a reviewer' },
  { variable: 'MERGWK', title: 'Merges per week', unit: 'PRs per week', hideWeekZero: true },
  { variable: 'GHOST', title: 'Ghost work', unit: 'rework PRs not yet reopened' },
] as readonly { variable: string; title: string; unit: string; hideWeekZero?: boolean }[];

/**
 * The Baseline and the Scenario side by side: the backtest verdict again (a scenario is only as good as its twin), four
 * charts, the ghost work moving back to the Backlog, the table of changes, and the line-printer plot. Every number is an engine value at a whole week.
 */
export function ResultsPanel({ twin, model, runs, comparison, overrides, error, weeks, ghostLanes }: ResultsPanelProps) {
  const same = runs.baseline.runId === runs.scenario.runId;
  return (
    <section id="results" tabIndex={-1} className="panel" aria-labelledby="results-title">
      <header className="panel-head">
        <h2 id="results-title">Baseline compared with the scenario</h2>
      </header>
      <VerdictBadge calibration={twin.calibration} />
      {error === null ? null : (
        <p role="alert" className="problem">
          The engine could not run these settings: {error} The results below are the last that ran.
        </p>
      )}
      {same ? (
        <p className="notice">
          The scenario has the baseline's Run_ID because no control differs from its calibrated value, so the two lines coincide.
          Choose a preset or move a control.
        </p>
      ) : null}
      <div className="charts">
        {CHARTS.map((chart) => (
          <LineChart key={chart.variable} {...chart} baseline={runs.baseline} scenario={runs.scenario} weeks={weeks} />
        ))}
      </div>
      <GhostLoop lanes={ghostLanes ?? defaultLanes(runs)} />
      <h3>Change at weeks 4, 8 and 13</h3>
      <DeltaTable comparison={comparison} />
      <LinePrinter twin={twin} model={model} overrides={overrides} />
    </section>
  );
}
