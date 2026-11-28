import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { compareErrors } from './describe-calibration.ts';

const error = fc.option(fc.double({ min: 0, max: 5, noNaN: true }), { nil: null });

describe('compareErrors', () => {
  // Feature: resurrection-ui, Property 4: The row wording agrees with the errors
  it('Property 4: says lower, higher, equal or not measurable exactly as the numbers compare', () => {
    fc.assert(
      fc.property(error, error, (holdout, naive) => {
        const { word, bothAbove100 } = compareErrors(holdout, naive);
        if (holdout === null || naive === null) {
          expect(word).toBe('not measurable');
          expect(bothAbove100).toBe(false);
          return;
        }
        expect(word === 'lower').toBe(holdout < naive);
        expect(word === 'higher').toBe(holdout > naive);
        expect(word === 'equal').toBe(holdout === naive);
        expect(bothAbove100).toBe(holdout > 1 && naive > 1);
      }),
      { numRuns: 300 },
    );
  });

  it('handles the equal and boundary cases', () => {
    expect(compareErrors(0.5, 0.5)).toEqual({ word: 'equal', bothAbove100: false });
    expect(compareErrors(1, 1)).toEqual({ word: 'equal', bothAbove100: false });
    expect(compareErrors(1.341, 1.384)).toEqual({ word: 'lower', bothAbove100: true });
    expect(compareErrors(null, 0.2).word).toBe('not measurable');
  });
});