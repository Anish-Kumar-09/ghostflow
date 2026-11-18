/**
 * The number format of the Line_Printer (requirement 11.6), used for the scale values and
 * the TIME labels: the value rounded to n significant digits, with n the largest of 5, 4, 3,
 * 2 and 1 for which the text has at most 9 characters.
 */

const LONGEST_TEXT = 9;

/** Removes the zeros at the end of a decimal fraction, and the point when nothing follows it. */
function trimZeros(text: string): string {
  return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text;
}

/** The digits as a plain decimal, where `e` is the exponent of the first digit: `('25000', -1)` gives `0.25`. */
function plainDecimal(digits: string, e: number): string {
  if (e < 0) return trimZeros(`0.${'0'.repeat(-e - 1)}${digits}`);
  const padded = digits.padEnd(e + 1, '0');
  return trimZeros(`${padded.slice(0, e + 1)}.${padded.slice(e + 1)}`);
}

/**
 * A positive finite value written with n significant digits. `toExponential` rounds the exact
 * value, and on a tie it takes the larger candidate, which is rounding away from zero for a
 * magnitude. The exponent that it reports is the one of the rounded value, so a value that
 * rounds up to the next power of ten is written in the form of that power.
 */
function format(magnitude: number, n: number): string {
  const [mantissa = '', exponentText = ''] = magnitude.toExponential(n - 1).split('e');
  const e = Number(exponentText);
  const digits = mantissa.replace('.', '');
  if (e >= -3 && e <= 2) return plainDecimal(digits, e);
  if (e >= 3 && e <= 11) {
    const shift = 3 * Math.floor(e / 3); // 3, 6 or 9 places: T, M or B
    return plainDecimal(digits, e - shift) + 'TMB'.charAt(shift / 3 - 1);
  }
  return `${trimZeros(mantissa)}E${e}`; // one digit before the point, and no `+` in front of the exponent
}

/** Writes a scale value or a TIME label (requirement 11.6): at most 9 characters, `-` in front of a negative value, 0 and -0 as `0`. */
export function plotNumber(value: number): string {
  if (value === 0) return '0';
  if (!Number.isFinite(value)) return String(value); // not a value that a run produces; written as String writes it
  const sign = value < 0 ? '-' : '';
  const magnitude = Math.abs(value);
  for (let n = 5; n > 1; n -= 1) {
    const text = sign + format(magnitude, n);
    if (text.length <= LONGEST_TEXT) return text;
  }
  return sign + format(magnitude, 1); // always fits: at most 7 characters, as in -5E-324
}
