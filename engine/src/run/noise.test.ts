import { describe, expect, it } from 'vitest';
import { createNoise } from './noise.ts';

function draw(seed: number, count: number): number[] {
  const next = createNoise(seed);
  return Array.from({ length: count }, () => next());
}

describe('NOISE generator (requirement 9.8)', () => {
  it('gives the known answers of the design for Seed 0', () => {
    expect(draw(0, 3)).toEqual([-0.23357079131528735, -0.49967025429941714, -0.2767279725521803]);
  });

  it('gives the known answers of the design for Seed 4294967295', () => {
    expect(draw(4294967295, 3)).toEqual([0.39642261411063373, -0.310521743260324, 0.2156526781618595]);
  });

  it('gives the values u = 1144304738, 1416247 and 958946056 as (u - 2^31) / 2^32 for Seed 0', () => {
    const values = [1144304738, 1416247, 958946056].map((u) => (u - 2147483648) / 4294967296);
    expect(draw(0, 3)).toEqual(values);
  });

  it('keeps every value in [-0.5, 0.5) over 100000 draws', () => {
    for (const seed of [0, 1, 4294967295]) {
      const values = draw(seed, 100_000);
      expect(Math.min(...values), `seed ${seed}`).toBeGreaterThanOrEqual(-0.5);
      expect(Math.max(...values), `seed ${seed}`).toBeLessThan(0.5);
    }
  });

  it('spreads the values evenly: ten equal bins of 100000 draws, each within 5 percent of 10000', () => {
    for (const seed of [0, 12345, 4294967295]) {
      const bins = Array.from({ length: 10 }, () => 0);
      for (const value of draw(seed, 100_000)) {
        const index = Math.floor((value + 0.5) * 10);
        bins[index] = (bins[index] ?? 0) + 1;
      }
      for (const [index, count] of bins.entries()) {
        expect(count, `seed ${seed} bin ${index}`).toBeGreaterThan(9500);
        expect(count, `seed ${seed} bin ${index}`).toBeLessThan(10500);
      }
    }
  });

  it('gives the same sequence for the same Seed, whatever other generators did', () => {
    const first = createNoise(7);
    const other = createNoise(8);
    const sequence = [first(), first(), first()];
    other();
    other();
    const second = createNoise(7);
    expect([second(), second(), second()]).toEqual(sequence);
    expect(draw(7, 50)).toEqual(draw(7, 50));
  });

  it('gives different sequences for different Seeds', () => {
    expect(draw(1, 5)).not.toEqual(draw(2, 5));
    expect(draw(0, 5)).not.toEqual(draw(4294967295, 5));
  });
});
