// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fixtureData, fixtureModel, twoRepoData } from '../app.testutil.ts';
import { shortValue } from '../format.ts';
import { ghostPlan } from '../twin/ghosts.ts';
import { readAt, readWeekMean } from '../twin/read-run.ts';
import { DEFAULT_WEEKS, PIPELINE_LAST_WEEK, runScenario } from '../twin/run-scenario.ts';
import { verdictLabel, verdictWords } from '../twin/verdict.ts';
import { StartScreen } from './StartScreen.tsx';

const data = fixtureData();
const model = fixtureModel();
const twin = data.repos[0]!;

function prefer(reduced: boolean) {
  window.matchMedia = vi.fn((query: string) => ({
    matches: query.includes('reduce') ? reduced : true,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
}

function show(navigate = vi.fn(), repos = data.repos) {
  render(<StartScreen repos={repos} model={model} hero={data.hero} navigate={navigate} />);
  return navigate;
}

const slider = () => screen.getByRole('slider', { name: 'Era' }) as HTMLInputElement;
const hero = () => document.querySelector('.st-hero') as HTMLElement;

beforeEach(() => prefer(false));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Hero (criteria 1.2 to 1.7)', () => {
  it('shows each stock at week 0 and week 13 of the baseline, with the run in its label', () => {
    show();
    const { baseline } = runScenario(twin, model, {});
    for (const name of ['BACKLOG', 'REVIEW', 'MERGED']) {
      const group = document.querySelector(`.st-diagram [data-element="${name}"]`) as HTMLElement;
      const label = group.getAttribute('aria-label') ?? '';
      expect(label).toContain(`${shortValue(readAt(baseline, name, 0))} to ${shortValue(readAt(baseline, name, DEFAULT_WEEKS))}`);
      expect(group.getAttribute('data-baseline-run')).toBe(baseline.runId);
    }
  });

  it('prints only lines of the file on the cards', () => {
    show();
    const fileLines = model.normalizedText.split('\n');
    const printed = [...document.querySelectorAll('.punch-card-line')].map((element) => element.textContent ?? '');
    expect(printed).toHaveLength(4);
    for (const line of printed) expect(fileLines.some((fileLine) => fileLine.startsWith(line))).toBe(true);
  });

  it('draws as many ghosts as ghostPlan gives for the baseline REWK', () => {
    show();
    const { baseline } = runScenario(twin, model, {});
    const ghosts = document.querySelector('.st-diagram .ghost-set.scenario') as HTMLElement;
    expect(Number(ghosts.getAttribute('data-ghosts'))).toBe(ghostPlan(readWeekMean(baseline, 'REWK', PIPELINE_LAST_WEEK)).length);
  });

  it('moves between the eras with the slider and names the year and the picture', () => {
    prefer(true);
    show();
    fireEvent.change(slider(), { target: { value: '1959' } });
    expect(hero().getAttribute('data-era')).toBe('1959');
    expect(slider().getAttribute('aria-valuetext')).toBe('1959, line-printer plot');
    expect(document.querySelector('.st-diagram')?.hasAttribute('inert')).toBe(true);
    fireEvent.change(slider(), { target: { value: '1990' } });
    expect(hero().getAttribute('data-era')).toBe('between');
    fireEvent.change(slider(), { target: { value: '2026' } });
    expect(hero().getAttribute('data-era')).toBe('2026');
    expect(document.querySelector('.st-printout')?.hasAttribute('inert')).toBe(true);
    expect(document.querySelector('.st-diagram')?.hasAttribute('inert')).toBe(false);
  });

  it('opens at 2026 with nothing moving under reduced motion', () => {
    prefer(true);
    const frame = vi.spyOn(window, 'requestAnimationFrame');
    show();
    expect(slider().value).toBe('2026');
    expect(hero().getAttribute('data-era')).toBe('2026');
    expect(frame).not.toHaveBeenCalled();
    expect(document.querySelector('.token-lines.is-flowing')).toBeNull();
    expect(document.querySelectorAll('.token-line').length).toBeGreaterThan(0);
    expect(document.querySelector('.flow-ghost.is-moving')).toBeNull();
  });

  it('starts the intro at 1959 when motion is allowed', () => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
    show();
    expect(slider().value).toBe('1959');
    expect(document.querySelector('.token-lines.is-flowing')).not.toBeNull();
  });
});

describe('Repository entry (criteria 1.1, 2.1 to 2.4)', () => {
  it('the Three Teams section is placed between the Hero and the entry', () => {
    show();
    // The Hero's next sibling is now the Three Teams section; the entry follows that.
    expect(hero().nextElementSibling?.classList.contains('three-teams')).toBe(true);
    const entry = document.querySelector('.st-entry');
    expect(entry).not.toBeNull();
  });

  it('opens a preloaded twin from its card in one step', () => {
    const navigate = show();
    // The repo name appears in both the ThreeTeams card and the RepoEntry list; use the st-repos list.
    const repoList = document.querySelector('.st-repos') as HTMLElement;
    fireEvent.click(repoList.querySelector('a') as HTMLElement);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith({ screen: 'twin', repo: twin.repo, view: 'scenario' });
  });

  it('accepts org/repo and a GitHub address, opens a preloaded name in any case, and refuses junk with no request', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const navigate = show();
    const input = screen.getByRole('textbox', { name: /paste any public repo/i });
    const submit = (text: string) => {
      fireEvent.change(input, { target: { value: text } });
      fireEvent.click(screen.getByRole('button', { name: 'Open twin' }));
    };
    submit('  octo-org/some.repo ');
    expect(navigate).toHaveBeenLastCalledWith({ screen: 'twin', repo: 'octo-org/some.repo', view: 'scenario' });
    submit('https://github.com/octo-org/other/tree/main?x=1');
    expect(navigate).toHaveBeenLastCalledWith({ screen: 'twin', repo: 'octo-org/other', view: 'scenario' });
    submit(twin.repo.toUpperCase());
    expect(navigate).toHaveBeenLastCalledWith({ screen: 'twin', repo: twin.repo, view: 'scenario' });
    const calls = navigate.mock.calls.length;
    submit('not a repo at all');
    expect(navigate).toHaveBeenCalledTimes(calls);
    expect(screen.getByRole('alert').textContent).toMatch(/repository/);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('states no verdict anywhere on the start screen', () => {
    show(vi.fn(), twoRepoData().repos);
    const text = document.body.textContent ?? '';
    for (const repo of twoRepoData().repos) {
      expect(text).not.toContain(verdictWords(repo.calibration));
      expect(text).not.toContain(verdictLabel(repo.calibration));
    }
    expect(text).not.toMatch(/naive forecast/i);
  });
});
