import * as fc from 'fast-check';
import {
  UNIT_CLASSES,
  byName,
  declaration,
  drawFrom,
  expression,
  literal,
  newContext,
  shuffled,
  timeArgument,
  type Draw,
  type Reads,
  type Scope,
  type UnitClass,
} from './model-expr.testutil.ts';

/**
 * The model generator of the Test_Suite: Checker-clean stock-and-flow Model_Texts. It builds
 * text, not ASTs, so every property that uses it also goes through the Parser.
 *
 * Every Equation has a Units_Declaration and every right side is built by unit class, so
 * the units balance by construction. Auxiliaries and Rates are created in a random order,
 * their rank. A Variable reads only Levels, constants, Auxiliaries of a lower rank (`.K`)
 * and Rates of a lower rank or with an N Equation (`.JK`). The N Equations read constants
 * alone. So neither the same-step dependencies nor the Initial_Value_Dependencies form a
 * cycle: SMOOTH inputs and `.JK` reads of Rates without an N Equation are the edges that an
 * acyclic same-step graph alone would not control. Statements are written in a random
 * order, so the earliest-line tie rule of requirement 5.1 matters.
 */

export interface GeneratedAuxiliary {
  readonly name: string;
  /** The line of its A Equation in the text. */
  readonly line: number;
  /** The Auxiliaries that its right side references with `.K` anywhere; none when SMOOTH defines it. */
  readonly dependsOn: readonly string[];
}

export interface GeneratedComputedConstant {
  readonly name: string;
  /** The Given_Constants and Computed_Constants that its right side references. */
  readonly dependsOn: readonly string[];
}

export interface GeneratedModel {
  readonly text: string;
  readonly givenConstants: readonly string[];
  readonly computedConstants: readonly GeneratedComputedConstant[];
  /** In order of creation, which is not the source order. */
  readonly auxiliaries: readonly GeneratedAuxiliary[];
}

interface Statement {
  readonly text: string;
  /** The Auxiliary that this A Equation defines. */
  readonly auxiliary?: string;
}

export interface ModelOptions {
  /** Adds `+0*Y.K` terms between Auxiliaries of equal units so that same-step cycles form (Property 5). */
  readonly insertCycle?: boolean;
}

/** An Auxiliary whose right side may still change: `insertCycle` appends to it. */
interface AuxiliaryDraft {
  readonly variable: Variable;
  text: string;
  readonly smooth: boolean;
  readonly dependsOn: Set<string>;
}

interface Variable {
  readonly name: string;
  readonly kind: 'rate' | 'auxiliary';
  readonly cls: UnitClass;
  readonly rank: number;
  /** A Rate with an N Equation, which others may read at any rank. */
  readonly hasInitial: boolean;
  /** A Rate that DELAY1 or DELAY3 defines takes no N Equation. */
  readonly delay: 'DELAY1' | 'DELAY3' | null;
}

type ClassTable = Record<UnitClass, string[]>;

function emptyClasses(): ClassTable {
  return { stock: [], flow: [], time: [], dimensionless: [] };
}

/** A Given_Constant value: never 0 (it may divide); times are at least 3; the others may be negative. */
function givenValue(draw: Draw, cls: UnitClass): number {
  const value =
    cls === 'stock' ? draw.int(-40, 200) : cls === 'time' ? draw.int(3, 12) : draw.int(-20, 20) / (cls === 'flow' ? 2 : 4);
  return value === 0 ? 1 : value;
}

function periodText(draw: Draw, dt: number): string {
  return String(draw.chance(25) ? 0 : dt * draw.int(1, 40));
}

