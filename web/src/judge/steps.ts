import { JUDGE_STEPS } from '../router.ts';

/** What the screen shows and moves focus to at a step. */
export type JudgeFocus = 'pipeline' | 'calibration' | 'results' | 'ghosts';

export interface JudgeStep {
  readonly id: 'twin' | 'backtest' | 'agents40' | 'gate';
  readonly title: string;
  /** At most two sentences: a judge with 60 seconds reads all four steps. */
  readonly text: string;
  /** The preset that the step applies, by id, or null. */
  readonly preset: string | null;
  readonly focus: JudgeFocus;
}

/** The ids of the two presets of the path. Every repository has both (twin-core `presets.ts`). */
export const AGENTS_40 = 'agents-40';
export const AGENTS_40_GATE = 'agents-40-test-gate';

/** The four steps of the guided path, in order (requirement 7.2). */
export const JUDGE_STEP_LIST: readonly JudgeStep[] = [
  {
    id: 'twin',
    title: 'Meet the twin',
    text: "This is one team's pull-request pipeline as stocks and flows, calibrated from its public GitHub history. Every number carries the run it came from.",
    preset: null,
    focus: 'pipeline',
  },
  {
    id: 'backtest',
    title: 'How far to trust it',
    text: 'The twin is fitted on earlier weeks and scored on later weeks it never saw, and the verdict is shown whichever way it went. Treat it as a policy lab that compares scenarios with its baseline, not as a forecast.',
    preset: null,
    focus: 'calibration',
  },
  {
    id: 'agents40',
    title: 'Let agents write 40% of the PRs',
    text: 'The twin suggests what moves, compared with the baseline, when agents write 40% of PRs. Look at the review queue and at the ghost work, the rework that comes back.',
    preset: AGENTS_40,
    focus: 'results',
  },
  {
    id: 'gate',
    title: 'Add a test gate',
    text: 'The same 40% of agent PRs, plus a test gate before merge. Compare the ghosts in the three lanes: today, 40% agents, and 40% agents plus the gate.',
    preset: AGENTS_40_GATE,
    focus: 'ghosts',
  },
];

/** The element that a step moves focus to (each has `tabIndex={-1}`). */
export const FOCUS_TARGET: Readonly<Record<JudgeFocus, string>> = {
  pipeline: 'pipeline',
  calibration: 'calibration',
  results: 'results',
  ghosts: 'ghost-work',
};

/** The step for a step number from 1 to `JUDGE_STEPS`; a number outside that range gives the nearest step. */
export function judgeStep(step: number): JudgeStep {
  const index = Math.min(JUDGE_STEPS, Math.max(1, Math.round(step))) - 1;
  const found = JUDGE_STEP_LIST[index];
  if (found === undefined) throw new Error(`No judge step ${step}.`);
  return found;
}
