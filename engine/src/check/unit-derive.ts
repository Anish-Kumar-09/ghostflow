import type { Expr, Pos } from '../ast.ts';
import { ARGUMENT_COUNTS } from './builtins.ts';
import { DIMENSIONLESS, divideUnits, multiplyUnits, unitsEqual, writeUnit, type Unit } from './unit-algebra.ts';

/**
 * Derives the units of an expression (requirements 6.4 to 6.6). Each node gets one of
 * three results, bottom up:
 *
 * - `literal`: a Literal_Expression, which takes the units that its position requires;
 * - `unit`: units known;
 * - `poison`: units unknown, because a Name is undefined, misused or undeclared, a call has
 *   the wrong number of arguments, or the node holds a mismatch. A comparison with poison
 *   is skipped and gives poison, so each defect is reported once.
 *
 * The walk uses an explicit stack, so an expression of any depth is safe.
 */

type RefNode = Extract<Expr, { readonly kind: 'ref' }>;
type CallNode = Extract<Expr, { readonly kind: 'call' }>;

export type Derived =
  | { readonly kind: 'literal' }
  | { readonly kind: 'unit'; readonly unit: Unit }
  | { readonly kind: 'poison' };

export interface Mismatch {
  readonly pos: Pos;
  readonly message: string;
}

export interface DeriveEnv {
  /** The Time_Unit, or null in a model without one. */
  readonly timeUnit: Unit | null;
  /** The units of a reference, or null when they are unknown. `DT` and `TIME` have the Time_Unit. */
  readonly unitOfReference: (reference: RefNode) => Unit | null;
  /** Whether a Name is a Table. */
  readonly isTable: (name: string) => boolean;
}

const LITERAL: Derived = { kind: 'literal' };
const POISON: Derived = { kind: 'poison' };

function known(unit: Unit): Derived {
  return { kind: 'unit', unit };
}

function childrenOf(node: Expr): readonly Expr[] {
  switch (node.kind) {
    case 'unary':
      return [node.operand];
    case 'paren':
      return [node.inner];
    case 'binary':
      return [node.left, node.right];
    case 'call':
      return node.args;
    case 'num':
    case 'ref':
      return [];
  }
}

/** The units of an operand of `*` or `/`, which requires none: a literal is dimensionless. */
function operandUnit(operand: Derived): Unit | null {
  if (operand.kind === 'literal') return DIMENSIONLESS;
  return operand.kind === 'unit' ? operand.unit : null;
}

/**
 * Two members that must have equal units. A literal takes the units of the other member;
 * two literals are a literal; two different units are a mismatch, reported through
 * `mismatch` with both written forms.
 */
function equalGroup(a: Derived, b: Derived, mismatch: (left: string, right: string) => void): Derived {
  if (a.kind === 'poison' || b.kind === 'poison') return POISON;
  if (a.kind === 'literal') return b;
  if (b.kind === 'literal') return a;
  if (unitsEqual(a.unit, b.unit)) return a;
  mismatch(writeUnit(a.unit), writeUnit(b.unit));
  return POISON;
}

