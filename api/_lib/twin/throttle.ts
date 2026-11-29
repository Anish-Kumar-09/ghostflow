import { LIMITS } from '../shared/twin-reply.ts';

export interface Throttle {
  /** Counts one uncached Lookup for `client` at `nowMs`; false when the client already used its share of the window. */
  take(client: string, nowMs: number): boolean;
}

/** Addresses kept at most. Past this, the oldest entries are dropped, so the map cannot grow without bound. */
const MAX_CLIENTS = 10_000;

/**
 * A sliding window per client address, in memory and per instance (design, "Per-client limit"). Best effort: it stops
 * a loop in one tab, not a determined caller. Cache hits are not counted, because the handler never calls `take` for them.
 */
export function createThrottle(limit: number = LIMITS.perClient, windowMs: number = LIMITS.perClientWindowMs): Throttle {
  const seen = new Map<string, number[]>();
  return {
    take(client, nowMs) {
      const recent = (seen.get(client) ?? []).filter((at) => nowMs - at < windowMs);
      if (recent.length >= limit) {
        seen.set(client, recent);
        return false;
      }
      recent.push(nowMs);
      seen.delete(client);
      seen.set(client, recent);
      if (seen.size > MAX_CLIENTS) {
        const oldest = seen.keys().next().value;
        if (oldest !== undefined) seen.delete(oldest);
      }
      return true;
    },
  };
}

/** The client address: the first value of `x-forwarded-for`, which the platform sets. */
export function clientOf(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  const first = forwarded?.split(',')[0]?.trim();
  return first === undefined || first === '' ? 'unknown' : first;
}
