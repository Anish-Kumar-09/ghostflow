import type { Ast, Expr } from '../ast.ts';
import type { Diagnostic } from '../diagnostics.ts';

/** DT, LENGTH, PRTPER and PLTPER of one run. Declared here so that `run/` depends on `check/`, never the reverse. */
export interface RunSettings {
  readonly dt: number;
  readonly length: number;
  readonly prtper: number;
  readonly pltper: number;
}

export interface ConstantDef {
  readonly name: string;
  readonly kind: 'given' | 'computed';
  readonly line: number;
  readonly units: string; // unit-expression text
  readonly description: string; // the Comment without its Units_Declaration, blank-trimmed (requirement 7.6)
  readonly value: number | null; // the Signed_Literal of a C Equation
  readonly rhs: Expr | null; // the right side of a Computed_Constant's N Equation
}

export interface VariableDef {
  readonly name: string;
  readonly kind: 'level' | 'rate' | 'auxiliary';
  readonly line: number;
  readonly units: string;
  readonly rhs: Expr;
  readonly initial: { readonly line: number; readonly rhs: Expr } | null; // the N Equation of a Level or Rate
  readonly stateful: 'SMOOTH' | 'DELAY1' | 'DELAY3' | null;
}

export interface TableDef {
  readonly name: string;
  readonly line: number;
  readonly units: string;
  readonly values: readonly number[];
}

/**
 * One entry of the Initialization_Order (requirement 5.2): a Given_Constant or Computed_Constant
 * (`constant`), the N Equation of a Level or Rate (`initial`), the initial state of a SMOOTH,
 * DELAY1 or DELAY3 call (`state`), or the step-0 value of an Auxiliary or Rate (`step0`).
 * `name` is the Name the item belongs to and `line` the line of the Equation it comes from.
 */
export interface InitItem {
  readonly kind: 'constant' | 'initial' | 'state' | 'step0';
  readonly name: string;
  readonly line: number;
}

export interface PlotDef {
  readonly groups: readonly {
    readonly entries: readonly { readonly name: string; readonly symbol: string }[];
    readonly scale: { readonly low: number; readonly high: number } | null;
  }[];
}

/**
 * The output of the Checker for a model without Diagnostics. It holds only plain objects,
 * arrays, strings, numbers, booleans and null, so Deep_Equal and `JSON.stringify` see all
 * of it. The `kind` field makes an Ast or a string not assignable to it (requirement 7.1).
 */
export interface CheckedModel {
  readonly kind: 'CheckedModel';
  readonly normalizedText: string; // hashed for the Model_Hash (requirement 10.2)
  readonly ast: Ast;
  readonly title: string; // '' without a title Statement
  readonly timeUnit: string; // the SPEC Unit_Name, lower-cased (requirement 6.2)
  readonly spec: RunSettings; // the SPEC values
  readonly constants: readonly ConstantDef[]; // C Equations and N Equations of Computed_Constants, source order
  readonly tables: readonly TableDef[];
  readonly variables: readonly VariableDef[]; // L, R and A Equations, source order
  readonly auxiliaryOrder: readonly string[]; // requirement 5.1
  readonly initializationOrder: readonly InitItem[]; // requirement 5.2
  readonly printNames: readonly string[]; // PRINT order
  readonly plots: readonly PlotDef[]; // PLOT Statements, source order
}

export type CheckResult =
  | { readonly ok: true; readonly model: CheckedModel }
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };
