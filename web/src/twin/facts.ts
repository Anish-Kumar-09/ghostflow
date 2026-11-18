import type { RunResult } from '@reality-twin/engine';
import type { Calibration, Comparison } from '@reality-twin/ingest';
import { COMPARE_OUTPUTS, COMPARE_WEEKS } from '@reality-twin/ingest/src/scenarios/compare.ts';
import { CALIBRATION_VARIABLES, type Fact } from '@reality-twin/api/shared/explanation';
import { readAt } from './read-run.ts';

/** The week of the explanation: the end of the horizon, the last week that `compare` reports. */
export const FACT_WEEK = COMPARE_WEEKS[COMPARE_WEEKS.length - 1] ?? 13;

interface Format {
  readonly unit: string;
  /** The text of a value, which is never negative zero. */
  readonly text: (value: number) => string;
}

const one = (value: number): string => (Math.abs(value) < 0.05 ? '0.0' : value.toFixed(1));
const percent = (value: number): string => `${Math.abs(value * 100) < 0.5 ? 0 : (value * 100).toFixed(0)}%`;

/** How each output is shown: one decimal for weeks, PRs and PRs/week, a whole percent for the rework share. */
const FORMATS: Readonly<Record<string, Format>> = {
  LEADTM: { unit: 'weeks', text: one },
  REVQ: { unit: 'PRs', text: one },
  MERGWK: { unit: 'PRs/week', text: one },
  GHOST: { unit: 'PRs', text: one },
  RWSHR: { unit: '%', text: percent },
};

/** An error rate of the backtest as the card shows it: a percent with one decimal. */
const errorText = (value: number): string => `${(value * 100).toFixed(1)}%`;

function formatOf(variable: string): Format {
  const format = FORMATS[variable];
  if (format === undefined) throw new Error(`Expected a display format for ${variable}.`);
  return format;
}

/**
 * The Facts of one explanation, in a fixed order: for each output of twin-core criterion 3.5 the baseline value, the
 * scenario value and the change at week 13 (the change comes from `compare`, not from this file); then the holdout and
 * naive-forecast errors of merges per week and of open WIP from the Calibration_File. A `null` error gives no fact.
 */
export function buildFacts(baseline: RunResult, scenario: RunResult, calibration: Calibration, comparison: Comparison): Fact[] {
  const facts: Fact[] = [];
  const add = (fact: Omit<Fact, 'id'>): void => {
    facts.push({ id: `F${facts.length + 1}`, ...fact });
  };

  for (const variable of COMPARE_OUTPUTS) {
    const { unit, text } = formatOf(variable);
    const row = comparison.deltas.find((delta) => delta.week === FACT_WEEK && delta.variable === variable);
    if (row === undefined) throw new Error(`Expected the comparison to have ${variable} at week ${FACT_WEEK}.`);
    const base = readAt(baseline, variable, FACT_WEEK);
    const scen = readAt(scenario, variable, FACT_WEEK);
    add({ role: 'baseline', runId: baseline.runId, variable, week: FACT_WEEK, value: base, display: text(base), unit });
    add({ role: 'scenario', runId: scenario.runId, variable, week: FACT_WEEK, value: scen, display: text(scen), unit });
    add({
      role: 'delta',
      runId: `${comparison.aRunId}..${comparison.bRunId}`,
      variable,
      week: FACT_WEEK,
      value: row.delta,
      display: text(Math.abs(row.delta)),
      unit,
    });
  }

  const errors: ReadonlyArray<readonly [string, number | null]> = [
    [CALIBRATION_VARIABLES.holdoutMerges, calibration.holdoutError.mergesMape],
    [CALIBRATION_VARIABLES.naiveMerges, calibration.baselineError.mergesMape],
    [CALIBRATION_VARIABLES.holdoutWip, calibration.holdoutError.wipMape],
    [CALIBRATION_VARIABLES.naiveWip, calibration.baselineError.wipMape],
  ];
  for (const [variable, value] of errors) {
    if (value === null) continue;
    add({ role: 'calibration', runId: calibration.runIds.holdout, variable, week: null, value, display: errorText(value), unit: '%' });
  }
  return facts;
}
