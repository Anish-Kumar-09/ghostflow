/** The words of each Lookup code, shared by the function and the browser (the browser names its own `timeout` and `failed`). Pure. */
import { LIMITS, type LookupCode } from './twin-reply.ts';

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
