/** Calendar helpers on ISO dates (`YYYY-MM-DD`, UTC). Pure: nothing here reads the clock. */

export const DAY_MS = 86_400_000;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Milliseconds at 00:00 UTC of an ISO date. Throws on anything else. */
export function dateMs(isoDate: string): number {
  const match = ISO_DATE.exec(isoDate);
  if (match === null) throw new Error(`Expected an ISO date (YYYY-MM-DD), got "${isoDate}".`);
  const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (!Number.isFinite(ms) || isoDayOf(ms) !== isoDate) throw new Error(`"${isoDate}" is not a real calendar date.`);
  return ms;
}

/** The ISO date (`YYYY-MM-DD`) of a UTC timestamp in milliseconds. */
export function isoDayOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Adds whole days to an ISO date. */
export function addDays(isoDate: string, days: number): string {
  return isoDayOf(dateMs(isoDate) + days * DAY_MS);
}

/**
 * Adds calendar months. A day past the end of the target month is clamped to that month's last day,
 * so 2026-08-31 minus six months is 2026-02-28.
 */
export function addMonths(isoDate: string, months: number): string {
  const base = dateMs(isoDate);
  const d = new Date(base);
  const targetYear = d.getUTCFullYear();
  const targetMonth = d.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const day = Math.min(d.getUTCDate(), lastDay);
  return isoDayOf(Date.UTC(targetYear, targetMonth, day));
}

/** The Monday on or before an ISO date (weeks start on Monday, UTC). */
export function mondayOnOrBefore(isoDate: string): string {
  const dayOfWeek = (new Date(dateMs(isoDate)).getUTCDay() + 6) % 7;
  return addDays(isoDate, -dayOfWeek);
}
