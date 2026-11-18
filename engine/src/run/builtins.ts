/**
 * The Built_In functions that need more than arithmetic on their arguments (requirements
 * 9.2 to 9.4): table lookup and the reach of an action time. All of it is pure and bounded
 * for any input, including the huge or non-finite values that an override can give.
 */

/** An internal exception that carries a TABLE or TABHL failure out of an evaluation; `run` always catches it. */
export class RunStop extends Error {
  readonly code: 'R_TABLE_RANGE' | 'R_TABHL_NAN';

  constructor(code: 'R_TABLE_RANGE' | 'R_TABHL_NAN', message: string) {
    super(message);
    this.name = 'RunStop';
    this.code = code;
  }
}

/**
 * TABLE or TABHL (criteria 9.2 and 9.3). `entries` are the n Table entries, the input X is
 * expected from LOW to HIGH in steps of INC. TABLE stops the run when X is outside that range
 * or NaN, as DYNAMO did. TABHL holds its end values outside the range and stops at NaN.
 */
export function tableValue(fn: 'TABLE' | 'TABHL', entries: readonly number[], x: number, low: number, high: number, inc: number): number {
  if (fn === 'TABHL' ? Number.isNaN(x) : !(x >= low && x <= high)) {
    throw new RunStop(
      fn === 'TABHL' ? 'R_TABHL_NAN' : 'R_TABLE_RANGE',
      fn === 'TABHL'
        ? `Expected the input X of TABHL not to be NaN, but X is ${x} (LOW ${low}, HIGH ${high}).`
        : `Expected the input X of TABLE to be from LOW to HIGH, but X is ${x} (LOW ${low}, HIGH ${high}).`,
    );
  }
  const last = entries.length - 1;
  if (last < 1) return entries[0] ?? Number.NaN;
  if (x < low) return entries[0] ?? Number.NaN;
  if (x > high) return entries[last] ?? Number.NaN;

  // The largest index i from 0 to n - 2 with LOW + i * INC <= X. The division can be off by one place.
  let i = Math.min(Math.max(Math.floor((x - low) / inc), 0), last - 1);
  while (i > 0 && low + i * inc > x) i -= 1;
  while (i < last - 1 && low + (i + 1) * inc <= x) i += 1;
  const from = entries[i] ?? Number.NaN;
  const to = entries[i + 1] ?? Number.NaN;
  return from + (to - from) * (x - (low + i * inc)) / inc;
}

/**
 * The first step k from 0 to N with k × DT >= T - DT / 2 (DYNAMO's round-off rule for an
 * action time T, criterion 9.4), or N + 1 when the run never reaches T, T is NaN, or T is
 * beyond N × DT. The search starts from `Math.ceil` and corrects it by direct comparison.
 */
export function reach(t: number, dt: number, steps: number): number {
  const threshold = t - dt / 2;
  if (Number.isNaN(threshold)) return steps + 1;
  if (threshold <= 0) return 0;
  let k = Math.min(Math.ceil(threshold / dt), steps + 1);
  while (k > 0 && (k - 1) * dt >= threshold) k -= 1;
  while (k <= steps && k * dt < threshold) k += 1;
  return k;
}

/**
 * The steps at which PULSE is active (criterion 9.4): the step at which T + n × I is reached,
 * for n = 0, 1, 2 and so on while that step is within the run. The loop is bounded, so even
 * an interval of 0 ends it; a run rejects such an interval before it gets here (criterion 7.5).
 */
export function pulseSteps(t: number, interval: number, dt: number, steps: number): Set<number> {
  const active = new Set<number>();
  for (let n = 0; n <= 2 * steps + 4; n += 1) {
    const step = reach(n === 0 ? t : t + n * interval, dt, steps);
    if (step > steps) break;
    active.add(step);
  }
  return active;
}
