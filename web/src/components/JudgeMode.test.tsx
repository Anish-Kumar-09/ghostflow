// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.tsx';
import { fixtureData, fixtureModel, fixtureTwin, twoRepoData } from '../app.testutil.ts';
import { JUDGE_STEP_LIST } from '../judge/steps.ts';
import { runScenario } from '../twin/run-scenario.ts';
import type { TwinData } from '../data/types.ts';

const STATIC_FILE = /\.(css|js|json|svg|png|ico|woff2?|txt)(\?.*)?$/;

/** With AI off the path may fetch static files and nothing else; any other call fails the test (criterion 7.3). */
let requests: string[];

beforeEach(() => {
  requests = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((input: unknown) => {
      const url = String(input);
      requests.push(url);
      if (!STATIC_FILE.test(url)) throw new Error(`Judge mode made a request that is not a static file: ${url}`);
      return Promise.reject(new TypeError('offline'));
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

function open(path: string, data: TwinData = fixtureData()) {
  window.history.replaceState(null, '', path);
  return render(<App data={data} />);
}

const twin = fixtureTwin();
const model = fixtureModel();
const [agents40, gate] = [twin.presets[0], twin.presets[1]];
if (agents40 === undefined || gate === undefined) throw new Error('The fixture has no presets.');

const next = () => fireEvent.click(screen.getByRole('button', { name: 'Next' }));
const back = () => fireEvent.click(screen.getByRole('button', { name: 'Back' }));
const indicator = () => document.querySelector('.judge-progress .eyebrow')?.textContent;
const lanes = () => Array.from(document.querySelectorAll('.ghost-lane'));
const pressed = (label: string) => screen.getByRole('button', { name: label }).getAttribute('aria-pressed');
const search = () => window.location.pathname + window.location.search;

describe('Judge mode guided path (criteria 7.1, 7.2)', () => {
  it('opens on step 1 of 4 on the first repository, with Back and Next, the indicator and the step in the address', () => {
    open('/?judge=1');
    expect(indicator()).toBe('Step 1 of 4');
    expect(search()).toBe('/?judge=1&step=1');
    expect((screen.getByRole('button', { name: 'Back' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(twin.repo);
    expect(screen.getByRole('heading', { level: 2, name: JUDGE_STEP_LIST[0]?.title })).toBeTruthy();
    expect(screen.getByRole('group', { name: /Delivery pipeline/ })).toBeTruthy();
    expect(document.querySelector('#calibration')).toBeNull();
    expect(document.querySelector('#results')).toBeNull();
  });

  it('gives each step its title and text, with the step in the address, and writes the address in place', () => {
    open('/?judge=1');
    const before = window.history.length;
    JUDGE_STEP_LIST.forEach((step, index) => {
      expect(indicator()).toBe(`Step ${index + 1} of 4`);
      expect(screen.getByRole('heading', { level: 2, name: step.title })).toBeTruthy();
      expect(document.querySelector('.judge-text')?.textContent).toBe(step.text);
      expect(search()).toBe(`/?judge=1&step=${index + 1}`);
      next();
    });
    expect(window.history.length).toBe(before);
  });

  it('shows the backtest at step 2 with the calibration card opened and focused', () => {
    open('/?judge=1');
    next();
    const card = document.querySelector('#calibration') as HTMLElement;
    expect(card).not.toBeNull();
    expect(within(card).getByText('Training error')).toBeTruthy();
    expect(document.activeElement).toBe(card);
    expect(document.querySelector('#pipeline')).toBeNull();
  });

  it('applies the first preset at step 3 and shows its results', () => {
    open('/?judge=1');
    next();
    next();
    expect(pressed(agents40.label)).toBe('true');
    expect(pressed(gate.label)).toBe('false');
    const { scenario } = runScenario(twin, model, agents40.overrides);
    expect(document.querySelector('#results')?.textContent).toContain(scenario.runId);
    expect(document.activeElement).toBe(document.querySelector('#results'));
    expect(lanes()).toHaveLength(2);
  });

  it('applies the second preset at step 4 and ends on the ghost comparison with three lanes: today, 40% agents, 40% agents plus the gate', () => {
    open('/?judge=1');
    next();
    next();
    next();
    expect(pressed(gate.label)).toBe('true');
    expect(pressed(agents40.label)).toBe('false');
    const runs = {
      today: runScenario(twin, model, {}).baseline.runId,
      agents: runScenario(twin, model, agents40.overrides).scenario.runId,
      gated: runScenario(twin, model, gate.overrides).scenario.runId,
    };
    expect(lanes().map((lane) => lane.querySelector('h4')?.textContent)).toEqual(['Today', agents40.label, gate.label]);
    expect(lanes().map((lane) => lane.getAttribute('data-run-id'))).toEqual([runs.today, runs.agents, runs.gated]);
    expect(document.activeElement).toBe(document.querySelector('#ghost-work'));
  });

  it('stops at step 4: Next is off there, and a fourth press changes nothing', () => {
    open('/?judge=1');
    for (let press = 0; press < 4; press++) next();
    expect(indicator()).toBe('Step 4 of 4');
    expect(lanes()).toHaveLength(3);
    expect((screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('goes back a step, dropping what the later step added', () => {
    open('/?judge=1');
    for (let press = 0; press < 3; press++) next();
    expect(lanes()).toHaveLength(3);
    back();
    expect(indicator()).toBe('Step 3 of 4');
    expect(pressed(agents40.label)).toBe('true');
    expect(lanes()).toHaveLength(2);
    back();
    back();
    expect(indicator()).toBe('Step 1 of 4');
    expect(search()).toBe('/?judge=1&step=1');
  });

  it('opens at the step named in the address, with that step applied', () => {
    open('/?judge=1&step=4');
    expect(indicator()).toBe('Step 4 of 4');
    expect(pressed(gate.label)).toBe('true');
    expect(lanes()).toHaveLength(3);
    cleanup();
    open('/?judge=1&step=2');
    expect(indicator()).toBe('Step 2 of 4');
    expect(document.querySelector('#calibration')).not.toBeNull();
  });

  it('opens the repository named by repo, and otherwise the first one in code-unit order', () => {
    const data = twoRepoData();
    open('/?judge=1', data);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('twin-app/alpha');
    cleanup();
    open('/?judge=1&repo=twin-app/beta&step=2', data);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('twin-app/beta');
    expect(search()).toBe('/?judge=1&repo=twin-app/beta&step=2');
    cleanup();
    open('/?judge=1&repo=no/such', data);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('No such team');
  });

  it('leaves the tour for the normal flow', () => {
    open('/?judge=1&step=3');
    fireEvent.click(screen.getByRole('button', { name: 'Leave the tour' }));
    expect(window.location.pathname).toBe(`/twin/${twin.repo}`);
    expect(window.location.search).toBe('');
    expect(document.querySelector('.judge-guide')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(twin.repo);
    expect(document.querySelector('#program-editor')).not.toBeNull();
    expect(screen.getByRole('tab', { name: 'Trust' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'All teams' })).toBeTruthy();
  });

  it('is entered from the landing page', () => {
    open('/');
    fireEvent.click(screen.getByRole('link', { name: 'Take the 60-second tour' }));
    expect(indicator()).toBe('Step 1 of 4');
    expect(search()).toBe('/?judge=1&step=1');
  });
});

describe('Judge mode with AI off (criterion 7.3)', () => {
  it('passes the four steps with no request at all, and fails on any request that is not a static file', () => {
    open('/?judge=1');
    for (let press = 0; press < 4; press++) next();
    expect(indicator()).toBe('Step 4 of 4');
    expect(lanes()).toHaveLength(3);
    expect(requests).toEqual([]);
  });

  it('shows the explanation as the checked template, with no model call', () => {
    open('/?judge=1&step=4');
    expect(document.body.textContent).toContain('Templated from the run data, no model');
    expect(requests).toEqual([]);
  });

  it('shows the verdict at step 2 for a repository that beats the baseline and for one that does not', () => {
    const data = twoRepoData();
    for (const [name, verdict] of [
      ['twin-app/alpha', 'beats-baseline'],
      ['twin-app/beta', 'does-not'],
    ] as const) {
      cleanup();
      open(`/?judge=1&repo=${name}&step=2`, data);
      const card = document.querySelector('#calibration') as HTMLElement;
      const badge = card.querySelector('.verdict') as HTMLElement;
      expect(badge.getAttribute('data-verdict')).toBe(verdict);
      expect(badge.textContent?.trim()).not.toBe('');
      expect(badge.textContent).toMatch(verdict === 'does-not' ? /did not beat a naive forecast/ : /beat/);
    }
    expect(requests).toEqual([]);
  });

  it('names every control and uses native buttons, so that a keyboard reaches the whole path', () => {
    open('/?judge=1');
    const controls = within(screen.getByRole('group', { name: 'Tour controls' })).getAllByRole('button');
    expect(controls.map((control) => control.textContent)).toEqual(['Back', 'Next', 'Leave the tour']);
    for (const control of controls) expect(control.tagName).toBe('BUTTON');
  });
});
