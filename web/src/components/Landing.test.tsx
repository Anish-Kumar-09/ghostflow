// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { twoRepoData } from '../app.testutil.ts';
import { count, wholePercent } from '../format.ts';
import { Landing } from './Landing.tsx';

afterEach(cleanup);

describe('Landing (criteria 1.2, 1.3)', () => {
  const data = twoRepoData();

  it('tells the story in one paragraph and offers "Try the twin"', () => {
    render(<Landing repos={data.repos} navigate={() => undefined} />);
    const story = document.querySelector('.story')?.textContent ?? '';
    expect(story).toContain('General Electric');
    expect(story).toContain('1950s');
    expect(story).toContain('1959');
    expect(story).toContain('today');
    expect(screen.getByRole('button', { name: 'Try the twin' })).toBeTruthy();
  });

  it('shows one card per repository with its name, PR count, agent share as a lower bound and the verdict in words', () => {
    render(<Landing repos={data.repos} navigate={() => undefined} />);
    const cards = screen.getAllByRole('listitem');
    expect(cards).toHaveLength(data.repos.length);
    data.repos.forEach((repo, index) => {
      const card = within(cards[index] as HTMLElement);
      expect(card.getByRole('link', { name: repo.repo })).toBeTruthy();
      expect(card.getByText(count(repo.prCount))).toBeTruthy();
      expect(card.getByText(`at least ${wholePercent(repo.agentShare)} of PRs are by agents`)).toBeTruthy();
      expect(card.getByText(/lower bound/)).toBeTruthy();
    });
    expect(within(cards[0] as HTMLElement).getByText(/The twin beat a naive forecast on the last 13 weeks/)).toBeTruthy();
    expect(within(cards[1] as HTMLElement).getByText(/The twin did not beat a naive forecast on the last 13 weeks/)).toBeTruthy();
  });

  it('says that only the preloaded repositories work and offers no input for another one', () => {
    const { container } = render(<Landing repos={data.repos} navigate={() => undefined} />);
    expect(container.textContent).toContain('works only on the repositories below');
    expect(container.querySelector('input, textarea, select')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('opens the first repository from the button and a repository from its card', () => {
    const navigate = vi.fn();
    render(<Landing repos={data.repos} navigate={navigate} />);
    fireEvent.click(screen.getByRole('button', { name: 'Try the twin' }));
    expect(navigate).toHaveBeenLastCalledWith({ screen: 'twin', repo: 'twin-app/alpha', view: 'scenario' });
    fireEvent.click(screen.getByRole('link', { name: 'twin-app/beta' }));
    expect(navigate).toHaveBeenLastCalledWith({ screen: 'twin', repo: 'twin-app/beta', view: 'scenario' });
  });

  it('shows no button and no cards when there is no repository', () => {
    render(<Landing repos={[]} navigate={() => undefined} />);
    expect(screen.queryByRole('button', { name: 'Try the twin' })).toBeNull();
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  });
});

describe('Landing hero plot (polish 1)', () => {
  const data = twoRepoData();
  const hero = { repo: 'grafana/grafana', runId: 'abcdef0123456789'.repeat(4), text: 'REALITY TWIN DELIVERY PIPELINE\n  0 ---L---' };

  it('prints the engine\'s plot unchanged beside the story, with its caption and run', () => {
    const { container } = render(<Landing repos={data.repos} navigate={() => undefined} hero={hero} />);
    expect(container.querySelector('.hero-plot .printer pre')?.textContent).toBe(hero.text);
    const caption = container.querySelector('.hero-plot figcaption')?.textContent ?? '';
    expect(caption).toContain('DYNAMO output, 1959 style');
    expect(caption).toContain('grafana/grafana baseline, run abcdef01');
    expect(caption).toContain(hero.runId);
    expect(screen.getByRole('region', { name: /Line-printer plot of the grafana\/grafana baseline/ })).toBeTruthy();
  });

  it('draws no plot when there is none', () => {
    const { container } = render(<Landing repos={data.repos} navigate={() => undefined} />);
    expect(container.querySelector('.hero-plot')).toBeNull();
  });
});