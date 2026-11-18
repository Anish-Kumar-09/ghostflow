import { DAY_MS, dateMs } from './dates.ts';

/** Weeks in a Window: indices 0 to 38 (requirement 2.3). */
export const WEEKS = 39;
export const WEEK_MS = 7 * DAY_MS;

/**
 * The week index of a timestamp inside the Window, or null outside it. A week is the half-open
 * interval [Monday 00:00 UTC, next Monday 00:00 UTC), so Sunday 23:59:59 and Monday 00:00 differ.
 */
export function weekOf(windowStart: string, timestamp: string): number | null {
  const offset = Math.floor((Date.parse(timestamp) - dateMs(windowStart)) / WEEK_MS);
  return offset >= 0 && offset < WEEKS ? offset : null;
}

/** Start of a week, in milliseconds (inclusive). */
export function weekStartMs(windowStart: string, week: number): number {
  return dateMs(windowStart) + week * WEEK_MS;
}

/** Median of the values, or null when there are none. Even counts average the two middle values. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle];
  if (sorted.length % 2 === 1 || upper === undefined) return upper ?? null;
  const lower = sorted[middle - 1];
  return lower === undefined ? upper : (lower + upper) / 2;
}
