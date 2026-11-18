import type { Calibration } from '@reality-twin/ingest';
import { errorPercent } from '../format.ts';
import { verdictLabel } from './verdict.ts';

/** One output of the backtest in words: its errors on the training weeks, the held-out weeks and the naive forecast. */
export interface ErrorRow {
  readonly label: string;
  readonly training: string;
  readonly holdout: string;
  readonly naive: string;
  /** "13 of 13 weeks": the weeks that the holdout error used, out of the weeks held out. */
  readonly weeksScored: string;
  /** Whether the twin's holdout error is lower than the naive forecast's; `null` when either is not measurable. */
  readonly beatsNaive: boolean | null;
}

export interface HistoryRow {
  readonly version: number;
  readonly verdict: string;
  readonly holdoutMerges: string;
  readonly holdoutWip: string;
  readonly current: boolean;
}

export interface CalibrationDescription {
  readonly rows: readonly ErrorRow[];
  /** The constants that came from other repositories, in a sentence. */
  readonly pooled: string;
  readonly history: readonly HistoryRow[];
  readonly historyNote: string;
  /** The three limits of the data (requirement 2.4). */
  readonly limits: readonly string[];
}

const POOLED_MEANING: Readonly<Record<string, string>> = {
  AGSIZE: 'agent PR size',
  AGREV: 'agent review time',
  AGDEF: 'agent defect rate',
};

/** The sentence that names every pooled constant, or says that none was pooled. */
function describePooled(calibration: Calibration): string {
  if (calibration.pooled.length === 0) return 'No constant was pooled from other repositories; every one is measured or fitted on this repository.';
  const names = calibration.pooled.map((name) => {
    const meaning = POOLED_MEANING[name];
    return meaning === undefined ? name : `${name} (${meaning})`;
  });
  const source =
    calibration.pooledFrom === 0
      ? 'no other snapshot was available, so each takes the neutral value 1'
      : `they are averages over ${calibration.pooledFrom} other snapshots`;
  return `Pooled from other repositories, not measured here: ${names.join(', ')}; ${source}.`;
}

function weeksScored(used: number, weeks: number): string {
  return `${used} of ${weeks} weeks`;
}

function beats(holdout: number | null, naive: number | null): boolean | null {
  return holdout === null || naive === null ? null : holdout < naive;
}

/**
 * The Calibration_File in plain words (requirement 2.3): for merges per week and for open WIP the training error, the
 * holdout error, the naive-forecast error and the weeks scored, the pooled constants, the history of earlier
 * calibrations, and the three limits. A `null` error reads "not measurable". Every number is a value of the file.
 */
export function describeCalibration(calibration: Calibration): CalibrationDescription {
  const { trainingError: training, holdoutError: holdout, baselineError: naive } = calibration;
  const rows: ErrorRow[] = [
    {
      label: 'Merges per week',
      training: errorPercent(training.mergesMape),
      holdout: errorPercent(holdout.mergesMape),
      naive: errorPercent(naive.mergesMape),
      weeksScored: weeksScored(holdout.mergesWeeksUsed, holdout.weeks),
      beatsNaive: beats(holdout.mergesMape, naive.mergesMape),
    },
    {
      label: 'Open PRs (work in progress)',
      training: errorPercent(training.wipMape),
      holdout: errorPercent(holdout.wipMape),
      naive: errorPercent(naive.wipMape),
      weeksScored: weeksScored(holdout.wipWeeksUsed, holdout.weeks),
      beatsNaive: beats(holdout.wipMape, naive.wipMape),
    },
  ];
  const history: HistoryRow[] = [
    ...calibration.history.map((entry) => ({
      version: entry.version,
      verdict: verdictLabel(entry),
      holdoutMerges: errorPercent(entry.holdoutMergesMape),
      holdoutWip: errorPercent(entry.holdoutWipMape),
      current: false,
    })),
    {
      version: calibration.version,
      verdict: verdictLabel(calibration),
      holdoutMerges: errorPercent(holdout.mergesMape),
      holdoutWip: errorPercent(holdout.wipMape),
      current: true,
    },
  ];
  return {
    rows,
    pooled: describePooled(calibration),
    history,
    historyNote: calibration.historyNote,
    limits: [
      'The agent count is a lower bound. Agent PRs are found from footers and logins, so some are missed.',
      'Rework is a PR that reverts or fixes an earlier merged PR within 30 days.',
      'REVIEWERS is the number of distinct authors of merged PRs, used as a proxy for the people who review.',
    ],
  };
}
