/**
 * The one place that reads `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_MODEL`, and the one place that calls the endpoint.
 * One chat-completions POST with a timeout. The environment and the HTTP function are passed in, so no test touches a
 * network or a key. Nothing here logs, and no outcome carries the key, the URL or the text of an error.
 */

export type Env = Readonly<Record<string, string | undefined>>;
export type HttpFn = (url: string, init: RequestInit) => Promise<Response>;

export interface LlmConfig {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly model: string;
}

export interface ChatMessage {
  readonly role: 'system' | 'user';
  readonly content: string;
}

export type LlmFailure = 'timeout' | 'error' | 'empty';
export type LlmOutcome = { readonly ok: true; readonly text: string } | { readonly ok: false; readonly reason: LlmFailure };

/** The limit of 8 seconds of requirement 6.2. */
export const LLM_TIMEOUT_MS = 8000;
/** A reply longer than this is not read further. */
const MAX_REPLY_CHARS = 200_000;

/** The configuration, or null when any of the three variables is missing or blank (AI_Available is false). */
export function loadLlmConfig(env: Env): LlmConfig | null {
  const baseUrl = env.LLM_BASE_URL?.trim() ?? '';
  const apiKey = env.LLM_API_KEY?.trim() ?? '';
  const model = env.LLM_MODEL?.trim() ?? '';
  if (baseUrl === '' || apiKey === '' || model === '') return null;
  return { baseUrl, apiKey, model };
}

export function isAiAvailable(env: Env): boolean {
  return loadLlmConfig(env) !== null;
}

function replyText(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null;
  const choices = (body as { choices?: unknown }).choices;
  if (!Array.isArray(choices)) return null;
  const message: unknown = (choices[0] as { message?: unknown } | undefined)?.message;
  if (typeof message !== 'object' || message === null) return null;
  const content = (message as { content?: unknown }).content;
  return typeof content === 'string' && content.trim() !== '' ? content : null;
}

async function attempt(config: LlmConfig, messages: readonly ChatMessage[], http: HttpFn, signal: AbortSignal): Promise<LlmOutcome> {
  try {
    const response = await http(`${config.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify({ model: config.model, messages, temperature: 0 }),
      signal,
    });
    if (!response.ok) return { ok: false, reason: 'error' };
    const raw = await response.text();
    if (raw.length > MAX_REPLY_CHARS) return { ok: false, reason: 'error' };
    const text = replyText(JSON.parse(raw));
    return text === null ? { ok: false, reason: 'empty' } : { ok: true, text };
  } catch {
    return { ok: false, reason: signal.aborted ? 'timeout' : 'error' };
  }
}

/** Asks the endpoint once. A timeout, an error status, a network error and a reply with no text are each an outcome, never a throw. */
export async function chat(
  config: LlmConfig,
  messages: readonly ChatMessage[],
  http: HttpFn,
  timeoutMs: number = LLM_TIMEOUT_MS,
): Promise<LlmOutcome> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<LlmOutcome>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve({ ok: false, reason: 'timeout' });
    }, timeoutMs);
  });
  try {
    return await Promise.race([attempt(config, messages, http, controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}
