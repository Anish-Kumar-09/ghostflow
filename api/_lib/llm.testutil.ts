import type { Env, HttpFn } from './llm.ts';

/** A key that must never appear in a response or a log line. */
export const TEST_KEY = 'sk-test-secret-key-0123456789';

export const CONFIGURED: Env = { LLM_BASE_URL: 'https://llm.test/v1', LLM_API_KEY: TEST_KEY, LLM_MODEL: 'test-model' };

/** A chat-completions reply that holds `content`. */
export function chatReply(content: string, status = 200): Response {
  return new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }), { status });
}

/** An HTTP function that answers every call with `content`, and records the calls it got. */
export function replying(content: string): { http: HttpFn; calls: Array<{ url: string; init: RequestInit }> } {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const http: HttpFn = (url, init) => {
    calls.push({ url, init });
    return Promise.resolve(chatReply(content));
  };
  return { http, calls };
}

/** An HTTP function that must not be called. */
export const forbidden: HttpFn = () => {
  throw new Error('The HTTP function must not be called.');
};

/** An HTTP function that never answers and ignores the abort signal. */
export const hanging: HttpFn = () => new Promise<Response>(() => undefined);

export function postJson(body: unknown, url = 'http://localhost/api/test'): Request {
  return new Request(url, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });
}
