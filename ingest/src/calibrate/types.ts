import type { Abandonment, StaleOpenPrs } from './measure.ts';
import type { ErrorReport } from './metrics.ts';
import type { StartConstants } from './model-run.ts';

export type Verdict = 'beats-baseline' | 'does-not';

/** One earlier calibration of the same repository, copied from its file (backtest-v2 requirement 2.5). */
export interface HistoryEntry {
  readonly version: number;
  /** The commit that holds that calibration file. */
  readonly commit: string;
  readonly verdict: Verdict;
  readonly holdoutWipMape: number | null;
  readonly holdoutMergesMape: number | null;
}

/** The content of `data/repos/<owner>__<name>.calibration.json` (requirement 4.6). */
export interface Calibration {
  readonly repo: string;
  /** 2 for the backtest v2 calibration: open PRs fetched, abandon outflow, version and history. */
  readonly version: number;
  /** The earlier calibrations of this repository, oldest first. Each of them read the holdout window once. */
  readonly history: readonly HistoryEntry[];
  /** A sentence saying that the holdout window was seen before and what changed. */
  readonly historyNote: string;
  /** SHA-256 of the Snapshot text this calibration was made from. */
  readonly snapshotHash: string;
  readonly engineVersion: number;
  readonly settings: { readonly trainWeeks: number; readonly holdoutWeeks: number };
  /**
   * Measured and fitted constants of the Training_Window: `ARRATE`, `AGSHR`, `REVIEWERS`, `DEFH`, `AGSIZE`,
   * `AGREV`, `AGDEF` (measured or pooled), `ABSHR`, `ABTIM` (measured) and `REVRATE`, `REVDLY`, `REWTIM` (fitted).
   */
  readonly constants: Readonly<Record<string, number>>;
  /** Share and median time of PRs closed without merging in the training weeks, for all, agent and human PRs. `ABSHR` and `ABTIM` in `constants` come from `all`. */
  readonly abandonment: Abandonment;
  /** The constants that came from the pool of Snapshots, not from this repository. */
  readonly pooled: readonly string[];
  /** How many Snapshots the pooled values were averaged over. 0 with a non-empty `pooled` means the neutral value 1. */
  readonly pooledFrom: number;
  /** The start states of the two backtest runs: the start of week 0 (training) and the end of training (holdout). */
  readonly start: { readonly training: StartConstants; readonly holdout: StartConstants };
  /** Measurements of the present, for `simulate`. They change none of the fitted constants (design, Calibration step 5). */
  readonly forecast: StartConstants & { readonly ARRATE: number };
  /**
   * The open PRs left out of forecast.BKLG0 and forecast.REV0 because they were older than the stale cutoff (the 95th percentile
   * of the time to merge in the training weeks). Null when no PR merged in training. Not an override: forecast alone feeds the runs.
   */
  readonly staleOpen: StaleOpenPrs | null;
  readonly trainingError: ErrorReport;
  readonly holdoutError: ErrorReport;
  /** The naive baseline: the mean of the last 4 training weeks repeated for every holdout week. */
  readonly baselineError: ErrorReport;
  readonly verdict: Verdict;
  readonly runIds: { readonly training: string; readonly holdout: string };
}
