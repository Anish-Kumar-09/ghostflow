import { useCallback, useEffect, useState } from 'react';
import { messageOf, RETRYABLE } from '@reality-twin/api/shared/twin-messages';
import { isTwinReply, type LookupCode } from '@reality-twin/api/shared/twin-reply';
import type { TwinRepo } from '../data/types.ts';

/** The browser gives up a little after the function's own 50 s deadline and the platform's 60 s. */
export const LOOKUP_ABORT_MS = 58_000;

export interface LookupError {
  readonly code: LookupCode;
  readonly message: string;
  /** True when trying again can help. */
  readonly retryable: boolean;
}

export type LookupOutcome = { readonly ok: true; readonly summary: TwinRepo } | { readonly ok: false; readonly error: LookupError };

export type LookupState =
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly summary: TwinRepo }
  | { readonly state: 'error'; readonly error: LookupError };

type FetchFn = (url: string, init: { signal: AbortSignal }) => Promise<Response>;

interface Pending {
  readonly promise: Promise<LookupOutcome | null>;
  readonly controller: AbortController;
}

// One request per address at a time, and the summaries already fetched in this tab, so a repeated address or a
// remount (StrictMode, Back then Forward) does not ask again.
const pending = new Map<string, Pending>();
const fetched = new Map<string, TwinRepo>();

/** Forgets every request and summary. For tests. */
export function resetLookups(): void {
  for (const entry of pending.values()) entry.controller.abort('reset');
  pending.clear();
  fetched.clear();
}

function errorOf(code: LookupCode, message?: string): LookupError {
  return { code, message: message ?? messageOf(code), retryable: RETRYABLE.includes(code) };
}

async function request(repo: string, fetchFn: FetchFn, controller: AbortController): Promise<LookupOutcome | null> {
  const timer = setTimeout(() => controller.abort('timeout'), LOOKUP_ABORT_MS);
  try {
    const response = await fetchFn(`/api/twin?repo=${encodeURIComponent(repo)}`, { signal: controller.signal });
    const body: unknown = await response.json().catch(() => null);
    // A malformed reply, or one made by another engine version, never reaches the engine.
    if (!isTwinReply(body)) return { ok: false, error: errorOf('failed') };
    if (body.status === 'error') return { ok: false, error: errorOf(body.code, body.message) };
    return { ok: true, summary: body.summary };
  } catch {
    if (controller.signal.aborted && controller.signal.reason === 'timeout') return { ok: false, error: errorOf('timeout') };
    if (controller.signal.aborted) return null;
    return { ok: false, error: errorOf('failed') };
  } finally {
    clearTimeout(timer);
  }
}

/** Starts the Lookup of `repo`, or joins the one already open. Resolves null when it was cancelled. */
export function startLookup(repo: string, fetchFn: FetchFn): Pending {
  const open = pending.get(repo);
  if (open !== undefined) return open;
  const controller = new AbortController();
  const promise = request(repo, fetchFn, controller).then((outcome) => {
    if (pending.get(repo)?.controller === controller) pending.delete(repo);
    if (outcome?.ok === true) fetched.set(repo, outcome.summary);
    return outcome;
  });
  const entry = { promise, controller };
  pending.set(repo, entry);
  return entry;
}

/** Aborts the open Lookup of `repo`, if any. */
export function cancelLookup(repo: string): void {
  const open = pending.get(repo);
  if (open === undefined) return;
  pending.delete(repo);
  open.controller.abort('cancel');
}

/**
 * The Lookup of a repository that is not preloaded (design, "Browser side"): one `GET /api/twin`, aborted after 58 s,
 * its reply checked by `isTwinReply`. Shows whole elapsed seconds while it runs and never a percentage, because one
 * request cannot tell fetching from calibrating.
 */
export function useLookup(repo: string, fetchFn: FetchFn = (url, init) => fetch(url, init)) {
  const known = fetched.get(repo);
  const [state, setState] = useState<LookupState>(known === undefined ? { state: 'loading' } : { state: 'ready', summary: known });
  const [elapsedSeconds, setElapsed] = useState(0);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const done = fetched.get(repo);
    if (done !== undefined) {
      setState({ state: 'ready', summary: done });
      return;
    }
    let live = true;
    setState({ state: 'loading' });
    setElapsed(0);
    const started = Date.now();
    const tick = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    void startLookup(repo, fetchFn).promise.then((outcome) => {
      clearInterval(tick);
      if (!live || outcome === null) return;
      setState(outcome.ok ? { state: 'ready', summary: outcome.summary } : { state: 'error', error: outcome.error });
    });
    return () => {
      live = false;
      clearInterval(tick);
    };
    // fetchFn is a test seam and is left out on purpose: a new function each render must not start a new request.
  }, [repo, attempt]);

  const cancel = useCallback(() => cancelLookup(repo), [repo]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { ...state, elapsedSeconds, cancel, retry };
}
