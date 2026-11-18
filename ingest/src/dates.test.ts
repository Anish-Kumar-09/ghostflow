import { describe, expect, it } from 'vitest';
import { addDays, addMonths, mondayOnOrBefore } from './dates.ts';

describe('calendar helpers', () => {
  it('clamps the day when a month is shorter', () => {
    expect(addMonths('2026-08-31', -6)).toBe('2026-02-28');
  });

  it('subtracts nine months from asOf', () => {
    expect(addMonths('2026-11-18', -9)).toBe('2026-02-18');
  });

  it('finds the Monday on or before a date', () => {
    expect(mondayOnOrBefore('2026-02-18')).toBe('2026-02-16');
    expect(mondayOnOrBefore('2026-02-16')).toBe('2026-02-16');
    expect(mondayOnOrBefore('2026-02-22')).toBe('2026-02-16');
  });

  it('adds days across a month boundary', () => {
    expect(addDays('2026-01-20', -30)).toBe('2025-12-21');
  });

  it('refuses a malformed or impossible date', () => {
    expect(() => addDays('2026-02-30', 1)).toThrow(/real calendar date/);
    expect(() => addDays('18/11/2026', 1)).toThrow(/ISO date/);
  });
});
