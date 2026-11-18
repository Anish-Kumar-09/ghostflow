// Feature: twin-app, Property 4: Ghost count is proportional to the rework flow
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { GHOSTS_PER_PR_WEEK, ghostPlan } from './ghosts.ts';

const arbRate = fc.double({ min: 0, max: 200, noNaN: true });

describe('Property 4: ghost count is proportional to the rework flow', () => {
  it('is monotone: a lower rate never has more ghosts than a higher one', () => {
    fc.assert(
      fc.property(arbRate, arbRate, (a, b) => {
        const [low, high] = a <= b ? [a, b] : [b, a];
        expect(ghostPlan(low).length).toBeLessThanOrEqual(ghostPlan(high).length);
      }),
      { numRuns: 100 },
    );
  });

  it('equals round(rate * scale)', () => {
    fc.assert(
      fc.property(arbRate, fc.constantFrom(GHOSTS_PER_PR_WEEK, 0.5, 2), (rate, scale) => {
        expect(ghostPlan(rate, scale).length).toBe(Math.round(rate * scale));
      }),
      { numRuns: 100 },
    );
  });

  it('returns equal plans for equal arguments', () => {
    fc.assert(
      fc.property(arbRate, (rate) => {
        expect(ghostPlan(rate)).toEqual(ghostPlan(rate));
      }),
      { numRuns: 100 },
    );
  });
});
