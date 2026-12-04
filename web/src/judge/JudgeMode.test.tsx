// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.tsx';
import { fixtureData, fixtureModel, fixtureTwin, twoRepoData } from '../app.testutil.ts';
import { presetSentence } from '../twin/preset-sentence.ts';
import { runScenario } from '../twin/run-scenario.ts';
import { JUDGE_STEP_LIST } from './steps.ts';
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
const gate = twin.presets.find((preset) => preset.id === 'agents-40-test-gate');
if (gate === undefined) throw new Error('The fixture has no gate preset.');

const next = () => fireEvent.click(screen.getByRole('button', { name: 'Next' }));
const back = () => fireEvent.click(screen.getByRole('button', { name: 'Back' }));
const press = (times: number) => {
  for (let i = 0; i < times; i += 1) next();
};
const indicator = () => document.querySelector('.judge-progress .eyebrow')?.textContent;
const search = () => window.location.pathname + window.location.search;
const era = () => (screen.getByRole('slider', { name: 'Era' }) as HTMLInputElement).value;
const result = () => document.querySelector('.whatif-result')?.textContent ?? '';

describe('Judge mode guided path (criteria 8.1, 8.2)', () => {
  it('opens on step 1 of 5 with the start screen at 1959, the step in the address and the entry inert', () => {
    open('/?judge=1');
    expect(indicator()).toBe('Step 1 of 5');
    expect(search()).toBe('/?judge=1&step=1');
    expect((screen.getByRole('button', { name: 'Back' }) as HTMLButtonElement).disabled).toBe(true);
    expect(era()).toBe('1959');
    expect(document.querySelector('[inert] .st-entry')).not.toBeNull();
    expect(document.querySelector('.twin-workspace')).toBeNull();
  });

  it('gives each step its title and text, and writes the address in place', () => {
    open('/?judge=1');
    const before = window.history.length;
    JUDGE_STEP_LIST.forEach((step, index) => {
      expect(indicator()).toBe(`Step ${index + 1} of 5`);
      expect(screen.getByRole('heading', { level: 2, name: step.title })).toBeTruthy();
      expect(document.querySelector('.judge-text')?.textContent).toBe(step.text);
      expect(search()).toBe(`/?judge=1&step=${index + 1}`);
      if (index < 4) next();
    });
    expect(window.history.length).toBe(before);
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Finish the tour' })).toBeTruthy();
  });

  it('slides to 2026 at step 2', () => {
    open('/?judge=1');
    next();
    expect(era()).toBe('2026');
    expect(document.activeElement?.id).toBe('hero');
  });

  it('opens the twin at its baseline at step 3: no card is changed', () => {
    open('/?judge=1');
    press(2);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(twin.repo);
    expect(document.activeElement?.id).toBe('program-editor');
    expect(result()).toBe('');
    const { baseline } = runScenario(twin, model, {});
    expect(document.querySelector('.ws-foot')?.textContent).toContain(`scenario run ${baseline.runId.slice(0, 8)}`);
  });

  it('asks the gate sentence at step 4 as pressing its button would: the button, the result line and the rewritten cards', () => {
    open('/?judge=1');
    press(3);
    expect(screen.getByRole('button', { name: presetSentence(gate) }).getAttribute('aria-pressed')).toBe('true');
    expect(result()).toContain('Rewrote 2 DYNAMO cards');
    expect(result()).toContain('AGSHR=0.4');
    expect(result()).toContain('TESTGATE=1');
    expect(document.querySelector('#program-editor')?.textContent).toContain('rewritten by your what-if');
    expect(document.activeElement?.id).toBe('whatif');
  });

  it('moves to the ghost tile at step 5, which shows the scenario without the gate and with it', () => {
    open('/?judge=1');
    press(4);
    const tile = document.querySelector('#ghost-tile');
    expect(document.activeElement).toBe(tile);
    expect(tile?.textContent).toContain('without the test gate');
    const gated = runScenario(twin, model, gate.overrides).scenario.runId.slice(0, 8);
    const ungated = runScenario(twin, model, { ...gate.overrides, TESTGATE: 0 }).scenario.runId.slice(0, 8);
    expect(tile?.textContent).toContain(gated);
    expect(tile?.textContent).toContain(ungated);
  });

  it('goes back a step, dropping what the later step added', () => {
    open('/?judge=1&step=4');
    expect(result()).toContain('Rewrote');
    back();
    expect(indicator()).toBe('Step 3 of 5');
    expect(result()).toBe('');
    back();
    expect(era()).toBe('2026');
  });

  it('opens at the step named in the address, with that step applied', () => {
    open('/?judge=1&step=5');
    expect(indicator()).toBe('Step 5 of 5');
    expect(result()).toContain('Rewrote 2 DYNAMO cards');
    expect(document.activeElement?.id).toBe('ghost-tile');
  });

  it('opens the repository named by repo, and refuses one that is not preloaded', () => {
    const data = twoRepoData();
    open('/?judge=1&repo=twin-app/beta&step=3', data);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('twin-app/beta');
    cleanup();
    open('/?judge=1&repo=no/such', data);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('No such team');
  });

  it('is entered from the start screen, leaves by its button, and Back of the browser leaves it', () => {
    open('/');
    fireEvent.click(screen.getByRole('link', { name: 'Take the 60-second tour' }));
    expect(indicator()).toBe('Step 1 of 5');
    press(2);
    fireEvent.click(screen.getByRole('button', { name: 'Leave the tour' }));
    expect(window.location.pathname).toBe(`/twin/${twin.repo}`);
    expect(document.querySelector('.judge-guide')).toBeNull();
    cleanup();
    open('/?judge=1&step=3');
    window.history.replaceState(null, '', '/');
    fireEvent.popState(window);
    expect(document.querySelector('.judge-guide')).toBeNull();
  });
});

describe('Judge mode with AI off', () => {
  it('passes the five steps with no request at all', () => {
    open('/?judge=1');
    press(4);
    expect(indicator()).toBe('Step 5 of 5');
    expect(document.body.textContent).toContain('Templated from the run data, no model');
    expect(requests).toEqual([]);
  });

  it('keeps the ghosts still under reduced motion', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} }));
    open('/?judge=1&step=5');
    expect(document.querySelector('.ghost-run, .is-moving, .animate')).toBeNull();
  });

  it('names every control and uses native buttons', () => {
    open('/?judge=1');
    const controls = within(screen.getByRole('group', { name: 'Tour controls' })).getAllByRole('button');
    expect(controls.map((control) => control.textContent)).toEqual(['Back', 'Next', 'Leave the tour']);
  });
});
