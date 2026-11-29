import { join } from 'node:path';

/** A reply as it is sent: the status and the exact body text. */
export interface CachedReply {
  readonly status: number;
  readonly body: string;
}

export interface DayCache {
  get(key: string, nowMs: number): CachedReply | undefined;
  /** `ttlMs` null keeps the entry for as long as its day is in the key. */
  set(key: string, reply: CachedReply, nowMs: number, ttlMs: number | null): void;
}

/** Ten minutes, for `not-found`, `too-few` and `too-busy`. */
export const REFUSAL_TTL_MS = 600_000;
/** Entries kept at most; the oldest go first. */
const MAX_ENTRIES = 200;

/** `YYYY-MM-DD` of an instant, in UTC. */
export function dayOf(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

/** The key of a Lookup: the repository (lower case, as GitHub names are) and the day. */
export function cacheKeyOf(repo: string, nowMs: number): string {
  return `${repo.toLowerCase()}@${dayOf(nowMs)}`;
}

/** The folder for the GraphQL page cache of one day, so a page from another day never enters today's window. */
export function pageDirOf(tmpDir: string, nowMs: number): string {
  return join(tmpDir, 'reality-twin', dayOf(nowMs));
}

/** A module-level map of replies (design, "Cache"). Per instance, like the throttle. */
export function createDayCache(maxEntries: number = MAX_ENTRIES): DayCache {
  const entries = new Map<string, { reply: CachedReply; expiresAt: number | null }>();
  return {
    get(key, nowMs) {
      const entry = entries.get(key);
      if (entry === undefined) return undefined;
      if (entry.expiresAt !== null && nowMs >= entry.expiresAt) {
        entries.delete(key);
        return undefined;
      }
      return entry.reply;
    },
    set(key, reply, nowMs, ttlMs) {
      entries.delete(key);
      entries.set(key, { reply, expiresAt: ttlMs === null ? null : nowMs + ttlMs });
      while (entries.size > maxEntries) {
        const oldest = entries.keys().next().value;
        if (oldest === undefined) break;
        entries.delete(oldest);
      }
    },
  };
}
