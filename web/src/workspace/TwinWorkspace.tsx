import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import type { CheckedModel } from '@reality-twin/engine';
import { compare } from '@reality-twin/ingest/src/scenarios/compare.ts';
import type { ParameterSpec, TwinRepo } from '../data/types.ts';
import { hrefOf, type TwinView } from '../router.ts';
import { shortRunId } from '../components/SourceTag.tsx';
import { applyOverrides, calibratedControls, changedOverrides, type Controls } from '../twin/controls.ts';
import { deckOf } from '../twin/deck.ts';
import { buildFacts, FACT_WEEK } from '../twin/facts.ts';
import { presetSentence } from '../twin/preset-sentence.ts';
import { DEFAULT_WEEKS } from '../twin/run-scenario.ts';
import { useAiAvailable } from '../twin/use-ai-available.ts';
import { useScenarioRuns } from '../twin/use-scenario-runs.ts';
import { ActiveContext, type Active } from './active.ts';
import { Answer } from './Answer.tsx';
import { LiveProbes } from './LiveProbes.tsx';
import { ProgramEditor } from './ProgramEditor.tsx';
import { ResultTiles, gateEffect } from './ResultTiles.tsx';
import { ReviewChart } from './ReviewChart.tsx';
import { StockFlow } from './StockFlow.tsx';
import { Suggests } from './Suggests.tsx';
import { panelId, tabId, Tabs } from './Tabs.tsx';
import { SlimNote, TrustPanel } from './TrustPanel.tsx';
import { rewritesBetween, WhatIfBar, type Rewrite } from './WhatIfBar.tsx';

/** The scenario a twin opens on: one every repository has, so the tiles show a difference and not "no change". */
export const OPENING_PRESET = 'agents-40-test-gate';

type ChangedBy = Readonly<Partial<Record<string, 'user' | 'ask'>>>;

export interface TwinWorkspaceProps {
  readonly twin: TwinRepo;
  readonly model: CheckedModel;
  readonly parameters: readonly ParameterSpec[];
  readonly view: TwinView;
  /** Selects a tab; the caller writes it to the address. */
  readonly onView: (view: TwinView) => void;
  /** Goes back to the start screen. */
  readonly onHome: () => void;
  /** False on the judge path: no request to either function is made. */
  readonly aiEnabled?: boolean;
  /** The preset the workspace opens on; null opens on the baseline (every Lever at its calibrated value). */
  readonly initialPresetId?: string | null;
  /** A what-if sentence asked as if typed (judge mode). */
  readonly askSentence?: string;
}

interface StartState {
  readonly controls: Controls;
  readonly changedBy: ChangedBy;
  readonly text: string;
  readonly rewrites: readonly Rewrite[];
  readonly problem: string | null;
}

/** The opening state: the preset's controls as if its sentence had been asked, or the calibrated controls. */
function startState(twin: TwinRepo, calibrated: Controls, presetId: string | null): StartState {
  const empty: StartState = { controls: calibrated, changedBy: {}, text: '', rewrites: [], problem: null };
  const preset = presetId === null ? undefined : twin.presets.find((entry) => entry.id === presetId);
  if (preset === undefined) return empty;
  const { controls, rejected } = applyOverrides(calibrated, preset.overrides);
  if (rejected.length > 0) {
    return { ...empty, problem: `"${preset.label}" was not applied: ${rejected.map((entry) => entry.reason).join('; ')}.` };
  }
  const rewrites = rewritesBetween(calibrated, controls);
  const changedBy = Object.fromEntries(rewrites.map((entry) => [entry.name, 'ask' as const]));
  return { controls, changedBy, text: presetSentence(preset), rewrites, problem: null };
}

/** Moves focus to the Scrub_Chip of a Lever's card in the editor. */
function focusCard(name: string): void {
  const chip = document.querySelector<HTMLElement>(`#program-editor [data-card="${name}"] [role="spinbutton"]`);
  chip?.focus();
}

/**
 * One repository's twin: the what-if bar and the program on the left, the diagram, chart, tiles and probes on the right,
 * the explanation below, and the Trust tab beside Scenario. The controls are the only state; every number is a run's.
 */
