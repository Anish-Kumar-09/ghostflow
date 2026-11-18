import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { Hash, blockSize, digestLength, hash } from './sha256.ts';

/** The bytes of a text, from Node's TextEncoder. */
function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** SHA-256 from Node's own implementation, as an independent oracle. */
function reference(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

describe('vendored SHA-256 (requirement 10.1)', () => {
  it('gives the known answers of FIPS 180 for abc, the empty input and the 448-bit message', () => {
    expect(hex(hash(bytesOf('abc')))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(hex(hash(bytesOf('')))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(hex(hash(bytesOf('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')))).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    );
  });

  it('gives the known answer for one million repetitions of a', () => {
    expect(hex(hash(bytesOf('a'.repeat(1_000_000))))).toBe('cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0');
  });

  it('returns 32 bytes and exports the digest and block sizes', () => {
    expect(hash(bytesOf('abc'))).toHaveLength(32);
    expect(digestLength).toBe(32);
    expect(blockSize).toBe(64);
  });

  it('agrees with Node for every length around the block and padding boundaries', () => {
    for (const length of [0, 1, 54, 55, 56, 57, 63, 64, 65, 119, 120, 121, 127, 128, 129, 191, 192, 1000]) {
      const bytes = Uint8Array.from({ length }, (_, index) => (index * 7 + length) % 256);
      expect(hex(hash(bytes)), `length ${length}`).toBe(reference(bytes));
    }
  });

  it('gives the same digest whatever the chunks of the input', () => {
    const bytes = Uint8Array.from({ length: 700 }, (_, index) => (index * 31 + 5) % 256);
    for (const sizes of [[1], [63], [64], [65], [3, 61, 64, 200], [0, 700], [127, 1, 128, 444]]) {
      const hasher = new Hash();
      let position = 0;
      for (let step = 0; position < bytes.length; step += 1) {
        const size = sizes[step % sizes.length] ?? 1;
        hasher.update(bytes.subarray(position, position + size));
        position += size;
      }
      expect(hex(hasher.digest()), `chunks ${sizes.join(',')}`).toBe(reference(bytes));
    }
  });

  it('does not change its input and can be reset for a second message', () => {
    const bytes = bytesOf('abc');
    const before = Array.from(bytes);
    const hasher = new Hash().update(bytes);
    expect(Array.from(bytes)).toEqual(before);
    expect(hex(hasher.digest())).toBe(reference(bytes));
    hasher.reset().update(bytesOf('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'));
    expect(hex(hasher.digest())).toBe('248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
  });

  it('refuses to update a finished hash', () => {
    const hasher = new Hash().update(bytesOf('abc'));
    hasher.digest();
    expect(() => hasher.update(bytesOf('d'))).toThrow();
  });
});
