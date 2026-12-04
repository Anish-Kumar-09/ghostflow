import type { CheckedModel } from '@reality-twin/engine';
import { PARAMETERS, parameterNamed } from '@reality-twin/api/shared/parameters';
import type { TwinRepo } from '../data/types.ts';
import { FACT_WEEK } from './facts.ts';
import { readAt } from './read-run.ts';
import { runScenario } from './run-scenario.ts';

/** Baseline and scenario values of the three key outputs at week 13, with both run IDs. */
export interface OutlookResult {
  readonly runIds: { readonly baseline: string; readonly scenario: string };
  readonly values: {
    readonly REVQ: { readonly baseline: number; readonly scenario: number };
    readonly LEADTM: { readonly baseline: number; readonly scenario: number };
    readonly GHOST: { readonly baseline: number; readonly scenario: number };
  };
}

/** The smallest whole REVIEWERS value that holds the queue, plus context. */
export interface ReviewersResult {
  readonly needed: number;
  readonly current: number;
  readonly extra: number;
  readonly runId: string;
}

/**
 * Runs the baseline and the scenario at week 13 and returns values of REVQ, LEADTM, GHOST at FACT_WEEK with both run IDs.
 * Overrides: `{AGSHR: agentShare}`.
 */
export function outlook(twin: TwinRepo, model: CheckedModel, agentShare: number): OutlookResult {
  const runs = runScenario(twin, model, { AGSHR: agentShare });
  return {
    runIds: {
      baseline: runs.baseline.runId,
      scenario: runs.scenario.runId,
    },
    values: {
      REVQ: {
        baseline: readAt(runs.baseline, 'REVQ', FACT_WEEK),
        scenario: readAt(runs.scenario, 'REVQ', FACT_WEEK),
      },
      LEADTM: {
        baseline: readAt(runs.baseline, 'LEADTM', FACT_WEEK),
        scenario: readAt(runs.scenario, 'LEADTM', FACT_WEEK),
      },
      GHOST: {
        baseline: readAt(runs.baseline, 'GHOST', FACT_WEEK),
        scenario: readAt(runs.scenario, 'GHOST', FACT_WEEK),
      },
    },
  };
}

/**
 * Returns the smallest whole REVIEWERS value (at least 1, within the PARAMETERS range) for which the scenario REVQ at
 * week 13 is at most the baseline REVQ at week 13 (tolerance 1e-9), found by bisection. REVQ does not rise when
 * REVIEWERS rises, so once one value works every value above it also works.
 *
 * Returns `{ needed, current, extra, runId }` where `current` is the calibrated REVIEWERS, or `null` when no value in
 * range keeps the queue down. When the user has overridden REVIEWERS, pass the other overrides without it.
 */
export function reviewersToHold(
  twin: TwinRepo,
  model: CheckedModel,
  overrides: Readonly<Record<string, number>>,
): ReviewersResult | null {
  const spec = parameterNamed('REVIEWERS');
  if (spec === undefined) throw new Error('REVIEWERS not found in PARAMETERS');

  // The calibrated REVIEWERS value: taken from the baseline overrides.
  const { constants } = twin.calibration;
  const current = (constants['REVIEWERS'] as number | undefined) ?? spec.min;

  // Baseline: run with no REVIEWERS override applied.
  const baseRuns = runScenario(twin, model, overrides);
  const baselineRevq = readAt(baseRuns.baseline, 'REVQ', FACT_WEEK);

  // Check whether the max already fails (no solution exists).
  const maxRuns = runScenario(twin, model, { ...overrides, REVIEWERS: spec.max });
  const maxRevq = readAt(maxRuns.scenario, 'REVQ', FACT_WEEK);
  if (maxRevq > baselineRevq + 1e-9) return null;

  // Check whether the min already works (return it immediately).
  const minRuns = runScenario(twin, model, { ...overrides, REVIEWERS: spec.min });
  const minRevq = readAt(minRuns.scenario, 'REVQ', FACT_WEEK);
  if (minRevq <= baselineRevq + 1e-9) {
    return {
      needed: spec.min,
      current,
      extra: spec.min - current,
      runId: minRuns.scenario.runId,
    };
  }

  // Bisection: find smallest value in [spec.min, spec.max] where scenario REVQ ≤ baseline REVQ.
  // At the end of the loop, `lo` is the smallest value that works.
  let lo = spec.min;
  let hi = spec.max;

  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    const midRuns = runScenario(twin, model, { ...overrides, REVIEWERS: mid });
    const midRevq = readAt(midRuns.scenario, 'REVQ', FACT_WEEK);
    if (midRevq <= baselineRevq + 1e-9) {
      hi = mid;
    } else {
      lo = mid;
    }
  }

  // `hi` is now the smallest value that works (lo does not work, hi does).
  const neededRuns = runScenario(twin, model, { ...overrides, REVIEWERS: hi });
  const neededRevq = readAt(neededRuns.scenario, 'REVQ', FACT_WEEK);

  if (neededRevq > baselineRevq + 1e-9) return null;

  return {
    needed: hi,
    current,
    extra: hi - current,
    runId: neededRuns.scenario.runId,
  };
}

/** Units for the three tracked outputs in the Three Teams display. */
export const OUTLOOK_UNITS: Readonly<Record<keyof OutlookResult['values'], string>> = {
  REVQ: 'PRs',
  LEADTM: 'weeks',
  GHOST: 'PRs',
};

/** Labels for the three tracked outputs in the Three Teams display. */
export const OUTLOOK_LABELS: Readonly<Record<keyof OutlookResult['values'], string>> = {
  REVQ: 'Review queue',
  LEADTM: 'Lead time',
  GHOST: 'Ghost work (fix-ups)',
};

/**
 * Verdict sentence for the Three Teams section. Rules applied in order:
 * 1. REVQ up 5%+ → "The review queue grows."
 * 2. GHOST up 50%+ AND at least 5 extra PRs → "Reviews keep up, but fix-up work piles up."
 * 3. REVQ down 5%+ → "Reviewers get ahead."
 * 4. otherwise → "Little changes."
 */
export function verdictSentence(o: OutlookResult): string {
  const { REVQ, GHOST } = o.values;
  const revqChange = REVQ.baseline > 0 ? (REVQ.scenario - REVQ.baseline) / REVQ.baseline : 0;
  const ghostChange = GHOST.baseline > 0 ? (GHOST.scenario - GHOST.baseline) / GHOST.baseline : 0;
  const ghostExtra = GHOST.scenario - GHOST.baseline;

  if (revqChange >= 0.05) return 'The review queue grows.';
  if (ghostChange >= 0.5 && ghostExtra >= 5) return 'Reviews keep up, but fix-up work piles up.';
  if (revqChange <= -0.05) return 'Reviewers get ahead.';
  return 'Little changes.';
}

/** The names of REVIEWERS in the PARAMETERS list, for exclusion logic in Answer. */
export const REVIEWERS_PARAM = PARAMETERS.find((p) => p.name === 'REVIEWERS');
