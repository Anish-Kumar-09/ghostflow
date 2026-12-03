import { JUDGE_STEPS } from '../router.ts';

/** What a step moves focus to. */
export type JudgeFocus = 'hero' | 'editor' | 'whatif' | 'ghosts';

export interface JudgeStep {
  readonly id: 'era1959' | 'era2026' | 'open' | 'ask' | 'ghosts';
  readonly title: string;
  /** At most two sentences: a judge with 60 seconds reads all five steps. */
  readonly text: string;
  /** Steps 1 and 2 show the start screen at a year; steps 3 to 5 the twin workspace. */
  readonly screen: 'start' | 'twin';
  /** The Era_Slider year of a start-screen step, else null. */
  readonly eraYear: number | null;
  /** The preset whose sentence is asked through the what-if bar, by id, or null (all Levers at baseline). */
  readonly ask: string | null;
  readonly focus: JudgeFocus;
}

/** The preset of the path. Every repository has it (twin-core `presets.ts`). */
export const AGENTS_40_GATE = 'agents-40-test-gate';

/** The five steps of the guided path over the two screens, in order (design, "Judge mode"). */
export const JUDGE_STEP_LIST: readonly JudgeStep[] = [
  {
    id: 'era1959',
    title: '1959: a model on punched cards',
    text: "Jay Forrester's DYNAMO ran system-dynamics models from punched cards on an IBM 704 at MIT. These cards are lines of this app's own delivery model, in the original syntax.",
    screen: 'start',
    eraYear: 1959,
    ask: null,
    focus: 'hero',
  },
  {
    id: 'era2026',
    title: '2026: the same equations, live',
    text: "The same equations now run in your browser as a stock-and-flow picture. Its numbers come from one team's public pull-request history.",
    screen: 'start',
    eraYear: 2026,
    ask: null,
    focus: 'hero',
  },
  {
    id: 'open',
    title: 'Open the twin',
    text: 'Every card is an equation, and the green chips are the levers you can drag. The twin is a policy lab: it compares a change with a calibrated baseline and is not a forecast.',
    screen: 'twin',
    eraYear: null,
    ask: null,
    focus: 'editor',
  },
  {
    id: 'ask',
    title: 'Ask a what-if',
    text: 'The sentence about agents and a test gate rewrites two cards, exactly as typing it would. No AI is called: the four preset sentences need none.',
    screen: 'twin',
    eraYear: null,
    ask: AGENTS_40_GATE,
    focus: 'whatif',
  },
  {
    id: 'ghosts',
    title: 'Follow the ghost work',
    text: 'Ghost work is merged work that comes back as fixes. The tile compares it with the baseline, without the test gate and with it.',
    screen: 'twin',
    eraYear: null,
    ask: AGENTS_40_GATE,
    focus: 'ghosts',
  },
];

/** The element that a step moves focus to (each has `tabIndex={-1}` and a labelling heading). */
export const FOCUS_TARGET: Readonly<Record<JudgeFocus, string>> = {
  hero: 'hero',
  editor: 'program-editor',
  whatif: 'whatif',
  ghosts: 'ghost-tile',
};

/** The step for a step number from 1 to `JUDGE_STEPS`; a number outside that range gives the nearest step. */
export function judgeStep(step: number): JudgeStep {
  const index = Math.min(JUDGE_STEPS, Math.max(1, Math.round(step))) - 1;
  const found = JUDGE_STEP_LIST[index];
  if (found === undefined) throw new Error(`No judge step ${step}.`);
  return found;
}
