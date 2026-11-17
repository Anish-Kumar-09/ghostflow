import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { arbModel, type GeneratedAuxiliary } from '../testing/arb-model.testutil.ts';
import { checkText } from '../testing/base-model.testutil.ts';

/**
 * The ordering rule of requirement 5.1, replayed on the generator's own list: at each place,
 * the Auxiliary whose A Equation comes first among those whose dependencies are all placed.
 */
function replayOrder(auxiliaries: readonly GeneratedAuxiliary[]): string[] {
  const placed: string[] = [];
  const done = new Set<string>();
  let remaining = [...auxiliaries];
  while (remaining.length > 0) {
    const ready = remaining.filter((aux) => aux.dependsOn.every((name) => done.has(name)));
    const next = ready.reduce<GeneratedAuxiliary | undefined>((best, aux) => (best === undefined || aux.line < best.line ? aux : best), undefined);
    if (next === undefined) throw new Error('the generator produced a cycle among Auxiliaries');
    placed.push(next.name);
    done.add(next.name);
    remaining = remaining.filter((aux) => aux !== next);
  }
  return placed;
}

/**
 * The Cycle_Groups of the dependency list, from its transitive closure: the sets of
 * Auxiliaries that each reach themselves and one another through one or more dependencies.
 */
function cycleGroupsOf(auxiliaries: readonly GeneratedAuxiliary[]): string[][] {
  const names = auxiliaries.map((aux) => aux.name);
  const reach = new Map<string, Set<string>>(auxiliaries.map((aux) => [aux.name, new Set(aux.dependsOn)] as const));
  const reachOf = (name: string): Set<string> => reach.get(name) ?? new Set();
  for (const through of names) {
    for (const from of names) {
      if (reachOf(from).has(through)) for (const to of reachOf(through)) reachOf(from).add(to);
    }
  }
  const groups = new Map<string, string[]>();
  for (const name of names) {
    if (!reachOf(name).has(name)) continue;
    const group = names.filter((other) => reachOf(name).has(other) && reachOf(other).has(name));
    groups.set(group.join(','), group);
  }
  return [...groups.values()];
}

describe('Evaluation order properties', () => {
  // Feature: dynamo-interpreter, Property 4: Auxiliary ordering
  it('Property 4: Auxiliary ordering', () => {
    // Validates: Requirements 5.5, 5.1
    fc.assert(
      fc.property(arbModel(), (generated) => {
        const result = checkText(generated.text);
        expect(result.ok, result.ok ? '' : JSON.stringify(result.diagnostics)).toBe(true);
        if (!result.ok) return;

        const order = result.model.auxiliaryOrder;
        const names = generated.auxiliaries.map((aux) => aux.name);
        expect([...order].sort()).toEqual([...names].sort());

        const position = new Map(order.map((name, index) => [name, index] as const));
        for (const aux of generated.auxiliaries) {
          for (const dependency of aux.dependsOn) {
            expect(position.get(dependency), `${aux.name} must come after ${dependency}`).toBeLessThan(position.get(aux.name) ?? -1);
          }
        }
        expect(order).toEqual(replayOrder(generated.auxiliaries));
      }),
      { numRuns: 100 },
    );
  });

  // Feature: dynamo-interpreter, Property 5: Cycle detection
  it('Property 5: Cycle detection', () => {
    // Validates: Requirements 5.6, 5.3
    fc.assert(
      fc.property(arbModel({ insertCycle: true }), (generated) => {
        const result = checkText(generated.text);
        expect(result.ok).toBe(false);
        if (result.ok) return;
        // Other defects do not occur; C_INITIAL_CYCLE may accompany a same-step cycle and is outside this property.
        for (const diagnostic of result.diagnostics) expect(['C_SIMULTANEOUS', 'C_INITIAL_CYCLE']).toContain(diagnostic.code);

        const groups = cycleGroupsOf(generated.auxiliaries);
        expect(groups.length).toBeGreaterThan(0);
        const simultaneous = result.diagnostics.filter((diagnostic) => diagnostic.code === 'C_SIMULTANEOUS');
        expect(simultaneous).toHaveLength(groups.length);

        const lineOf = new Map(generated.auxiliaries.map((aux) => [aux.name, aux.line] as const));
        const dependsOn = new Map(generated.auxiliaries.map((aux) => [aux.name, aux.dependsOn] as const));
        const reported = new Set<number>();
        for (const diagnostic of simultaneous) {
          const cycle = diagnostic.cycle ?? [];
          const names = cycle.map((member) => member.name);
          expect(names.length).toBeGreaterThan(0);
          expect(new Set(names).size).toBe(names.length);

          // The cycle lies in one Cycle_Group, and each group is reported once.
          const index = groups.findIndex((group) => group.includes(names[0] ?? ''));
          expect(index).toBeGreaterThanOrEqual(0);
          for (const name of names) expect(groups[index]).toContain(name);
          expect(reported.has(index)).toBe(false);
          reported.add(index);

          // Each Auxiliary depends on the next, and the last on the first.
          names.forEach((name, position) => {
            expect(dependsOn.get(name), `${name} must depend on the next listed Auxiliary`).toContain(names[(position + 1) % names.length]);
          });

          // Lines, the earliest A Equation first, and the Diagnostic on that Equation (Body in column 3).
          for (const member of cycle) expect(member.line).toBe(lineOf.get(member.name));
          expect(cycle[0]?.line).toBe(Math.min(...cycle.map((member) => member.line)));
          expect(diagnostic.line).toBe(cycle[0]?.line);
          expect(diagnostic.column).toBe(3);
        }
        expect(reported.size).toBe(groups.length);
      }),
      { numRuns: 100 },
    );
  });
});
