import type { CheckedModel } from '@reality-twin/engine';
import type { ParameterSpec, TwinRepo } from '../data/types.ts';
import { hrefOf, type AppLocation } from '../router.ts';
import { CalibrationCard } from './CalibrationCard.tsx';
import { PipelinePanel } from './PipelinePanel.tsx';
import { ScenarioWorkspace } from './ScenarioWorkspace.tsx';
import { TwinHeader } from './TwinHeader.tsx';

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
      <TwinHeader twin={twin} />
      <PipelinePanel twin={twin} model={model} />
      <CalibrationCard calibration={twin.calibration} asOf={twin.asOf} />
      <ScenarioWorkspace twin={twin} model={model} parameters={parameters} aiEnabled={aiEnabled} />
    </>
  );
}
