import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { JudgeMode } from './judge/JudgeMode.tsx';
import { LookupScreen } from './start/LookupScreen.tsx';
import { heroRepo, StartScreen } from './start/StartScreen.tsx';
import { TwinWorkspace } from './workspace/TwinWorkspace.tsx';
import type { TwinData, TwinRepo } from './data/types.ts';
import { hrefOf, parseLocation, type AppLocation, type TwinView } from './router.ts';
import { judgeStep } from './judge/steps.ts';
import { checkModel } from './twin/model.ts';

function currentLocation(): AppLocation {
  return parseLocation(window.location.pathname, window.location.search);
}

/** The repository named by `repo`, or the first one (code-unit order) when none is named. */
export function repoFor(repos: readonly TwinRepo[], name: string | null): TwinRepo | undefined {
  return name === null ? repos[0] : repos.find((repo) => repo.repo === name);
}

/** The Scenario tab, also in judge mode, ends on its own line of Run_IDs, so the site footer would be a second one. */
function showsRunFooter(location: AppLocation): boolean {
  if (location.screen === 'judge') return judgeStep(location.step).screen === 'twin';
  return location.screen === 'twin' && location.view === 'scenario';
}

function NotFound({ name, onBack }: { readonly name: string; readonly onBack: () => void }) {
  return (
    <section className="panel">
      <h1>No such team</h1>
      <p>
        <code>{name}</code> is not one of the preloaded repositories. This version works only on those.
      </p>
      <a
        className="button"
        href="/"
        onClick={(event) => {
          event.preventDefault();
          onBack();
        }}
      >
        Back to all teams
      </a>
    </section>
  );
}

/** The app: a header, one screen chosen by the address, and the build-time data as a prop. */
export function App({ data }: { readonly data: TwinData }) {
  const model = useMemo(() => checkModel(data.modelText), [data.modelText]);
  const [location, setLocation] = useState<AppLocation>(currentLocation);
  const mainRef = useRef<HTMLElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    const onPop = () => setLocation(currentLocation());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // After a move to another screen, put focus at the top of the new one so a keyboard or screen-reader user starts there.
  useEffect(() => {
    if (moved.current) mainRef.current?.focus();
  }, [location.screen]);

  // The judge step is part of the address (criterion 7.1). It is written in place, so that a step is not a history entry.
  useEffect(() => {
    if (location.screen !== 'judge') return;
    const href = hrefOf(location);
    if (window.location.pathname + window.location.search !== href) window.history.replaceState(null, '', href);
  }, [location]);

  const navigate = useCallback((next: AppLocation) => {
    window.history.pushState(null, '', hrefOf(next));
    moved.current = true;
    setLocation(next);
  }, []);

  // A tab is not a page: the tab is written to the address in place, so Back leaves the twin rather than the tab.
  const setView = useCallback((repo: string, view: TwinView) => {
    const next: AppLocation = { screen: 'twin', repo, view };
    window.history.replaceState(null, '', hrefOf(next));
    setLocation(next);
  }, []);

  // What the start screen's input shows: the repository of a cancelled or refused Lookup, so it can be corrected.
  const [startInput, setStartInput] = useState('');
  const home = () => navigate({ screen: 'start' });
  const backWith = useCallback(
    (repo: string) => {
      setStartInput(repo);
      navigate({ screen: 'start' });
    },
    [navigate],
  );
  const setStep = useCallback((step: number) => {
    // A step is not a page: the address is rewritten in place (see the effect above), so Back leaves the tour.
    setLocation((previous) => ({ screen: 'judge', repo: previous.screen === 'judge' ? previous.repo : null, step }));
  }, []);
  let screen;
  if (location.screen === 'start') {
    screen = <StartScreen repos={data.repos} model={model} hero={data.hero} navigate={navigate} initialInput={startInput} />;
  } else if (location.screen === 'judge') {
    // With no repository named, the tour follows the one the start screen's Hero shows.
    const twin = location.repo === null ? heroRepo(data.repos, data.hero) : repoFor(data.repos, location.repo);
    screen =
      twin === undefined ? (
        <NotFound name={location.repo ?? ''} onBack={home} />
      ) : (
        <JudgeMode
          key={twin.repo}
          twin={twin}
          repos={data.repos}
          model={model}
          parameters={data.parameters}
          hero={data.hero}
          step={location.step}
          onStep={setStep}
          onExit={() => navigate({ screen: 'twin', repo: twin.repo, view: 'scenario' })}
          navigate={navigate}
        />
      );
  } else {
    const twin = repoFor(data.repos, location.repo);
    const repo = location.repo;
    screen =
      twin === undefined ? (
        <LookupScreen
          key={repo}
          repo={repo}
          view={location.view}
          repos={data.repos}
          model={model}
          parameters={data.parameters}
          navigate={navigate}
          onView={(view) => setView(repo, view)}
          onBack={backWith}
        />
      ) : (
        <TwinWorkspace
          key={twin.repo}
          twin={twin}
          model={model}
          parameters={data.parameters}
          view={location.view}
          onView={(view) => setView(twin.repo, view)}
          onHome={home}
        />
      );
  }

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="site-header">
        <a
          className="brand"
          href="/"
          onClick={(event) => {
            event.preventDefault();
            home();
          }}
        >
          <span aria-hidden="true">▲ </span>Ghostflow
        </a>
        <span className="era-chip">DYNAMO · 1959 {'→'} 2026</span>
        <span className="muted small header-sub">A 1959 simulation engine, pointed at your pull requests</span>
        {location.screen === 'judge' ? null : (
          <a
            className="header-tour"
            href={hrefOf({ screen: 'judge', repo: null, step: 1 })}
            onClick={(event) => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              navigate({ screen: 'judge', repo: null, step: 1 });
            }}
          >
            Guided tour {'→'}
          </a>
        )}
      </header>
      <main id="main" tabIndex={-1} ref={mainRef} className={`page page-${location.screen}`}>
        {screen}
      </main>
      {showsRunFooter(location) ? null : (
        <footer className="site-footer small muted">
          <p>
            Ghostflow compares scenarios with a calibrated baseline. It models the pipeline, never people. Every number
            carries the run or file it came from.
          </p>
        </footer>
      )}
    </>
  );
}
