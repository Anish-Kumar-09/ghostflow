import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { hash } from '../hash/sha256.ts';
import { toHex, utf8 } from '../hash/utf8.ts';
import { ENGINE_SEMANTICS_VERSION } from '../version.ts';
import { canonicalText, modelHashOf, runIdOf, type RunIdentity } from './identity.ts';

const H = 'a'.repeat(64);

const SETTINGS = { dt: 0.25, length: 100, prtper: 5, pltper: 1 };

function identity(overrides: readonly { name: string; value: number }[] = [], seed = 0): RunIdentity {
  return { modelHash: H, settings: SETTINGS, seed, overrides };
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(new TextEncoder().encode(text)).digest('hex');
}

describe('Model_Hash (requirement 10.2)', () => {
  it('is the SHA-256 digest of the UTF-8 bytes of the Normalized_Model_Text', () => {
    const text = '*TITLE\nSPEC DT=1/LENGTH=4\n';
    expect(modelHashOf(text)).toBe(toHex(hash(utf8(text))));
    expect(modelHashOf(text)).toBe(sha256Hex(text));
    expect(modelHashOf('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('encodes each unpaired surrogate as U+FFFD and each pair as one 4-byte sequence', () => {
    for (const text of ['\ud800', 'a\udc00b', '😀', 'é日本']) expect(modelHashOf(text), JSON.stringify(text)).toBe(sha256Hex(text));
  });

  it('is 64 lowercase hexadecimal characters', () => {
    expect(modelHashOf('')).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('canonical serialization (requirement 10.3)', () => {
  it('writes the example of the criterion exactly', () => {
    expect(canonicalText(identity([{ name: 'DEVS', value: 12 }]))).toBe(
      `${H}\nENGINE=1\nDT=0.25\nLENGTH=100\nPRTPER=5\nPLTPER=1\nSEED=0\nDEVS=12\n`,
    );
    expect(ENGINE_SEMANTICS_VERSION).toBe(1);
  });

  it('ends each line with a line feed and has no override lines without overrides', () => {
    expect(canonicalText(identity())).toBe(`${H}\nENGINE=1\nDT=0.25\nLENGTH=100\nPRTPER=5\nPLTPER=1\nSEED=0\n`);
  });

  it('writes numbers as String(x) does, and -0 as 0', () => {
    const text = canonicalText({
      modelHash: H,
      settings: { dt: 0.1, length: 0.3, prtper: -0, pltper: 1e21 },
      seed: 4294967295,
      overrides: [{ name: 'A', value: -0 }, { name: 'B', value: 1e-7 }, { name: 'C', value: -2.5 }, { name: 'D', value: 5e-324 }],
    });
    expect(text).toBe(`${H}\nENGINE=1\nDT=0.1\nLENGTH=0.3\nPRTPER=0\nPLTPER=1e+21\nSEED=4294967295\nA=0\nB=1e-7\nC=-2.5\nD=5e-324\n`);
  });

  it('orders the override lines by the UTF-16 code units of the Names', () => {
    const text = canonicalText(identity([{ name: 'a', value: 1 }, { name: 'B', value: 2 }, { name: 'AB', value: 3 }, { name: 'A', value: 4 }]));
    expect(text.split('\n').slice(7, 11)).toEqual(['A=4', 'AB=3', 'B=2', 'a=1']);
  });

  it('does not change the overrides it is given', () => {
    const overrides = [{ name: 'b', value: 1 }, { name: 'B', value: 2 }];
    canonicalText(identity(overrides));
    expect(overrides.map((entry) => entry.name)).toEqual(['b', 'B']);
  });
});

describe('Run_ID (requirement 10.3)', () => {
  it('is the SHA-256 digest of the UTF-8 bytes of the canonical serialization', () => {
    const run = identity([{ name: 'DEVS', value: 12 }]);
    expect(runIdOf(run)).toBe(sha256Hex(canonicalText(run)));
    expect(runIdOf(run)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('changes with every part of the identity', () => {
    const base = runIdOf(identity());
    const others = [
      runIdOf({ ...identity(), modelHash: 'b'.repeat(64) }),
      runIdOf({ ...identity(), settings: { ...SETTINGS, dt: 0.5 } }),
      runIdOf({ ...identity(), settings: { ...SETTINGS, length: 50 } }),
      runIdOf({ ...identity(), settings: { ...SETTINGS, prtper: 4 } }),
      runIdOf({ ...identity(), settings: { ...SETTINGS, pltper: 2 } }),
      runIdOf(identity([], 1)),
      runIdOf(identity([{ name: 'DEVS', value: 12 }])),
    ];
    expect(new Set([base, ...others]).size).toBe(others.length + 1);
  });

  it('is the same for the same identity however the overrides are listed, and treats -0 as 0', () => {
    const forward = runIdOf(identity([{ name: 'A', value: 1 }, { name: 'B', value: 2 }]));
    const backward = runIdOf(identity([{ name: 'B', value: 2 }, { name: 'A', value: 1 }]));
    expect(forward).toBe(backward);
    expect(runIdOf(identity([{ name: 'A', value: -0 }]))).toBe(runIdOf(identity([{ name: 'A', value: 0 }])));
  });
});
