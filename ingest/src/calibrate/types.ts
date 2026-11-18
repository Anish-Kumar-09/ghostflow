import type { ErrorReport } from './metrics.ts';
import type { StartConstants } from './model-run.ts';

export type Verdict = 'beats-baseline' | 'does-not';

/** The content of `data/repos/<owner>__<name>.calibration.json` (requirement 4.6). */
export interface Calibration {
  readonly repo: string;
  /** SHA-256 of the Snapshot text this calibration was made from. */
  readonly snapshotHash: string;
  readonly engineVersion: number;
  readonly settings: { readonly trainWeeks: number; readonly holdoutWeeks: number };
  /**
   * Measured and fitted constants of the Training_Window: `ARRATE`, `AGSHR`, `REVIEWERS`, `DEFH`, `AGSIZE`,
   * `AGREV`, `AGDEF` (measured or pooled) and `REVRATE`, `REVDLY`, `REWTIM` (fitted).
   */
  readonly constants: Readonly<Record<string, number>>;
  /** The constants that came from the pool of Snapshots, not from this repository. */
  readonly pooled: readonly string[];
  /** How many Snapshots the pooled values were averaged over. 0 with a non-empty `pooled` means the neutral value 1. */
  readonly pooledFrom: number;
  /** The start states of the two backtest runs: the start of week 0 (training) and the end of training (holdout). */
  readonly start: { readonly training: StartConstants; readonly holdout: StartConstants };
  /** Measurements of the present, for `simulate`. They change none of the fitted constants (design, Calibration step 5). */
  readonly forecast: StartConstants & { readonly ARRATE: number };
  readonly trainingError: ErrorReport;
  readonly holdoutError: ErrorReport;
  /** The naive baseline: the mean of the last 4 training weeks repeated for every holdout week. */
  readonly baselineError: ErrorReport;
  readonly verdict: Verdict;
  readonly runIds: { readonly training: string; readonly holdout: string };
}
