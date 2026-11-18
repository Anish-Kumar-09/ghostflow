import { useCallback, useMemo, useState } from 'react';
import type { CheckedModel } from '@reality-twin/engine';
import { compare } from '@reality-twin/ingest/src/scenarios/compare.ts';
import type { ParameterSpec, PresetDef, TwinRepo } from '../data/types.ts';
import { applyOverrides, calibratedControls, changedOverrides, type Controls } from '../twin/controls.ts';
import { buildFacts, FACT_WEEK } from '../twin/facts.ts';
import { DEFAULT_WEEKS } from '../twin/run-scenario.ts';
import { useAiAvailable } from '../twin/use-ai-available.ts';
import { useScenarioRuns } from '../twin/use-scenario-runs.ts';
import { AskBox } from './AskBox.tsx';
import { ExplanationPanel } from './ExplanationPanel.tsx';
import { ResultsPanel } from './ResultsPanel.tsx';
import { ScenarioLab } from './ScenarioLab.tsx';

export interface ScenarioWorkspaceProps {
  readonly twin: TwinRepo;
  readonly model: CheckedModel;
  readonly parameters: readonly ParameterSpec[];
  /** False on the judge path: no request to either function is made. */
  readonly aiEnabled?: boolean;
}

/** What-if lab, results and explanation for one repository. The controls are the only state; every number is a run's. */
export function ScenarioWorkspace({ twin, model, parameters, aiEnabled = true }: ScenarioWorkspaceProps) {
  const calibrated = useMemo(() => calibratedControls(twin), [twin]);
  const [controls, setControls] = useState<Controls>(calibrated);
  const [problem, setProblem] = useState<string | null>(null);
  const overrides = useMemo(() => changedOverrides(controls, calibrated), [controls, calibrated]);
  const { runs, error } = useScenarioRuns(twin, model, overrides);
  const comparison = useMemo(() => (runs === null ? null : compare(runs.baseline, runs.scenario)), [runs]);
  const facts = useMemo(
    () => (runs === null || comparison === null ? null : buildFacts(runs.baseline, runs.scenario, twin.calibration, comparison)),
    [runs, comparison, twin.calibration],
  );
  const ai = useAiAvailable(aiEnabled);

  const onPreset = useCallback(
    (preset: PresetDef) => {
      const { controls: next, rejected } = applyOverrides(calibrated, preset.overrides);
      if (rejected.length > 0) {
        setProblem(`"${preset.label}" was not applied: ${rejected.map((entry) => entry.reason).join('; ')}.`);
        return;
      }
      setControls(next);
      setProblem(null);
    },
    [calibrated],
  );
  const onChange = useCallback((name: string, value: number) => {
    setControls((previous) => ({ ...previous, [name]: value }));
    setProblem(null);
  }, []);
  const onApply = useCallback(
    (proposed: Readonly<Record<string, number>>) => {
      const { controls: next, rejected } = applyOverrides(controls, proposed);
      setControls(next);
      setProblem(null);
      return rejected;
    },
    [controls],
  );

  return (
    <>
      <section className="panel" aria-labelledby="lab-title">
        <header className="panel-head">
          <h2 id="lab-title">Try a scenario</h2>
        </header>
        <p className="muted">
          Pick a preset or move a control. The engine runs the calibrated twin in your browser for {DEFAULT_WEEKS} weeks, once
          as it is (the baseline) and once with your change.
        </p>
        <AskBox ai={ai} current={controls} onApply={onApply} />
        <ScenarioLab
          parameters={parameters}
          presets={twin.presets}
          controls={controls}
          calibrated={calibrated}
          problem={problem}
          onPreset={onPreset}
          onChange={onChange}
          onProblem={setProblem}
          onReset={() => {
            setControls(calibrated);
            setProblem(null);
          }}
        />
      </section>

      {runs === null || comparison === null || facts === null ? (
        <section className="panel">
          <p role="alert" className="problem">
            The engine could not run the calibrated twin: {error ?? 'no run is available.'}
          </p>
        </section>
      ) : (
        <>
          <ResultsPanel twin={twin} model={model} runs={runs} comparison={comparison} overrides={overrides} error={error} weeks={DEFAULT_WEEKS} />
          <ExplanationPanel facts={facts} verdict={twin.calibration.verdict} horizon={FACT_WEEK} ai={ai} />
        </>
      )}
    </>
  );
}
