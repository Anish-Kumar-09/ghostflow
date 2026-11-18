import fixtureJson from '../test-data/twin-data.json';
import type { TwinData, TwinRepo } from './data/types.ts';
import { checkModel } from './twin/model.ts';

/**
 * The recorded Twin_Data of one repository (`twin-app/fixture`), read from `web/test-data/twin-data.json`. This file has no
 * Node import, so component tests can use it under jsdom. Never `data/repos/`.
 */
export function fixtureData(): TwinData {
  return fixtureJson as unknown as TwinData;
}

export function fixtureTwin(): TwinRepo {
  const [repo] = fixtureData().repos;
  if (repo === undefined) throw new Error('The recorded fixture has no repository.');
  return repo;
}

export function fixtureModel() {
  return checkModel(fixtureData().modelText);
}

/** The fixture repository under another name and with another verdict, to test pass and fail side by side. */
export function withVerdict(twin: TwinRepo, verdict: 'beats-baseline' | 'does-not', name = twin.repo): TwinRepo {
  return { ...twin, repo: name, calibration: { ...twin.calibration, repo: name, verdict } };
}

/** Twin_Data with a passing and a failing repository, in code-unit order. */
export function twoRepoData(): TwinData {
  const twin = fixtureTwin();
  return { ...fixtureData(), repos: [withVerdict(twin, 'beats-baseline', 'twin-app/alpha'), withVerdict(twin, 'does-not', 'twin-app/beta')] };
}
