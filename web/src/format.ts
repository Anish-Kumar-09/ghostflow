/**
 * How numbers are shown. This is unit scaling and rounding only: the UI never computes a value of its own
 * (simulation contract 1). The rules match `twin/facts.ts`, so a number on screen and the same number in an explanation
 * read alike.
 */

/** One decimal, and never "-0.0". */
export function fixed1(value: number): string {
  return Math.abs(value) < 0.05 ? '0.0' : value.toFixed(1);
}

/** Two decimals, for small values whose one-decimal change would not add up; never "-0.00". */
export function fixed2(value: number): string {
  return Math.abs(value) < 0.005 ? '0.00' : value.toFixed(2);
}

/** A change with its sign, one decimal, and never "-0.0". */
/** A signed PR count: whole PRs once the size reaches 10, one decimal below that. */
export function signedPrs(value: number): string {
  if (Math.abs(value) < 0.05) return '0.0';
  return `${value > 0 ? '+' : '-'}${prs(Math.abs(value))}`;
}

export function signed1(value: number): string {
  if (Math.abs(value) < 0.05) return '0.0';
  return `${value > 0 ? '+' : '-'}${Math.abs(value).toFixed(1)}`;
}

/** A count of PRs: whole with separators from 10 up (a rough model should not look exact), one decimal below. */
export function prs(value: number): string {
  return Math.abs(value) < 10 ? fixed1(value) : Math.round(value).toLocaleString('en-US');
}

/** A fraction as a whole percent. */
export function wholePercent(fraction: number): string {
  const percent = fraction * 100;
  return `${Math.abs(percent) < 0.5 ? 0 : percent.toFixed(0)}%`;
}

/** A backtest error as the card shows it: a percent with one decimal, or "not measurable" for `null`. */
export function errorPercent(fraction: number | null): string {
  return fraction === null ? 'not measurable' : `${(fraction * 100).toFixed(1)}%`;
}

/** A count with thousands separators, in a fixed locale so the text does not depend on the machine. */
export function count(value: number): string {
  return value.toLocaleString('en-US');
}

/** A value for a box of the diagram: whole with separators from 100 up, one decimal below. Rounding only. */
export function shortValue(value: number): string {
  return Math.abs(value) >= 100 ? count(Math.round(value)) : fixed1(value);
}
