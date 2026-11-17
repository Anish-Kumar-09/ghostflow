import type { Ast, Equation, Expr } from '../ast.ts';
import type { CycleMember, Diagnostic } from '../diagnostics.ts';
import type { InitItem } from './checked-model.ts';
import { walkExpr } from './expr-walk.ts';
import { createNodes, cycleGroups, dependOn, placeNodes, shortestCycle, type GraphNode } from './graph.ts';
import { isExprEquation, type ExprEquation, type SymbolTable } from './symbols.ts';

/**
 * Pass 6 of the Checker: evaluation order (requirements 5.1 to 5.4). Two dependency graphs
 * give the Auxiliary_Order and the Initialization_Order, and every Cycle_Group that
 * prevents an order is reported once, with one cycle of the group.
 */

type CallNode = Extract<Expr, { readonly kind: 'call' }>;

export interface EvaluationOrder {
  readonly auxiliaryOrder: string[];
  readonly initializationOrder: InitItem[];
}

function isTimeName(name: string): boolean {
  return name === 'DT' || name === 'TIME';
}

/** The call that is the whole right side of an A Equation (SMOOTH) or of an R Equation (DELAY1, DELAY3), if any. */
function statefulCall(equation: Equation): CallNode | null {
  if (equation.kind !== 'A' && equation.kind !== 'R') return null;
  const { rhs } = equation;
  if (rhs.kind !== 'call') return null;
  const matches = equation.kind === 'A' ? rhs.fn === 'SMOOTH' : rhs.fn === 'DELAY1' || rhs.fn === 'DELAY3';
  return matches ? rhs : null;
}

function describe(members: readonly CycleMember[]): string {
  return members.map(({ name, line }) => `${name} (line ${line})`).join(', ');
}

// ---------------------------------------------------------------------------------------
// Same-step dependencies: the Auxiliary_Order and criterion 5.3
// ---------------------------------------------------------------------------------------

function simultaneousMessage(members: readonly CycleMember[]): string {
  if (members.length === 1) {
    return `Expected no simultaneous equations, but the Auxiliary ${describe(members)} references itself with .K.`;
  }
  return `Expected no simultaneous equations, but the Auxiliaries ${describe(members)} each depend on the next with .K at the same step, and the last on the first.`;
}

/**
 * Places the Auxiliaries (criterion 5.1) and reports each Cycle_Group of same-step
 * dependencies (criterion 5.3). An Auxiliary depends on each Auxiliary that its right side
 * references with `.K`; an Auxiliary defined by SMOOTH depends on none.
 */
function orderAuxiliaries(ast: Ast, symbols: SymbolTable, diagnostics: Diagnostic[]): string[] {
  const equations: ExprEquation[] = [];
  for (const statement of ast.statements) {
    if (statement.kind === 'A' && !symbols.excluded.has(statement)) equations.push(statement);
  }
  const nodes = createNodes(equations);
  const nodeOf = new Map(nodes.map((node) => [node.payload.name, node] as const));

  for (const node of nodes) {
    if (statefulCall(node.payload) !== null) continue;
    const targets = new Set<GraphNode<ExprEquation>>();
    walkExpr(node.payload.rhs, (expr) => {
      if (expr.kind !== 'ref' || expr.subscript !== 'K' || isTimeName(expr.name)) return;
      const target = nodeOf.get(expr.name);
      if (target !== undefined) targets.add(target);
    });
    dependOn(node, targets);
  }

  const placed = placeNodes(nodes);
  const placedSet = new Set(placed);
  for (const group of cycleGroups(nodes.filter((node) => !placedSet.has(node)))) {
    const [start] = group;
    if (start === undefined) continue;
    const cycle = shortestCycle(start, new Set(group)).map(({ payload }) => ({ name: payload.name, line: payload.line }));
    diagnostics.push({
      line: start.payload.line,
      column: start.payload.bodyPos.column,
      code: 'C_SIMULTANEOUS',
      message: simultaneousMessage(cycle),
      cycle,
    });
  }
  return placed.map(({ payload }) => payload.name);
}

