import { describe, expect, it } from 'vitest';
import { compareCodeUnits, isBlank, normalizeText, splitLines, trimBlanks } from './text.ts';

describe('normalizeText', () => {
  it('drops one leading byte-order mark and no other', () => {
    expect(normalizeText('\uFEFFA\nB')).toBe('A\nB');
    expect(normalizeText('\uFEFF\uFEFFA')).toBe('\uFEFFA');
    expect(normalizeText('A\uFEFF')).toBe('A\uFEFF');
  });

  it('replaces each \\r\\n with \\n', () => {
    expect(normalizeText('A\r\nB\r\n')).toBe('A\nB\n');
  });

  it('keeps the first \\r of \\r\\r\\n (one left-to-right pass)', () => {
    expect(normalizeText('A\r\r\nB')).toBe('A\r\nB');
    expect(splitLines(normalizeText('A\r\r\nB'))).toEqual(['A\r', 'B']);
  });

  it('leaves a lone \\r in place', () => {
    expect(normalizeText('A\rB')).toBe('A\rB');
    expect(normalizeText('A\r')).toBe('A\r');
  });

  it('returns the empty text unchanged', () => {
    expect(normalizeText('')).toBe('');
  });
});

describe('splitLines', () => {
  it('splits mixed line endings with a final line ending', () => {
    expect(splitLines(normalizeText('A\r\nB\nC\r\n'))).toEqual(['A', 'B', 'C', '']);
  });

  it('splits mixed line endings without a final line ending', () => {
    expect(splitLines(normalizeText('A\r\nB\nC'))).toEqual(['A', 'B', 'C']);
  });

  it('keeps empty and blank-only lines so that line numbers stay true', () => {
    expect(splitLines(normalizeText('A\n\n  \nB'))).toEqual(['A', '', '  ', 'B']);
  });

  it('gives one line for a text without a line ending', () => {
    expect(splitLines('ONLY')).toEqual(['ONLY']);
    expect(splitLines('')).toEqual(['']);
  });

  it('counts a tab as one column: a column is a string index plus 1', () => {
    const line = splitLines(normalizeText('\tX\n'))[0] ?? '';
    expect(line.indexOf('X') + 1).toBe(2);
    const astral = '\u{1F600}X';
    expect(astral.indexOf('X') + 1).toBe(3);
  });
});

describe('isBlank and trimBlanks', () => {
  it('treats only a space and a tab as blanks', () => {
    expect(isBlank(' ')).toBe(true);
    expect(isBlank('\t')).toBe(true);
    expect(isBlank('\r')).toBe(false);
    expect(isBlank('\f')).toBe(false);
    expect(isBlank('\u00A0')).toBe(false);
    expect(isBlank('A')).toBe(false);
  });

  it('removes leading and trailing blanks only', () => {
    expect(trimBlanks('  \t x y \t ')).toBe('x y');
    expect(trimBlanks('x')).toBe('x');
    expect(trimBlanks('')).toBe('');
  });

  it('returns the empty text for blanks only', () => {
    expect(trimBlanks('   \t  ')).toBe('');
  });

  it('keeps \\r, form feeds and no-break spaces that String.prototype.trim would strip', () => {
    expect(trimBlanks('\u00A0 x \r')).toBe('\u00A0 x \r');
    expect(trimBlanks(' \f x')).toBe('\f x');
  });
});

describe('compareCodeUnits', () => {
  it('returns 0 for equal strings', () => {
    expect(compareCodeUnits('abc', 'abc')).toBe(0);
    expect(compareCodeUnits('', '')).toBe(0);
  });

  it('puts a prefix before every longer string that starts with it', () => {
    expect(compareCodeUnits('ab', 'abc')).toBe(-1);
    expect(compareCodeUnits('abc', 'ab')).toBe(1);
    expect(compareCodeUnits('', 'a')).toBe(-1);
    expect(compareCodeUnits('a', '')).toBe(1);
  });

  it('orders by code unit, not by letter: B before a', () => {
    expect(compareCodeUnits('B', 'a')).toBe(-1);
    expect(compareCodeUnits('a', 'B')).toBe(1);
    expect(['b', 'ab', 'a', 'B', 'A'].sort(compareCodeUnits)).toEqual(['A', 'B', 'a', 'ab', 'b']);
  });

  it('orders surrogates by their code units, not by code point', () => {
    const astral = '\u{1F600}'; // code units D83D DE00, code point 1F600
    const fullwidthTilde = '\uFF5E'; // code unit FF5E, code point FF5E
    expect(compareCodeUnits(astral, fullwidthTilde)).toBe(-1);
    expect(compareCodeUnits(fullwidthTilde, astral)).toBe(1);
    expect(compareCodeUnits('\uD83D', '\uD83D\uDE00')).toBe(-1);
    expect(compareCodeUnits('\uD83E\uDD00', '\uD83D\uDE00')).toBe(1);
  });

  it('ignores the locale: accented letters follow the code unit order', () => {
    expect(compareCodeUnits('z', '\u00E4')).toBe(-1);
    expect(['\u00E4', 'z', 'a'].sort(compareCodeUnits)).toEqual(['a', 'z', '\u00E4']);
  });
});
