import { describe, expect, it } from 'vitest';
import { isDigit, isUpperLetter, scanName, scanNumber } from './literal.ts';

function value(text: string): number {
  const scan = scanNumber(text, 0);
  if (!scan.ok) throw new Error(`${text} is not a literal (stopped at ${scan.at})`);
  expect(scan.end).toBe(text.length);
  return scan.value;
}

describe('scanNumber: accepted spellings (requirement 2.6)', () => {
  it('reads digits with a leading, inner or trailing decimal point', () => {
    expect(value('0')).toBe(0);
    expect(value('7')).toBe(7);
    expect(value('.25')).toBe(0.25);
    expect(value('0.5')).toBe(0.5);
    expect(value('42600.')).toBe(42600);
    expect(value('3.14159')).toBe(3.14159);
  });

  it('reads an exponent with E, an optional sign and digits', () => {
    expect(value('12E6')).toBe(12e6);
    expect(value('1.5E-3')).toBe(0.0015);
    expect(value('1.E+2')).toBe(100);
    expect(value('.5E1')).toBe(5);
    expect(value('2E0')).toBe(2);
  });

  it('gives the double nearest to the decimal value, as String-to-Number does', () => {
    expect(Object.is(value('.1'), 0.1)).toBe(true);
    expect(value('.1') + value('.2')).toBe(0.1 + 0.2);
    expect(value('5E-324')).toBe(Number.MIN_VALUE);
    expect(value('1.7976931348623157E308')).toBe(Number.MAX_VALUE);
  });

  it('gives Infinity for 1E400 and never reports -0 for 0', () => {
    expect(value('1E400')).toBe(Infinity);
    expect(Object.is(value('0'), 0)).toBe(true);
    expect(Object.is(value('0.0E5'), 0)).toBe(true);
  });

  it('stops at the first character that cannot continue the literal', () => {
    const cases: [string, number][] = [
      ['2X', 1],
      ['1.2.3', 3],
      ['12+3', 2],
      ['1.5E3E', 5],
    ];
    for (const [text, end] of cases) {
      const scan = scanNumber(text, 0);
      expect(scan).toMatchObject({ ok: true, end });
    }
    expect(scanNumber('A12.5B', 1)).toMatchObject({ ok: true, end: 5, value: 12.5 });
  });
});

describe('scanNumber: rejected spellings', () => {
  it('rejects a lone point, reporting where the text stops being a literal', () => {
    expect(scanNumber('.', 0)).toEqual({ ok: false, at: 1 });
    expect(scanNumber('.X', 0)).toEqual({ ok: false, at: 1 });
    expect(scanNumber('.E5', 0)).toEqual({ ok: false, at: 1 });
  });

  it('rejects a text that does not start with a digit or a point', () => {
    expect(scanNumber('X', 0)).toEqual({ ok: false, at: 0 });
    expect(scanNumber('', 0)).toEqual({ ok: false, at: 0 });
  });

  it('rejects an incomplete exponent at the end of the text or at the wrong character', () => {
    expect(scanNumber('1E', 0)).toEqual({ ok: false, at: 2 });
    expect(scanNumber('1E+', 0)).toEqual({ ok: false, at: 3 });
    expect(scanNumber('1E-', 0)).toEqual({ ok: false, at: 3 });
    expect(scanNumber('1EX', 0)).toEqual({ ok: false, at: 2 });
    expect(scanNumber('1E+X', 0)).toEqual({ ok: false, at: 3 });
    expect(scanNumber('1.5E++1', 0)).toEqual({ ok: false, at: 5 });
  });

  it('does not accept a lowercase exponent letter as part of the literal', () => {
    expect(scanNumber('1e5', 0)).toMatchObject({ ok: true, end: 1, value: 1 });
  });
});

describe('scanName and character classes', () => {
  it('reads an uppercase letter followed by uppercase letters or digits', () => {
    expect(scanName('INV.K', 0)).toBe(3);
    expect(scanName('DELAY3(', 0)).toBe(6);
    expect(scanName('A', 0)).toBe(1);
    expect(scanName('X1Y2Z3=', 0)).toBe(6);
    expect(scanName('1+X', 2)).toBe(3);
  });

  it('returns the start index when no Name starts there', () => {
    expect(scanName('1X', 0)).toBe(0);
    expect(scanName('.K', 0)).toBe(0);
    expect(scanName('', 0)).toBe(0);
    expect(scanName('x', 0)).toBe(0);
  });

  it('classifies digits and uppercase letters only', () => {
    expect(isDigit('0') && isDigit('9')).toBe(true);
    expect(isDigit('a') || isDigit('') || isDigit('/') || isDigit(':')).toBe(false);
    expect(isUpperLetter('A') && isUpperLetter('Z')).toBe(true);
    expect(isUpperLetter('a') || isUpperLetter('') || isUpperLetter('@') || isUpperLetter('[')).toBe(false);
  });
});
