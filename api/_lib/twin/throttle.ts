import { createThrottle as createWindow, type Throttle } from '../throttle.ts';
import { LIMITS } from '../shared/twin-reply.ts';

export { clientOf, type Throttle } from '../throttle.ts';

/** The request window of a Lookup. The generic window has no imports, so the AI endpoints can use it unbundled. */
export function createThrottle(limit: number = LIMITS.perClient, windowMs: number = LIMITS.perClientWindowMs): Throttle {
  return createWindow(limit, windowMs);
}
