import { createHash } from 'node:crypto';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { hash } from './sha256.ts';
import { toHex, utf8 } from './utf8.ts';

/** The bytes of a text from Node's TextEncoder, which writes an unpaired surrogate as U+FFFD. */
function expected(text: string): number[] {
  return Array.from(new TextEncoder().encode(text));
}

describe('UTF-8 encoder (requirement 10.2)', () => {
  it('gives the bytes of TextEncoder for ASCII', () => {
    for (const text of ['', 'abc', 'Hello, world!\n\t', '\u0000\u007f']) {
      expect(Array.from(utf8(text)), JSON.stringify(text)).toEqual(expected(text));
    }
  });

  it('gives the bytes of TextEncoder for 2-byte, 3-byte and 4-byte characters', () => {
    const texts = [
      'é', 'ß', '\u0080', '\u07ff', // 2 bytes, including the first and the last
      '€', '\u0800', '\ud7ff', '\ue000', '\uffff', '\ufeff', '日本語', // 3 bytes, either side of the surrogates
      '😀', '\u{10000}', '\u{10ffff}', 'a😀b😀', // 4 bytes
    ];
    for (const text of texts) {
      expect(Array.from(utf8(text)), JSON.stringify(text)).toEqual(expected(text));
    }
    expect(Array.from(utf8('€'))).toEqual([0xe2, 0x82, 0xac]);
    expect(Array.from(utf8('😀'))).toEqual([0xf0, 0x9f, 0x98, 0x80]);
  });

  it('writes a surrogate that is not part of a pair as EF BF BD', () => {
    const texts = [
      '\ud800', '\udbff', '\udc00', '\udfff', // alone
      'a\ud800b', 'a\udfffb', // between ASCII
      '\ud800a', '\ud800é', '\ud800\ud800', '\ud800\ud800\udc00', // a high surrogate not followed by a low one
      '\udc00\ud800', '\udfff\udbff', // a reversed pair
      'x\ud83d', // a high surrogate at the end
    ];
    for (const text of texts) {
      expect(Array.from(utf8(text)), JSON.stringify(text)).toEqual(expected(text));
    }
    expect(Array.from(utf8('\ud800'))).toEqual([0xef, 0xbf, 0xbd]);
    expect(Array.from(utf8('\udc00\ud800'))).toEqual([0xef, 0xbf, 0xbd, 0xef, 0xbf, 0xbd]);
  });

  it('gives the bytes of TextEncoder for any sequence of UTF-16 code units', () => {
    const unit = fc.oneof(fc.integer({ min: 0, max: 0x7f }), fc.integer({ min: 0xd800, max: 0xdfff }), fc.integer({ min: 0, max: 0xffff }));
    fc.assert(
      fc.property(fc.array(unit, { maxLength: 300 }), (units) => {
        const text = String.fromCharCode(...units);
        expect(Array.from(utf8(text))).toEqual(expected(text));
      }),
      { numRuns: 300 },
    );
  });

  it('does not run out of room for a long text of 3-byte characters', () => {
    const text = '€'.repeat(100_000);
    expect(utf8(text)).toHaveLength(300_000);
    expect(Array.from(utf8(text).subarray(0, 6))).toEqual([0xe2, 0x82, 0xac, 0xe2, 0x82, 0xac]);
  });
});

describe('hexadecimal text', () => {
  it('writes two lowercase digits for each byte', () => {
    expect(toHex(Uint8Array.of())).toBe('');
    expect(toHex(Uint8Array.of(0, 1, 15, 16, 171, 255))).toBe('00010f10abff');
  });

  it('gives the known SHA-256 answer for abc through utf8 and toHex', () => {
    expect(toHex(hash(utf8('abc')))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('hashes a text with non-ASCII characters and an unpaired surrogate as Node does', () => {
    const text = 'Reality Twin \u2013 \u00e9\u00e8 \u65e5\u672c \ud83d\ude00 \ud800 end';
    const viaNode = createHash('sha256').update(new TextEncoder().encode(text)).digest('hex');
    expect(toHex(hash(utf8(text)))).toBe(viaNode);
  });
});
