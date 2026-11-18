// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from './App.tsx';
import { fixtureData, fixtureModel, fixtureTwin, twoRepoData } from './app.testutil.ts';
import { fixed1 } from './format.ts';
import { shortRunId } from './components/SourceTag.tsx';
import { readAt } from './twin/read-run.ts';
import { runScenario } from './twin/run-scenario.ts';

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

describe('Twin view (criteria 2.1, 2.2)', () => {
  const twin = fixtureTwin();
  const { baseline } = runScenario(twin, fixtureModel(), {});
  const VARIABLES = ['ARRIVE', 'BACKLOG', 'START', 'REVIEW', 'MERGE', 'MERGED', 'GHOST', 'REWK'];

  function figure(variable: string): HTMLElement {
    const found = document.querySelector(`.pipeline [data-variable="${variable}"]`);
    if (found === null) throw new Error(`no figure for ${variable}`);
    return found as HTMLElement;
  }

  it('draws Backlog, Review, Merged and the ghost work loop', () => {
    open('/twin/twin-app/fixture');
    const diagram = screen.getByRole('group', { name: /Delivery pipeline/ });
    for (const name of ['Backlog', 'Review', 'Merged', 'Ghost work']) {
      expect(within(diagram).getByRole('heading', { name: new RegExp(name) })).toBeTruthy();
    }
  });

  it('shows the Baseline value at the chosen week with a Source_Tag on every number', () => {
    open('/twin/twin-app/fixture');
    for (const week of [0, 7, 13]) {
      fireEvent.change(screen.getByLabelText('Week'), { target: { value: String(week) } });
      for (const variable of VARIABLES) {
        const element = figure(variable);
        expect(element.querySelector('.figure-value')?.textContent).toContain(fixed1(readAt(baseline, variable, week)));
        const tag = element.querySelector('.tag')?.textContent ?? '';
        expect(tag).toContain(shortRunId(baseline.runId));
        expect(tag).toContain(variable);
        expect(tag).toContain(`wk ${week}`);
        expect(tag).toContain(baseline.runId);
      }
    }
  });

  it('gives the full Baseline Run_ID as text', () => {
    open('/twin/twin-app/fixture');
    expect(screen.getByText(baseline.runId)).toBeTruthy();
  });

  it('labels the Snapshot counts with their source and date', () => {
    open('/twin/twin-app/fixture');
    const head = document.querySelector('.twin-head') as HTMLElement;
    expect(head.querySelector('.tag')?.textContent).toBe(`snapshot · ${twin.asOf}`);
    expect(head.textContent).toContain('a lower bound');
  });
});
