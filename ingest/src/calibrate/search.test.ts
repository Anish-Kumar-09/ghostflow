import { describe, expect, it } from 'vitest';
import { coordinateSearch, DEFAULT_GRIDS, geometricGrid, MAX_SWEEPS, type Fitted, type Grids } from './search.ts';

const SMALL: Grids = { REVRATE: [1, 2, 3, 4, 5], REVDLY: [1, 2, 3], REWTIM: [1, 2, 3, 4] };

describe('geometricGrid and the default grids', () => {
  it('runs from low to high with an equal ratio, rounded to 4 decimals', () => {
    const grid = geometricGrid(1, 16, 5);
    expect(grid).toEqual([1, 2, 4, 8, 16]);
  });

  it('REVRATE covers 0.5 to 8, REVDLY 0.1 to 4 and REWTIM 0.5 to 6', () => {
    for (const [name, low, high] of [['REVRATE', 0.5, 8], ['REVDLY', 0.1, 4], ['REWTIM', 0.5, 6]] as const) {
      const grid = DEFAULT_GRIDS[name];
      expect(grid[0], name).toBe(low);
      expect(grid[grid.length - 1], name).toBe(high);
      for (let i = 1; i < grid.length; i += 1) expect(grid[i] ?? 0, name).toBeGreaterThan(grid[i - 1] ?? 0);
    }
  });
});

describe('coordinateSearch (criterion 4.2)', () => {
  const bowl = (target: Fitted) => (f: Fitted) =>
    (f.REVRATE - target.REVRATE) ** 2 + (f.REVDLY - target.REVDLY) ** 2 + (f.REWTIM - target.REWTIM) ** 2;

  it('finds the grid point with the lowest loss', () => {
    const result = coordinateSearch(SMALL, bowl({ REVRATE: 4, REVDLY: 3, REWTIM: 1 }));
    expect(result.fitted).toEqual({ REVRATE: 4, REVDLY: 3, REWTIM: 1 });
    expect(result.loss).toBe(0);
  });

  it('starts at the middle value of each grid', () => {
    const seen: Fitted[] = [];
    coordinateSearch(SMALL, (f) => {
      seen.push(f);
      return 0;
    });
    expect(seen[0]).toEqual({ REVRATE: 3, REVDLY: 2, REWTIM: 2 });
  });

  it('is deterministic: the same loss gives the same path and result', () => {
    const run = () => {
      const calls: string[] = [];
      const result = coordinateSearch(DEFAULT_GRIDS, (f) => {
        calls.push(`${f.REVRATE}/${f.REVDLY}/${f.REWTIM}`);
        return Math.abs(Math.log(f.REVRATE / 2)) + Math.abs(Math.log(f.REVDLY / 0.5)) + Math.abs(Math.log(f.REWTIM / 2));
      });
      return { result, calls };
    };
    expect(run()).toEqual(run());
  });

  it('stops after a sweep that changes nothing', () => {
    // The start is already the best point: one sweep checks every other value once and stops.
    const result = coordinateSearch(SMALL, bowl({ REVRATE: 3, REVDLY: 2, REWTIM: 2 }));
    expect(result.sweeps).toBe(1);
    expect(result.evaluations).toBe(1 + (5 - 1) + (3 - 1) + (4 - 1));
  });

  it('stops after 10 sweeps at most', () => {
    // A loss that always prefers the neighbour in turn never settles.
    let n = 0;
    const result = coordinateSearch(SMALL, () => {
      n += 1;
      return -n;
    });
    expect(result.sweeps).toBe(MAX_SWEEPS);
  });

  it('gives a tie to the lower grid index', () => {
    const result = coordinateSearch(SMALL, () => 1);
    // Every value ties, so each coordinate moves to index 0.
    expect(result.fitted).toEqual({ REVRATE: 1, REVDLY: 1, REWTIM: 1 });
  });

  it('a value with infinite loss loses to any finite one', () => {
    const result = coordinateSearch(SMALL, (f) => (f.REVDLY === 3 ? Number.POSITIVE_INFINITY : f.REVRATE + f.REVDLY + f.REWTIM));
    expect(result.fitted.REVDLY).not.toBe(3);
    expect(Number.isFinite(result.loss)).toBe(true);
  });

  it('reports an infinite loss when every value fails', () => {
    expect(coordinateSearch(SMALL, () => Number.POSITIVE_INFINITY).loss).toBe(Number.POSITIVE_INFINITY);
  });

  it('refuses an empty grid', () => {
    expect(() => coordinateSearch({ ...SMALL, REVDLY: [] }, () => 0)).toThrow(/grid for REVDLY/);
  });
});
