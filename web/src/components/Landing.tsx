import type { MouseEvent } from 'react';
import type { HeroPlot, TwinRepo } from '../data/types.ts';
import { count, wholePercent } from '../format.ts';
import { hrefOf, type AppLocation } from '../router.ts';
import { verdictWords } from '../twin/verdict.ts';
import { RunId } from './SourceTag.tsx';

export interface LandingProps {
  readonly repos: readonly TwinRepo[];
  readonly navigate: (location: AppLocation) => void;
  /** The engine's line-printer plot of one baseline, drawn beside the story. Left out when there is none. */
  readonly hero?: HeroPlot | null;
}

/** A click that the browser should handle itself (new tab, download) is left alone. */
function plainClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/** The guided 60-second path, from its first step. */
const TOUR: AppLocation = { screen: 'judge', repo: null, step: 1 };

function agentShareText(repo: TwinRepo): string {
  return `at least ${wholePercent(repo.agentShare)} of PRs are by agents`;
}

export function Landing({ repos, navigate, hero = null }: LandingProps) {
  const first = repos[0];
  const go = (location: AppLocation) => (event: MouseEvent) => {
    if (!plainClick(event)) return;
    event.preventDefault();
    navigate(location);
  };
  return (
    <>
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-copy">
          <p className="eyebrow">Resurrected from 1959</p>
          <h1 id="hero-title">What would AI coding agents do to your team's pipeline?</h1>
          <p className="story">
            In the 1950s General Electric's hiring swung between too many people and too few until Jay Forrester modelled it
            as stocks and flows. DYNAMO, the language that ran such models, appeared in 1959. Here it runs on your team's
            pull requests today.
          </p>
          {first === undefined ? null : (
            <div className="hero-actions">
              <button type="button" className="button primary" onClick={() => navigate({ screen: 'twin', repo: first.repo, view: 'scenario' })}>
                Try the twin
              </button>
              <a className="button" href={hrefOf(TOUR)} onClick={go(TOUR)}>
                Take the 60-second tour
              </a>
            </div>
          )}
        </div>
        {hero === null ? null : (
          <figure className="hero-plot">
            <div className="printer" tabIndex={0} role="region" aria-label={`Line-printer plot of the ${hero.repo} baseline`}>
              <pre>{hero.text}</pre>
            </div>
            <figcaption className="small muted">
              DYNAMO output, 1959 style — {hero.repo} baseline, run <RunId runId={hero.runId} />
            </figcaption>
          </figure>
        )}
      </section>

      <section aria-labelledby="repos-title" className="stack">
        <h2 id="repos-title">Preloaded teams</h2>
        <p className="notice">
          This version works only on the repositories below. It cannot read your own repository yet.
        </p>
        <ul className="cards">
          {repos.map((repo) => {
            const location: AppLocation = { screen: 'twin', repo: repo.repo, view: 'scenario' };
            return (
              <li key={repo.repo} className="card">
                <h3>
                  <a href={hrefOf(location)} onClick={go(location)}>
                    {repo.repo}
                  </a>
                </h3>
                <dl className="facts">
                  <div>
                    <dt>PRs analysed</dt>
                    <dd>{count(repo.prCount)}</dd>
                  </div>
                  <div>
                    <dt>Agent share (lower bound)</dt>
                    <dd>{agentShareText(repo)}</dd>
                  </div>
                </dl>
                <p className={`verdict-line ${repo.calibration.verdict}`}>
                  <strong>{verdictWords(repo.calibration)}</strong>
                </p>
              </li>
            );
          })}
        </ul>
        <p className="muted small">
          Counts come from each repository's snapshot. The twin compares scenarios with a calibrated baseline; it is a policy
          lab, not a forecaster.
        </p>
      </section>
    </>
  );
}
