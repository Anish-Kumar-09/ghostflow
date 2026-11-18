import type { CheckedModel, VariableDef } from '../check/checked-model.ts';
import { ENGINE_SEMANTICS_VERSION } from '../version.ts';
import { RunStop } from './builtins.ts';
import { compileExpression, execute, type Cell, type CompileEnv, type Machine, type Op, type VariableState } from './compile.ts';
import { modelHashOf, runIdOf } from './identity.ts';
import { createNoise } from './noise.ts';
import { resolveOptions, type ResolvedOptions } from './options.ts';
import { plotDataOf, printDataOf, type RecordedRun } from './output.ts';
import { checkTimes, collectStages, collectTimeChecks, startStage, stageValue, updateStage, type Stage } from './stages.ts';
import type { RunOptions, RunOutcome, RunResult } from './types.ts';

/**
 * The Interpreter (requirements 7 to 10). `run` checks the options, computes step 0 from
 * the Initialization_Order, then each later step from the Rate values of the step before:
 * Levels first, Auxiliaries in the Auxiliary_Order second, Rates in source order third.
 * Nothing here reads a clock or ambient randomness, and nothing writes into an argument.
 */

/** A Variable with its program (or, for SMOOTH, DELAY1 and DELAY3, its stage) and recorded values. */
interface Equation {
  readonly def: VariableDef;
  readonly state: VariableState;
  readonly program: readonly Op[];
  readonly stage: Stage | null;
}

/** The Equation that is being evaluated, so that a failure deep inside an evaluation can name it. */
interface Where {
  name: string;
  line: number;
  step: number;
}

function required<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`The Checked_Model has no ${what}.`);
  return value;
}

function nonFinite(name: string, line: number, step: number, dt: number, value: number): RunOutcome {
  const time = step * dt;
  return {
    ok: false,
    error: {
      code: 'R_NON_FINITE',
      message: `Expected a finite value for '${name}' (line ${line}) at Step ${step}, TIME ${time}, but its right side evaluated to ${value}.`,
      name,
      line,
      step,
      time,
    },
  };
}

