import { JUDGE_STEPS } from '../router.ts';
import { judgeStep } from './steps.ts';

export interface JudgeGuideProps {
  /** The current step, 1 to `JUDGE_STEPS`. */
  readonly step: number;
  readonly onStep: (step: number) => void;
  readonly onExit: () => void;
}

/**
 * The guide of the 60-second path: the step's title and at most two sentences, the step indicator, `Back` and `Next`, and
 * a way out. It stays at the top of the screen so the controls are in reach while the results scroll below it.
 */
export function JudgeGuide({ step, onStep, onExit }: JudgeGuideProps) {
  const current = judgeStep(step);
  const last = step >= JUDGE_STEPS;
  return (
    <section className="judge-guide" aria-labelledby="judge-title">
      <div className="judge-progress">
        <p className="eyebrow" aria-live="polite">
          Step {step} of {JUDGE_STEPS}
        </p>
        <ol className="judge-dots" aria-hidden="true">
          {Array.from({ length: JUDGE_STEPS }, (_, index) => (
            <li key={index} className={index + 1 === step ? 'current' : index + 1 < step ? 'done' : ''} />
          ))}
        </ol>
      </div>
      <h2 id="judge-title">{current.title}</h2>
      <p className="judge-text">{current.text}</p>
      <div className="judge-nav" role="group" aria-label="Tour controls">
        <button type="button" className="button" disabled={step <= 1} onClick={() => onStep(step - 1)}>
          Back
        </button>
        <button type="button" className="button primary" onClick={() => (last ? onExit() : onStep(step + 1))}>
          {last ? 'Finish the tour' : 'Next'}
        </button>
        {last ? null : (
          <button type="button" className="button judge-exit" onClick={onExit}>
            Leave the tour
          </button>
        )}
      </div>
    </section>
  );
}
