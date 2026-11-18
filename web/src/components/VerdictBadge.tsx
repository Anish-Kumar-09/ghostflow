import type { Calibration } from '@reality-twin/ingest';
import { verdictLabel, verdictWords } from '../twin/verdict.ts';

/**
 * The backtest verdict at one fixed size, whatever it is (requirement 2.5). A pass and a fail use the same markup and
 * the same type size; only the words differ.
 */
export function VerdictBadge({ calibration }: { readonly calibration: Calibration }) {
  return (
    <p className={`verdict ${calibration.verdict}`} data-verdict={calibration.verdict}>
      <strong className="verdict-label">{verdictLabel(calibration)}</strong>
      <span className="verdict-words">{verdictWords(calibration)}</span>
    </p>
  );
}
