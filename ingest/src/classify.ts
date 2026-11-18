import type { IngestConfig } from './config.ts';
import { DAY_MS } from './dates.ts';
import type { PrRecord } from './types.ts';

/** How far after an original's merge a rework may land and still count (requirement 2.2). */
export const REWORK_WINDOW_DAYS = 30;

export interface ClassifiedPr extends PrRecord {
  /** Author is a configured agent account, or the body matched a configured footer. */
  readonly isAgent: boolean;
  /** The number of the original PR this one reworks, or null. */
  readonly reworkOf: number | null;
}

/**
 * Classifies every record: the agent flag and the rework link. The output is sorted by number, so
 * the result does not depend on the order of the input.
 */
export function classify(records: readonly PrRecord[], config: Pick<IngestConfig, 'agentAccounts'>): ClassifiedPr[] {
  const reworks = findRework(records);
  return [...records]
    .sort((a, b) => a.number - b.number)
    .map((record) => ({
      ...record,
      isAgent: isAgentPr(record, config),
      reworkOf: reworks.get(record.number) ?? null,
    }));
}

/** True for an agent PR. The footer flag was set at parse time from the same configured list. */
export function isAgentPr(record: PrRecord, config: Pick<IngestConfig, 'agentAccounts'>): boolean {
  return config.agentAccounts.includes(record.authorLogin) || record.footerMatch;
}

/**
 * Maps each Rework_PR to the merged PR it reworks. A `Revert "..."` PR is matched first, by the hash of
 * its quoted title; then the PR numbers in its body are tried in ascending order. The original must be
 * merged in the records, and merged at most 30 days before the Rework_PR was created.
 */
export function findRework(input: readonly PrRecord[]): Map<number, number> {
  const records = [...input].sort((a, b) => a.number - b.number);
  const merged = records.filter((record) => record.mergedAt !== null);
  const byNumber = new Map(merged.map((record) => [record.number, record] as const));
  const byTitle = new Map<string, PrRecord[]>();
  for (const record of merged) {
    const list = byTitle.get(record.titleHash) ?? [];
    list.push(record);
    byTitle.set(record.titleHash, list);
  }

  const reworks = new Map<number, number>();
  for (const record of records) {
    const candidates: PrRecord[] = [];
    if (record.revertsTitleHash !== null) candidates.push(...(byTitle.get(record.revertsTitleHash) ?? []));
    for (const ref of record.refs) {
      const original = byNumber.get(ref);
      if (original !== undefined) candidates.push(original);
    }
    const original = candidates.find((candidate) => isWithinReworkWindow(candidate, record) && candidate.number !== record.number);
    if (original !== undefined) reworks.set(record.number, original.number);
  }
  return reworks;
}

function isWithinReworkWindow(original: PrRecord, rework: PrRecord): boolean {
  if (original.mergedAt === null) return false;
  const gapMs = Date.parse(rework.createdAt) - Date.parse(original.mergedAt);
  return gapMs >= 0 && gapMs <= REWORK_WINDOW_DAYS * DAY_MS;
}