/** The right side of a Rate or Auxiliary, with whether it is a SMOOTH call. */
function variableRhs(
  variable: Variable,
  draw: Draw,
  scope: Scope,
  allowSmooth: boolean,
): { text: string; smooth: boolean; auxiliaries: Set<string> } {
  const ctx = newContext(draw, scope);
  const reads: Reads | null = scope.reads;
  if (variable.kind === 'rate') {
    const input = reads === null || reads.rates.length === 0 ? null : draw.pick(reads.rates);
    if (variable.delay !== null && input !== null) {
      return { text: `${variable.delay}(${input}.JK,${timeArgument(ctx)})`, smooth: false, auxiliaries: ctx.auxiliaries };
    }
    return { text: expression(ctx, 'flow', 3), smooth: false, auxiliaries: ctx.auxiliaries };
  }

  const inputs: string[] = [];
  if (reads !== null) {
    if (variable.cls === 'stock') inputs.push(...reads.levels.map((level) => `${level}.K`));
    if (variable.cls === 'flow') inputs.push(...reads.rates.map((rate) => `${rate}.JK`));
    inputs.push(...reads.auxiliaries.filter((aux) => aux.cls === variable.cls).map((aux) => `${aux.name}.K`));
  }
  if (allowSmooth && inputs.length > 0 && draw.chance(25)) {
    return { text: `SMOOTH(${draw.pick(inputs)},${timeArgument(ctx)})`, smooth: true, auxiliaries: ctx.auxiliaries };
  }
  return { text: expression(ctx, variable.cls, 3), smooth: false, auxiliaries: ctx.auxiliaries };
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
 * of one). Neither is defined by SMOOTH, which would leave the cycle open.
 */