// ---------------------------------------------------------------------------------------
// Initial-value dependencies: the Initialization_Order and criterion 5.4
// ---------------------------------------------------------------------------------------

interface Item {
  readonly kind: InitItem['kind'];
  readonly name: string;
  /** The Equation that the item comes from. */
  readonly equation: Equation;
  /** The item belongs to a Level, a Rate, a Computed_Constant or an Auxiliary defined by SMOOTH (criterion 5.4). */
  readonly reportable: boolean;
}

/** Of two items of one Equation, the initial state comes before the step-0 value that depends on it. */
const KIND_RANK: Readonly<Record<InitItem['kind'], number>> = { constant: 0, initial: 0, state: 0, step0: 1 };

function compareItems(a: Item, b: Item): number {
  return a.equation.line - b.equation.line || KIND_RANK[a.kind] - KIND_RANK[b.kind];
}

/** The Initialization_Items of a model, in tie-break order: by the line of their Equation. */
function collectItems(ast: Ast, symbols: SymbolTable): Item[] {
  const items: Item[] = [];
  for (const statement of ast.statements) {
    switch (statement.kind) {
      case 'C':
        if (!symbols.excluded.has(statement)) {
          items.push({ kind: 'constant', name: statement.name, equation: statement, reportable: false });
        }
        break;
      case 'N': {
        const info = symbols.byName.get(statement.name);
        if (info === undefined || symbols.excluded.has(statement)) break;
        if (info.kind === 'computed' && info.equation === statement) {
          items.push({ kind: 'constant', name: statement.name, equation: statement, reportable: true });
        } else if (info.initial === statement) {
          items.push({ kind: 'initial', name: statement.name, equation: statement, reportable: true });
        }
        break;
      }
      case 'A':
      case 'R': {
        if (symbols.excluded.has(statement)) break;
        const stateful = statefulCall(statement) !== null;
        const reportable = statement.kind === 'R' || stateful;
        if (stateful) items.push({ kind: 'state', name: statement.name, equation: statement, reportable });
        items.push({ kind: 'step0', name: statement.name, equation: statement, reportable });
        break;
      }
      default:
        break;
    }
  }
  return items.sort(compareItems);
}

/**
 * Adds the Initial_Value_Dependencies. An item depends on the item that supplies the
 * step-0 value of each Name that its Equation references: a constant supplies itself, a
 * Level its N Equation, an Auxiliary its step-0 value, and a Rate its N Equation when it
 * has one and its step-0 value otherwise. `DT`, `TIME` and Tables supply nothing. The
 * step-0 value of a SMOOTH, DELAY1 or DELAY3 call depends only on the call's initial state,
 * and that state depends on what the call references: its input and its time argument.
 */
function linkItems(nodes: readonly GraphNode<Item>[]): void {
  const supplier = new Map<string, GraphNode<Item>>();
  const stateOf = new Map<Equation, GraphNode<Item>>();
  for (const node of nodes) {
    const { kind, name, equation } = node.payload;
    if (kind === 'state') stateOf.set(equation, node);
    else if (kind !== 'step0' || !supplier.has(name)) supplier.set(name, node);
  }

  for (const node of nodes) {
    const { kind, equation } = node.payload;
    const state = kind === 'step0' ? stateOf.get(equation) : undefined;
    if (state !== undefined) {
      dependOn(node, [state]);
      continue;
    }
    if (!isExprEquation(equation)) continue;
    const targets = new Set<GraphNode<Item>>();
    walkExpr(equation.rhs, (expr) => {
      if (expr.kind !== 'ref' || isTimeName(expr.name)) return;
      const target = supplier.get(expr.name);
      if (target !== undefined) targets.add(target);
    });
    dependOn(node, targets);
  }
}

interface Member extends CycleMember {
  readonly equation: Equation;
}

