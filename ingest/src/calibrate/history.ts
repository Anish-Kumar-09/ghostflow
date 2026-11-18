import type { HistoryEntry, Verdict } from './types.ts';

/** The commit that holds the v1 calibration files (backtest v1, 2026-11-18). */
export const V1_COMMIT = 'cbfac4e';

/** What a Calibration_File says about the holdout window it was scored on. */
export const HISTORY_NOTE =
  'The holdout window was seen once in v1, so v2 is not a fresh out-of-sample test; the v2 changes were limited to three defects: ' +
  'open PRs were missing from the fetch, the model had no outflow for PRs closed without merging, and the file had no version or history.';

/** The note of a repository that has no earlier file. */
export const FIRST_NOTE = 'No earlier calibration of this repository was found; the holdout window was read once, for this file.';

/** The part of an earlier Calibration_File the history needs. A v1 file has no `version` and no `history`. */
export interface PreviousCalibration {
  readonly version?: number;
  readonly history?: readonly HistoryEntry[];
  readonly verdict: Verdict;
  readonly holdoutError: { readonly mergesMape: number | null; readonly wipMape: number | null };
}

/**
 * The history of a calibration that replaces `previous`. A v1 file (no `version`) becomes the entry
 * `{version: 1, commit: V1_COMMIT, verdict, holdoutWipMape, holdoutMergesMape}`, copied from the file. A file that already
 * has a version is added to its own history with the commit `unknown` (the file does not say), so that a rerun never hides an
 * earlier read of the holdout window.
 */
export function historyFrom(previous: PreviousCalibration | undefined): readonly HistoryEntry[] {
  if (previous === undefined) return [];
  const version = previous.version ?? 1;
  return [
    ...(previous.history ?? []),
    {
      version,
      commit: previous.version === undefined ? V1_COMMIT : 'unknown',
      verdict: previous.verdict,
      holdoutWipMape: previous.holdoutError.wipMape,
      holdoutMergesMape: previous.holdoutError.mergesMape,
    },
  ];
}
