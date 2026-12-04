import { useId, useState, type FormEvent, type MouseEvent } from 'react';
import type { TwinRepo } from '../data/types.ts';
import { count, wholePercent } from '../format.ts';
import { hrefOf, type AppLocation } from '../router.ts';
import { parseRepoInput } from './parse-repo-input.ts';

/** A click that the browser should handle itself (new tab, download) is left alone. */
export function plainClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/** The guided 60-second path, from its first step. */
const TOUR: AppLocation = { screen: 'judge', repo: null, step: 1 };

/** Where a typed repository goes: the preloaded twin when the name matches one in any letter case, else its own address. */
export function locationForInput(text: string, repos: readonly TwinRepo[]): { readonly ok: true; readonly location: AppLocation } | { readonly ok: false; readonly reason: string } {
  const parsed = parseRepoInput(text);
  if (!parsed.ok) return parsed;
  const wanted = parsed.repo.toLowerCase();
  const preloaded = repos.find((repo) => repo.repo.toLowerCase() === wanted);
  return { ok: true, location: { screen: 'twin', repo: preloaded?.repo ?? parsed.repo, view: 'scenario' } };
}

/**
 * The repository entry under the Hero: one card for each preloaded repository (name, PRs analysed, agent share as a lower
 * bound, and no verdict), and a box that takes `org/repo` or a GitHub address. A refused input is said next to the box and
 * sends no request.
 */
export function RepoEntry({
  repos,
  navigate,
  initialText = '',
}: {
  readonly repos: readonly TwinRepo[];
  readonly navigate: (location: AppLocation) => void;
  readonly initialText?: string;
}) {
  const id = useId();
  const [text, setText] = useState(initialText);
  const [problem, setProblem] = useState<string | null>(null);
  const go = (location: AppLocation) => (event: MouseEvent) => {
    if (!plainClick(event)) return;
    event.preventDefault();
    navigate(location);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const outcome = locationForInput(text, repos);
    if (!outcome.ok) {
      setProblem(outcome.reason);
      return;
    }
    setProblem(null);
    navigate(outcome.location);
  };

  return (
    <section className="st-entry" aria-labelledby={`${id}-title`}>
      <div className="st-entry-head">
        <h2 id={`${id}-title`}>Pick a team, or paste yours</h2>
        <a className="st-tour" href={hrefOf(TOUR)} onClick={go(TOUR)}>
          Take the 60-second tour
        </a>
      </div>
      <ul className="st-repos">
        {repos.map((repo) => {
          const location: AppLocation = { screen: 'twin', repo: repo.repo, view: 'scenario' };
          return (
            <li key={repo.repo} className="st-repo">
              <a href={hrefOf(location)} onClick={go(location)}>
                <span className="st-repo-name">{repo.repo}</span>
                <span className="st-repo-facts">
                  {count(repo.prCount)} PRs analysed · at least {wholePercent(repo.agentShare)} by agents (a lower bound)
                </span>
              </a>
            </li>
          );
        })}
      </ul>
      <form id="paste-repo" className="st-paste" onSubmit={submit} noValidate>
        <label htmlFor={id} className="lbl">
          Paste any public repo (org/repo)
        </label>
        <div className="st-paste-row">
          <input
            id={id}
            type="text"
            value={text}
            placeholder="org/repo or https://github.com/org/repo"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={problem !== null}
            aria-describedby={`${id}-note${problem === null ? '' : ` ${id}-problem`}`}
            onChange={(event) => {
              setText(event.target.value);
              setProblem(null);
            }}
          />
          <button type="submit" className="button primary">
            Open twin
          </button>
        </div>
        {problem === null ? null : (
          <p id={`${id}-problem`} className="problem" role="alert">
            {problem}
          </p>
        )}
        <p id={`${id}-note`} className="small muted">
          Public repositories with 100 to 600 pull requests in the last 39 weeks. A first lookup takes 15 to 45 seconds. Nothing is stored beyond a one-day cache.
        </p>
      </form>
    </section>
  );
}
