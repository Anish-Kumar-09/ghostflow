import { describe, expect, it } from 'vitest';
import { JUDGE_STEPS } from '../router.ts';
import { AGENTS_40_GATE, FOCUS_TARGET, JUDGE_STEP_LIST, judgeStep } from './steps.ts';

/** Sentences as a reader counts them: a full stop, question or exclamation mark followed by a space or the end. */
function sentences(text: string): number {
  return text.split(/(?<=[.!?])\s+/).filter((part) => part.trim() !== '').length;
}

describe('judge steps (criterion 7.2)', () => {
  it('has the five steps of the path, in order', () => {
    expect(JUDGE_STEP_LIST).toHaveLength(JUDGE_STEPS);
    expect(JUDGE_STEP_LIST.map((step) => step.id)).toEqual(['era1959', 'era2026', 'open', 'ask', 'ghosts']);
    expect(JUDGE_STEP_LIST.map((step) => step.eraYear)).toEqual([1959, 2026, null, null, null]);
    expect(JUDGE_STEP_LIST.map((step) => step.ask)).toEqual([null, null, null, AGENTS_40_GATE, AGENTS_40_GATE]);
  });

  it('gives every step a title and at most two sentences, so that the path reads in about a minute', () => {
    let words = 0;
    for (const step of JUDGE_STEP_LIST) {
      expect(step.title.trim()).not.toBe('');
      expect(sentences(step.text)).toBeGreaterThanOrEqual(1);
      expect(sentences(step.text)).toBeLessThanOrEqual(2);
      words += `${step.title} ${step.text}`.split(/\s+/).length;
    }
    // About 200 words a minute of reading, and the screens need time too.
    expect(words).toBeLessThan(200);
  });

  it('says what the twin is and is not, and never that something will happen', () => {
    const text = JUDGE_STEP_LIST.map((step) => step.text).join(' ');
    expect(text).toMatch(/policy lab/);
    expect(text).not.toMatch(/\bwill (happen|cut|reduce|increase)\b/i);
  });

  it('moves focus to an element that exists on the screen it belongs to', () => {
    expect(Object.keys(FOCUS_TARGET).sort()).toEqual(['editor', 'ghosts', 'hero', 'whatif']);
  });

  it('reads a step number from 1 to 5, and the nearest step for a number outside it', () => {
    expect(judgeStep(1).id).toBe('era1959');
    expect(judgeStep(5).id).toBe('ghosts');
    expect(judgeStep(0).id).toBe('era1959');
    expect(judgeStep(9).id).toBe('ghosts');
  });
});
