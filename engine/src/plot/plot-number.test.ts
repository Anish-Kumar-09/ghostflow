import { describe, expect, it } from 'vitest';
import { plotNumber } from './plot-number.ts';

describe('plotNumber (requirement 11.6)', () => {
  it('writes the examples of the requirement', () => {
    const cases: readonly (readonly [number, string])[] = [
      [0.25, '0.25'],
      [-7.5, '-7.5'],
      [999.99, '999.99'],
      [2500, '2.5T'],
      [-123456789, '-123.46M'],
      [999.99e9, '999.99B'],
      [1.5e-4, '1.5E-4'],
      [-2.5e13, '-2.5E13'],
    ];
    for (const [value, text] of cases) expect(plotNumber(value), String(value)).toBe(text);
  });

  it('writes 0 and -0 as 0', () => {
    expect(plotNumber(0)).toBe('0');
    expect(plotNumber(-0)).toBe('0');
  });

  it('leaves no trailing zero after the decimal point and no trailing point', () => {
    const cases: readonly (readonly [number, string])[] = [
      [1, '1'],
      [10, '10'],
      [100, '100'],
      [120, '120'],
      [0.5, '0.5'],
      [2000, '2T'],
      [100000, '100T'],
      [1.2e6, '1.2M'],
      [1e-7, '1E-7'],
      [1.5e20, '1.5E20'],
    ];
    for (const [value, text] of cases) expect(plotNumber(value), String(value)).toBe(text);
  });

  it('rounds halves away from zero, for a negative value as for a positive one', () => {
    expect(plotNumber(12345.5)).toBe('12.346T'); // between 12345 and 12346, exactly
    expect(plotNumber(-12345.5)).toBe('-12.346T');
    expect(plotNumber(99999.5)).toBe('100T'); // the tie rounds up into the next decade, whose form is the one that counts
    expect(plotNumber(-99999.5)).toBe('-100T');
    expect(plotNumber(999999.5)).toBe('1M');
    expect(plotNumber(-999999.5)).toBe('-1M');
  });

  it('rounds to 5 significant digits first, and to fewer only when the text is longer than 9 characters', () => {
    expect(plotNumber(0.0012345678)).toBe('0.0012346'); // 9 characters
    expect(plotNumber(-0.0012345678)).toBe('-0.001235'); // 10 characters with 5 digits, so 4 digits
    expect(plotNumber(-1.23456e-5)).toBe('-1.235E-5'); // 10 characters with 5 digits
    expect(plotNumber(1.23456e-5)).toBe('1.2346E-5'); // 9 characters
    expect(plotNumber(Number.MAX_VALUE)).toBe('1.798E308'); // 10 characters with 5 digits
    expect(plotNumber(-Number.MAX_VALUE)).toBe('-1.8E308'); // 11 with 5 digits, 10 with 4
    expect(plotNumber(Number.MIN_VALUE)).toBe('4.94E-324');
    expect(plotNumber(-Number.MIN_VALUE)).toBe('-4.9E-324');
  });

  it('changes form at 0.001, 1000, 10^6, 10^9 and 10^12, using the exponent of the rounded value', () => {
    const cases: readonly (readonly [number, string])[] = [
      // 0.001: plain decimal from here up
      [0.001, '0.001'],
      [0.000999999, '0.001'], // rounds up to 0.001
      [0.00099999, '9.9999E-4'],
      [0.0009999, '9.999E-4'],
      [0.0009, '9E-4'],
      [0.00100004, '0.001'],
      [-0.001, '-0.001'],
      [-0.0009999, '-9.999E-4'],
      // 1000: T
      [999.99, '999.99'],
      [999.994, '999.99'],
      [999.999, '1T'], // rounds up to 1000
      [1000, '1T'],
      [1000.4, '1.0004T'],
      [1500, '1.5T'],
      [-1000, '-1T'],
      [999994, '999.99T'],
      // 10^6: M
      [999999, '1M'], // rounds up to 10^6
      [1e6, '1M'],
      [1234567, '1.2346M'],
      [999994999, '999.99M'],
      // 10^9: B
      [999999999, '1B'],
      [1e9, '1B'],
      [-1e9, '-1B'],
      [999994999999, '999.99B'],
      // 10^12: E-notation
      [999999999999, '1E12'], // rounds up to 10^12
      [1e12, '1E12'],
      [1.5e12, '1.5E12'],
      [-1.5e12, '-1.5E12'],
    ];
    for (const [value, text] of cases) expect(plotNumber(value), String(value)).toBe(text);
  });

  it('never writes more than 9 characters, over many magnitudes and mantissas, positive and negative', () => {
    const mantissas = [1, 1.2345678, 5, 9.99999, 9.999949, 4.94065645841247, 1.7976931348623157];
    let count = 0;
    for (let exponent = -324; exponent <= 308; exponent += 1) {
      for (const mantissa of mantissas) {
        const value = Number(`${mantissa}e${exponent}`);
        if (!Number.isFinite(value) || value === 0) continue;
        for (const signed of [value, -value]) {
          const text = plotNumber(signed);
          expect(text.length, `${signed} gave ${text}`).toBeLessThanOrEqual(9);
          expect(text.startsWith('-'), String(signed)).toBe(signed < 0);
          count += 1;
        }
      }
    }
    expect(count).toBeGreaterThan(8000);
  });

  it('writes a value that is not finite as String writes it', () => {
    expect(plotNumber(Number.POSITIVE_INFINITY)).toBe('Infinity');
    expect(plotNumber(Number.NEGATIVE_INFINITY)).toBe('-Infinity');
    expect(plotNumber(Number.NaN)).toBe('NaN');
  });
});
