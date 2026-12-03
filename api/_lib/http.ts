import { clientOf, createThrottle, type Throttle } from './twin/throttle.ts';

/** Small helpers shared by the two handlers: a JSON response, a request limit and a request body read with a size limit. */

/** Requests one client address may send to the AI endpoints in the window. */
export const AI_LIMIT = { perClient: 30, windowMs: 600_000 } as const;

export function createAiThrottle(): Throttle {
  return createThrottle(AI_LIMIT.perClient, AI_LIMIT.windowMs);
}

/** A 429 when the client has used its share of the AI endpoints, otherwise null. */
export function overAiLimit(request: Request, throttle: Throttle, nowMs: number): Response | null {
  if (throttle.take(clientOf(request), nowMs)) return null;
  return jsonResponse(429, { error: 'Too many requests. Try again in a few minutes.' });
}

/** Requirement 6.3: a request body over 4 KB is refused. */
export const MAX_BODY_BYTES = 4096;

export function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export type BodyResult =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly status: 400 | 413; readonly message: string };

/**
 * Reads the body as JSON and stops reading as soon as it passes `limit` bytes, so an oversized body is never held in
 * memory. 413 for a body over the limit, 400 for a body that is not JSON.
 */
export async function readJsonBody(request: Request, limit: number = MAX_BODY_BYTES): Promise<BodyResult> {
  const tooLarge: BodyResult = { ok: false, status: 413, message: `The request body is over ${limit} bytes.` };
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > limit) return tooLarge;
  const reader = request.body?.getReader();
  if (reader === undefined) return { ok: false, status: 400, message: 'The request has no body.' };
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return tooLarge;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return { ok: true, value: JSON.parse(new TextDecoder().decode(bytes)) as unknown };
  } catch {
    return { ok: false, status: 400, message: 'The request body is not JSON.' };
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