function simulate(model: CheckedModel, resolved: ResolvedOptions, where: Where): RunOutcome {
  const { settings, steps, seed, overrides } = resolved;
  const { dt } = settings;

  // The state of the run: constants, and the recorded values of each Variable.
  const cells = new Map<string, Cell>(model.constants.map((constant): [string, Cell] => [constant.name, { value: Number.NaN }]));
  const states = new Map<string, VariableState>(
    model.variables.map((def): [string, VariableState] => [
      def.name,
      { kind: def.kind, series: new Array<number>(steps + 1).fill(0), initial: def.kind === 'rate' ? { value: Number.NaN } : null },
    ]),
  );
  const machine: Machine = { dt, steps, noise: createNoise(seed), stack: [] };
  const tables = new Map(model.tables.map((table) => [table.name, table.values] as const));
  const env: CompileEnv = { dt, constants: cells, variables: states, tables };

  const stages = collectStages(model, states, env);
  const equations = model.variables.map(
    (def): Equation => ({
      def,
      state: required(states.get(def.name), `state for ${def.name}`),
      stage: stages.get(def.name) ?? null,
      program: def.stateful === null ? compileExpression(def.rhs, env) : [],
    }),
  );
  const byName = new Map(equations.map((equation) => [equation.def.name, equation] as const));
  const initialPrograms = new Map<string, readonly Op[]>();
  for (const { def } of equations) {
    if (def.initial !== null) initialPrograms.set(def.name, compileExpression(def.initial.rhs, env));
  }
  const constantPrograms = new Map<string, readonly Op[]>();
  for (const constant of model.constants) {
    if (constant.rhs !== null) constantPrograms.set(constant.name, compileExpression(constant.rhs, env));
  }
  const timeChecks = collectTimeChecks(model, env, stages);
  const constants = new Map(model.constants.map((constant) => [constant.name, constant] as const));
  const overrideValues = new Map(overrides.map(({ name, value }) => [name, value] as const));

  const evaluate = (name: string, line: number, program: readonly Op[], step: number): number => {
    where.name = name;
    where.line = line;
    where.step = step;
    return execute(program, step, machine);
  };

  // Step 0 (criterion 8.2): the constants first, then the other items, each group in Initialization_Order.
  for (const item of model.initializationOrder) {
    if (item.kind !== 'constant') continue;
    const constant = required(constants.get(item.name), `constant ${item.name}`);
    const value =
      constant.kind === 'given'
        ? (overrideValues.get(constant.name) ?? constant.value ?? Number.NaN)
        : evaluate(constant.name, constant.line, required(constantPrograms.get(constant.name), `program for ${constant.name}`), 0);
    if (!Number.isFinite(value)) return nonFinite(constant.name, constant.line, 0, dt, value);
    required(cells.get(constant.name), `cell for ${constant.name}`).value = value;
  }

  const tooShort = checkTimes(timeChecks, machine);
  if (tooShort !== null) return { ok: false, error: tooShort };
  for (const stage of stages.values()) stage.d = execute(stage.time, 0, machine); // D, once

  for (const item of model.initializationOrder) {
    if (item.kind === 'constant') continue;
    const equation = required(byName.get(item.name), `Variable ${item.name}`);
    if (item.kind === 'initial') {
      const value = evaluate(item.name, item.line, required(initialPrograms.get(item.name), `N Equation program for ${item.name}`), 0);
      if (!Number.isFinite(value)) return nonFinite(item.name, item.line, 0, dt, value);
      if (equation.state.initial === null) equation.state.series[0] = value; // a Level starts at its initial value
      else equation.state.initial.value = value;
    } else if (item.kind === 'state') {
      if (equation.stage !== null) startStage(equation.stage);
    } else if (item.kind === 'step0') {
      const value = equation.stage !== null ? stageValue(equation.stage) : evaluate(item.name, item.line, equation.program, 0);
      if (!Number.isFinite(value)) return nonFinite(item.name, item.line, 0, dt, value);
      equation.state.series[0] = value;
      // A Rate without an N Equation takes its step-0 value as its initial value.
      if (equation.state.initial !== null && equation.def.initial === null) equation.state.initial.value = value;
    }
  }

  // Steps 1 to N (criterion 8.3): Levels, Auxiliaries in the Auxiliary_Order, then Rates in source order.
  const levels = equations.filter((equation) => equation.def.kind === 'level');
  const auxiliaries = model.auxiliaryOrder.map((name) => required(byName.get(name), `Auxiliary ${name}`));
  const rates = equations.filter((equation) => equation.def.kind === 'rate');
  for (let k = 1; k <= steps; k += 1) {
    for (const group of [levels, auxiliaries, rates]) {
      for (const { def, state, program, stage } of group) {
        if (stage !== null) updateStage(stage, k, dt);
        const value = stage !== null ? stageValue(stage) : evaluate(def.name, def.line, program, k);
        if (!Number.isFinite(value)) return nonFinite(def.name, def.line, k, dt, value);
        state.series[k] = value;
      }
    }
  }

  const modelHash = modelHashOf(model.normalizedText);
  const time = Array.from({ length: steps + 1 }, (_, k) => k * dt);
  const recorded: RecordedRun = { time, series: new Map(equations.map(({ def, state }) => [def.name, state.series] as const)) };
  const result: RunResult = {
    runId: runIdOf({ modelHash, settings, seed, overrides }),
    modelHash,
    engineVersion: ENGINE_SEMANTICS_VERSION,
    title: model.title,
    settings,
    timeUnit: model.timeUnit,
    seed,
    overrides,
    time,
    variables: equations.map(({ def, state }) => ({ name: def.name, kind: def.kind, units: def.units, values: state.series })),
    constants: model.constants.map((constant) => ({
      name: constant.name,
      kind: constant.kind,
      units: constant.units,
      value: required(cells.get(constant.name), `cell for ${constant.name}`).value,
    })),
    print: printDataOf(model, resolved, recorded),
    plot: plotDataOf(model, resolved, recorded),
  };
  return { ok: true, result };
}

/**
 * Runs a Checked_Model. A run is described by the model, the effective settings, the Seed
 * and the Override_Set, and the same description always gives the same outcome. A problem
 * comes back as a Run_Error and nothing is thrown for any options value.
 */
export function run(model: CheckedModel, options?: RunOptions): RunOutcome {
  const resolved = resolveOptions(model, options);
  if (!resolved.ok) return { ok: false, error: resolved.error };
  const where: Where = { name: '', line: 0, step: 0 };
  try {
    return simulate(model, resolved.options, where);
  } catch (error) {
    // A TABLE or TABHL failure stops the run, as DYNAMO stopped it (criterion 9.3).
    if (!(error instanceof RunStop)) throw error;
    const time = where.step * resolved.options.settings.dt;
    return { ok: false, error: { code: error.code, message: error.message, name: where.name, line: where.line, step: where.step, time } };
  }
}
