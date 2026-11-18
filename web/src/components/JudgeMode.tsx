import { useEffect, useMemo, useRef } from 'react';
import type { CheckedModel } from '@reality-twin/engine';
import type { ParameterSpec, TwinRepo } from '../data/types.ts';
import { AGENTS_40, FOCUS_TARGET, judgeStep } from '../judge/steps.ts';
import { CalibrationCard } from './CalibrationCard.tsx';
import { JudgeGuide } from './JudgeGuide.tsx';
import { PipelinePanel } from './PipelinePanel.tsx';
import { ScenarioWorkspace, type EarlierScenario } from './ScenarioWorkspace.tsx';
import { TwinHeader } from './TwinHeader.tsx';

export interface JudgeModeProps {
  readonly twin: TwinRepo;
  readonly model: CheckedModel;
  readonly parameters: readonly ParameterSpec[];
  /** The current step, 1 to 4. */
  readonly step: number;
  readonly onStep: (step: number) => void;
  readonly onExit: () => void;
}

/**
 * The guided path through one repository, with no AI and no request: the same panels as the normal flow, chosen by the
 * step. Step 1 the pipeline, step 2 the calibration card with its verdict, step 3 the preset "agents write 40%" with its
 * results, step 4 that preset plus the test gate, ending on the ghost lanes of today, 40% agents and 40% plus the gate.
 */
export function JudgeMode({ twin, model, parameters, step, onStep, onExit }: JudgeModeProps) {
  const current = judgeStep(step);
  const first = useRef(true);
  const agents40 = twin.presets.find((preset) => preset.id === AGENTS_40);
  const earlier = useMemo<readonly EarlierScenario[]>(
    () => (agents40 === undefined ? [] : [{ label: agents40.label, overrides: agents40.overrides }]),
    [agents40],
  );

  // A new step moves focus to what it shows, so a keyboard or screen-reader user lands there. The first step on opening stays put.
  useEffect(() => {
    const opening = first.current;
    first.current = false;
    if (opening && step === 1) return;
    document.getElementById(FOCUS_TARGET[current.focus])?.focus();
  }, [step, current.focus]);

  const preset = current.preset === null ? undefined : twin.presets.find((entry) => entry.id === current.preset);
  return (
    <div className="judge">
      <JudgeGuide step={step} onStep={onStep} onExit={onExit} />
      <div className="stack judge-content">
        <TwinHeader twin={twin} />
        {current.id === 'twin' ? <PipelinePanel twin={twin} model={model} /> : null}
        {current.id === 'backtest' ? <CalibrationCard calibration={twin.calibration} asOf={twin.asOf} /> : null}
        {current.preset === null ? null : (
          <ScenarioWorkspace
            key={current.id}
            twin={twin}
            model={model}
            parameters={parameters}
            aiEnabled={false}
            initialPresetId={current.preset}
            scenarioLabel={preset?.label}
            earlier={current.id === 'gate' ? earlier : undefined}
          />
        )}
      </div>
    </div>
  );
}
