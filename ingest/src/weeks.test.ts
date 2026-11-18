import { describe, expect, it } from 'vitest';
import { median, weekOf, WEEKS } from './weeks.ts';

const WINDOW_START = '2026-02-16';

describe('weekOf', () => {
  it('puts Sunday 23:59:59 and Monday 00:00 UTC in different weeks', () => {
    expect(weekOf(WINDOW_START, '2026-02-22T23:59:59Z')).toBe(0);
    expect(weekOf(WINDOW_START, '2026-02-23T00:00:00Z')).toBe(1);
  });

  it('covers weeks 0 to 38 and nothing outside them', () => {
    expect(weekOf(WINDOW_START, '2026-02-16T00:00:00Z')).toBe(0);
    expect(WEEKS).toBe(39);
    expect(weekOf(WINDOW_START, '2026-02-15T23:59:59Z')).toBeNull();
    expect(weekOf(WINDOW_START, '2026-02-16T00:00:00Z')).toBe(0);
    const lastWeekStart = '2026-02-16T00:00:00Z';
    const lastDayOfWeek38 = new Date(Date.parse(lastWeekStart) + (38 * 7 + 6) * 86_400_000 + 86_399_000).toISOString();
    expect(weekOf(WINDOW_START, lastDayOfWeek38)).toBe(38);
    const firstInstantAfter = new Date(Date.parse(lastWeekStart) + 39 * 7 * 86_400_000).toISOString();
    expect(weekOf(WINDOW_START, firstInstantAfter)).toBeNull();
  });
});

describe('median', () => {
  it('is null for no values', () => {
    expect(median([])).toBeNull();
  });

  it('averages the two middle values of an even count', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
  });
});
