import { shortRunId } from './components/SourceTag.tsx';
import type { Fact } from '@reality-twin/api/shared/explanation';

/** The longest wait for either function (design, "Error Handling"). */
export const API_TIMEOUT_MS = 8000;

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

/** The answer of `POST /api/interpret`. Anything else (a network error, a 404 on a static host) becomes `unavailable`. */
export type InterpretReply =
  | {
      readonly status: 'ok';
      readonly overrides: Readonly<Record<string, number>>;
      readonly rejected: readonly { readonly name: string; readonly reason: string }[];
      readonly understood: string;
    }
  | { readonly status: 'unavailable' | 'unparseable'; readonly reason: string };

export interface ExplainReply {
  readonly source: 'ai' | 'template';
  readonly text: string;
  readonly reason?: string;
}

/** The global `fetch`, looked up at call time so that a test can replace it. */
const defaultFetch: FetchFn = (input, init) => globalThis.fetch(input, init);

async function request(fetchFn: FetchFn, url: string, init: RequestInit | undefined): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), API_TIMEOUT_MS);
  try {
    const response = await fetchFn(url, { ...init, signal: controller.signal });
    if (!response.ok) return null;
    return (await response.json()) as unknown;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `GET /api/interpret`: whether AI is configured. False when the function cannot be reached. */
export async function fetchAvailability(fetchFn: FetchFn = defaultFetch): Promise<boolean> {
  const body = await request(fetchFn, '/api/interpret', undefined);
  return isRecord(body) && body.ai === true;
}

function postJson(body: unknown): RequestInit {
  return { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
}

/** `POST /api/interpret`: a what-if sentence to validated overrides. */
export async function postInterpret(
  text: string,
  current: Readonly<Record<string, number>>,
  fetchFn: FetchFn = defaultFetch,
): Promise<InterpretReply> {
  const body = await request(fetchFn, '/api/interpret', postJson({ text, current }));
  if (!isRecord(body) || typeof body.status !== 'string') return { status: 'unavailable', reason: 'The AI service could not be reached.' };
  if (body.status === 'ok' && isRecord(body.overrides) && Array.isArray(body.rejected) && typeof body.understood === 'string') {
    const overrides: Record<string, number> = {};
    for (const [name, value] of Object.entries(body.overrides)) if (typeof value === 'number') overrides[name] = value;
    const rejected = body.rejected.flatMap((entry: unknown) =>
      isRecord(entry) && typeof entry.name === 'string' && typeof entry.reason === 'string' ? [{ name: entry.name, reason: entry.reason }] : [],
    );
    return { status: 'ok', overrides, rejected, understood: body.understood };
  }
  const reason = typeof body.reason === 'string' ? body.reason : 'The AI service gave no usable answer.';
  return { status: body.status === 'unparseable' ? 'unparseable' : 'unavailable', reason };
}

/** `POST /api/explain`: facts to a text, or null when the function cannot be reached or answers badly. */
export async function postExplain(
  facts: readonly Fact[],
  horizon: number,
  fetchFn: FetchFn = defaultFetch,
): Promise<ExplainReply | null> {
  // The function accepts run IDs of at most 40 characters and a 4 KB body. The model never reads run IDs (the page keeps the
  // full ones for its notes), so the request carries the short form: full 64-character IDs made every real request a 400.
  const sent = facts.map((fact) => ({ ...fact, runId: shortRunId(fact.runId) }));
  const body = await request(fetchFn, '/api/explain', postJson({ facts: sent, horizon }));
  if (!isRecord(body) || typeof body.text !== 'string' || (body.source !== 'ai' && body.source !== 'template')) return null;
  return { source: body.source, text: body.text, ...(typeof body.reason === 'string' ? { reason: body.reason } : {}) };
}
