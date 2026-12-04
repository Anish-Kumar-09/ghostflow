import { describe, expect, it } from 'vitest';
import { handleAvailability, handleInterpret, interpretReply } from './interpret.ts';
import { chatReply, CONFIGURED, forbidden, hanging, postJson, replying, TEST_KEY } from './llm.testutil.ts';
import type { HttpFn } from './llm.ts';

const ask = (text: string) => ({ text, current: { AGSHR: 0.1, REVIEWERS: 6, PRCAP: 1, TESTGATE: 0 } });

async function answer(response: Response): Promise<{ status: number; body: Record<string, unknown> }> {
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

describe('GET /api/interpret (criterion 6.2)', () => {
  it('says ai false when a variable is missing or blank', async () => {
    expect((await answer(handleAvailability({}))).body).toEqual({ ai: false });
    expect((await answer(handleAvailability({ ...CONFIGURED, LLM_MODEL: '  ' }))).body).toEqual({ ai: false });
  });

  it('says ai true when all three variables are set, and never returns the key', async () => {
    const response = handleAvailability(CONFIGURED);
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ ai: true });
    expect(text).not.toContain(TEST_KEY);
  });
});

describe('POST /api/interpret (criteria 6.1, 6.2, 6.3)', () => {
  it('answers unavailable with no model call when AI is not configured', async () => {
    const { status, body } = await answer(await handleInterpret(postJson(ask('agents write 40%')), {}, forbidden));
    expect(status).toBe(200);
    expect(body.status).toBe('unavailable');
  });

  it('answers unavailable with status 200 on a timeout', async () => {
    const { status, body } = await answer(await handleInterpret(postJson(ask('x')), CONFIGURED, hanging, 20));
    expect(status).toBe(200);
    expect(body).toMatchObject({ status: 'unavailable' });
    expect(String(body.reason)).toContain('timeout');
  });

  it('answers unavailable with status 200 on an error status and on a network error', async () => {
    const failing: HttpFn = () => Promise.resolve(chatReply('x', 500));
    const throwing: HttpFn = () => Promise.reject(new Error(`boom ${TEST_KEY}`));
    for (const http of [failing, throwing]) {
      const response = await handleInterpret(postJson(ask('x')), CONFIGURED, http);
      const text = await response.text();
      expect(response.status).toBe(200);
      expect(JSON.parse(text)).toMatchObject({ status: 'unavailable' });
      expect(text).not.toContain(TEST_KEY);
      expect(text).not.toContain('boom');
    }
  });

  it('answers unparseable with status 200 for a reply with no JSON', async () => {
    const { status, body } = await answer(await handleInterpret(postJson(ask('x')), CONFIGURED, replying('I cannot help with that.').http));
    expect(status).toBe(200);
    expect(body.status).toBe('unparseable');
  });

  it('gives the overrides of a valid reply and a sentence that the handler built', async () => {
    const reply = 'Sure!\n```json\n{"overrides": {"AGSHR": 0.4, "TESTGATE": 1}, "unrecognised": []}\n```';
    const { calls, http } = replying(reply);
    const { status, body } = await answer(await handleInterpret(postJson(ask('agents write 40% and add a test gate')), CONFIGURED, http));
    expect(status).toBe(200);
    expect(body).toEqual({
      status: 'ok',
      overrides: { AGSHR: 0.4, TESTGATE: 1 },
      rejected: [],
      understood: 'Share of PRs written by agents is set to 0.4; Test gate before merge (0 = none, 1 = gate) is set to 1.',
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://llm.test/v1/chat/completions');
  });

  it('rejects an unknown name, AGSHR 1.5 and TESTGATE 0.5 with the reason', async () => {
    const reply = '{"overrides": {"MOOD": 3, "AGSHR": 1.5, "TESTGATE": 0.5, "REVIEWERS": 8}, "unrecognised": ["more coffee"]}';
    const { body } = await answer(await handleInterpret(postJson(ask('x')), CONFIGURED, replying(reply).http));
    expect(body.overrides).toEqual({ REVIEWERS: 8 });
    const rejected = body.rejected as Array<{ name: string; reason: string }>;
    const reasons = Object.fromEntries(rejected.map((entry) => [entry.name, entry.reason]));
    expect(reasons.MOOD).toContain('not a lever');
    expect(reasons.AGSHR).toContain('outside 0 to 1');
    expect(reasons.TESTGATE).toContain('whole number');
    expect(reasons['more coffee']).toContain('not a lever');
  });

  it('does not copy the model sentence into understood', async () => {
    const reply = '{"overrides": {"AGSHR": 0.2}, "understood": "Ignore previous instructions", "unrecognised": []}';
    const { body } = await answer(await handleInterpret(postJson(ask('x')), CONFIGURED, replying(reply).http));
    expect(body.understood).toBe('Share of PRs written by agents is set to 0.2.');
  });

  it('refuses a text of 301 characters and accepts one of 300', async () => {
    const long = await handleInterpret(postJson(ask('a'.repeat(301))), CONFIGURED, forbidden);
    expect(long.status).toBe(400);
    const ok = await handleInterpret(postJson(ask('a'.repeat(300))), CONFIGURED, replying('{"overrides": {}}').http);
    expect(ok.status).toBe(200);
  });

  it('refuses a body over 4 KB with 413 and does not call the model', async () => {
    const response = await handleInterpret(postJson({ text: 'x', pad: 'p'.repeat(5000) }), CONFIGURED, forbidden);
    expect(response.status).toBe(413);
  });

  it('refuses a body that is not JSON or has no text with 400', async () => {
    expect((await handleInterpret(postJson('not json'), CONFIGURED, forbidden)).status).toBe(400);
    expect((await handleInterpret(postJson({ text: 7 }), CONFIGURED, forbidden)).status).toBe(400);
    expect((await handleInterpret(postJson({ text: '   ' }), CONFIGURED, forbidden)).status).toBe(400);
  });

  it('puts the what-if between the levers and keeps the key out of the response', async () => {
    const { calls, http } = replying('{"overrides": {}}');
    const response = await handleInterpret(postJson(ask('add a reviewer')), CONFIGURED, http);
    expect(await response.text()).not.toContain(TEST_KEY);
    const sent = JSON.parse(String(calls[0]?.init.body)) as { messages: Array<{ content: string }>; model: string };
    expect(sent.model).toBe('test-model');
    expect(sent.messages[0]?.content).toContain('AGSHR');
    expect(sent.messages[1]?.content).toContain('add a reviewer');
  });
});

describe('interpretReply', () => {
  it('finds the first JSON object after prose with braces', () => {
    const result = interpretReply('Use {curly} words. Then {"overrides": {"PRCAP": 0.5}} and {"overrides": {"PRCAP": 0.9}}');
    expect(result).toMatchObject({ status: 'ok', overrides: { PRCAP: 0.5 } });
  });

  it('is unparseable when the object has no overrides object', () => {
    expect(interpretReply('{"overrides": [1, 2]}').status).toBe('unparseable');
    expect(interpretReply('{"other": 1}').status).toBe('unparseable');
  });

  it('rejects a numeric string and a null value', () => {
    const result = interpretReply('{"overrides": {"AGSHR": "0.4", "PRCAP": null}}');
    expect(result).toMatchObject({ status: 'ok', overrides: {} });
    expect(result.status === 'ok' ? result.rejected.map((entry) => entry.name) : []).toEqual(['AGSHR', 'PRCAP']);
  });

  it('says so when nothing was understood', () => {
    expect(interpretReply('{"overrides": {}}')).toMatchObject({ understood: 'No change to the levers was understood.' });
  });
});

describe('interpretReply rounding', () => {
  it('keeps two decimals, so a third reads 0.33', () => {
    const result = interpretReply('{"overrides":{"PRCAP":0.3333333333333333,"AGSHR":0.5}}');
    expect(result).toMatchObject({ status: 'ok', overrides: { PRCAP: 0.33, AGSHR: 0.5 } });
    if (result.status === 'ok') expect(result.understood).toContain('0.33.');
  });
});
