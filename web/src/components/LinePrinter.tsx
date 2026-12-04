import { useMemo, useState } from 'react';
import { linePrint, type CheckedModel } from '@reality-twin/engine';
import type { TwinRepo } from '../data/types.ts';
import { printedName } from '../twin/printed-name.ts';
import { DEFAULT_WEEKS, runPlotted } from '../twin/run-scenario.ts';
import { RunTag } from './SourceTag.tsx';

export interface LinePrinterProps {
  readonly twin: TwinRepo;
  readonly model: CheckedModel;
  readonly overrides: Readonly<Record<string, number>>;
}

function Plot({ label, runId, text }: { readonly label: string; readonly runId: string; readonly text: string }) {
  return (
    <div className="plot">
      <p className="small muted">
        {label} <RunTag runId={runId} />
      </p>
      <div className="printer" tabIndex={0} role="region" aria-label={`Line-printer plot, ${label.toLowerCase()}`}>
        <pre>{printedName(text)}</pre>
      </div>
    </div>
  );
}

/** The two plots, made only when the toggle is on, so a closed toggle costs no run. */
export function Plots({ twin, model, overrides }: LinePrinterProps) {
  const plots = useMemo(() => {
    const { baseline, scenario } = runPlotted(twin, model, overrides, DEFAULT_WEEKS);
    return { baseline, scenario, baselineText: linePrint(baseline, 0), scenarioText: linePrint(scenario, 0) };
  }, [twin, model, overrides]);
  return (
    <>
      <Plot label="Scenario" runId={plots.scenario.runId} text={plots.scenarioText} />
      <Plot label="Baseline" runId={plots.baseline.runId} text={plots.baselineText} />
    </>
  );
}

/**
 * The 1959 way to see a run: the engine's own line-printer plot, unchanged, in green on black. It is drawn from runs of the
 * same inputs with a plot interval of one week, because the engine records plot data only then; those runs have Run_IDs of
 * their own.
 */
export function LinePrinter(props: LinePrinterProps) {
  const [open, setOpen] = useState(false);
  return (
    <div className="line-printer">
      <button type="button" className="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Hide the 1959 line-printer plot' : 'Show the 1959 line-printer plot'}
      </button>
      {open ? (
        <>
          <p className="small muted">
            The same runs, printed by the engine's Line_Printer exactly as DYNAMO would have. Each plot shows LEADTM (L), REVQ (Q),
            MERGWK (M), GHOST (G) and RWSHR (R), each on its own scale.
          </p>
          <Plots {...props} />
        </>
      ) : null}
    </div>
  );
}