function insertCycles(draw: Draw, drafts: readonly AuxiliaryDraft[]): void {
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

function build(draw: Draw, options: ModelOptions): GeneratedModel {
  const statements: Statement[] = [{ text: '*GENERATED MODEL' }];

  const dt = draw.pick([0.125, 0.25, 0.5]);
  statements.push({
    text: `SPEC DT=${dt}/LENGTH=${dt * draw.int(1, 400)}/PRTPER=${periodText(draw, dt)}/PLTPER=${periodText(draw, dt)} ${declaration('time')}`,
  });

  // Given_Constants: one of each class, then up to four more.
  const constants = emptyClasses();
  const divisors = emptyClasses();
  const givenConstants: string[] = [];
  const givenClasses = [...UNIT_CLASSES, ...Array.from({ length: draw.int(0, 4) }, () => draw.pick(UNIT_CLASSES))];
  givenClasses.forEach((cls, index) => {
    const name = `GC${index + 1}`;
    statements.push({ text: `C ${name}=${givenValue(draw, cls)} ${declaration(cls)}` });
    givenConstants.push(name);
    constants[cls].push(name);
    divisors[cls].push(name);
  });

  // Computed_Constants read Given_Constants and the Computed_Constants written before them.
  const constantScope: Scope = { constants, divisors, reads: null };
  const computedConstants: GeneratedComputedConstant[] = [];
  for (let index = 1, count = draw.int(0, 3); index <= count; index += 1) {
    const cls = draw.pick(UNIT_CLASSES);
    const ctx = newContext(draw, constantScope);
    const name = `CC${index}`;
    statements.push({ text: `N ${name}=${expression(ctx, cls, 1)} ${declaration(cls)}` });
    computedConstants.push({ name, dependsOn: [...ctx.constants].sort(byName) });
    constants[cls].push(name);
  }
  /** The right side of an N Equation: constants only, so an initial value never depends on a Variable. */
  const initialValue = (cls: UnitClass): string => {
    const ctx = newContext(draw, constantScope);
    return draw.chance(25) ? literal(ctx, 100) : expression(ctx, cls, 1);
  };

  // Tables hold dimensionless values.
  const tables = Array.from({ length: draw.int(0, 2) }, (_, index) => ({ name: `TB${index + 1}`, entries: draw.int(2, 5) }));
  for (const table of tables) {
    const values = Array.from({ length: table.entries }, () => draw.int(0, 12) / 2);
    statements.push({ text: `T ${table.name}=${values.join('/')} ${declaration('dimensionless')}` });
  }

  // Rates and Auxiliaries, ranked in a random order.
  const slots = shuffled(draw, [
    ...Array.from({ length: draw.int(1, 5) }, () => 'rate' as const),
    ...Array.from({ length: draw.int(2, 12) }, () => 'auxiliary' as const),
  ]);
  let rateCount = 0;
  let auxiliaryCount = 0;
  const variables = slots.map((kind, rank): Variable => {
    if (kind === 'rate') {
      rateCount += 1;
      const delay = draw.chance(25) ? draw.pick(['DELAY1', 'DELAY3'] as const) : null;
      return { name: `RT${rateCount}`, kind, cls: 'flow', rank, hasInitial: delay === null && draw.chance(50), delay };
    }
    auxiliaryCount += 1;
    const cls = draw.pick<UnitClass>(['stock', 'stock', 'flow', 'flow', 'flow', 'dimensionless', 'dimensionless', 'dimensionless', 'time']);
    return { name: `AX${auxiliaryCount}`, kind, cls, rank, hasInitial: false, delay: null };
  });

  // Levels: L X.K=X.J+(DT)(S) with one to three signed Rate terms, and an N Equation.
  const rateNames = variables.filter((variable) => variable.kind === 'rate').map((variable) => variable.name);
  const levelNames = Array.from({ length: draw.int(1, 3) }, (_, index) => `LV${index + 1}`);
  for (const name of levelNames) {
    const terms = Array.from({ length: draw.int(1, 3) }, (_, index) => {
      const sign = draw.chance(30) ? '-' : index === 0 ? '' : '+';
      return `${sign}${draw.pick(rateNames)}.JK`;
    });
    const step = draw.chance(50) ? `(DT)(${terms.join('')})` : `DT*(${terms.join('')})`;
    statements.push({ text: `L ${name}.K=${name}.J+${step} ${declaration('stock')}` });
    statements.push({ text: `N ${name}=${initialValue('stock')} ${declaration('stock')}` });
  }

  const drafts: AuxiliaryDraft[] = [];
  for (const variable of variables) {
    const scope: Scope = {
      constants,
      divisors,
      reads: {
        levels: levelNames,
        rates: variables.filter((other) => other.kind === 'rate' && (other.rank < variable.rank || other.hasInitial)).map((other) => other.name),
        auxiliaries: variables
          .filter((other) => other.kind === 'auxiliary' && other.rank < variable.rank)
          .map((other) => ({ name: other.name, cls: other.cls })),
        tables,
      },
    };
    // With insertCycle, the first Auxiliary is never defined by SMOOTH, so a cycle can always be closed through it.
    const allowSmooth = !(options.insertCycle === true && drafts.length === 0);
    const { text, smooth, auxiliaries } = variableRhs(variable, draw, scope, allowSmooth);
    if (variable.kind === 'rate') {
      statements.push({ text: `R ${variable.name}.KL=${text} ${declaration('flow')}` });
      if (variable.hasInitial) statements.push({ text: `N ${variable.name}=${initialValue('flow')} ${declaration('flow')}` });
    } else {
      drafts.push({ variable, text, smooth, dependsOn: smooth ? new Set() : auxiliaries });
    }
  }
  if (options.insertCycle === true) insertCycles(draw, drafts);
  for (const draft of drafts) {
    statements.push({
      text: `A ${draft.variable.name}.K=${draft.text} ${declaration(draft.variable.cls)}`,
      auxiliary: draft.variable.name,
    });
  }

  // Source order: a random permutation of every statement.
  const written = shuffled(draw, statements);
  const lines = new Map<string, number>();
  written.forEach((statement, index) => {
    if (statement.auxiliary !== undefined) lines.set(statement.auxiliary, index + 1);
  });
  const auxiliaries = drafts.map((draft): GeneratedAuxiliary => {
    const line = lines.get(draft.variable.name);
    if (line === undefined) throw new Error(`the generator lost the A Equation of ${draft.variable.name}`);
    return { name: draft.variable.name, line, dependsOn: [...draft.dependsOn].sort(byName) };
  });

  return { text: written.map((statement) => statement.text).join('\n'), givenConstants, computedConstants, auxiliaries };
}

/** Checker-clean stock-and-flow models; see the notes at the top of this file. */
export function arbModel(options: ModelOptions = {}): fc.Arbitrary<GeneratedModel> {
  return fc.gen().map((gen) => build(drawFrom(gen), options));
}
