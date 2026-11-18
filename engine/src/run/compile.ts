import type { Expr } from '../ast.ts';
import { childrenOf } from '../check/expr-walk.ts';
import { pulseSteps, reach, tableValue } from './builtins.ts';

/**
 * Expressions as programs (requirements 8.4 and 9.9). Each right side is compiled once
 * into a flat list of operations in post-order, and evaluated with a number stack. Both
 * steps are iterative, so an expression of any depth runs without recursion. An operation
 * for a call comes after the operations of all its arguments, so a call evaluates every
 * argument, left to right, before it applies its function: a NOISE call in an argument that
 * the function does not return still draws its value.
 */

/** A number that the run sets and programs read: a constant, or the initial value of a Rate. */
export interface Cell {
  value: number;
}

/** The recorded values of one Variable, as a program sees it. */
export interface VariableState {
  readonly kind: 'level' | 'rate' | 'auxiliary';
  /** The value at each step, 0 to N. */
  readonly series: number[];
  /** The initial value of a Rate, which a `.JK` reference reads at step 0; null for a Level or Auxiliary. */
  readonly initial: Cell | null;
}

export type Op =
  | { readonly op: 'num'; readonly value: number }
  | { readonly op: 'cell'; readonly cell: Cell }
  /** `series[k + offset]`: a Level or Auxiliary with `.K` (offset 0) or a Level with `.J` (offset -1). */
  | { readonly op: 'at'; readonly series: readonly number[]; readonly offset: 0 | -1 }
  /** A Rate with `.JK`: its value at step k - 1, or its initial value at step 0. */
  | { readonly op: 'rate'; readonly series: readonly number[]; readonly initial: Cell }
  | { readonly op: 'time' }
  | { readonly op: 'neg' | 'add' | 'sub' | 'mul' | 'div' | 'min' | 'max' | 'clip' | 'switch' | 'noise' | 'step' | 'ramp' }
  /** TABLE or TABHL: the arguments are the Table (a placeholder), X, LOW, HIGH and INC. */
  | { readonly op: 'table'; readonly fn: 'TABLE' | 'TABHL'; readonly entries: readonly number[] }
  /** PULSE: its active steps are found once, from the first T and I that it sees, which are Constant_Expressions. */
  | { readonly op: 'pulse'; readonly active: { steps: Set<number> | null } };

export interface CompileEnv {
  readonly dt: number;
  readonly constants: ReadonlyMap<string, Cell>;
  readonly variables: ReadonlyMap<string, VariableState>;
  /** The entries of each Table. */
  readonly tables: ReadonlyMap<string, readonly number[]>;
}

/** What `execute` needs besides the program and the step. */
export interface Machine {
  readonly dt: number;
  /** N, the last step. */
  readonly steps: number;
  /** The next NOISE value of the run. */
  readonly noise: () => number;
  /** The number stack, shared by every program of the run. */
  readonly stack: number[];
}

type RefNode = Extract<Expr, { readonly kind: 'ref' }>;
type CallNode = Extract<Expr, { readonly kind: 'call' }>;

const BINARY_OPS = { '+': 'add', '-': 'sub', '*': 'mul', '/': 'div' } as const;

function referenceOp(reference: RefNode, env: CompileEnv): Op {
  const { name, subscript } = reference;
  if (name === 'DT') return { op: 'num', value: env.dt };
  if (name === 'TIME') return { op: 'time' };
  const constant = env.constants.get(name);
  if (constant !== undefined) return { op: 'cell', cell: constant };

  const variable = env.variables.get(name);
  // A Table Name, as argument 1 of TABLE or TABHL, takes a place on the stack and no value.
  if (variable === undefined) return { op: 'num', value: 0 };
  if (variable.initial !== null) {
    // A Rate: `.JK` reads the value of step k - 1, and no subscript (in an N Equation) its initial value.
    return subscript === 'JK' ? { op: 'rate', series: variable.series, initial: variable.initial } : { op: 'cell', cell: variable.initial };
  }
  // A Level or Auxiliary: `.K`, or no subscript at step 0, reads the value of step k; `.J` that of step k - 1.
  return { op: 'at', series: variable.series, offset: subscript === 'J' ? -1 : 0 };
}