/** Derives the units of `root`. The mismatches come in no particular order. */
export function deriveUnits(root: Expr, env: DeriveEnv): { readonly result: Derived; readonly mismatches: readonly Mismatch[] } {
  const mismatches: Mismatch[] = [];
  const record = (pos: Pos, message: string): void => void mismatches.push({ pos, message });

  const timeArgument = (call: CallNode, index: number, argument: Derived | undefined): void => {
    if (argument?.kind !== 'unit' || env.timeUnit === null || unitsEqual(argument.unit, env.timeUnit)) return;
    record(
      call.pos,
      `Expected argument ${index + 1} of ${call.fn}, a time argument, to have the Time_Unit '${writeUnit(env.timeUnit)}', but it has units '${writeUnit(argument.unit)}'.`,
    );
  };

  const argumentPair = (call: CallNode, first: number, second: number, args: readonly Derived[]): Derived =>
    equalGroup(args[first] ?? POISON, args[second] ?? POISON, (left, right) =>
      record(
        call.pos,
        `Expected arguments ${first + 1} and ${second + 1} of ${call.fn} to have equal units, but argument ${first + 1} has units '${left}' and argument ${second + 1} has units '${right}'.`,
      ),
    );

  /** The result of a call with the right number of arguments, whose arguments are `args`. */
  const callResult = (call: CallNode, args: readonly Derived[]): Derived => {
    const first = args[0] ?? POISON;
    switch (call.fn) {
      case 'MIN':
      case 'MAX':
      case 'SWITCH':
        return argumentPair(call, 0, 1, args);
      case 'CLIP': {
        const result = argumentPair(call, 0, 1, args);
        argumentPair(call, 2, 3, args); // compared only
        return result;
      }
      case 'TABLE':
      case 'TABHL': {
        const table = call.args[0];
        const tableUnits = table?.kind === 'ref' && env.isTable(table.name) ? first : POISON;
        const input = operandUnit(args[1] ?? POISON);
        for (const [offset, limit] of args.slice(2).entries()) {
          if (input !== null && limit.kind === 'unit' && !unitsEqual(limit.unit, input)) {
            record(
              call.pos,
              `Expected argument ${offset + 3} of ${call.fn} to have the units of argument 2, '${writeUnit(input)}', but it has units '${writeUnit(limit.unit)}'.`,
            );
          }
        }
        return tableUnits;
      }
      case 'STEP':
        timeArgument(call, 1, args[1]);
        return first;
      case 'PULSE':
        timeArgument(call, 1, args[1]);
        timeArgument(call, 2, args[2]);
        return first;
      case 'RAMP': {
        timeArgument(call, 1, args[1]);
        if (first.kind === 'literal') return LITERAL;
        return first.kind === 'unit' && env.timeUnit !== null ? known(multiplyUnits(first.unit, env.timeUnit)) : POISON;
      }
      case 'SMOOTH':
      case 'DELAY1':
      case 'DELAY3':
        timeArgument(call, 1, args[1]);
        return first.kind === 'literal' ? known(DIMENSIONLESS) : first;
      case 'NOISE':
        return known(DIMENSIONLESS);
    }
  };

  const compute = (node: Expr, children: readonly Derived[]): Derived => {
    switch (node.kind) {
      case 'num':
        return LITERAL;
      case 'ref': {
        const unit = env.unitOfReference(node);
        return unit === null ? POISON : known(unit);
      }
      case 'unary':
      case 'paren':
        return children[0] ?? POISON;
      case 'binary': {
        const left = children[0] ?? POISON;
        const right = children[1] ?? POISON;
        if (node.op === '*' || node.op === '/') {
          const a = operandUnit(left);
          const b = operandUnit(right);
          if (a === null || b === null) return POISON;
          return known(node.op === '*' ? multiplyUnits(a, b) : divideUnits(a, b));
        }
        return equalGroup(left, right, (l, r) =>
          record(node.opPos, `Expected equal units on both sides of '${node.op}', but the left side has units '${l}' and the right side has units '${r}'.`),
        );
      }
      case 'call': {
        if (children.length !== ARGUMENT_COUNTS[node.fn]) return POISON;
        const before = mismatches.length;
        const result = callResult(node, children);
        return mismatches.length > before ? POISON : result;
      }
    }
  };

  type Frame = { readonly node: Expr; readonly visited: boolean };
  const frames: Frame[] = [{ node: root, visited: false }];
  const results: Derived[] = [];
  for (let frame = frames.pop(); frame !== undefined; frame = frames.pop()) {
    const children = childrenOf(frame.node);
    if (!frame.visited && children.length > 0) {
      frames.push({ node: frame.node, visited: true });
      for (let index = children.length - 1; index >= 0; index -= 1) {
        const child = children[index];
        if (child !== undefined) frames.push({ node: child, visited: false });
      }
      continue;
    }
    const derived = results.splice(results.length - children.length, children.length);
    results.push(compute(frame.node, derived));
  }
  return { result: results.pop() ?? POISON, mismatches };
}
