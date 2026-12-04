import type { MouseEvent, ReactNode } from 'react';
import type { TwinRepo } from '../data/types.ts';
import { count, wholePercent } from '../format.ts';
import { hrefOf, type AppLocation } from '../router.ts';
import type { LookupError } from '../twin/use-lookup.ts';
import { plainClick } from './RepoEntry.tsx';

interface FrameProps {
  readonly repos: readonly TwinRepo[];
  readonly navigate: (location: AppLocation) => void;
  readonly children: ReactNode;
}

/** The three preloaded repositories, offered as a way out on every wait and error view. */
function Preloaded({ repos, navigate }: Omit<FrameProps, 'children'>) {
  return (
    <section className="lk-way-out" aria-labelledby="lk-preloaded">
      <h2 id="lk-preloaded" className="lbl">
        Or open a preloaded twin
      </h2>
      <ul className="st-repos">
        {repos.map((repo) => {
          const location: AppLocation = { screen: 'twin', repo: repo.repo, view: 'scenario' };
          return (
            <li key={repo.repo} className="st-repo">
              <a
                href={hrefOf(location)}
                onClick={(event: MouseEvent) => {
                  if (!plainClick(event)) return;
                  event.preventDefault();
                  navigate(location);
                }}
              >
                <span className="st-repo-name">{repo.repo}</span>
                <span className="st-repo-facts">
                  {repo.sampledFrom === undefined ? `${count(repo.prCount)} PRs analysed` : `${count(repo.sampleRead ?? 0)} of ${count(repo.sampledFrom)} PRs sampled, the same number each week`} · at least {wholePercent(repo.agentShare)} by agents (a lower bound)
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Frame({ repos, navigate, children }: FrameProps) {
  return (
    <div className="lookup">
      <div className="lk-body">
        {children}
        <Preloaded repos={repos} navigate={navigate} />
      </div>
    </div>
  );
}

export interface LookupWaitProps {
  readonly repo: string;
  readonly elapsedSeconds: number;
  readonly onCancel: () => void;
  readonly repos: readonly TwinRepo[];
  readonly navigate: (location: AppLocation) => void;
}

/** The wait view: what is happening, the elapsed seconds (no percentage: one request cannot tell its stages), Cancel. */
export function LookupWait({ repo, elapsedSeconds, onCancel, repos, navigate }: LookupWaitProps) {
  return (
    <Frame repos={repos} navigate={navigate}>
      <section className="lk-card" aria-labelledby="lk-title" aria-busy="true">
        <p className="lbl">Twinning a public repository</p>
        <h1 id="lk-title" className="lk-repo">
          {repo}
        </h1>
        <p className="lk-status" role="status">
          <span className="lk-pulse" aria-hidden="true" />
          Fetching pull requests and calibrating
        </p>
        <p className="lk-time">
          <span className="lk-seconds">{elapsedSeconds} s</span>
          <span className="muted"> · usually 15 to 45 seconds; the reply is kept for a day</span>
        </p>
        <button type="button" className="button" onClick={onCancel}>
          Cancel
        </button>
      </section>
    </Frame>
  );
}

export interface LookupFailureProps {
  readonly repo: string;
  readonly error: LookupError;
  readonly onRetry: () => void;
  readonly onBack: () => void;
  readonly repos: readonly TwinRepo[];
  readonly navigate: (location: AppLocation) => void;
}

/** The error view: the message of the code, a retry when it can help, the way back, and the preloaded twins. */
export function LookupFailure({ repo, error, onRetry, onBack, repos, navigate }: LookupFailureProps) {
  return (
    <Frame repos={repos} navigate={navigate}>
      <section className="lk-card" aria-labelledby="lk-title">
        <p className="lbl">Could not twin this repository</p>
        <h1 id="lk-title" className="lk-repo">
          {repo}
        </h1>
        <p className="problem" role="alert" data-code={error.code}>
          {error.message}
        </p>
        <div className="lk-actions">
          {error.retryable ? (
            <button type="button" className="button primary" onClick={onRetry}>
              Try again
            </button>
          ) : null}
          <button type="button" className="button" onClick={onBack}>
            Paste another repository
          </button>
        </div>
      </section>
    </Frame>
  );
}
