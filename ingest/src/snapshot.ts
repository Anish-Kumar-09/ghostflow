import { classify, type ClassifiedPr } from './classify.ts';
import { canonicalJson } from './canonical-json.ts';
import type { IngestConfig } from './config.ts';
import { windowStartFor } from './github/fetch-repo.ts';
import { buildSeries, type WeekEntry } from './series.ts';
import type { PrRecord } from './types.ts';
import { WEEKS } from './weeks.ts';

/** A repository's fetched history, classified and bucketed by week. It holds no free text (requirement 2.6). */
export interface Snapshot {
  /** `owner/name`. */
  readonly repo: string;
  readonly asOf: string;
  readonly windowStart: string;
  readonly weeks: number;
  readonly agentAccounts: readonly string[];
  readonly agentFooters: readonly string[];
  /** Agent PRs in the records. Footers and author logins only find some agent PRs, so this is a lower bound. */
  readonly agentPrCount: number;
  readonly agentPrCountIsLowerBound: true;
  /** Records sorted by number, including the lead-in PRs the rework and start-state logic needs. */
  readonly records: readonly ClassifiedPr[];
  readonly series: readonly WeekEntry[];
}

export interface BuildSnapshotInput {
  readonly repo: string;
  readonly asOf: string;
  readonly sinceMonths?: number;
  readonly config: IngestConfig;
  readonly records: readonly PrRecord[];
}

/** Builds a Snapshot. It is a pure function of its input: the same records in any order give the same Snapshot. */
export function buildSnapshot(input: BuildSnapshotInput): Snapshot {
  const windowStart = windowStartFor(input.asOf, input.sinceMonths ?? 9);
  const records = classify(input.records, input.config);
  return {
    repo: input.repo,
    asOf: input.asOf,
    windowStart,
    weeks: WEEKS,
    agentAccounts: [...input.config.agentAccounts],
    agentFooters: [...input.config.agentFooters],
    agentPrCount: records.filter((record) => record.isAgent).length,
    agentPrCountIsLowerBound: true,
    records,
    series: buildSeries(records, windowStart),
  };
}

/** The bytes written to `data/repos/`. */
export function serializeSnapshot(snapshot: Snapshot): string {
  return canonicalJson(snapshot);
}
