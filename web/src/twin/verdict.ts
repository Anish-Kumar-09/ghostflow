import type { Calibration } from '@reality-twin/ingest';

/** The backtest verdict in words, the same for every repository: a pass and a fail are written at the same length. */
export function verdictWords(calibration: Pick<Calibration, 'verdict' | 'settings'>): string {
  const weeks = calibration.settings.holdoutWeeks;
  return calibration.verdict === 'beats-baseline'
    ? `The twin beat a naive forecast on the last ${weeks} weeks it had not seen.`
    : `The twin did not beat a naive forecast on the last ${weeks} weeks it had not seen.`;
}

/** A short label of the verdict for a badge. */
export function verdictLabel(calibration: Pick<Calibration, 'verdict'>): string {
  return calibration.verdict === 'beats-baseline' ? 'Beat the naive forecast' : 'Did not beat the naive forecast';
}
