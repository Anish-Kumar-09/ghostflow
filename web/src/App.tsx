import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Landing } from './components/Landing.tsx';
import { TwinView } from './components/TwinView.tsx';
import type { TwinData, TwinRepo } from './data/types.ts';
import { hrefOf, parseLocation, type AppLocation } from './router.ts';
import { checkModel } from './twin/model.ts';

function currentLocation(): AppLocation {
  return parseLocation(window.location.pathname, window.location.search);
}

/** The repository named by `repo`, or the first one (code-unit order) when none is named. */
export function repoFor(repos: readonly TwinRepo[], name: string | null): TwinRepo | undefined {
  return name === null ? repos[0] : repos.find((repo) => repo.repo === name);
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

  const navigate = useCallback((next: AppLocation) => {
    window.history.pushState(null, '', hrefOf(next));
    moved.current = true;
    setLocation(next);
  }, []);

  const home = () => navigate({ screen: 'landing' });
  let screen;
  if (location.screen === 'landing') {
    screen = <Landing repos={data.repos} navigate={navigate} hero={data.hero} />;
  } else {
    const twin = repoFor(data.repos, location.repo);
    screen =
      twin === undefined ? (
        <NotFound name={location.repo ?? ''} onBack={home} />
      ) : (
        <TwinView key={twin.repo} twin={twin} model={model} parameters={data.parameters} navigate={navigate} />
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
          <span aria-hidden="true">▲ </span>Reality Twin
        </a>
        <span className="muted small">A 1959 simulation engine, pointed at your pull requests</span>
      </header>
      <main id="main" tabIndex={-1} ref={mainRef} className="page">
        {screen}
      </main>
      <footer className="site-footer small muted">
        <p>
          Reality Twin compares scenarios with a calibrated baseline. It models the pipeline, never people. Every number
          carries the run or file it came from.
        </p>
      </footer>
    </>
  );
}
