import type { CheckedModel } from '@reality-twin/engine';
import type { HeroPlot, TwinRepo } from '../data/types.ts';
import type { AppLocation } from '../router.ts';
import { Hero } from './Hero.tsx';
import { RepoEntry } from './RepoEntry.tsx';
import { ThreeTeams } from './ThreeTeams.tsx';

export interface StartScreenProps {
  readonly repos: readonly TwinRepo[];
  readonly model: CheckedModel;
  readonly hero: HeroPlot | null;
  readonly navigate: (location: AppLocation) => void;
  /** A year set from outside (judge mode). */
  readonly eraYear?: number;
  /** The text the repository input starts with (a cancelled Lookup keeps its address). */
  readonly initialInput?: string;
  /** Judge mode: the repository entry is shown but cannot be used. */
  readonly entryInert?: boolean;
}

/** The repository the Hero shows: the one the build made the line-printer plot of, else the first. */
export function heroRepo(repos: readonly TwinRepo[], hero: HeroPlot | null): TwinRepo | undefined {
  return (hero === null ? undefined : repos.find((repo) => repo.repo === hero.repo)) ?? repos[0];
}

/** The start screen: the Hero, then the Three Teams comparison, then the repository entry. */
export function StartScreen({ repos, model, hero, navigate, eraYear, initialInput = '', entryInert = false }: StartScreenProps) {
  const twin = heroRepo(repos, hero);
  return (
    <div className="start">
      {twin === undefined ? null : <Hero twin={twin} model={model} plot={hero !== null && hero.repo === twin.repo ? hero : null} year={eraYear} />}
      {entryInert ? (
        <div inert>
          <ThreeTeams repos={repos} model={model} navigate={navigate} />
        </div>
      ) : (
        <ThreeTeams repos={repos} model={model} navigate={navigate} />
      )}
      {entryInert ? (
        <div inert className="st-inert">
          <RepoEntry repos={repos} navigate={navigate} initialText={initialInput} />
        </div>
      ) : (
        <RepoEntry repos={repos} navigate={navigate} initialText={initialInput} />
      )}
    </div>
  );
}
