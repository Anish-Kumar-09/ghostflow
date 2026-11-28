import { useCallback, useMemo, useState } from 'react';
import type { CheckedModel } from '@reality-twin/engine';
import { compare } from '@reality-twin/ingest/src/scenarios/compare.ts';
import type { ParameterSpec, PresetDef, TwinRepo } from '../data/types.ts';
import { applyOverrides, calibratedControls, changedOverrides, type Controls } from '../twin/controls.ts';
import { buildFacts, FACT_WEEK } from '../twin/facts.ts';
import { ghostLanes, type GhostLane } from '../twin/ghost-lanes.ts';
import { DEFAULT_WEEKS, runScenario } from '../twin/run-scenario.ts';
import { useAiAvailable } from '../twin/use-ai-available.ts';
import { useScenarioRuns } from '../twin/use-scenario-runs.ts';
import { AskBox } from './AskBox.tsx';
import { Suggests } from '../workspace/Suggests.tsx';
import { ResultsPanel } from './ResultsPanel.tsx';
import { ScenarioLab } from './ScenarioLab.tsx';

export interface ScenarioWorkspaceProps {
  readonly twin: TwinRepo;
  readonly model: CheckedModel;
  readonly parameters: readonly ParameterSpec[];
  /** False on the judge path: no request to either function is made. */
  readonly aiEnabled?: boolean;
  /** A preset to apply when the workspace opens (judge mode). Another preset or a control changes it as usual. */
  readonly initialPresetId?: string;
  /** Scenarios kept as ghost lanes between the Baseline and the current Scenario. Keep one identity between renders. */
  readonly earlier?: readonly EarlierScenario[];
  /** The ghost lane label of the current Scenario. */
  readonly scenarioLabel?: string;
}

/** A named override set, drawn as its own ghost lane. */
export interface EarlierScenario {
  readonly label: string;
  readonly overrides: Readonly<Record<string, number>>;
}

/** The controls a workspace opens with: the calibrated ones, or a preset's when it names one that the levers accept. */
function startState(twin: TwinRepo, calibrated: Controls, presetId: string | undefined): { controls: Controls; problem: string | null } {
  const preset = presetId === undefined ? undefined : twin.presets.find((entry) => entry.id === presetId);
  if (preset === undefined) return { controls: calibrated, problem: null };
  const { controls, rejected } = applyOverrides(calibrated, preset.overrides);
  if (rejected.length > 0) {
    return { controls: calibrated, problem: `"${preset.label}" was not applied: ${rejected.map((entry) => entry.reason).join('; ')}.` };
  }
  return { controls, problem: null };
}

/** What-if lab, results and explanation for one repository. The controls are the only state; every number is a run's. */
export function ScenarioWorkspace({ twin, model, parameters, aiEnabled = true, initialPresetId, earlier, scenarioLabel }: ScenarioWorkspaceProps) {
  const calibrated = useMemo(() => calibratedControls(twin), [twin]);
  const [start] = useState(() => startState(twin, calibrated, initialPresetId));
  const [controls, setControls] = useState<Controls>(start.controls);
  const [problem, setProblem] = useState<string | null>(start.problem);
  const overrides = useMemo(() => changedOverrides(controls, calibrated), [controls, calibrated]);
  const { runs, error } = useScenarioRuns(twin, model, overrides);
  const comparison = useMemo(() => (runs === null ? null : compare(runs.baseline, runs.scenario)), [runs]);
  const facts = useMemo(
    () => (runs === null || comparison === null ? null : buildFacts(runs.baseline, runs.scenario, twin.calibration, comparison)),
    [runs, comparison, twin.calibration],
  );
  const ai = useAiAvailable(aiEnabled);
  const lanes = useMemo(() => {
    if (runs === null) return [];
    const kept: GhostLane[] = (earlier ?? []).map((entry, index) => ({
      key: `earlier-${index}`,
      label: entry.label,
      run: runScenario(twin, model, entry.overrides).scenario,
    }));
    return ghostLanes(runs, scenarioLabel, kept);
  }, [runs, earlier, scenarioLabel, twin, model]);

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
          <ResultsPanel twin={twin} model={model} runs={runs} comparison={comparison} overrides={overrides} error={error} weeks={DEFAULT_WEEKS} ghostLanes={lanes} />
          <Suggests facts={facts} verdict={twin.calibration.verdict} model={model} horizon={FACT_WEEK} ai={ai} />
        </>
      )}
    </>
  );
}
