import type { Diagnostic } from './diagnostics.ts';

/** A Source_Position: line and column, both counted from 1 in the Normalized_Model_Text. */
export interface Pos {
  readonly line: number;
  readonly column: number;
}

export type Subscript = 'J' | 'K' | 'JK' | 'KL';

/** The Built_Ins, as a table so that the type and the runtime check cannot drift apart. */
export const BUILT_IN_NAMES = [
  'MIN',
  'MAX',
  'CLIP',
  'SWITCH',
  'TABLE',
  'TABHL',
  'SMOOTH',
  'DELAY1',
  'DELAY3',
  'STEP',
  'RAMP',
  'PULSE',
  'NOISE',
] as const;

export type BuiltInName = (typeof BUILT_IN_NAMES)[number];

export function isBuiltInName(name: string): name is BuiltInName {
  return (BUILT_IN_NAMES as readonly string[]).includes(name);
}

export type Expr =
  | { readonly kind: 'num'; readonly pos: Pos; readonly value: number } // unsigned, never -0
  | { readonly kind: 'ref'; readonly pos: Pos; readonly name: string; readonly subscript: Subscript | null }
  | { readonly kind: 'call'; readonly pos: Pos; readonly fn: BuiltInName; readonly args: readonly Expr[] }
  | { readonly kind: 'unary'; readonly pos: Pos; readonly op: '+' | '-'; readonly operand: Expr }
  | {
      readonly kind: 'binary';
      readonly pos: Pos;
      readonly opPos: Pos;
      readonly op: '+' | '-' | '*' | '/';
      readonly implicit: boolean; // true only for `)(` multiplication
      readonly left: Expr;
      readonly right: Expr;
    }
  | { readonly kind: 'paren'; readonly pos: Pos; readonly inner: Expr };

export type UnitExpr =
  | { readonly kind: 'name'; readonly name: string; readonly exponent: number | null }
  | { readonly kind: 'one'; readonly exponent: number | null }
  | { readonly kind: 'dimensionless'; readonly exponent: number | null }
  | { readonly kind: 'group'; readonly inner: UnitExpr; readonly exponent: number | null }
  | { readonly kind: 'product'; readonly op: '*' | '/'; readonly left: UnitExpr; readonly right: UnitExpr };

export interface UnitsDeclaration {
  readonly pos: Pos; // the `(` of `(UNITS:`
  readonly raw: string; // `(UNITS: ...)` exactly as written
  readonly text: string; // the unit expression, blank-trimmed (Run_Result and listing units)
  readonly expr: UnitExpr;
}

export interface Comment {
  readonly text: string;
  readonly units: UnitsDeclaration | null;
}

interface EquationHead {
  readonly line: number;
  readonly bodyPos: Pos;
  readonly name: string;
  readonly comment: Comment;
}

export type Equation =
  | (EquationHead & { readonly kind: 'L' | 'R' | 'A' | 'N'; readonly rhs: Expr })
  | (EquationHead & { readonly kind: 'C'; readonly value: number }) // Signed_Literal, may be -0
  | (EquationHead & { readonly kind: 'T'; readonly values: readonly number[] }); // at least 2

export interface NameRef {
  readonly name: string;
  readonly pos: Pos;
}

export interface PlotEntry {
  readonly name: string;
  readonly pos: Pos;
  readonly symbol: string;
  readonly symbolPos: Pos;
}

export interface PlotScale {
  readonly pos: Pos;
  readonly low: number;
  readonly high: number;
}

export interface ScaleGroup {
  readonly entries: readonly PlotEntry[];
  readonly scale: PlotScale | null;
}

export type Statement =
  | { readonly kind: '*'; readonly line: number; readonly text: string }
  | { readonly kind: 'NOTE'; readonly line: number; readonly text: string }
  | Equation
  | {
      readonly kind: 'SPEC';
      readonly line: number;
      readonly bodyPos: Pos;
      readonly dt: number;
      readonly length: number;
      readonly prtper: number;
      readonly pltper: number;
      readonly comment: Comment;
    }
  | {
      readonly kind: 'PRINT';
      readonly line: number;
      readonly bodyPos: Pos;
      readonly names: readonly NameRef[];
      readonly comment: Comment;
    }
  | {
      readonly kind: 'PLOT';
      readonly line: number;
      readonly bodyPos: Pos;
      readonly groups: readonly ScaleGroup[];
      readonly comment: Comment;
    };

export interface Ast {
  readonly statements: readonly Statement[];
}

/** The successful parse result: the AST and the Normalized_Model_Text that the Model_Hash covers. */
export interface ParsedModel {
  readonly ast: Ast;
  readonly normalizedText: string;
}

export type ParseResult =
  | ({ readonly ok: true } & ParsedModel)
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };
