// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from './App.tsx';
import { fixtureData, fixtureModel, fixtureTwin, twoRepoData } from './app.testutil.ts';
import { fixed1 } from './format.ts';
import { shortRunId } from './components/SourceTag.tsx';
import { readAt, readWeekMean } from './twin/read-run.ts';
import { PIPELINE_LAST_WEEK, runScenario } from './twin/run-scenario.ts';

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
  const VARIABLES = ['ARRIVE', 'BACKLOG', 'START', 'REVIEW', 'MERGE', 'MERGED', 'GHOST', 'REWK', 'ABANDON'];
  const FLOWS = ['ARRIVE', 'START', 'MERGE', 'REWK', 'ABANDON'];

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

  it('shows the Baseline Level at the start of the chosen week and each flow as its mean over the week', () => {
    open('/twin/twin-app/fixture');
    for (const week of [0, 7, PIPELINE_LAST_WEEK]) {
      fireEvent.change(screen.getByLabelText('Week'), { target: { value: String(week) } });
      for (const variable of VARIABLES) {
        const element = figure(variable);
        const expected = FLOWS.includes(variable) ? readWeekMean(baseline, variable, week) : readAt(baseline, variable, week);
        expect(element.querySelector('.figure-value')?.textContent).toContain(fixed1(expected));
        expect(element.getAttribute('data-basis')).toBe(FLOWS.includes(variable) ? 'mean' : 'at');
      }
    }
  });

  it('keeps every number traceable without a chip on it: full Run_ID, variable and week on hover, focus and for a screen reader', () => {
    open('/twin/twin-app/fixture');
    expect(document.querySelectorAll('.pipeline .tag')).toHaveLength(0);
    for (const week of [0, 5]) {
      fireEvent.change(screen.getByLabelText('Week'), { target: { value: String(week) } });
      for (const variable of VARIABLES) {
        const value = figure(variable).querySelector('.figure-value') as HTMLElement;
        const trace = value.getAttribute('title') ?? '';
        expect(trace).toContain(baseline.runId);
        expect(trace).toContain(variable);
        expect(trace).toContain(`week ${week}`);
        expect(value.getAttribute('tabindex')).toBe('0');
        expect(value.querySelector('.visually-hidden')?.textContent).toContain(trace);
      }
    }
  });

  it('shows the run once for the pipeline panel, short on screen and in full as text', () => {
    open('/twin/twin-app/fixture');
    const panel = screen.getByRole('group', { name: /Delivery pipeline/ }).closest('section') as HTMLElement;
    const lines = panel.querySelectorAll('code.run-id');
    expect(lines).toHaveLength(1);
    expect(lines[0]?.textContent).toContain(shortRunId(baseline.runId));
    expect(lines[0]?.textContent).toContain(baseline.runId);
  });

  it('stops the week slider at the last week that is complete in the 13-week run', () => {
    open('/twin/twin-app/fixture');
    expect((screen.getByLabelText('Week') as HTMLInputElement).max).toBe(String(PIPELINE_LAST_WEEK));
  });
  it('labels the Snapshot counts with their source and date', () => {
    open('/twin/twin-app/fixture');
    const head = document.querySelector('.twin-head') as HTMLElement;
    expect(head.querySelector('.tag')?.textContent).toBe(`snapshot · ${twin.asOf}`);
    expect(head.textContent).toContain('a lower bound');
  });
});
