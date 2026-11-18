import * as fc from 'fast-check';

/**
 * Right sides for the model generator, built by unit class: stock `items`, flow
 * `items/week`, time `week` and dimensionless `1`. A right side of class C has units C by
 * construction (requirement 6.4 and 6.5), so the models that use it need no unit repair.
 */

export type UnitClass = 'stock' | 'flow' | 'time' | 'dimensionless';

export const UNIT_CLASSES: readonly UnitClass[] = ['stock', 'flow', 'time', 'dimensionless'];

/** Equivalent spellings of each class (their normalized forms are equal), the plain one first. */
const UNIT_SPELLINGS: Readonly<Record<UnitClass, readonly string[]>> = {
  stock: ['items', 'Items', 'items^1', '(items)', 'items*1'],
  flow: ['items/week', 'items*week^-1', '1/week*items', 'ITEMS/Week', '(items/week)', 'items/(week)'],
  time: ['week', 'WEEK', 'week^1', 'Week'],
  dimensionless: ['1', 'dimensionless', 'Dimensionless', 'items/items', '1/1'],
};

/** The Units_Declaration of a class: the plain spelling, or one of the equivalent spellings when `draw` is given. */
export function declaration(cls: UnitClass, draw?: Draw): string {
  const spellings = UNIT_SPELLINGS[cls];
  return `(UNITS: ${draw === undefined ? at(spellings, 0) : draw.pick(spellings)})`;
}

// ---------------------------------------------------------------------------------------
// Draws: every random choice goes through fast-check, so counterexamples shrink
// ---------------------------------------------------------------------------------------

export interface Draw {
  readonly int: (min: number, max: number) => number;
  readonly chance: (percent: number) => boolean;
  readonly pick: <T>(items: readonly T[]) => T;
}

export function at<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`the generator has no item at index ${index}`);
  return item;
}

export function drawFrom(gen: fc.GeneratorValue): Draw {
  const int = (min: number, max: number): number => gen(fc.integer, { min, max });
  return {
    int,
    chance: (percent) => int(1, 100) <= percent,
    pick: (items) => at(items, int(0, items.length - 1)),
  };
}

/** A random permutation (Fisher-Yates). */
export function shuffled<T>(draw: Draw, items: readonly T[]): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = draw.int(0, index);
    const held = at(result, index);
    result[index] = at(result, other);
    result[other] = held;
  }
  return result;
}

