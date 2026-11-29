import { LIMITS, type LookupCode, type TwinErrorReply } from '../shared/twin-reply.ts';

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

/** Codes after which trying again can help. The browser offers a retry only for these. */
export const RETRYABLE: readonly LookupCode[] = ['rate-limited', 'slow-down', 'timeout', 'failed'];

const grouped = (n: number): string => n.toLocaleString('en-US');

/** The fixed text shown to the user. No message holds anything but these words and validated numbers. */
export function messageOf(code: LookupCode, detail: { prCount?: number; retryAfterSeconds?: number } = {}): string {
  switch (code) {
    case 'bad-name':
      return 'That is not a repository name. Use org/repo.';
    case 'not-found':
      return 'Not found, or private. The twin reads public repositories only.';
    case 'private':
      return 'That repository is private. The twin reads public repositories only.';
    case 'too-few':
      return `Too few pull requests to calibrate (needs ${LIMITS.minPrs} in the last ${LIMITS.weeks} weeks and ${LIMITS.minTrainingMerged} merged in the first 26).`;
    case 'too-busy':
      return `This repository has ${grouped(detail.prCount ?? 0)} PRs in the window; this version reads up to ${grouped(LIMITS.maxPrs)}. Try one of the preloaded repositories.`;
    case 'rate-limited': {
      const minutes = Math.max(1, Math.ceil((detail.retryAfterSeconds ?? 60) / 60));
      return `GitHub's rate limit was reached. Try again in about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
    }
    case 'slow-down':
      return 'Too many lookups from your address. Try again in a few minutes.';
    case 'timeout':
      return 'GitHub took too long. Try again; the pages already fetched are kept for a while.';
    case 'unavailable':
      return 'Looking up other repositories is switched off on this server.';
    case 'failed':
      return 'GitHub did not answer as expected.';
  }
}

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
