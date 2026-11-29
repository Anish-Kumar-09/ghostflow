import { messageOf } from '../shared/twin-messages.ts';
import type { LookupCode, TwinErrorReply } from '../shared/twin-reply.ts';

export { messageOf, RETRYABLE } from '../shared/twin-messages.ts';

/** HTTP status of each Lookup code (design, the table under "`api/twin`"). */
export const STATUS_OF: Readonly<Record<LookupCode, number>> = {
  'bad-name': 400,
  'not-found': 404,
  private: 404,
  'too-few': 422,
  'too-busy': 422,
  'rate-limited': 429,
  'slow-down': 429,
  timeout: 504,
  unavailable: 503,
  failed: 502,
};

/** Codes whose answer stays true for a while, so they are cached for ten minutes. */
export const CACHED_REFUSALS: readonly LookupCode[] = ['not-found', 'too-few', 'too-busy'];

/** A Lookup that ends with one of the codes. The message is built from `messageOf`, never from a caught error. */
export class TwinError extends Error {
  readonly code: LookupCode;
  readonly prCount: number | undefined;
  readonly retryAfterSeconds: number | undefined;
  constructor(code: LookupCode, detail: { prCount?: number; retryAfterSeconds?: number } = {}) {
    super(messageOf(code, detail));
    this.name = 'TwinError';
    this.code = code;
    this.prCount = detail.prCount;
    this.retryAfterSeconds = detail.retryAfterSeconds;
  }

  reply(): TwinErrorReply {
    return {
      status: 'error',
      code: this.code,
      message: this.message,
      ...(this.retryAfterSeconds === undefined ? {} : { retryAfterSeconds: Math.ceil(this.retryAfterSeconds) }),
    };
  }
}

/** Thrown by the bounded HTTP function once the deadline has passed. */
export class Timeout extends Error {
  constructor() {
    super('The Lookup deadline passed.');
    this.name = 'Timeout';
  }
}

/** Thrown by the bounded sleep when GitHub asks for a wait that does not fit before the deadline. */
export class RateLimited extends Error {
  readonly retryAfterSeconds: number;
  constructor(retryAfterSeconds: number) {
    super('GitHub asked for a wait that does not fit the deadline.');
    this.name = 'RateLimited';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}