export function TwinWorkspace({ twin, model, parameters, view, onView, onHome, aiEnabled = true, initialPresetId = OPENING_PRESET, askSentence }: TwinWorkspaceProps) {
  const calibrated = useMemo(() => calibratedControls(twin), [twin]);
  const cards = useMemo(() => deckOf(model), [model]);
  const [start] = useState(() => startState(twin, calibrated, initialPresetId));
  const [controls, setControls] = useState<Controls>(start.controls);
  const [changedBy, setChangedBy] = useState<ChangedBy>(start.changedBy);
  const [active, setActive] = useState<Active>(null);
  const activeState = useMemo(() => ({ active, setActive }), [active]);
  const overrides = useMemo(() => changedOverrides(controls, calibrated), [controls, calibrated]);
  // A drag changes the controls many times a second; the runs follow the deferred value so the chip stays responsive.
  const deferredOverrides = useDeferredValue(overrides);
  const { runs, error } = useScenarioRuns(twin, model, deferredOverrides);
  const comparison = useMemo(() => (runs === null ? null : compare(runs.baseline, runs.scenario)), [runs]);
  const gate = useMemo(
    () => (runs === null || comparison === null ? null : gateEffect(twin, model, runs, comparison, deferredOverrides)),
    [twin, model, runs, comparison, deferredOverrides],
  );
  const facts = useMemo(
    () => (runs === null || comparison === null ? null : buildFacts(runs.baseline, runs.scenario, comparison, gate)),
    [runs, comparison, gate],
  );
  const ai = useAiAvailable(aiEnabled);

  const onChange = useCallback((name: string, value: number) => {
    setControls((previous) => ({ ...previous, [name]: value }));
    setChangedBy((previous) => ({ ...previous, [name]: 'user' }));
  }, []);
  const onSet = useCallback((next: Controls, rewritten: readonly string[]) => {
    setControls(next);
    setChangedBy((previous) => ({ ...previous, ...Object.fromEntries(rewritten.map((name) => [name, 'ask' as const])) }));
  }, []);
  const onReset = useCallback(() => {
    setControls(calibrated);
    setChangedBy({});
  }, [calibrated]);

  const trustHref = hrefOf({ screen: 'twin', repo: twin.repo, view: 'trust' });

  return (
    <ActiveContext.Provider value={activeState}>
      <div className="twin-workspace">
        <div className="ws-top">
          <div className="ws-id">
            <a href={hrefOf({ screen: 'start' })} onClick={(event) => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              onHome();
            }}>
              All teams
            </a>
            <span aria-hidden="true">/</span>
            <h1 className="ws-title">{twin.repo}</h1>
          </div>
          <Tabs view={view} onChange={onView} />
        </div>

        <section id={panelId('scenario')} role="tabpanel" aria-labelledby={tabId('scenario')} hidden={view !== 'scenario'} className="scenario-panel">
          {start.problem === null ? null : (
            <p role="alert" className="problem">
              {start.problem}
            </p>
          )}
          {error === null ? null : (
            <p role="alert" className="problem">
              The engine could not run these values ({error}). The results below are from the last values that ran.
            </p>
          )}
          {runs === null ? null : <Answer twin={twin} model={model} deferredOverrides={deferredOverrides} runs={runs} />}
          <div className="ws-grid">
            <div className="ws-col">
              <div className="ws-ask">
                <WhatIfBar
                  ai={ai}
                  presets={twin.presets}
                  current={controls}
                  calibrated={calibrated}
                  initialText={start.text}
                  initialRewrites={start.rewrites}
                  onSet={onSet}
                  onViewCards={focusCard}
                  {...(askSentence === undefined ? {} : { autoAsk: askSentence })}
                />
              </div>
              <div className="ws-editor">
                <ProgramEditor
                  cards={cards}
                  parameters={parameters}
                  controls={controls}
                  calibrated={calibrated}
                  changedBy={changedBy}
                  repo={twin.repo}
                  onChange={onChange}
                  onReset={onReset}
                />
              </div>
              {runs === null ? null : (
                <details className="ws-probes">
                  <summary>Live probes: four inside values of the model, baseline to scenario</summary>
                  <LiveProbes cards={cards} baseline={runs.baseline} scenario={runs.scenario} />
                </details>
              )}
            </div>
            {runs === null || comparison === null ? (
              <div className="ws-col">
                <p role="alert" className="problem">
                  The engine could not run the calibrated twin: {error ?? 'no run is available.'}
                </p>
              </div>
            ) : (
              <div className="ws-col">
                <section className="ws-diagram wpanel" aria-labelledby="flow-title">
                  <div className="wpanel-head">
                    <h2 id="flow-title" className="lbl">
                      Stock &amp; flow · drawn from the cards
                    </h2>
                    <span className="sub">hover a card, its box lights up</span>
                  </div>
                  <StockFlow baseline={runs.baseline} scenario={runs.scenario} mode="scenario" />
                </section>
                <div className="ws-chart wpanel">
                  <ReviewChart twin={twin} model={model} runs={runs} overrides={deferredOverrides} />
                </div>
                <div className="ws-tiles">
                  <ResultTiles runs={runs} comparison={comparison} gate={gate} />
                </div>
              </div>
            )}
          </div>
          {facts === null ? null : (
            <div className="ws-suggests">
              <Suggests facts={facts} model={model} horizon={FACT_WEEK} ai={ai} />
            </div>
          )}
          <SlimNote twin={twin} trustHref={trustHref} onTrust={() => onView('trust')} />
          {runs === null ? null : (
            <p className="ws-foot">
              <span>Interpreted by a TypeScript DYNAMO engine · {DEFAULT_WEEKS} weeks</span>
              <span>
                baseline run {shortRunId(runs.baseline.runId)} · scenario run {shortRunId(runs.scenario.runId)}
              </span>
            </p>
          )}
        </section>

        <section id={panelId('trust')} role="tabpanel" aria-labelledby={tabId('trust')} hidden={view !== 'trust'} tabIndex={0}>
          {view === 'trust' ? <TrustPanel twin={twin} /> : null}
        </section>
      </div>
    </ActiveContext.Provider>
  );
}