function callOp(call: CallNode, env: CompileEnv): Op {
  switch (call.fn) {
    case 'MIN':
      return { op: 'min' };
    case 'MAX':
      return { op: 'max' };
    case 'CLIP':
      return { op: 'clip' };
    case 'SWITCH':
      return { op: 'switch' };
    case 'NOISE':
      return { op: 'noise' };
    case 'TABLE':
    case 'TABHL': {
      const table = call.args[0];
      const entries = table?.kind === 'ref' ? env.tables.get(table.name) : undefined;
      return { op: 'table', fn: call.fn, entries: entries ?? [] };
    }
    case 'STEP':
      return { op: 'step' };
    case 'RAMP':
      return { op: 'ramp' };
    case 'PULSE':
      return { op: 'pulse', active: { steps: null } };
    case 'SMOOTH':
    case 'DELAY1':
    case 'DELAY3':
      // The Checker makes such a call the whole right side of its Equation, which runs as a stage (`stages.ts`).
      throw new Error(`The call of ${call.fn} is not a part of a program: it is the whole right side of its Equation.`);
  }
}

/** The operation of a node, after the operations of its operands; null for a unary plus and for parentheses. */
function operationOf(node: Expr, env: CompileEnv): Op | null {
  switch (node.kind) {
    case 'num':
      return { op: 'num', value: node.value };
    case 'ref':
      return referenceOp(node, env);
    case 'unary':
      return node.op === '-' ? { op: 'neg' } : null;
    case 'paren':
      return null;
    case 'binary':
      return { op: BINARY_OPS[node.op] };
    case 'call':
      return callOp(node, env);
  }
}

/** Compiles an expression into a program. */
export function compileExpression(root: Expr, env: CompileEnv): Op[] {
  const program: Op[] = [];
  const frames: { readonly node: Expr; readonly visited: boolean }[] = [{ node: root, visited: false }];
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
    const operation = operationOf(frame.node, env);
    if (operation !== null) program.push(operation);
  }
  return program;
}

function pop(stack: number[]): number {
  return stack.pop() ?? Number.NaN;
}

/** Runs a program at step `k` and returns its value, which may be NaN or infinite (the caller checks). */
export function execute(program: readonly Op[], k: number, machine: Machine): number {
  const { stack } = machine;
  stack.length = 0;
  for (const instruction of program) {
    switch (instruction.op) {
      case 'num':
        stack.push(instruction.value);
        break;
      case 'cell':
        stack.push(instruction.cell.value);
        break;
      case 'at':
        stack.push(instruction.series[k + instruction.offset] ?? Number.NaN);
        break;
      case 'rate':
        stack.push(k === 0 ? instruction.initial.value : (instruction.series[k - 1] ?? Number.NaN));
        break;
      case 'time':
        stack.push(k * machine.dt);
        break;
      case 'neg':
        stack.push(-pop(stack));
        break;
      case 'add': {
        const right = pop(stack);
        stack.push(pop(stack) + right);
        break;
      }
      case 'sub': {
        const right = pop(stack);
        stack.push(pop(stack) - right);
        break;
      }
      case 'mul': {
        const right = pop(stack);
        stack.push(pop(stack) * right);
        break;
      }
      case 'div': {
        const right = pop(stack);
        stack.push(pop(stack) / right);
        break;
      }
      case 'min': {
        const q = pop(stack);
        const p = pop(stack);
        stack.push(p <= q ? p : q);
        break;
      }
      case 'max': {
        const q = pop(stack);
        const p = pop(stack);
        stack.push(p >= q ? p : q);
        break;
      }
      case 'clip': {
        const s = pop(stack);
        const r = pop(stack);
        const q = pop(stack);
        const p = pop(stack);
        stack.push(r >= s ? p : q);
        break;
      }
      case 'switch': {
        const r = pop(stack);
        const q = pop(stack);
        const p = pop(stack);
        stack.push(r === 0 ? p : q); // -0 === 0, so -0 selects P
        break;
      }
      case 'noise':
        stack.push(machine.noise());
        break;
      case 'table': {
        const inc = pop(stack);
        const high = pop(stack);
        const low = pop(stack);
        const x = pop(stack);
        pop(stack); // the Table
        stack.push(tableValue(instruction.fn, instruction.entries, x, low, high, inc));
        break;
      }
      case 'step': {
        const t = pop(stack);
        const h = pop(stack);
        stack.push(k >= reach(t, machine.dt, machine.steps) ? h : 0);
        break;
      }
      case 'ramp': {
        const t = pop(stack);
        const slope = pop(stack);
        const reached = reach(t, machine.dt, machine.steps);
        stack.push(k >= reached ? slope * (k - reached) * machine.dt : 0);
        break;
      }
      case 'pulse': {
        const interval = pop(stack);
        const t = pop(stack);
        const h = pop(stack);
        instruction.active.steps ??= pulseSteps(t, interval, machine.dt, machine.steps);
        stack.push(instruction.active.steps.has(k) ? h : 0);
        break;
      }
    }
  }
  return pop(stack);
}
