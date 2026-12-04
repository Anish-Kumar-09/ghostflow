import { useMemo } from 'react';
import type { CheckedModel } from '@reality-twin/engine';
import { RunId } from '../components/SourceTag.tsx';
import type { TwinRepo } from '../data/types.ts';
import { count, fixed1, prs, wholePercent } from '../format.ts';
import { hrefOf, type AppLocation } from '../router.ts';
import { plainClick } from './RepoEntry.tsx';
import { FACT_WEEK } from '../twin/facts.ts';
import {
  outlook,
  verdictSentence,
  OUTLOOK_LABELS,
  OUTLOOK_UNITS,
  type OutlookResult,
} from '../twin/decision.ts';

/** The agent share every card is run at. */
const THREE_TEAMS_AGSHR = 0.9;

interface TeamCardProps {
  readonly repo: TwinRepo;
  readonly model: CheckedModel;
  readonly navigate: (location: AppLocation) => void;
}

function formatMetric(baseline: number, scenario: number, unit: string): string {
  const show = unit === 'PRs' ? prs : fixed1;
  return `${show(baseline)} → ${show(scenario)} ${unit}`;
}

/** One preloaded repo card in the three teams grid. */
function TeamCard({ repo, model, navigate }: TeamCardProps) {
  const o: OutlookResult = useMemo(() => outlook(repo, model, THREE_TEAMS_AGSHR), [repo, model]);
  const sentence = verdictSentence(o);
  const location: AppLocation = { screen: 'twin', repo: repo.repo, view: 'scenario' };
  const href = hrefOf(location);

  const variables = Object.keys(OUTLOOK_LABELS) as Array<keyof OutlookResult['values']>;

  return (
    <a
      href={href}
      className="team-card"
      onClick={(event) => {
        if (!plainClick(event)) return;
        event.preventDefault();
        navigate(location);
      }}
    >
      <span className="team-card-name">{repo.repo}</span>
      <span className="team-card-facts">
        {count(repo.prCount)} PRs analysed · at least {wholePercent(repo.agentShare)} by agents today
      </span>
      <p className="team-card-verdict">{sentence}</p>
      <dl className="team-card-metrics">
        {variables.map((variable) => {
          const { baseline, scenario } = o.values[variable];
          const unit = OUTLOOK_UNITS[variable];
          const label = OUTLOOK_LABELS[variable];
          return (
            <div key={variable} className="team-card-metric">
              <dt className="team-card-metric-label">{label}</dt>
              <dd className="team-card-metric-value">{formatMetric(baseline, scenario, unit)}</dd>
            </div>
          );
        })}
      </dl>
      <div className="team-card-run">
        <RunId runId={o.runIds.scenario} />
      </div>
    </a>
  );
}

export interface ThreeTeamsProps {
  readonly repos: readonly TwinRepo[];
  readonly model: CheckedModel;
  readonly navigate: (location: AppLocation) => void;
}

/**
 * "Same rule, three teams" section on the start screen: one card per preloaded repo showing what the twin says about
 * 90% agent share after 13 weeks, computed by the engine, never hard-coded per repo.
 * Not rendered when repos is empty.
 */
export function ThreeTeams({ repos, model, navigate }: ThreeTeamsProps) {
  if (repos.length === 0) return null;

  return (
    <section className="three-teams" aria-labelledby="three-teams-heading">
      <h2 id="three-teams-heading" className="three-teams-heading">
        Same rule, three teams
      </h2>
      <p className="three-teams-lead">
        Let AI agents write 90% of pull requests. Change nothing else. After {FACT_WEEK} weeks the model says:
      </p>
      <div className="three-teams-grid" role="list">
        {repos.map((repo) => (
          <div key={repo.repo} role="listitem">
            <TeamCard repo={repo} model={model} navigate={navigate} />
          </div>
        ))}
      </div>
      <p className="three-teams-footer">
        A comparison inside a model fitted to each team's history, not a forecast. Agents write at least 5 to 10% of these teams' pull requests today, so 90% is far beyond the measured data: read the direction more than the size.
      </p>
    </section>
  );
}
