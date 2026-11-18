import * as fc from 'fast-check';
import { drawFrom, type Draw } from './model-expr.testutil.ts';

/**
 * The Guarded_Drain_Model generator (Property 9): Model_Texts in which every Level is a
 * Count_Level that starts at a non-negative value, every inflow is non-negative by
 * construction, and each Level has at most one outflow, written `MIN(D,L.K/DT)` or
 * `CLIP(L.K/DT,D,D,L.K/DT)` with D non-negative. Such a Level cannot go below zero, apart
 * from the rounding of `L.K/DT` (Negativity_Tolerance).
 *
 * D is a non-negative Given_Constant or an Auxiliary `MAX(0,...)`. An inflow is a
 * non-negative Given_Constant, a `MAX(0,...)` expression, or the outflow of another Level.
 * Every Equation has a Units_Declaration, so the models are Checker-clean.
 */

export interface GuardedModel {
  readonly text: string;
  /** The Count_Levels, in source order. */
  readonly levels: readonly string[];
}

const FLOW = '(UNITS: items/week)';

function build(draw: Draw): GuardedModel {
  const lines: string[] = ['*GUARDED DRAIN MODEL'];
  const dt = draw.pick([0.125, 0.25, 0.5]);
  lines.push(`SPEC DT=${dt}/LENGTH=${dt * draw.int(1, 100)}/PRTPER=0/PLTPER=0 (UNITS: week)`);

  // Non-negative constants: capacities of flow, and a horizon in weeks.
  const capacityCount = draw.int(1, 4);
  const capacities = Array.from({ length: capacityCount }, (_, index) => `CAP${index + 1}`);
  for (const name of capacities) lines.push(`C ${name}=${draw.int(0, 40) / 2} ${FLOW}`);
  lines.push(`C H=${draw.int(2, 40)} (UNITS: week)`);

  const levels = Array.from({ length: draw.int(1, 4) }, (_, index) => `LV${index + 1}`);
  const capacity = (): string => draw.pick(capacities);
  /** A non-negative flow expression of the form MAX(0,...): it can reach 0, so a guard can bind. */
  const demand = (): string =>
    draw.pick([
      `MAX(0,${capacity()}*(1-TIME.K/H))`,
      `MAX(0,${capacity()}-${capacity()})`,
      `MAX(0,${capacity()}-${draw.pick(levels)}.K/H)`,
      `MAX(0,${capacity()}*TIME.K/H-${capacity()})`,
    ]);

  const outflow = new Map<string, string>(); // Level -> its outflow Rate
  const otherEquations: string[] = [];
  levels.forEach((level, index) => {
    if (draw.chance(85)) {
      const drain = draw.chance(50) ? capacity() : `DEM${index + 1}.K`;
      if (drain.startsWith('DEM')) otherEquations.push(`A DEM${index + 1}.K=${demand()} ${FLOW}`);
      const guard = draw.chance(50) ? `MIN(${drain},${level}.K/DT)` : `CLIP(${level}.K/DT,${drain},${drain},${level}.K/DT)`;
      outflow.set(level, `OUT${index + 1}`);
      otherEquations.push(`R OUT${index + 1}.KL=${guard} ${FLOW}`);
    }
  });

  let inflowCount = 0;
  const levelEquations: string[] = [];
  levels.forEach((level) => {
    const terms: string[] = [];
    for (let n = draw.int(0, 2); n > 0; n -= 1) {
      const transfers = [...outflow.entries()].filter(([source]) => source !== level).map(([, rate]) => rate);
      if (transfers.length > 0 && draw.chance(40)) {
        terms.push(`${draw.pick(transfers)}.JK`);
      } else {
        inflowCount += 1;
        const rate = `IN${inflowCount}`;
        otherEquations.push(`R ${rate}.KL=${draw.chance(50) ? capacity() : demand()} ${FLOW}`);
        terms.push(`${rate}.JK`);
      }
    }
    const own = outflow.get(level);
    if (own === undefined && terms.length === 0) {
      inflowCount += 1;
      otherEquations.push(`R IN${inflowCount}.KL=${capacity()} ${FLOW}`);
      terms.push(`IN${inflowCount}.JK`);
    }
    const sum = terms.join('+') + (own === undefined ? '' : `-${own}.JK`);
    levelEquations.push(`L ${level}.K=${level}.J+(DT)(${sum}) (UNITS: items)`, `N ${level}=${draw.int(0, 400) / 2} (UNITS: items)`);
  });

  return { text: [...lines, ...levelEquations, ...otherEquations].join('\n'), levels };
}

/** Guarded_Drain_Models. */
export function arbGuardedModel(): fc.Arbitrary<GuardedModel> {
  return fc.gen().map((gen) => build(drawFrom(gen)));
}
