import { describe, expect, it } from 'vitest';
import { fetchAvailability, postExplain, postInterpret, type FetchFn } from './api-client.ts';

function reply(body: unknown, status = 200): FetchFn {
  return () => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
}

const failing: FetchFn = () => Promise.reject(new TypeError('network'));

describe('api-client (criteria 3.5, 3.6, 5.3)', () => {
  it('reports AI as unavailable when the function cannot be reached, answers 404, or says false', async () => {
    expect(await fetchAvailability(failing)).toBe(false);
    expect(await fetchAvailability(reply({}, 404))).toBe(false);
    expect(await fetchAvailability(reply({ ai: false }))).toBe(false);
    expect(await fetchAvailability(reply({ ai: true }))).toBe(true);
  });

  it('turns every failure of interpret into unavailable', async () => {
    expect((await postInterpret('x', {}, failing)).status).toBe('unavailable');
    expect((await postInterpret('x', {}, reply('nope', 500))).status).toBe('unavailable');
    expect((await postInterpret('x', {}, reply({ nonsense: true }))).status).toBe('unavailable');
    expect(await postInterpret('x', {}, reply({ status: 'unparseable', reason: 'no JSON' }))).toEqual({ status: 'unparseable', reason: 'no JSON' });
  });

  it('keeps only well-formed parts of an ok reply from interpret', async () => {
    const answer = await postInterpret(
      'x',
      {},
      reply({
        status: 'ok',
        overrides: { AGSHR: 0.4, TESTGATE: 'one' },
        rejected: [{ name: 'COFFEE', reason: 'not a lever' }, 7],
        understood: 'Agents at 0.4.',
      }),
    );
    expect(answer).toEqual({
      status: 'ok',
      overrides: { AGSHR: 0.4 },
      rejected: [{ name: 'COFFEE', reason: 'not a lever' }],
      understood: 'Agents at 0.4.',
    });
  });

  it('returns null for an explain call that fails or answers badly, and the reply otherwise', async () => {
    expect(await postExplain([], 13, 'does-not', failing)).toBeNull();
    expect(await postExplain([], 13, 'does-not', reply({ text: 3 }))).toBeNull();
    expect(await postExplain([], 13, 'does-not', reply({ source: 'ai', text: 'Hello.' }))).toEqual({ source: 'ai', text: 'Hello.' });
    expect(await postExplain([], 13, 'does-not', reply({ source: 'template', text: 'T.', reason: 'timeout' }))).toEqual({
      source: 'template',
      text: 'T.',
      reason: 'timeout',
    });
  });

  it('sends the request to the two same-origin paths only', async () => {
    const urls: string[] = [];
    const spy: FetchFn = (input) => {
      urls.push(input);
      return Promise.resolve(new Response('{}'));
    };
    await fetchAvailability(spy);
    await postInterpret('x', {}, spy);
    await postExplain([], 13, 'does-not', spy);
    expect(urls).toEqual(['/api/interpret', '/api/interpret', '/api/explain']);
  });
});
