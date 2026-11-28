// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from './App.tsx';
import { fixtureData, twoRepoData } from './app.testutil.ts';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

function open(path: string) {
  window.history.replaceState(null, '', path);
  return render(<App data={fixtureData()} />);
}

describe('App routing', () => {
  it('opens on the landing page and moves to a twin view and back', () => {
    open('/');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('AI coding agents');
    fireEvent.click(screen.getByRole('button', { name: 'Try the twin' }));
    expect(window.location.pathname).toBe('/twin/twin-app/fixture');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('twin-app/fixture');
    fireEvent.click(screen.getByRole('link', { name: 'All teams' }));
    expect(window.location.pathname).toBe('/');
    expect(screen.getByRole('button', { name: 'Try the twin' })).toBeTruthy();
  });

  it('opens a twin view from the address', () => {
    open('/twin/twin-app/fixture');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('twin-app/fixture');
  });

  it('says that an unknown repository is not preloaded', () => {
    open('/twin/no/such');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('No such team');
    expect(document.body.textContent).toContain('works only on those');
  });

  it('shows the pass and the fail verdict of two repositories on the landing page', () => {
    window.history.replaceState(null, '', '/');
    render(<App data={twoRepoData()} />);
    expect(screen.getAllByText(/did not beat a naive forecast/)).toHaveLength(1);
  });
});

describe('Twin workspace in the app (criterion 7.1)', () => {
  it('opens the Trust tab from ?view=trust and writes the tab to the address in place', () => {
    open('/twin/twin-app/fixture?view=trust');
    expect(screen.getByRole('tab', { name: 'Trust' }).getAttribute('aria-selected')).toBe('true');
    const length = window.history.length;
    fireEvent.click(screen.getByRole('tab', { name: 'Scenario' }));
    expect(window.location.search).toBe('');
    expect(window.history.length).toBe(length);
    expect(screen.getByRole('tab', { name: 'Scenario' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('link', { name: 'Trust' }));
    expect(window.location.search).toBe('?view=trust');
  });
});
