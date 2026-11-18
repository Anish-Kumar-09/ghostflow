import { describe, expect, it } from 'vitest';
import { chat, isAiAvailable, loadLlmConfig } from './llm.ts';
import { chatReply, CONFIGURED, hanging, replying, TEST_KEY } from './llm.testutil.ts';

const config = { baseUrl: 'https://llm.test/v1/', apiKey: TEST_KEY, model: 'm' };
const messages = [{ role: 'user' as const, content: 'hi' }];

describe('loadLlmConfig', () => {
  it('needs all three variables', () => {
    expect(loadLlmConfig(CONFIGURED)).toEqual({ baseUrl: 'https://llm.test/v1', apiKey: TEST_KEY, model: 'test-model' });
    for (const name of ['LLM_BASE_URL', 'LLM_API_KEY', 'LLM_MODEL']) {
      expect(loadLlmConfig({ ...CONFIGURED, [name]: undefined })).toBeNull();
      expect(isAiAvailable({ ...CONFIGURED, [name]: '' })).toBe(false);
    }
  });
});

describe('chat', () => {
  it('posts once to the chat-completions path with the key and the model', async () => {
    const { http, calls } = replying('hello');
    expect(await chat(config, messages, http)).toEqual({ ok: true, text: 'hello' });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://llm.test/v1/chat/completions');
    expect(calls[0]?.init.method).toBe('POST');
    expect((calls[0]?.init.headers as Record<string, string>).authorization).toBe(`Bearer ${TEST_KEY}`);
    expect(JSON.parse(String(calls[0]?.init.body))).toMatchObject({ model: 'm', messages });
  });

  it('times out when the endpoint never answers, even if it ignores the abort signal', async () => {
    expect(await chat(config, messages, hanging, 20)).toEqual({ ok: false, reason: 'timeout' });
  });

  it('reports an error status, a network error and a reply with no text', async () => {
    expect(await chat(config, messages, () => Promise.resolve(chatReply('x', 503)))).toEqual({ ok: false, reason: 'error' });
    expect(await chat(config, messages, () => Promise.reject(new Error('down')))).toEqual({ ok: false, reason: 'error' });
    expect(await chat(config, messages, () => Promise.resolve(new Response('not json')))).toEqual({ ok: false, reason: 'error' });
    expect(await chat(config, messages, () => Promise.resolve(new Response('{"choices": []}')))).toEqual({ ok: false, reason: 'empty' });
    expect(await chat(config, messages, () => Promise.resolve(chatReply('   ')))).toEqual({ ok: false, reason: 'empty' });
  });
});
