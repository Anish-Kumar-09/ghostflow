// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fixtureTwin } from '../app.testutil.ts';
import { calibratedControls } from '../twin/controls.ts';
import { presetSentence } from '../twin/preset-sentence.ts';
import { WhatIfBar, rewritesBetween } from './WhatIfBar.tsx';

afterEach(cleanup);

const twin = fixtureTwin();
const calibrated = calibratedControls(twin);

function setup(ai: boolean | null, overrides: { fetchFn?: typeof fetch } = {}) {
  const onSet = vi.fn();
  const onViewCards = vi.fn();
  render(
    <WhatIfBar
      ai={ai}
      presets={twin.presets}
      current={calibrated}
      calibrated={calibrated}
      onSet={onSet}
      onViewCards={onViewCards}
      fetchFn={overrides.fetchFn as never}
    />,
  );
  return { onSet, onViewCards, input: screen.queryByRole('textbox') as HTMLInputElement };
}

const ask = (input: HTMLInputElement, text: string) => {
  fireEvent.change(input, { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Run twin' }));
};

describe('WhatIfBar without AI (criterion 6.3)', () => {
  it('shows no box to type in, and a preset button sets the chips with no request', () => {
    const fetchFn = vi.fn();
    vi.stubGlobal('fetch', fetchFn);
    const { onSet, input } = setup(false);
    expect(input).toBeNull();
    expect(screen.queryByRole('button', { name: 'Run twin' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: presetSentence(twin.presets.find((p) => p.id === 'agents-40-test-gate')!) }));
    const [controls, names] = onSet.mock.calls[0] as [Record<string, number>, string[]];
    expect(controls.TESTGATE).toBe(1);
    expect(controls.AGSHR).toBe(0.4);
    expect(names).toEqual(['AGSHR', 'TESTGATE']);
    expect(screen.getByText(/Rewrote 2 DYNAMO cards/)).toBeTruthy();
    expect(fetchFn).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('offers each preset sentence as a button that applies it', () => {
    const { onSet } = setup(false);
    const first = twin.presets[0]!;
    fireEvent.click(screen.getByRole('button', { name: presetSentence(first) }));
    expect(onSet).toHaveBeenCalledTimes(1);
  });

  it('moves focus to the first changed card through "view cards"', () => {
    const { onViewCards } = setup(false);
    fireEvent.click(screen.getByRole('button', { name: presetSentence(twin.presets.find((p) => p.id === 'agents-40-test-gate')!) }));
    fireEvent.click(screen.getByRole('button', { name: 'view cards' }));
    expect(onViewCards).toHaveBeenCalledWith('AGSHR');
  });
});

describe('WhatIfBar with AI', () => {
  it('sets the chips from the validated overrides and lists each rewritten card with its previous value', async () => {
    const reply = { status: 'ok', overrides: { AGSHR: 0.4, TESTGATE: 1 }, rejected: [], understood: 'x' };
    const fetchFn = vi.fn(async () => new Response(JSON.stringify(reply), { status: 200 }));
    const { onSet, input } = setup(true, { fetchFn: fetchFn as never });
    ask(input, 'What if agents write 40% and we add a gate?');
    await waitFor(() => expect(onSet).toHaveBeenCalled());
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(screen.getByText('C TESTGATE=1')).toBeTruthy();
    expect(screen.getAllByText(/^was /).length).toBeGreaterThanOrEqual(2);
  });

  it('shows a rejected change with its reason', async () => {
    const reply = { status: 'ok', overrides: { AGSHR: 7 }, rejected: [{ name: 'FOO', reason: 'FOO is not a lever the twin has' }], understood: 'x' };
    const fetchFn = vi.fn(async () => new Response(JSON.stringify(reply), { status: 200 }));
    const { input } = setup(true, { fetchFn: fetchFn as never });
    ask(input, 'something');
    await screen.findByText(/FOO is not a lever the twin has/);
    expect(screen.getByText(/AGSHR/)).toBeTruthy();
    expect(screen.getByText('No card changed.')).toBeTruthy();
  });

  it('offers nothing to press while availability is checked', () => {
    const { input } = setup(null);
    expect(screen.getByText('Loading the what-ifs.')).toBeTruthy();
    expect(input).toBeNull();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });
});

describe('rewritesBetween', () => {
  it('lists only the Levers that differ, with before and after', () => {
    expect(rewritesBetween(calibrated, { ...calibrated, TESTGATE: 1 })).toEqual([{ name: 'TESTGATE', was: calibrated.TESTGATE, now: 1 }]);
    expect(rewritesBetween(calibrated, calibrated)).toEqual([]);
  });
});
