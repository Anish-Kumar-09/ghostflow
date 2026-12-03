import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CheckedModel } from '@reality-twin/engine';
import type { HeroPlot, ParameterSpec, TwinRepo } from '../data/types.ts';
import type { AppLocation, TwinView } from '../router.ts';
import { StartScreen } from '../start/StartScreen.tsx';
import { presetSentence } from '../twin/preset-sentence.ts';
import { TwinWorkspace } from '../workspace/TwinWorkspace.tsx';
import { JudgeGuide } from './JudgeGuide.tsx';
import { FOCUS_TARGET, judgeStep } from './steps.ts';

export interface JudgeModeProps {
  readonly twin: TwinRepo;
  readonly repos: readonly TwinRepo[];
  readonly model: CheckedModel;
  readonly parameters: readonly ParameterSpec[];
  readonly hero: HeroPlot | null;
  /** The current step, 1 to 5. */
  readonly step: number;
  readonly onStep: (step: number) => void;
  readonly onExit: () => void;
  readonly navigate: (location: AppLocation) => void;
}

/** Focus without the browser's own scroll (it centres a tall target, leaving its top under the guide), then scroll to the top. */
function focusBelowGuide(id: string): boolean {
  const target = document.getElementById(id);
  if (target === null) return false;
  target.focus({ preventScroll: true });
  if (typeof target.scrollIntoView === 'function') target.scrollIntoView({ block: 'start' });
  return true;
}

/**
 * The guided path, with no AI and no request: a controller over the two real screens. Steps 1 and 2 are the start screen
 * at 1959 and at 2026 (the repository entry shown but inert); step 3 opens the twin at its baseline; step 4 asks the
 * test-gate sentence through the what-if bar, the same path as typing it; step 5 moves to the ghost-work tile, which
 * shows the scenario with and without the gate.
 */
export function JudgeMode({ twin, repos, model, parameters, hero, step, onStep, onExit, navigate }: JudgeModeProps) {
  const current = judgeStep(step);
  const first = useRef(true);
  const root = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<TwinView>('scenario');
  const preset = current.ask === null ? undefined : twin.presets.find((entry) => entry.id === current.ask);

  // The guide is sticky, so whatever a step scrolls to must stop below it. Its height changes with the width and the step
  // text, so it is measured and written as --judge-banner-h, which judge.css adds to every scroll-margin-top of the page.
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

  // A new step moves focus to what it shows. The first step on opening stays put. The workspace draws its tiles after its
  // first run, so a missing target is tried again on the next frame, a few times.
  useEffect(() => {
    const opening = first.current;
    first.current = false;
    if (opening && step === 1) return;
    const id = FOCUS_TARGET[current.focus];
    let tries = 0;
    let frame = 0;
    const attempt = () => {
      if (focusBelowGuide(id) || tries >= 10 || typeof requestAnimationFrame === 'undefined') return;
      tries += 1;
      frame = requestAnimationFrame(attempt);
    };
    attempt();
    // Fonts and the first run can still move the page after the scroll (a step opened from its address), so the target is
    // put below the guide once more, unless the reader has moved on.
    const again = setTimeout(() => {
      const target = document.getElementById(id);
      if (target !== null && document.activeElement === target && typeof target.scrollIntoView === 'function') target.scrollIntoView({ block: 'start' });
    }, 400);
    return () => {
      clearTimeout(again);
      if (frame !== 0 && typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(frame);
    };
  }, [step, current.focus]);

  return (
    <div className="judge" ref={root}>
      <JudgeGuide step={step} onStep={onStep} onExit={onExit} />
      <div className="judge-content">
        {current.screen === 'start' ? (
          <StartScreen repos={repos} model={model} hero={hero} navigate={navigate} eraYear={current.eraYear ?? undefined} entryInert />
        ) : (
          <TwinWorkspace
            // Step 3 is the baseline; steps 4 and 5 share one workspace, so step 5 keeps what step 4 asked.
            key={current.ask === null ? 'open' : 'asked'}
            twin={twin}
            model={model}
            parameters={parameters}
            view={view}
            onView={setView}
            onHome={onExit}
            aiEnabled={false}
            initialPresetId={null}
            {...(preset === undefined ? {} : { askSentence: presetSentence(preset) })}
          />
        )}
      </div>
    </div>
  );
}
