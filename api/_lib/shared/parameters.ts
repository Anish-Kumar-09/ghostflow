/** One Scenario_Constant as the app shows it: its label, range and slider step (requirement 6.4). */
export interface ParameterSpec {
  readonly name: 'AGSHR' | 'REVIEWERS' | 'PRCAP' | 'TESTGATE';
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  /** True when only whole numbers are allowed. TESTGATE is 0 or 1, so it is whole too. */
  readonly integer: boolean;
}

/** The four Scenario_Constants of twin-core requirement 5.2, with the ranges that `validateOverrides` enforces. */
export const PARAMETERS: readonly ParameterSpec[] = [
  { name: 'AGSHR', label: 'Share of PRs written by agents', min: 0, max: 1, step: 0.05, integer: false },
  { name: 'REVIEWERS', label: 'People who review', min: 1, max: 1000, step: 1, integer: true },
  { name: 'PRCAP', label: 'Largest agent PR, as a share of its uncapped size', min: 0.1, max: 1, step: 0.05, integer: false },
  { name: 'TESTGATE', label: 'Test gate before merge (0 = none, 1 = gate)', min: 0, max: 1, step: 1, integer: true },
];

/** The value of `name` in the parameter list, or undefined when the list has no such constant. */
export function parameterNamed(name: string): ParameterSpec | undefined {
  return PARAMETERS.find((parameter) => parameter.name === name);
}
