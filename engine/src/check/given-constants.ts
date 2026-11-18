import type { CheckedModel } from './checked-model.ts';

/**
 * The Given_Constant listing (requirement 7.6): what a scenario author, or the AI that
 * turns a what-if into overrides, needs to know about the parameters of a model.
 */
export interface GivenConstantEntry {
  readonly name: string;
  /** The number that the Signed_Literal of the `C` Equation denotes; never an override. */
  readonly value: number;
  /** The text of the unit expression in the Units_Declaration, without leading or trailing blanks. */
  readonly units: string;
  /** The 1-based line of the `C` Equation. */
  readonly line: number;
  /** The Comment without its Units_Declaration, without leading or trailing blanks; empty when nothing remains. */
  readonly description: string;
}

/** One entry for each Given_Constant, in the source order of the `C` Equations. The model is not changed. */
export function listGivenConstants(model: CheckedModel): readonly GivenConstantEntry[] {
  return model.constants.flatMap((constant) =>
    constant.kind === 'given' && constant.value !== null
      ? [{ name: constant.name, value: constant.value, units: constant.units, line: constant.line, description: constant.description }]
      : [],
  );
}
