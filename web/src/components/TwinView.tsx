import { useId, useMemo, useState } from 'react';
import type { CheckedModel } from '@reality-twin/engine';
import type { ParameterSpec, TwinRepo } from '../data/types.ts';
import { count, wholePercent } from '../format.ts';
import { hrefOf, type AppLocation } from '../router.ts';
import { DEFAULT_WEEKS, runScenario } from '../twin/run-scenario.ts';
import { CalibrationCard } from './CalibrationCard.tsx';
import { PipelineDiagram } from './PipelineDiagram.tsx';
import { ScenarioWorkspace } from './ScenarioWorkspace.tsx';
import { SourceTag } from './SourceTag.tsx';
import { VerdictBadge } from './VerdictBadge.tsx';

export interface TwinViewProps {
  readonly twin: TwinRepo;
  readonly model: CheckedModel;
  readonly parameters: readonly ParameterSpec[];
  /** False on the judge path, which makes no request to the functions. */
  readonly aiEnabled?: boolean;
  readonly navigate: (location: AppLocation) => void;
}

/** One repository: its pipeline at a chosen week, its calibration card, and the scenario lab with results and explanation. */
export function TwinView({ twin, model, parameters, aiEnabled = true, navigate }: TwinViewProps) {
  const [week, setWeek] = useState(0);
  const weekId = useId();
  const { baseline } = useMemo(() => runScenario(twin, model, {}), [twin, model]);
  const { calibration } = twin;
  return (
    <>
      <nav aria-label="Breadcrumb" className="crumbs">
        <a
          href={hrefOf({ screen: 'landing' })}
          onClick={(event) => {
            event.preventDefault();
            navigate({ screen: 'landing' });
          }}
        >
          All teams
        </a>
      </nav>
      <header className="twin-head">
        <h1>{twin.repo}</h1>
        <p className="muted">
          {count(twin.prCount)} PRs analysed since {twin.windowStart}, as of {twin.asOf}; at least {wholePercent(twin.agentShare)} by
          agents (a lower bound) and {count(twin.reworkPrCount)} rework PRs.{' '}
          <SourceTag source={{ kind: 'file', file: 'snapshot', asOf: twin.asOf }} />
        </p>
        <VerdictBadge calibration={calibration} />
      </header>

      <section className="panel" aria-labelledby="pipeline-title">
        <header className="panel-head">
          <h2 id="pipeline-title">The pipeline today</h2>
        </header>
        <p className="muted">
          The calibrated twin with no scenario applied (the baseline). Move the week to see how the stocks and flows change
          without any change of policy. Week 0 is the state the twin starts from.
        </p>
        <div className="week-picker">
          <label htmlFor={weekId}>Week</label>
          <input
            id={weekId}
            type="range"
            min={0}
            max={DEFAULT_WEEKS}
            step={1}
            value={week}
            onChange={(event) => setWeek(Number(event.target.value))}
            aria-valuetext={`Week ${week} of ${DEFAULT_WEEKS}`}
          />
          <output htmlFor={weekId}>{week}</output>
        </div>
        <PipelineDiagram baseline={baseline} week={week} />
        <p className="small muted">
          Baseline run: <code className="run-id">{baseline.runId}</code>
        </p>
      </section>

      <CalibrationCard calibration={calibration} asOf={twin.asOf} />
      <ScenarioWorkspace twin={twin} model={model} parameters={parameters} aiEnabled={aiEnabled} />
    </>
  );
}
