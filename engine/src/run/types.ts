import type { RunSettings } from '../check/checked-model.ts';

/** The Given_Constant values that one run uses in place of the Model_Text values. The run validates it (requirement 7.8). */
export type OverrideSet = Readonly<Record<string, number>>;

/** What a caller can choose for one run. A setting that is absent or `undefined` comes from the SPEC Statement. */
export interface RunOptions {
  readonly dt?: number;
  readonly length?: number;
  readonly prtper?: number;
  readonly pltper?: number;
  readonly seed?: number;
  readonly overrides?: OverrideSet;
}

export interface SeriesEntry {
  readonly name: string;
  readonly kind: 'level' | 'rate' | 'auxiliary';
  readonly units: string;
  /** The value at each step; a Rate's value at step k is its `.KL` value. */
  readonly values: readonly number[];
}

export interface ConstantEntry {
  readonly name: string;
  readonly kind: 'given' | 'computed';
  readonly units: string;
  /** The value used in the run, with any override applied. */
  readonly value: number;
}

/** The result of a successful run (requirement 10.6). The order of the fields fixes the key order of `JSON.stringify`. */
export interface RunResult {
  readonly runId: string;
  readonly modelHash: string;
  readonly engineVersion: number;
  readonly title: string;
  /** The effective settings (requirement 7.1). */
  readonly settings: RunSettings;
  readonly timeUnit: string;
  readonly seed: number;
  /** In code-unit order of the Names. */
  readonly overrides: readonly { readonly name: string; readonly value: number }[];
  /** TIME of steps 0 to N. */
  readonly time: readonly number[];
  /** The `L`, `R` and `A` Equations in source order. */
  readonly variables: readonly SeriesEntry[];
  /** The `C` Equations and the `N` Equations of Computed_Constants in source order. */
  readonly constants: readonly ConstantEntry[];
  /** The PRINT Variables with their values at the Print_Steps (requirement 10.7). */
  readonly print: PrintData;
  /** The PLOT Statements with their Scale_Groups and values at the Plot_Steps (requirement 10.8). */
  readonly plot: PlotData;
}

export interface PrintData {
  /** The Names of the PRINT Variables, in PRINT order. */
  readonly names: readonly string[];
  /** One row for each Print_Step, in increasing TIME; none when PRTPER is 0. `values` follows `names`. */
  readonly rows: readonly { readonly time: number; readonly values: readonly number[] }[];
}

export interface PlotGroupData {
  /** The limits written in the PLOT Statement, or those that the auto-scale chose (requirement 10.9). */
  readonly low: number;
  readonly high: number;
  /** LOW, LOW + (HIGH - LOW) / 4, LOW + 2 × (HIGH - LOW) / 4, LOW + 3 × (HIGH - LOW) / 4 and HIGH. */
  readonly scale: readonly [number, number, number, number, number];
  /** The Variables of the group in the order written, with their values at the Plot_Steps. */
  readonly series: readonly { readonly name: string; readonly symbol: string; readonly values: readonly number[] }[];
}

export interface PlotData {
  /** TIME of every Plot_Step; empty when PLTPER is 0. */
  readonly times: readonly number[];
  /** One entry for each PLOT Statement in source order, with its Scale_Groups in the order written; empty when PLTPER is 0. */
  readonly plots: readonly { readonly groups: readonly PlotGroupData[] }[];
}

export type RunErrorCode =
  | 'R_SETTINGS'
  | 'R_SEED'
  | 'R_OVERRIDE'
  | 'R_STAGE_TIME'
  | 'R_NON_FINITE'
  | 'R_TABLE_RANGE'
  | 'R_TABHL_NAN';

export interface RunError {
  readonly code: RunErrorCode;
  readonly message: string;
  /** The Name and line of the Equation, when the failure concerns one Equation. */
  readonly name?: string;
  readonly line?: number;
  /** The Step and TIME of the failure, when it happens at a Step. */
  readonly step?: number;
  readonly time?: number;
}

export type RunOutcome =
  | { readonly ok: true; readonly result: RunResult }
  | { readonly ok: false; readonly error: RunError };
