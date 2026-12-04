// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
  it('opens on the start screen and moves to a twin view and back', () => {
    open('/');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('The same language');
    // The repo name appears in both the ThreeTeams cards and the RepoEntry list; click the st-repos entry.
    const repoList = document.querySelector('.st-repos') as HTMLElement;
    fireEvent.click(repoList.querySelector('a') as HTMLElement);
    expect(window.location.pathname).toBe('/twin/twin-app/fixture');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('twin-app/fixture');
    fireEvent.click(screen.getByRole('link', { name: 'All teams' }));
    expect(window.location.pathname).toBe('/');
    expect(screen.getByRole('slider', { name: 'Era' })).toBeTruthy();
  });

  it('opens a twin view from the address', () => {
    open('/twin/twin-app/fixture');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('twin-app/fixture');
  });

  it('shows one footer: the run line on the Scenario tab, the site footer elsewhere', () => {
    open('/');
    expect(document.querySelectorAll('.site-footer')).toHaveLength(1);
    cleanup();
    open('/twin/twin-app/fixture');
    expect(document.querySelector('.ws-foot')).not.toBeNull();
    expect(document.querySelector('.site-footer')).toBeNull();
  });

  it('looks up a well-formed repository that is not preloaded instead of refusing it (criterion 2.5)', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)));
    open('/twin/no/such');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('no/such');
    expect(screen.getByRole('status').textContent).toContain('Fetching pull requests and calibrating');
    expect(document.body.textContent).not.toContain('No such team');
    vi.unstubAllGlobals();
  });

  it('states no verdict on the start screen, for a passing or a failing repository (criterion 7.3)', () => {
    window.history.replaceState(null, '', '/');
    render(<App data={twoRepoData()} />);
    expect(document.body.textContent).not.toMatch(/naive forecast/);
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
