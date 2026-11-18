import type { CheckedModel } from '../check/checked-model.ts';
import { walkExpr } from '../check/expr-walk.ts';
import { compileExpression, execute, type CompileEnv, type Machine, type Op, type VariableState } from './compile.ts';
import type { RunError } from './types.ts';

/**
 * The hidden stages of SMOOTH, DELAY1 and DELAY3 (criteria 9.5 to 9.7), and the check of the
 * times that criterion 7.5 requires to be at least DT: the stage time of those calls and the
 * interval of a PULSE call. An Euler stage shorter than DT can overshoot and drive the stage
 * content negative, and a PULSE interval of 0 would repeat for ever. The check runs after
 * the constants and before every other Initialization_Item.
 */

/** The relative margin below DT that is still allowed (criterion 7.5). */
const MARGIN = 1e-9;

/**
 * One stage record per SMOOTH, DELAY1 or DELAY3 call, made for each run. The call is the
 * whole right side of its Equation, so the Equation is evaluated by updating the stage.
 *
 * | Call | State | At step 0 | At step k >= 1, from the old state | Value |
 * |---|---|---|---|---|
 * | SMOOTH(X,D) | S | the step-0 value of an unsubscripted X | S + (DT / D) * (x[k-1] - S) | S |
 * | DELAY1(R,D) | C | r0 * D | C + DT * (r[k-1] - C / D) | C / D |
 * | DELAY3(R,D) | C1, C2, C3 | each r0 * E, with E = D / 3 | C1 += DT * (r - O1), C2 += DT * (O1 - O2), C3 += DT * (O2 - O3) | C3 / E |
 *
 * where O1, O2 and O3 are C1 / E, C2 / E and C3 / E of the old contents, `x[k-1]` and
 * `r[k-1]` are recorded values of the input, and r0 is the initial value of R.
 */
export interface Stage {
  readonly fn: 'SMOOTH' | 'DELAY1' | 'DELAY3';
  /** The Variable that the first argument names. */
  readonly input: VariableState;
  /** The time argument D, a Constant_Expression. */
  readonly time: readonly Op[];
  /** D, evaluated once after the constants. */
  d: number;
  /** S, C, or C1 to C3. */
  contents: number[];
}

/** The initial value of a Name, as criterion 8.2 gives it to an unsubscripted reference. */
function initialValueOf(state: VariableState): number {
  return state.initial !== null ? state.initial.value : (state.series[0] ?? Number.NaN);
}

/** Sets the contents of a stage at step 0, after D is known and the input has its initial value. */
export function startStage(stage: Stage): void {
  const x0 = initialValueOf(stage.input);
  if (stage.fn === 'SMOOTH') {
    stage.contents = [x0];
  } else if (stage.fn === 'DELAY1') {
    stage.contents = [x0 * stage.d];
  } else {
    const content = x0 * (stage.d / 3);
    stage.contents = [content, content, content];
  }
}

/** The value of a stage, which is the recorded value of its Variable. */
export function stageValue(stage: Stage): number {
  const [first = Number.NaN, , third = Number.NaN] = stage.contents;
  if (stage.fn === 'SMOOTH') return first;
  if (stage.fn === 'DELAY1') return first / stage.d;
  return third / (stage.d / 3);
}

/** Advances a stage to step k from its old contents and the recorded value of its input at step k - 1. */
export function updateStage(stage: Stage, k: number, dt: number): void {
  const input = stage.input.series[k - 1] ?? Number.NaN;
  const [c1 = Number.NaN, c2 = Number.NaN, c3 = Number.NaN] = stage.contents;
  if (stage.fn === 'SMOOTH') {
    stage.contents = [c1 + (dt / stage.d) * (input - c1)];
  } else if (stage.fn === 'DELAY1') {
    stage.contents = [c1 + dt * (input - c1 / stage.d)];
  } else {
    const e = stage.d / 3;
    const [o1, o2, o3] = [c1 / e, c2 / e, c3 / e];
    stage.contents = [c1 + dt * (input - o1), c2 + dt * (o1 - o2), c3 + dt * (o2 - o3)];
  }
}

/** The stage of each Variable that SMOOTH, DELAY1 or DELAY3 defines, by Name. */
export function collectStages(model: CheckedModel, states: ReadonlyMap<string, VariableState>, env: CompileEnv): Map<string, Stage> {
  const stages = new Map<string, Stage>();
  for (const def of model.variables) {
    const { rhs } = def;
    if (def.stateful === null || rhs.kind !== 'call') continue;
    const [first, time] = rhs.args;
    const input = first?.kind === 'ref' ? states.get(first.name) : undefined;
    if (input === undefined || time === undefined) continue;
    stages.set(def.name, { fn: def.stateful, input, time: compileExpression(time, env), d: Number.NaN, contents: [] });
  }
  return stages;
}

/** One time to check: the Variable whose Equation holds the call, and the Constant_Expression of the time. */
export interface TimeCheck {
  readonly name: string;
  readonly line: number;
  readonly what: string;
  readonly program: readonly Op[];
  /** The stage time of a DELAY3 call is one third of its time argument. */
  readonly divisor: number;
}

/** Every stage time and PULSE interval of the model, in source order of the Equations and in column order within one. */
export function collectTimeChecks(model: CheckedModel, env: CompileEnv, stages: ReadonlyMap<string, Stage>): TimeCheck[] {
  const checks: TimeCheck[] = [];
  for (const def of model.variables) {
    const stage = stages.get(def.name);
    if (stage !== undefined) {
      checks.push({ name: def.name, line: def.line, what: `${stage.fn} stage time`, program: stage.time, divisor: stage.fn === 'DELAY3' ? 3 : 1 });
    }
    walkExpr(def.rhs, (node) => {
      const interval = node.kind === 'call' && node.fn === 'PULSE' ? node.args[2] : undefined;
      if (interval !== undefined) {
        checks.push({ name: def.name, line: def.line, what: 'PULSE interval', program: compileExpression(interval, env), divisor: 1 });
      }
    });
  }
  return checks;
}

/** The Run_Error that names each time below DT by more than the margin, or null when every time is long enough. */
export function checkTimes(checks: readonly TimeCheck[], machine: Machine): RunError | null {
  const { dt } = machine;
  const tooShort: string[] = [];
  for (const check of checks) {
    const value = execute(check.program, 0, machine) / check.divisor;
    if (dt - value > MARGIN * dt) tooShort.push(`${check.name} (line ${check.line}) has a ${check.what} of ${value}`);
  }
  if (tooShort.length === 0) return null;
  return {
    code: 'R_STAGE_TIME',
    message: `Expected each SMOOTH, DELAY1 or DELAY3 stage time and each PULSE interval to be at least DT (${dt}), but ${tooShort.join('; ')}.`,
  };
}
