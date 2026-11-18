import type { Draw, UnitClass } from './model-expr.testutil.ts';

/** An Auxiliary whose right side may still change: the `insertCycle` option appends to it. */
export interface CycleDraft {
  readonly variable: { readonly name: string; readonly cls: UnitClass };
  text: string;
  /** Whether SMOOTH defines it, which gives it no same-step dependency. */
  readonly smooth: boolean;
  /** The Auxiliaries that its right side references with `.K`. */
  readonly dependsOn: Set<string>;
}

/** The fewest dependencies by which Auxiliary `from` depends on Auxiliary `target`, or null when it does not. */
function distance(from: string, target: string, edges: ReadonlyMap<string, ReadonlySet<string>>): number | null {
  const seen = new Set<string>([from]);
  let frontier = [from];
  for (let steps = 1; frontier.length > 0; steps += 1) {
    const next: string[] = [];
    for (const name of frontier) {
      for (const dependency of edges.get(name) ?? []) {
        if (dependency === target) return steps;
        if (!seen.has(dependency)) {
          seen.add(dependency);
          next.push(dependency);
        }
      }
    }
    frontier = next;
  }
  return null;
}

/**
 * Closes one to three same-step cycles: `X` gets a term `+0*Y.K`, where `Y` has the same
 * unit class and depends on `X` already (a cycle through others), or `Y` is `X` (a cycle
 * of one). Neither is defined by SMOOTH, which would leave the cycle open. Longer paths
 * are favoured, so that cycles of several Auxiliaries occur often.
 */
export function insertCycles(draw: Draw, drafts: readonly CycleDraft[]): void {
  const edges = new Map(drafts.map((draft) => [draft.variable.name, draft.dependsOn] as const));
  const closable = drafts.filter((draft) => !draft.smooth);
  for (let count = draw.int(1, 3); count > 0; count -= 1) {
    const pairs = closable.flatMap((from) =>
      closable.flatMap((to) => {
        const steps = to === from || to.variable.cls !== from.variable.cls ? null : distance(to.variable.name, from.variable.name, edges);
        return steps === null ? [] : [{ from, to, steps }];
      }),
    );
    const longer = pairs.filter((pair) => pair.steps >= 2);
    const pool = longer.length > 0 && draw.chance(50) ? longer : pairs;
    const pair = pool.length > 0 && draw.chance(85) ? draw.pick(pool) : { from: draw.pick(closable), to: null };
    const to = pair.to ?? pair.from;
    pair.from.text = `${pair.from.text}+0*${to.variable.name}.K`;
    pair.from.dependsOn.add(to.variable.name);
  }
}
