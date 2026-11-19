import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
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
  const root = useRef<HTMLDivElement>(null);
  const agents40 = twin.presets.find((preset) => preset.id === AGENTS_40);
  const earlier = useMemo<readonly EarlierScenario[]>(
    () => (agents40 === undefined ? [] : [{ label: agents40.label, overrides: agents40.overrides }]),
    [agents40],
  );

  // The guide is sticky, so whatever a step scrolls to must stop below it. Its height changes with the width and the step text,
  // so it is measured and written as --judge-banner-h, which judge.css adds to every scroll-margin-top of the page.
  useLayoutEffect(() => {
    const element = root.current;
    const guide = element?.querySelector<HTMLElement>('.judge-guide');
    if (element === null || element === undefined || guide === null || guide === undefined) return;
    const measure = () => element.style.setProperty('--judge-banner-h', `${guide.getBoundingClientRect().height}px`);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(guide);
    return () => observer.disconnect();
  }, []);

  // A new step moves focus to what it shows, so a keyboard or screen-reader user lands there. The first step on opening stays put.
  useEffect(() => {
    const opening = first.current;
    first.current = false;
    if (opening && step === 1) return;
    const target = document.getElementById(FOCUS_TARGET[current.focus]);
    if (target === null) return;
    // The browser's own scroll on focus centres a section that is taller than the window, so its top ends up far above the
    // window and the guide covers what is left. Focus without scrolling, then put the top of the target just below the guide
    // (the offset is scroll-margin-top in judge.css).
    target.focus({ preventScroll: true });
    if (typeof target.scrollIntoView === 'function') target.scrollIntoView({ block: 'start' });
  }, [step, current.focus]);

  const preset = current.preset === null ? undefined : twin.presets.find((entry) => entry.id === current.preset);
  return (
    <div className="judge" ref={root}>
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
