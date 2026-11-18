import { describe, expect, it } from 'vitest';
import {
  CALIBRATION_VARIABLES,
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
    const result = validateExplanation(`${GOOD} It matters {F9}.`, facts, 13);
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

  it('rejects 2 and 6 sentences', () => {
    expect(validateExplanation('Lead time is 3.6 weeks {F2}. Done.', facts, 13)).toMatchObject({ ok: false });
    expect(validateExplanation('A. B. C. D. E. F.', facts, 13)).toMatchObject({ ok: false });
    expect(validateExplanation('A. B. C. D. E.', facts, 13)).toEqual({ ok: true });
  });

  it('does not count a decimal point as the end of a sentence', () => {
    // Two sentences if "3.6" split in two would give four.
    const result = validateExplanation('Lead time is 3.6 weeks {F2}. Done.', facts, 13);
    expect(result.ok ? '' : result.reason).toContain('2 sentences');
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

describe('renderTemplate (criteria 5.2, 5.6)', () => {
  const calibrationFacts: Fact[] = [
    { id: 'F5', role: 'calibration', runId: 'hhh', variable: CALIBRATION_VARIABLES.holdoutMerges, week: null, value: 0.184, display: '18.4%', unit: '%' },
    { id: 'F6', role: 'calibration', runId: 'hhh', variable: CALIBRATION_VARIABLES.naiveMerges, week: null, value: 0.389, display: '38.9%', unit: '%' },
  ];
  const all = [...facts, ...calibrationFacts];

  it('writes five sentences that pass the validator', () => {
    const text = renderTemplate(all, { verdict: 'does-not' });
    expect(validateExplanation(text, all, 13)).toEqual({ ok: true });
  });

  it('states a does-not verdict in the closing sentence', () => {
    const text = renderTemplate(all, { verdict: 'does-not' });
    const closing = text.slice(text.lastIndexOf('On the holdout weeks'));
    expect(closing).toContain('did not beat a naive forecast');
    expect(closing).toContain('18.4% {F5}');
    expect(closing).toContain('38.9% {F6}');
  });

  it('says not measurable for an error that has no fact, and still passes', () => {
    const text = renderTemplate(facts, { verdict: 'beats-baseline' });
    expect(text).toContain('its merges per week error is not measurable');
    expect(text).toContain('its open PRs error is not measurable');
    expect(text).toContain('the twin beat a naive forecast');
    expect(validateExplanation(text, facts, 13)).toEqual({ ok: true });
  });

  it('shows a fall for a negative change and a rise for a positive one', () => {
    expect(renderTemplate(all, { verdict: 'does-not' })).toContain('a fall of 0.3 weeks {F3}');
    const rising = facts.map((fact) => (fact.id === 'F3' ? { ...fact, value: 0.33 } : fact));
    expect(renderTemplate(rising, { verdict: 'does-not' })).toContain('a rise of 0.3 weeks {F3}');
  });

  it('keeps five sentences when there are no facts at all', () => {
    const text = renderTemplate([], { verdict: 'does-not' });
    expect(validateExplanation(text, [], 13)).toEqual({ ok: true });
    expect(text).toContain('The twin holds no lead time figure');
  });
});
