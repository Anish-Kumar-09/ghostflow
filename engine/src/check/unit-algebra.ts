import type { UnitExpr } from '../ast.ts';
import { compareCodeUnits } from '../text.ts';

/**
 * Normalized unit forms (requirement 6.3). A unit is a list of terms, each a lower-cased
 * Unit_Name with a non-zero exponent, sorted by code units. Exponents are `bigint`, so
 * nested groups such as `((a^99)^99)^99` multiply exactly. Two units are equal when their
 * lists are equal. A Unit is a value: no function here changes one.
 */

export interface UnitTerm {
  readonly name: string;
  readonly exponent: bigint;
}

export type Unit = readonly UnitTerm[];

/** The empty normalized form: `1`, `dimensionless` and `prs/prs`. */
export const DIMENSIONLESS: Unit = [];

/** One Unit_Name with exponent 1, as the Time_Unit is. */
export function singleUnit(name: string): Unit {
  return [{ name: name.toLowerCase(), exponent: 1n }];
}

/** The terms of `a` and `b` with the exponent of `b` multiplied by `sign`, merged by Name; zero exponents are dropped. */
function combine(a: Unit, b: Unit, sign: 1n | -1n): Unit {
  const exponents = new Map<string, bigint>();
  for (const { name, exponent } of a) exponents.set(name, (exponents.get(name) ?? 0n) + exponent);
  for (const { name, exponent } of b) exponents.set(name, (exponents.get(name) ?? 0n) + sign * exponent);
  return [...exponents.entries()]
    .filter(([, exponent]) => exponent !== 0n)
    .sort(([left], [right]) => compareCodeUnits(left, right))
    .map(([name, exponent]) => ({ name, exponent }));
}

export function multiplyUnits(a: Unit, b: Unit): Unit {
  return combine(a, b, 1n);
}

export function divideUnits(a: Unit, b: Unit): Unit {
  return combine(a, b, -1n);
}

export function unitsEqual(a: Unit, b: Unit): boolean {
  return a.length === b.length && a.every((term, index) => term.name === b[index]?.name && term.exponent === b[index]?.exponent);
}

/** The written form: `name` or `name^e` joined by `*`, and `1` for the empty form. */
export function writeUnit(unit: Unit): string {
  if (unit.length === 0) return '1';
  return unit.map(({ name, exponent }) => (exponent === 1n ? name : `${name}^${exponent}`)).join('*');
}

/** The exponent of a unit factor. The Parser gives whole numbers; anything else counts as 1, so the Checker cannot throw. */
function exponentOf(exponent: number | null): bigint {
  return exponent !== null && Number.isInteger(exponent) ? BigInt(exponent) : 1n;
}

/** A unit raised to a power: every exponent is multiplied by `power`. */
function raise(unit: Unit, power: bigint): Unit {
  return power === 0n ? DIMENSIONLESS : unit.map(({ name, exponent }) => ({ name, exponent: exponent * power }));
}

/**
 * The normalized form of a unit expression: `^n` applies to its operand before `*` and `/`,
 * which apply left to right. The walk uses an explicit stack, so any nesting depth is safe.
 */
export function normalizeUnit(root: UnitExpr): Unit {
  type Task = { readonly expr: UnitExpr; readonly visited: boolean };
  const tasks: Task[] = [{ expr: root, visited: false }];
  const results: Unit[] = [];

  for (let task = tasks.pop(); task !== undefined; task = tasks.pop()) {
    const { expr } = task;
    if (expr.kind === 'product') {
      if (!task.visited) {
        tasks.push({ expr, visited: true }, { expr: expr.right, visited: false }, { expr: expr.left, visited: false });
        continue;
      }
      const right = results.pop() ?? DIMENSIONLESS;
      const left = results.pop() ?? DIMENSIONLESS;
      results.push(expr.op === '*' ? multiplyUnits(left, right) : divideUnits(left, right));
    } else if (expr.kind === 'group') {
      if (!task.visited) {
        tasks.push({ expr, visited: true }, { expr: expr.inner, visited: false });
        continue;
      }
      results.push(raise(results.pop() ?? DIMENSIONLESS, exponentOf(expr.exponent)));
    } else if (expr.kind === 'name') {
      results.push(raise([{ name: expr.name.toLowerCase(), exponent: 1n }], exponentOf(expr.exponent)));
    } else {
      results.push(DIMENSIONLESS); // `1` and `dimensionless`, with any exponent
    }
  }
  return results.pop() ?? DIMENSIONLESS;
}
