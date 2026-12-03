import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST as explain } from '../explain.ts';
import { GET as availability, POST as interpret } from '../interpret.ts';

afterEach(() => vi.unstubAllEnvs());

function unconfigure(): void {
  for (const name of ['LLM_BASE_URL', 'LLM_API_KEY', 'LLM_MODEL']) vi.stubEnv(name, '');
}

describe('the Vercel handlers read the process environment', () => {
  it('GET /api/interpret says ai false without the three variables', async () => {
    unconfigure();
    expect(await availability().json()).toEqual({ ai: false });
  });

  it('GET /api/interpret says ai true with the three variables set', async () => {
    vi.stubEnv('LLM_BASE_URL', 'https://llm.test/v1');
    vi.stubEnv('LLM_API_KEY', 'k');
    vi.stubEnv('LLM_MODEL', 'm');
    expect(await availability().json()).toEqual({ ai: true });
  });

  it('POST /api/interpret answers unavailable without configuration', async () => {
    unconfigure();
    const response = await interpret(new Request('http://localhost/api/interpret', { method: 'POST', body: JSON.stringify({ text: 'add a gate' }) }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: 'unavailable' });
  });

  it('refuses a client past its share of the AI endpoints', async () => {
    unconfigure();
    const ask = () => interpret(new Request('http://localhost/api/interpret', { method: 'POST', headers: { 'x-forwarded-for': '203.0.113.9' }, body: JSON.stringify({ text: 'add a gate' }) }));
    for (let index = 0; index < 30; index += 1) expect((await ask()).status).toBe(200);
    expect((await ask()).status).toBe(429);
  });

  it('POST /api/explain answers with the template without configuration', async () => {
    unconfigure();
    const fact = { id: 'F1', role: 'baseline', runId: 'aaaaaaaaaaaa', variable: 'LEADTM', week: 13, value: 3.9, display: '3.9', unit: 'weeks' };
    const response = await explain(
      new Request('http://localhost/api/explain', { method: 'POST', body: JSON.stringify({ facts: [fact], horizon: 13 }) }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ source: 'template', reason: 'AI is not configured.' });
  });
});
