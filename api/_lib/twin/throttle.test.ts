import { describe, expect, it } from 'vitest';
import { cacheKeyOf, createDayCache, pageDirOf, REFUSAL_TTL_MS } from './cache.ts';
import { clientOf, createThrottle } from './throttle.ts';

describe('createThrottle', () => {
  it('allows six Lookups in ten minutes and refuses the seventh', () => {
    const throttle = createThrottle();
    for (let i = 0; i < 6; i += 1) expect(throttle.take('a', 1000 * i)).toBe(true);
    expect(throttle.take('a', 7000)).toBe(false);
    expect(throttle.take('b', 7000)).toBe(true);
  });

  it('allows again once the oldest Lookup leaves the window', () => {
    const throttle = createThrottle(2, 1000);
    expect(throttle.take('a', 0)).toBe(true);
    expect(throttle.take('a', 500)).toBe(true);
    expect(throttle.take('a', 900)).toBe(false);
    expect(throttle.take('a', 1000)).toBe(true);
  });

  it('reads the first x-forwarded-for value', () => {
    expect(clientOf(new Request('https://t.test/', { headers: { 'x-forwarded-for': ' 198.51.100.4 , 10.0.0.1' } }))).toBe('198.51.100.4');
    expect(clientOf(new Request('https://t.test/'))).toBe('unknown');
  });
});

describe('createDayCache', () => {
  const day = Date.parse('2026-11-18T12:00:00Z');

  it('keys by lower-case repository and UTC day, and puts pages in a folder of the day', () => {
    expect(cacheKeyOf('Acme/Widgets', day)).toBe('acme/widgets@2026-11-18');
    expect(cacheKeyOf('acme/widgets', day + 12 * 3_600_000)).toBe('acme/widgets@2026-11-19');
    expect(pageDirOf('/tmp', day).split(String.fromCharCode(92)).join('/')).toBe('/tmp/reality-twin/2026-11-18');
  });

  it('keeps a refusal for ten minutes and a reply without expiry', () => {
    const cache = createDayCache();
    cache.set('r', { status: 404, body: 'x' }, day, REFUSAL_TTL_MS);
    cache.set('ok', { status: 200, body: 'y' }, day, null);
    expect(cache.get('r', day + REFUSAL_TTL_MS - 1)?.status).toBe(404);
    expect(cache.get('r', day + REFUSAL_TTL_MS)).toBeUndefined();
    expect(cache.get('ok', day + 10 * REFUSAL_TTL_MS)?.body).toBe('y');
  });

  it('drops the oldest entry past its size', () => {
    const cache = createDayCache(2);
    cache.set('a', { status: 200, body: 'a' }, day, null);
    cache.set('b', { status: 200, body: 'b' }, day, null);
    cache.set('c', { status: 200, body: 'c' }, day, null);
    expect(cache.get('a', day)).toBeUndefined();
    expect(cache.get('c', day)?.body).toBe('c');
  });
});
