import { describe, expect, it } from 'vitest';
import {
  expandCitations,
  leadingSentences,
  renderTemplate,
  validateExplanation,
  type Fact,
} from './explanation.ts';

const facts: Fact[] = [
  { id: 'F1', role: 'baseline', runId: 'aaa', variable: 'LEADTM', week: 13, value: 3.93, display: '3.9', unit: 'weeks' },
  { id: 'F2', role: 'scenario', runId: 'bbb', variable: 'LEADTM', week: 13, value: 3.6, display: '3.6', unit: 'weeks' },
  { id: 'F3', role: 'delta', runId: 'aaa..bbb', variable: 'LEADTM', week: 13, value: -0.33, display: '0.3', unit: 'weeks' },
  { id: 'F4', role: 'scenario', runId: 'bbb', variable: 'RWSHR', week: 8, value: 0.12, display: '12%', unit: '%' },
];

/** A text with three sentences that cites each number correctly. */
const GOOD = 'Lead time is 3.6 weeks {F2} against 3.9 weeks {F1}. The rework share is 12% {F4}. Treat it as a comparison.';

describe('validateExplanation (criteria 5.4, 5.5)', () => {
  it('accepts a text whose every number is followed by the marker of its fact', () => {
    expect(validateExplanation(GOOD, facts, 13)).toEqual({ ok: true });
  });

  it('rejects a right number with a wrong marker', () => {
    const result = validateExplanation(GOOD.replace('3.6 weeks {F2}', '3.6 weeks {F1}'), facts, 13);
    expect(result).toMatchObject({ ok: false });
    expect(result.ok ? '' : result.reason).toContain('{F1}');
  });

  it('rejects a number with no marker', () => {
    const result = validateExplanation(GOOD.replace('3.6 weeks {F2}', '3.6 weeks'), facts, 13);
    expect(result).toMatchObject({ ok: false });
    expect(result.ok ? '' : result.reason).toContain('no marker');
  });

  it('rejects a marker for a fact that does not exist', () => {
    const result = validateExplanation(GOOD.replace('Treat it', 'It {F9} matters, so treat it'), facts, 13);
    expect(result).toMatchObject({ ok: false });
    expect(result.ok ? '' : result.reason).toContain('{F9}');
  });

  it('allows week 8 and 13 weeks as structural numbers', () => {
    const text = 'At week 8, the rework share is 12% {F4}. Over 13 weeks lead time moves. Treat it as a comparison.';
    expect(validateExplanation(text, facts, 13)).toEqual({ ok: true });
  });

  it('does not allow a structural number that no fact or horizon has', () => {
    const text = 'At week 9, the rework share is 12% {F4}. Lead time moves. Treat it as a comparison.';
    expect(validateExplanation(text, facts, 13)).toMatchObject({ ok: false });
  });

  it('does not allow a whole number that is not next to the word week', () => {
    const text = 'There are 13 PRs. Lead time moves. Treat it as a comparison.';
    expect(validateExplanation(text, facts, 13)).toMatchObject({ ok: false });
  });

  it('rejects the number words two and double', () => {
    const two = validateExplanation('Lead time is 3.6 weeks {F2}. There are two reviewers. Done.', facts, 13);
    const double = validateExplanation('Lead time is 3.6 weeks {F2}. The queue will double. Done.', facts, 13);
    expect(two).toMatchObject({ ok: false });
    expect(double).toMatchObject({ ok: false });
    expect(two.ok ? '' : two.reason).toContain('two');
  });

  it('allows the word one', () => {
    expect(validateExplanation('Lead time is 3.6 weeks {F2}. Add one reviewer. Done.', facts, 13)).toEqual({ ok: true });
  });

  it('rejects 1 and 4 sentences', () => {
    expect(validateExplanation('Lead time is 3.6 weeks {F2}.', facts, 13)).toMatchObject({ ok: false });
    expect(validateExplanation('A. B. C. D.', facts, 13)).toMatchObject({ ok: false });
    expect(validateExplanation('A. B. C.', facts, 13)).toEqual({ ok: true });
  });

  it('does not count a decimal point as the end of a sentence', () => {
    // If "3.6" split in two, this would be two sentences and pass.
    const result = validateExplanation('Lead time is 3.6 weeks {F2}.', facts, 13);
    expect(result.ok ? '' : result.reason).toContain('1 sentences');
  });

  it('accepts a question mark and an exclamation mark as sentence ends', () => {
    expect(validateExplanation('Is it 3.6 weeks {F2}? Yes! Treat it as a comparison.', facts, 13)).toEqual({ ok: true });
  });
});

describe('leadingSentences', () => {
  it('keeps the first sentences and does not split a decimal point', () => {
    expect(leadingSentences('It is 3.6 weeks {F2}.  Next\nsentence! Third? Fourth.', 2)).toBe('It is 3.6 weeks {F2}. Next sentence!');
    expect(leadingSentences('One. Two.', 5)).toBe('One. Two.');
  });
});

describe('expandCitations', () => {
  it('turns each marker into a citation part with the run, variable and week', () => {
    const parts = expandCitations('It is 3.6 weeks {F2} now.', facts);
    expect(parts).toEqual([
      { text: 'It is 3.6 weeks ' },
      { text: 'F2', factId: 'F2', runId: 'bbb', variable: 'LEADTM', week: 13 },
      { text: ' now.' },
    ]);
  });

  it('keeps a marker with no fact as plain text', () => {
    expect(expandCitations('It is {F9}.', facts)).toEqual([{ text: 'It is {F9}.' }]);
  });
});

describe('renderTemplate (criterion 5.2)', () => {
  const change = (id: string, role: Fact['role'], variable: string, value: number, unit: string): Fact => ({
    id, role, runId: 'aaa..bbb', variable, week: 13, value, display: Math.abs(value).toFixed(1), unit,
  });
  const all = [
    change('F1', 'delta', 'LEADTM', -0.3, 'weeks'),
    change('F2', 'delta', 'REVQ', 12, 'PRs'),
    change('F3', 'delta', 'GHOST', -3.8, 'PRs'),
    change('F4', 'delta', 'MERGWK', 0, 'PRs/week'),
    change('F5', 'gate-off', 'GHOST', 7.8, 'PRs'),
    change('F6', 'gate-on', 'GHOST', -3.8, 'PRs'),
  ];

  it('tells the story in three sentences that pass the validator and cite five facts', () => {
    const text = renderTemplate(all);
    expect(text).toBe(
      'Compared with the baseline, the twin suggests that by week 13 lead time falls by 0.3 weeks {F1} and the review queue rises by 12.0 PRs {F2}. ' +
        'For ghost work, adding a test gate turns a rise of 7.8 PRs {F5} into a fall of 3.8 PRs {F6}. ' +
        'The merge rate changes by 0.0 PRs/week {F4}.',
    );
    expect(validateExplanation(text, all, 13)).toEqual({ ok: true });
  });

  it('gives the change in ghost work when the gate makes no difference', () => {
    expect(renderTemplate(all.slice(0, 4))).toContain('falls by 3.8 PRs {F3}');
  });

  it('never mentions the backtest', () => {
    expect(renderTemplate(all)).not.toMatch(/holdout|naive|backtest|forecast/i);
  });

  it('keeps three sentences when there are no facts at all', () => {
    const text = renderTemplate([]);
    expect(validateExplanation(text, [], 13)).toEqual({ ok: true });
    expect(text).toContain('The twin holds no lead time');
  });
});
