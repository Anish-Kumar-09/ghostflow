// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { messageOf } from '@reality-twin/api/shared/twin-messages';
import { LOOKUP_CODES } from '@reality-twin/api/shared/twin-reply';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import recorded from '../../test-data/twin-reply-pmndrs-zustand.json';
import { App } from '../App.tsx';
import { fixtureData, fixtureTwin, withVerdict } from '../app.testutil.ts';
import type { TwinData } from '../data/types.ts';
import { resetLookups } from '../twin/use-lookup.ts';

/** Three preloaded repositories, as the real build has. */
function threeRepoData(): TwinData {
  const twin = fixtureTwin();
  return { ...fixtureData(), repos: ['twin-app/alpha', 'twin-app/beta', 'twin-app/gamma'].map((name) => withVerdict(twin, 'does-not', name)) };
}

type Answer = (url: string, init: RequestInit) => Promise<Response>;

/** Stubs `fetch`: `/api/twin` goes to `answer`, every other call (the AI check) answers that AI is off. */
function stubFetch(answer: Answer) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    if (!url.startsWith('/api/twin')) return new Response(JSON.stringify({ status: 'unavailable' }), { status: 503 });
    calls.push({ url, init });
    return answer(url, init);
  });
  vi.stubGlobal('fetch', fn);
  return calls;
}

const json = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });

function open(path: string, data: TwinData = threeRepoData()) {
  window.history.replaceState(null, '', path);
  return render(<App data={data} />);
}

beforeEach(() => {
  resetLookups();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('the any-repo path', () => {
  it('opens the workspace for the returned summary', async () => {
    const calls = stubFetch(json(recorded));
    open('/twin/pmndrs/zustand');
    expect(screen.getByRole('status').textContent).toContain('Fetching pull requests and calibrating');
    expect((await screen.findByRole('heading', { level: 1, name: 'pmndrs/zustand' })).tagName).toBe('H1');
    expect(screen.getByRole('tab', { name: 'Scenario' })).toBeTruthy();
    expect(calls.map((call) => call.url)).toEqual(['/api/twin?repo=pmndrs%2Fzustand']);
  });

  it('a pasted name on the start screen starts the Lookup', async () => {
    const calls = stubFetch(json(recorded));
    open('/');
    fireEvent.change(screen.getByRole('textbox', { name: /paste any public repo/i }), { target: { value: 'https://github.com/pmndrs/zustand' } });
    fireEvent.click(screen.getByRole('button', { name: 'Open twin' }));
    expect(window.location.pathname).toBe('/twin/pmndrs/zustand');
    await screen.findByRole('heading', { level: 1, name: 'pmndrs/zustand' });
    expect(calls).toHaveLength(1);
  });

  it.each(LOOKUP_CODES.map((code) => [code]))('code %s shows its message and the three preloaded repositories', async (code) => {
    const message = messageOf(code, { prCount: 1234, retryAfterSeconds: 120 });
    stubFetch(json({ status: 'error', code, message }, 422));
    open('/twin/acme/widgets');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(message);
    for (const name of ['twin-app/alpha', 'twin-app/beta', 'twin-app/gamma']) {
      expect(screen.getByRole('link', { name: new RegExp(name) }).getAttribute('href')).toBe(`/twin/${name}`);
    }
    const retry = screen.queryByRole('button', { name: 'Try again' });
    expect(retry !== null).toBe(['rate-limited', 'slow-down', 'timeout', 'failed'].includes(code));
  });

  it.each([
    ['not JSON', async () => new Response('<html>', { status: 200 })],
    ['another engine version', json({ ...recorded, summary: { ...recorded.summary, calibration: { ...recorded.summary.calibration, engineVersion: 99 } } })],
    ['a constant that is not a number', json({ ...recorded, summary: { ...recorded.summary, calibration: { ...recorded.summary.calibration, constants: { REVRATE: 'x' } } } })],
  ])('a malformed reply (%s) is failed and never reaches the engine', async (_label, answer) => {
    stubFetch(answer);
    open('/twin/pmndrs/zustand');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(messageOf('failed'));
    expect(alert.getAttribute('data-code')).toBe('failed');
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('a retry asks again and can succeed', async () => {
    let first = true;
    const calls = stubFetch(async () => {
      if (first) {
        first = false;
        return new Response(JSON.stringify({ status: 'error', code: 'timeout', message: messageOf('timeout') }), { status: 504 });
      }
      return new Response(JSON.stringify(recorded), { status: 200 });
    });
    open('/twin/pmndrs/zustand');
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await screen.findByRole('heading', { level: 1, name: 'pmndrs/zustand' });
    expect(calls).toHaveLength(2);
  });

  it('Cancel aborts the request and returns to the start screen with the input kept', async () => {
    const calls = stubFetch(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        }),
    );
    open('/twin/acme/widgets');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(calls[0]?.init.signal?.aborted).toBe(true);
    expect(window.location.pathname).toBe('/');
    expect((screen.getByRole('textbox', { name: /paste any public repo/i }) as HTMLInputElement).value).toBe('acme/widgets');
  });

  it('counts elapsed seconds and shows no percentage', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] });
    stubFetch(() => new Promise(() => undefined));
    open('/twin/acme/widgets');
    expect(document.body.textContent).toContain('0 s');
    await act(async () => {
      vi.advanceTimersByTime(3000);
    });
    expect(document.body.textContent).toContain('3 s');
    // The wait card itself; the preloaded repositories below it state their agent share in percent.
    const card = screen.getByRole('status').closest('section');
    expect(card?.textContent).toContain('3 s');
    expect(card?.textContent).not.toMatch(/%/);
  });

  it('a repeated address does not repeat the request while the first is open', async () => {
    let resolve: (response: Response) => void = () => undefined;
    const calls = stubFetch(() => new Promise((done) => (resolve = done)));
    const first = open('/twin/pmndrs/zustand');
    first.unmount();
    open('/twin/pmndrs/zustand');
    expect(calls).toHaveLength(1);
    await act(async () => {
      resolve(new Response(JSON.stringify(recorded), { status: 200 }));
    });
    await screen.findByRole('heading', { level: 1, name: 'pmndrs/zustand' });
    cleanup();
    open('/twin/pmndrs/zustand');
    expect(screen.getByRole('heading', { level: 1, name: 'pmndrs/zustand' })).toBeTruthy();
    expect(calls).toHaveLength(1);
  });
});
