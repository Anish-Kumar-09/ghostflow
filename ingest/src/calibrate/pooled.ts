import { codeUnitOrder } from '../canonical-json.ts';
import type { Snapshot } from '../snapshot.ts';
import { measureConstants, type Measured } from './measure.ts';
import { trainingView } from './views.ts';

/** A training window with fewer agent PRs than this cannot measure the agent multipliers (criterion 4.3). */
export const MIN_AGENT_PRS = 20;

export const MULTIPLIER_NAMES = ['AGSIZE', 'AGREV', 'AGDEF'] as const;
export type Multipliers = { readonly [K in (typeof MULTIPLIER_NAMES)[number]]: number };

export interface Pooled {
  readonly values: Multipliers;
  /** Snapshots the mean was taken over. 0 means no Snapshot qualified and the multipliers are the neutral 1. */
  readonly from: number;
}

/**
 * The agent multipliers a calibration uses. When the training window holds at least 20 agent PRs they are the
 * repository's own measurements and nothing is flagged. Otherwise all three come from the pool and are listed in
 * `pooled`; when no Snapshot in the pool qualifies they are 1, still listed, and `pooledFrom` is 0.
 */
export function resolveMultipliers(
  own: Pick<Measured, 'agentPrs' | 'AGSIZE' | 'AGREV' | 'AGDEF'>,
  pool: readonly Snapshot[],
  split: number,
): { readonly values: Multipliers; readonly pooled: readonly string[]; readonly pooledFrom: number } {
  if (own.agentPrs >= MIN_AGENT_PRS) {
    return { values: { AGSIZE: own.AGSIZE, AGREV: own.AGREV, AGDEF: own.AGDEF }, pooled: [], pooledFrom: 0 };
  }
  const pooled = pooledMultipliers(pool, split);
  return { values: pooled.values, pooled: [...MULTIPLIER_NAMES], pooledFrom: pooled.from };
}

/**
 * The mean of the measured agent multipliers over every Snapshot whose training window holds at least 20
 * agent PRs. Each Snapshot is read through its own training view at the same split, so a pooled value never
 * carries information from a holdout window. Snapshots are taken in code-unit order of `repo`, so the mean
 * does not depend on how the caller ordered them.
 */
export function pooledMultipliers(pool: readonly Snapshot[], split: number): Pooled {
  const measured = [...pool]
    .sort((a, b) => codeUnitOrder(a.repo, b.repo))
    .map((snapshot) => measureConstants(trainingView(snapshot, split)))
    .filter((m) => m.agentPrs >= MIN_AGENT_PRS);
  if (measured.length === 0) return { values: { AGSIZE: 1, AGREV: 1, AGDEF: 1 }, from: 0 };
  const mean = (pick: (m: (typeof measured)[number]) => number): number => {
    let total = 0;
    for (const m of measured) total += pick(m);
    return total / measured.length;
  };
  return {
    values: { AGSIZE: mean((m) => m.AGSIZE), AGREV: mean((m) => m.AGREV), AGDEF: mean((m) => m.AGDEF) },
    from: measured.length,
  };
}
