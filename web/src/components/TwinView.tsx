import { useId, useMemo, useState } from 'react';
import type { CheckedModel } from '@reality-twin/engine';
import type { ParameterSpec, TwinRepo } from '../data/types.ts';
import { count, wholePercent } from '../format.ts';
import { hrefOf, type AppLocation } from '../router.ts';
import { PIPELINE_LAST_WEEK, runScenario } from '../twin/run-scenario.ts';
import { CalibrationCard } from './CalibrationCard.tsx';
import { PipelineDiagram } from './PipelineDiagram.tsx';
import { ScenarioWorkspace } from './ScenarioWorkspace.tsx';
import { RunId, SourceTag } from './SourceTag.tsx';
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
          without any change of policy. Week 0 is the state at the snapshot date. A box is the count at the start of the
          week; an arrow is the average flow during that week.
        </p>
        <p className="small muted">
          Week 0 holds every PR still open at the snapshot, including old ones, so the first weeks can merge faster or slower
          than the recent weekly rate. A PR counts as reviewed at its first review of any kind, from a person or a bot.
        </p>
        <div className="week-picker">
          <label htmlFor={weekId}>Week</label>
          <input
            id={weekId}
            type="range"
            min={0}
            max={PIPELINE_LAST_WEEK}
            step={1}
            value={week}
            onChange={(event) => setWeek(Number(event.target.value))}
            aria-valuetext={`Week ${week} of ${PIPELINE_LAST_WEEK}`}
          />
          <output htmlFor={weekId}>{week}</output>
        </div>
        <PipelineDiagram baseline={baseline} week={week} />
        <p className="small muted">
          Every number here is from the baseline run <RunId runId={baseline.runId} />. Hover or focus a number for its variable
          and week.
        </p>
      </section>

      <CalibrationCard calibration={calibration} asOf={twin.asOf} />
      <ScenarioWorkspace twin={twin} model={model} parameters={parameters} aiEnabled={aiEnabled} />
    </>
  );
}
