import { describe, expect, it } from 'vitest';
import { deepEqual } from './deep-equal.testutil.ts';

describe('deepEqual (Deep_Equal of the glossary)', () => {
  it('treats equal primitives as equal and compares with Object.is', () => {
    expect(deepEqual(1, 1)).toBe(true);
    expect(deepEqual('a', 'a')).toBe(true);
    expect(deepEqual(null, null)).toBe(true);
    expect(deepEqual(NaN, NaN)).toBe(true);
    expect(deepEqual(0, -0)).toBe(false);
    expect(deepEqual(-0, -0)).toBe(true);
    expect(deepEqual(1, 2)).toBe(false);
  });

  it('requires the same types', () => {
    expect(deepEqual(1, '1')).toBe(false);
    expect(deepEqual(null, undefined)).toBe(false);
    expect(deepEqual([], {})).toBe(false);
    expect(deepEqual({}, [])).toBe(false);
    expect(deepEqual({ a: 1 }, null)).toBe(false);
    expect(deepEqual(0, false)).toBe(false);
  });

  it('ignores object key order and compares nested values', () => {
    expect(deepEqual({ a: 1, b: { c: [1, 2, { d: 'x' }] } }, { b: { c: [1, 2, { d: 'x' }] }, a: 1 })).toBe(true);
    expect(deepEqual({ a: { b: -0 } }, { a: { b: 0 } })).toBe(false);
  });

  it('requires the same keys and the same array lengths', () => {
    expect(deepEqual({ a: 1 }, { a: 1, b: undefined })).toBe(false);
    expect(deepEqual({ a: undefined }, { b: undefined })).toBe(false);
    expect(deepEqual([1, 2], [1, 2, 3])).toBe(false);
    expect(deepEqual([1, 2, 3], [1, 2])).toBe(false);
    expect(deepEqual([[1], [2]], [[1], [3]])).toBe(false);
  });

  it('handles values nested 100 000 deep without a stack overflow', () => {
    const build = (): unknown => {
      let node: unknown = 'leaf';
      for (let depth = 0; depth < 100000; depth += 1) node = { next: node };
      return node;
    };
    expect(deepEqual(build(), build())).toBe(true);
  });
});
