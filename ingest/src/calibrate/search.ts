/** The constants the engine search fits. Every other constant is measured. */
export const FITTED_NAMES = ['REVRATE', 'REVDLY', 'REWTIM'] as const;
export type FittedName = (typeof FITTED_NAMES)[number];
export type Fitted = { readonly [K in FittedName]: number };
export type Grids = { readonly [K in FittedName]: readonly number[] };

/** `count` values from `low` to `high`, equally spaced in ratio, rounded to 4 decimals. */
export function geometricGrid(low: number, high: number, count: number): number[] {
  const values: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const value = low * Math.pow(high / low, i / (count - 1));
    values.push(Math.round(value * 10_000) / 10_000);
  }
  return values;
}

/**
 * The fixed grids of the design: `REVRATE` 0.5 to 8 PRs per week per reviewer, `REVDLY` 0.1 to 4 weeks and
 * `REWTIM` 0.5 to 6 weeks, each about 19% apart.
 */
export const DEFAULT_GRIDS: Grids = {
  REVRATE: geometricGrid(0.5, 8, 17),
  REVDLY: geometricGrid(0.1, 4, 23),
  REWTIM: geometricGrid(0.5, 6, 16),
};

export const MAX_SWEEPS = 10;

export interface SearchResult {
  readonly fitted: Fitted;
  readonly loss: number;
  readonly sweeps: number;
  readonly evaluations: number;
}

/**
 * Deterministic coordinate search. It starts at the middle value of each grid and sweeps the constants in a
 * fixed order (`REVRATE`, `REVDLY`, `REWTIM`); each coordinate moves to the grid value with the lowest loss while
 * the others stay put, and a tie goes to the lower grid index. It stops after a sweep that changes nothing, or after
 * 10 sweeps. `loss` may return infinity for a value the engine rejects; that value then loses to any finite one.
 */
export function coordinateSearch(grids: Grids, loss: (fitted: Fitted) => number, maxSweeps = MAX_SWEEPS): SearchResult {
  const index: Record<FittedName, number> = { REVRATE: 0, REVDLY: 0, REWTIM: 0 };
  for (const name of FITTED_NAMES) {
    if (grids[name].length === 0) throw new Error(`Expected a grid for ${name} with at least one value.`);
    index[name] = Math.floor((grids[name].length - 1) / 2);
  }
  const at = (): Fitted => ({
    REVRATE: grids.REVRATE[index.REVRATE] ?? Number.NaN,
    REVDLY: grids.REVDLY[index.REVDLY] ?? Number.NaN,
    REWTIM: grids.REWTIM[index.REWTIM] ?? Number.NaN,
  });

  let evaluations = 0;
  let best = loss(at());
  evaluations += 1;
  let sweeps = 0;
  while (sweeps < maxSweeps) {
    sweeps += 1;
    let changed = false;
    for (const name of FITTED_NAMES) {
      let bestIndex = index[name];
      let bestLoss = best;
      grids[name].forEach((_, candidate) => {
        if (candidate === index[name]) return;
        const trial = { ...at(), [name]: grids[name][candidate] ?? Number.NaN } as Fitted;
        const value = loss(trial);
        evaluations += 1;
        if (value < bestLoss || (value === bestLoss && candidate < bestIndex)) {
          bestLoss = value;
          bestIndex = candidate;
        }
      });
      if (bestIndex !== index[name]) {
        index[name] = bestIndex;
        best = bestLoss;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return { fitted: at(), loss: best, sweeps, evaluations };
}
