/**
 * The NOISE generator (requirement 9.8): mulberry32 by Tommy Ettinger, in the 32-bit-safe
 * JavaScript form. It uses only `Math.imul`, shifts and integer additions, so every engine
 * gives the same numbers. Each run builds its own generator from the Seed, so the sequence
 * depends only on the Seed and no state is shared between runs.
 *
 * The state steps through every 32-bit value (period 2^32), and each draw is one of 2^32
 * equally spaced values from -0.5 up to, not including, 0.5.
 *
 * Changing this generator changes every NOISE value and so needs a new Engine_Semantics_Version.
 */

/** A generator for `seed`, an integer from 0 to 4 294 967 295: each call returns the next value v with -0.5 <= v < 0.5. */
export function createNoise(seed: number): () => number {
  let state = seed | 0; // ToInt32 maps 0 to 4 294 967 295 one-to-one onto the int32 range
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const u = (t ^ (t >>> 14)) >>> 0; // 0 to 2^32 - 1
    return (u - 2147483648) / 4294967296; // exact
  };
}