/**
 * The Names of a cycle of items, in cycle order: neighbouring items of one Name (the
 * initial state and the step-0 value of a call) count once, and the list starts with the
 * Name whose Equation comes first in the Model_Text.
 */
function listNames(items: readonly Item[]): Member[] {
  const members: Member[] = [];
  for (const { name, equation } of items) {
    if (members.at(-1)?.name !== name) members.push({ name, line: equation.line, equation });
  }
  if (members.length > 1 && members.at(-1)?.name === members[0]?.name) members.pop();

  let earliest = 0;
  members.forEach((member, index) => {
    if (member.line < (members[earliest]?.line ?? Infinity)) earliest = index;
  });
  return [...members.slice(earliest), ...members.slice(0, earliest)];
}

/** A Level, a Computed_Constant, or a Rate that DELAY1 and DELAY3 do not define: a Name that an N Equation can give an initial value. */
function acceptsInitialEquation(name: string, symbols: SymbolTable): boolean {
  const info = symbols.byName.get(name);
  if (info === undefined) return false;
  if (info.kind === 'rate') return statefulCall(info.equation) === null;
  return info.kind === 'level' || info.kind === 'computed';
}

function initialCycleMessage(members: readonly CycleMember[], symbols: SymbolTable): string {
  const subject =
    members.length === 1
      ? `the initial value of ${describe(members)} depends on itself`
      : `the initial values of ${describe(members)} each depend on the next, and the last on the first`;
  const candidates = members.map(({ name }) => name).filter((name) => acceptsInitialEquation(name, symbols));
  const choice = candidates.length === 1 ? candidates.join('') : `one of ${candidates.join(', ')}`;
  const remedy = candidates.length === 0 ? '' : `write a new or different N Equation for ${choice}, or `;
  return `Expected initial values that do not depend on each other in a cycle, but ${subject}. To break the cycle, ${remedy}change one of the listed Equations.`;
}

/**
 * Places the Initialization_Items (criterion 5.2) and reports each Cycle_Group of
 * Initial_Value_Dependencies that holds an item of a Level, Rate, Computed_Constant or
 * SMOOTH Auxiliary (criterion 5.4). A group of step-0 values of other Auxiliaries is a
 * same-step cycle, which criterion 5.3 reports.
 */
function orderInitialization(ast: Ast, symbols: SymbolTable, diagnostics: Diagnostic[]): InitItem[] {
  const nodes = createNodes(collectItems(ast, symbols));
  linkItems(nodes);

  const placed = placeNodes(nodes);
  const placedSet = new Set(placed);
  for (const group of cycleGroups(nodes.filter((node) => !placedSet.has(node)))) {
    const start = group.find((node) => node.payload.reportable);
    if (start === undefined) continue;
    const members = listNames(shortestCycle(start, new Set(group)).map(({ payload }) => payload));
    const [first] = members;
    if (first === undefined) continue;
    diagnostics.push({
      line: first.equation.line,
      column: first.equation.bodyPos.column,
      code: 'C_INITIAL_CYCLE',
      message: initialCycleMessage(members, symbols),
      cycle: members.map(({ name, line }) => ({ name, line })),
    });
  }
  return placed.map(({ payload }) => ({ kind: payload.kind, name: payload.name, line: payload.equation.line }));
}

/**
 * Runs pass 6: appends the Diagnostics of criteria 5.3 and 5.4 to `diagnostics` and returns
 * the Auxiliary_Order and the Initialization_Order. When a Cycle_Group exists the orders
 * leave out the items that cannot be placed, and the Checker returns no Checked_Model.
 */
export function checkOrder(ast: Ast, symbols: SymbolTable, diagnostics: Diagnostic[]): EvaluationOrder {
  return {
    auxiliaryOrder: orderAuxiliaries(ast, symbols, diagnostics),
    initializationOrder: orderInitialization(ast, symbols, diagnostics),
  };
}
