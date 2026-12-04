import { useState } from 'react';
import type { CheckedModel } from '@reality-twin/engine';
import { LineChart } from '../components/LineChart.tsx';
import { Plots } from '../components/LinePrinter.tsx';
import type { TwinRepo } from '../data/types.ts';
import { DEFAULT_WEEKS, type ScenarioRuns } from '../twin/run-scenario.ts';

export interface ReviewChartProps {
  readonly twin: TwinRepo;
  readonly model: CheckedModel;
  readonly runs: ScenarioRuns;
  readonly overrides: Readonly<Record<string, number>>;
}

const SIZE = { width: 800, height: 240 } as const;

/**
 * The review queue (`REVQ`) of the Baseline and the Scenario over 13 weeks, with a control "Modern | 1959 line printer" that
 * swaps the chart for the engine's own line-printer plot of the same two runs, unchanged.
 */
export function ReviewChart({ twin, model, runs, overrides }: ReviewChartProps) {
  const [view, setView] = useState<'modern' | 'printer'>('modern');
  return (
    <section className="review-chart" aria-label="Review queue">
      <div className="review-chart-bar">
        <div className="toggle" role="group" aria-label="Chart style">
          <button type="button" aria-pressed={view === 'modern'} onClick={() => setView('modern')}>
            Modern
          </button>
          <button type="button" className="printer-tease" aria-pressed={view === 'printer'} onClick={() => setView('printer')}>
            1959 line printer
          </button>
        </div>
      </div>
      {view === 'modern' ? (
        <LineChart
          title="Review queue"
          variable="REVQ"
          unit="PRs waiting for a reviewer"
          baseline={runs.baseline}
          scenario={runs.scenario}
          weeks={DEFAULT_WEEKS}
          size={SIZE}
        />
      ) : (
        <div className="review-printer">
          <p className="small muted">
            The same two runs, printed by the engine's Line_Printer as DYNAMO would have. Each plot shows LEADTM (L), REVQ (Q),
            MERGWK (M), GHOST (G) and RWSHR (R), each on its own scale.
          </p>
          <Plots twin={twin} model={model} overrides={overrides} />
        </div>
      )}
    </section>
  );
}