/** Code-unit order of Names (ASCII). */
export function byName(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// ---------------------------------------------------------------------------------------
// Right sides
// ---------------------------------------------------------------------------------------

export interface Reads {
  readonly levels: readonly string[]; // read with `.K`
  readonly rates: readonly string[]; // read with `.JK`
  readonly auxiliaries: readonly { readonly name: string; readonly cls: UnitClass }[]; // read with `.K`
  readonly tables: readonly { readonly name: string; readonly entries: number }[];
}

/** What a right side may read. `reads` is null for the N Equation of a constant, a Level or a Rate. */
export interface Scope {
  /** Given_Constants and the Computed_Constants written before: any may be read. */
  readonly constants: Readonly<Record<UnitClass, readonly string[]>>;
  /** Given_Constants only: never 0, so a division by one is safe. */
  readonly divisors: Readonly<Record<UnitClass, readonly string[]>>;
  readonly reads: Reads | null;
  /** Only references, `+`, `-`, `*`, `/`, MIN and MAX: no literal and no other call (Property 6). */
  readonly restricted: boolean;
  /** `NOISE()*C` may occur (Property 10). Only where `reads` is not null: an N Equation may not call NOISE. */
  readonly noise?: boolean;
}

export interface Ctx {
  readonly draw: Draw;
  readonly scope: Scope;
  /** The Auxiliaries that the text so far references with `.K`. */
  readonly auxiliaries: Set<string>;
  /** The constants that the text so far references. */
  readonly constants: Set<string>;
}

export function newContext(draw: Draw, scope: Scope): Ctx {
  return { draw, scope, auxiliaries: new Set(), constants: new Set() };
}

function constant(ctx: Ctx, from: Readonly<Record<UnitClass, readonly string[]>>, cls: UnitClass): string {
  const name = ctx.draw.pick(from[cls]);
  ctx.constants.add(name);
  return name;
}

/** A non-negative literal that is a multiple of 0.5. */
export function literal(ctx: Ctx, max = 20): string {
  return String(ctx.draw.int(0, max * 2) / 2);
}

/** The time argument of a call: a time constant, or a literal of at least 3 (DELAY3 needs 3). */
export function timeArgument(ctx: Ctx): string {
  return ctx.draw.chance(50) ? constant(ctx, ctx.scope.constants, 'time') : String(ctx.draw.int(3, 12));
}

/** A reference of class `cls`, or a constant. Auxiliaries are favoured so that the same-step graph is dense. */
function terminal(ctx: Ctx, cls: UnitClass): string {
  const { reads } = ctx.scope;
  const others: string[] = [];
  const auxiliaries: string[] = [];
  if (reads !== null) {
    if (cls === 'stock') others.push(...reads.levels.map((level) => `${level}.K`));
    if (cls === 'flow') others.push(...reads.rates.map((rate) => `${rate}.JK`));
    if (cls === 'time') others.push('TIME.K', 'DT');
    for (const aux of reads.auxiliaries) if (aux.cls === cls) auxiliaries.push(aux.name);
  }
  if (auxiliaries.length > 0 && ctx.draw.chance(55)) {
    const name = ctx.draw.pick(auxiliaries);
    ctx.auxiliaries.add(name);
    return `${name}.K`;
  }
  if (others.length > 0 && ctx.draw.chance(50)) return ctx.draw.pick(others);
  return constant(ctx, ctx.scope.constants, cls);
}

type Form = 'sum' | 'minmax' | 'literal' | 'scale' | 'ratio' | 'step' | 'ramp' | 'pulse' | 'table' | 'noise';

const RESTRICTED_FORMS: ReadonlySet<Form> = new Set<Form>(['sum', 'minmax', 'scale', 'ratio']);

function formsFor(scope: Scope, cls: UnitClass): Form[] {
  const forms: Form[] = ['sum', 'sum', 'minmax', 'literal'];
  if (cls === 'time' && scope.reads === null) return scope.restricted ? forms.filter((form) => RESTRICTED_FORMS.has(form)) : forms; // time constants stay positive
  forms.push('scale', 'scale');
  if (cls !== 'time') forms.push('ratio', 'ratio');
  if (scope.reads !== null) {
    forms.push('step', 'ramp', 'pulse');
    if (scope.noise === true) forms.push('noise', 'noise');
    if (scope.reads.auxiliaries.some((aux) => aux.cls === 'dimensionless') && scope.reads.tables.length > 0) forms.push('table');
  }
  return scope.restricted ? forms.filter((form) => RESTRICTED_FORMS.has(form)) : forms;
}

/** An expression of class `cls`: terminals combined by the forms of the design's model generator. */
export function expression(ctx: Ctx, cls: UnitClass, depth: number): string {
  const { draw, scope } = ctx;
  if (depth <= 0 || draw.chance(30)) return terminal(ctx, cls);
  const next = (of: UnitClass = cls): string => expression(ctx, of, depth - 1);
  const positive = cls === 'time' && scope.reads === null;

  switch (draw.pick(formsFor(scope, cls))) {
    case 'sum':
      return `(${next()}${positive ? '+' : draw.pick(['+', '-'])}${next()})`;
    case 'minmax':
      return `${draw.pick(['MIN', 'MAX'])}(${next()},${next()})`;
    case 'literal': {
      // Each arrangement is a function: building the unused ones would record references that the text lacks.
      const arrangements: (() => string)[] = [() => `(${next()}+${literal(ctx)})`, () => `(${literal(ctx)}+${next()})`];
      if (!positive) {
        arrangements.push(
          () => `(${next()}-${literal(ctx)})`,
          () => `MIN(${next()},${literal(ctx)})`,
          () => `MAX(${literal(ctx)},${next()})`,
        );
      }
      return draw.pick(arrangements)();
    }
    case 'scale':
      return `(${next()}*${scope.restricted || draw.chance(50) ? constant(ctx, scope.constants, 'dimensionless') : literal(ctx, 4)})`;
    case 'ratio':
      if (cls === 'flow') return `(${next('stock')}/${constant(ctx, scope.constants, 'time')})`;
      if (cls === 'stock') return `(${next('flow')}*${constant(ctx, scope.constants, 'time')})`;
      if (cls === 'dimensionless') {
        const over = draw.pick(['stock', 'flow', 'time'] as const);
        return `(${next(over)}/${constant(ctx, scope.divisors, over)})`;
      }
      return terminal(ctx, cls);
    case 'step':
      return `(${next()}+STEP(${literal(ctx, 10)},${timeArgument(ctx)}))`;
    case 'ramp': {
      const slope = cls === 'stock' && draw.chance(50) ? constant(ctx, scope.constants, 'flow') : literal(ctx, 10);
      return `(${next()}+RAMP(${slope},${timeArgument(ctx)}))`;
    }
    case 'pulse':
      return `(${next()}+PULSE(${literal(ctx, 10)},${timeArgument(ctx)},${timeArgument(ctx)}))`;
    case 'noise':
      return `(NOISE()*${constant(ctx, scope.constants, cls)})`; // NOISE has no units, so the class is the constant's
    case 'table': {
      if (scope.reads === null) return terminal(ctx, cls);
      const table = draw.pick(scope.reads.tables);
      const input = draw.pick(scope.reads.auxiliaries.filter((aux) => aux.cls === 'dimensionless'));
      ctx.auxiliaries.add(input.name);
      const increment = draw.pick([0.5, 1, 2]);
      const low = draw.pick([-1, 0, 0.5, 1]);
      const high = low + (table.entries - 1) * increment;
      return `(TABHL(${table.name},${input.name}.K,${low},${high},${increment})*${constant(ctx, scope.constants, cls)})`;
    }
  }
}
