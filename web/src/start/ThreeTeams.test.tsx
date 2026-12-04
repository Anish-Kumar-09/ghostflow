// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fixtureData, fixtureModel, fixtureTwin, twoRepoData } from '../app.testutil.ts';
import { fixed1 } from '../format.ts';
import { FACT_WEEK } from '../twin/facts.ts';
import { outlook, verdictSentence } from '../twin/decision.ts';
import { ThreeTeams } from './ThreeTeams.tsx';

const model = fixtureModel();
const data = fixtureData();
const twin = fixtureTwin();

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ThreeTeams (requirement 2.1–2.6)', () => {
  it('renders the heading and lead text (requirement 2.2)', () => {
    render(<ThreeTeams repos={data.repos} model={model} navigate={() => undefined} />);
    expect(screen.getByRole('heading', { name: 'Same rule, three teams' })).toBeTruthy();
    const lead = document.querySelector('.three-teams-lead');
    expect(lead?.textContent).toContain('Let AI agents write 40% of pull requests');
    expect(lead?.textContent).toContain(`After ${FACT_WEEK} weeks the model says`);
  });

  it('renders one card per repo (requirement 2.3)', () => {
    const repos = twoRepoData().repos;
    render(<ThreeTeams repos={repos} model={model} navigate={() => undefined} />);
    for (const repo of repos) {
      expect(screen.getByText(repo.repo)).toBeTruthy();
    }
  });

  it('shows three metric rows per card (requirement 2.3)', () => {
    render(<ThreeTeams repos={data.repos} model={model} navigate={() => undefined} />);
    const metrics = document.querySelectorAll('.team-card-metric');
    // 3 metrics per card × number of repos.
    expect(metrics.length).toBe(data.repos.length * 3);
  });

  it('shows baseline → scenario with units for each metric (requirement 2.3)', () => {
    render(<ThreeTeams repos={data.repos} model={model} navigate={() => undefined} />);
    const o = outlook(twin, model, 0.4);
    const revqText = `${fixed1(o.values.REVQ.baseline)} → ${fixed1(o.values.REVQ.scenario)} PRs`;
    expect(document.body.textContent).toContain(revqText);
  });

  it('applies verdict rules correctly and never hard-codes per repo (requirement 2.4)', () => {
    render(<ThreeTeams repos={data.repos} model={model} navigate={() => undefined} />);
    const o = outlook(twin, model, 0.4);
    const expected = verdictSentence(o);
    // All cards show the computed verdict.
    const verdicts = document.querySelectorAll('.team-card-verdict');
    expect(verdicts.length).toBeGreaterThan(0);
    // The verdict in the DOM matches what verdictSentence computes.
    for (const v of verdicts) {
      expect(['The review queue grows.', 'Reviews keep up, but fix-up work piles up.', 'Reviewers get ahead.', 'Little changes.']).toContain(v.textContent);
    }
    // For the fixture repo, it matches directly.
    expect(verdicts[0]?.textContent).toBe(expected);
  });

  it('shows the footer line (requirement 2.3)', () => {
    render(<ThreeTeams repos={data.repos} model={model} navigate={() => undefined} />);
    expect(document.body.textContent).toContain("A comparison inside a model fitted to each team's history, not a forecast.");
  });

  it('shows a run ID on each card (requirement 2.3)', () => {
    render(<ThreeTeams repos={data.repos} model={model} navigate={() => undefined} />);
    const runIds = document.querySelectorAll('.team-card-run .run-id');
    expect(runIds.length).toBe(data.repos.length);
  });

  it('is not shown when repos is empty (requirement 2.5)', () => {
    const { container } = render(<ThreeTeams repos={[]} model={model} navigate={() => undefined} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders each repo as a link to its twin (requirement 2.3)', () => {
    render(<ThreeTeams repos={data.repos} model={model} navigate={() => undefined} />);
    const links = document.querySelectorAll('.team-card');
    expect(links.length).toBe(data.repos.length);
    for (const link of links) {
      expect((link as HTMLAnchorElement).href).toMatch(/twin/);
    }
  });
});

describe('ThreeTeams in judge mode (requirement 2.6)', () => {
  it('renders inside an inert wrapper without breaking layout when entryInert', () => {
    // Simulate how StartScreen wraps ThreeTeams in judge mode: a div with inert.
    const { container } = render(
      <div inert>
        <ThreeTeams repos={data.repos} model={model} navigate={() => undefined} />
      </div>,
    );
    expect(container.querySelector('.three-teams')).toBeTruthy();
  });
});
